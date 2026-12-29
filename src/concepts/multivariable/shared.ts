// Helpers shared by the multivariable / differentiation concepts. Pure mathematics
// (contours, flows, root finding) plus a few small scene utilities built on the kit.
import * as THREE from 'three'
import type { Kit } from '../../visualization/kit'

export type P2 = [number, number]
/** A contour segment (x1, y1) → (x2, y2) in mathematical coordinates. */
export type Seg2 = [number, number, number, number]
export type Box = { x: [number, number]; y: [number, number] }
export type F2 = (x: number, y: number) => number

// ---------------------------------------------------------------- colour

/** Height ramp shared by surfaces and the contour lines drawn from them (deep blue → teal → mint). */
const RAMP = ['#2a3a86', '#2a64a6', '#2795aa', '#46b99d', '#a9dcae'].map((c) => new THREE.Color(c))
export function ramp(k: number, out = new THREE.Color()) {
  const x = Math.max(0, Math.min(1, Number.isFinite(k) ? k : 0)) * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(x))
  return out.copy(RAMP[i]).lerp(RAMP[i + 1], x - i)
}

// ---------------------------------------------------------------- numerics

/**
 * Root of g on [0, 1] by the Illinois variant of regula falsi, given g(0) = a and
 * g(1) = b of opposite sign. Converges superlinearly; used to put contour vertices
 * exactly on the level set instead of at a linear interpolation.
 */
export function edgeRoot(g: (s: number) => number, a: number, b: number, iterations = 40) {
  if (a === 0) return 0
  if (b === 0) return 1
  let lo = 0,
    hi = 1,
    flo = a,
    fhi = b,
    s = a / (a - b),
    last = 0
  for (let k = 0; k < iterations; k++) {
    s = lo + ((hi - lo) * flo) / (flo - fhi)
    const fs = g(s)
    if (!Number.isFinite(fs) || fs === 0) break
    if (Math.sign(fs) === Math.sign(flo)) {
      lo = s
      flo = fs
      if (last === 1) fhi /= 2
      last = 1
    } else {
      hi = s
      fhi = fs
      if (last === -1) flo /= 2
      last = -1
    }
    if (hi - lo < 1e-15 || Math.abs(fs) < 1e-14) break
  }
  return s
}

/** Bisection root of a continuous function on [a, b] with a sign change. */
export function bisect(g: (x: number) => number, a: number, b: number, iterations = 80) {
  let ga = g(a)
  for (let i = 0; i < iterations; i++) {
    const m = (a + b) / 2
    const gm = g(m)
    if (gm === 0) return m
    if (Math.sign(gm) === Math.sign(ga)) {
      a = m
      ga = gm
    } else b = m
  }
  return (a + b) / 2
}

// Marching-squares segment table. Corners: 0 = (i, j), 1 = (i+1, j), 2 = (i+1, j+1), 3 = (i, j+1).
// Edges: 0 = c0–c1, 1 = c1–c2, 2 = c2–c3, 3 = c3–c0.
const TABLE: number[][] = [[], [3, 0], [0, 1], [3, 1], [1, 2], [], [0, 2], [3, 2], [2, 3], [0, 2], [], [1, 2], [1, 3], [0, 1], [3, 0], []]
const EDGE: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
]

/**
 * Level set {f = level} by marching squares on an n × n grid over `box`. Each vertex lies on
 * a grid edge where f changes sign and is refined by regula falsi, so |f − level| is tiny.
 * Ambiguous saddle cells are resolved with the value at the cell centre. Segments with an
 * endpoint outside `inside` are dropped.
 */
export function contour(f: F2, box: Box, n: number, level: number, inside?: (x: number, y: number) => boolean, iterations = 40): Seg2[] {
  const [xa, xb] = box.x,
    [ya, yb] = box.y
  const hx = (xb - xa) / n,
    hy = (yb - ya) / n
  const N = n + 1
  const v = new Float64Array(N * N)
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v[j * N + i] = f(xa + i * hx, ya + j * hy) - level
  const out: Seg2[] = []
  const cx = [0, 1, 1, 0],
    cy = [0, 0, 1, 1]
  const val = [0, 0, 0, 0]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      val[0] = v[j * N + i]
      val[1] = v[j * N + i + 1]
      val[2] = v[(j + 1) * N + i + 1]
      val[3] = v[(j + 1) * N + i]
      if (!val.every(Number.isFinite)) continue
      let c = 0
      for (let k = 0; k < 4; k++) if (val[k] > 0) c |= 1 << k
      if (c === 0 || c === 15) continue
      let pairs = TABLE[c]
      if (c === 5 || c === 10) {
        const centre = f(xa + (i + 0.5) * hx, ya + (j + 0.5) * hy) - level
        const joined = centre > 0 // positive corners joined through the centre
        if (c === 5) pairs = joined ? [0, 1, 2, 3] : [3, 0, 1, 2]
        else pairs = joined ? [3, 0, 1, 2] : [0, 1, 2, 3]
      }
      const point = (e: number): P2 => {
        const [p, q] = EDGE[e]
        const x1 = xa + (i + cx[p]) * hx,
          y1 = ya + (j + cy[p]) * hy,
          x2 = xa + (i + cx[q]) * hx,
          y2 = ya + (j + cy[q]) * hy
        const s = edgeRoot((t) => f(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t) - level, val[p], val[q], iterations)
        return [x1 + (x2 - x1) * s, y1 + (y2 - y1) * s]
      }
      for (let k = 0; k < pairs.length; k += 2) {
        const a = point(pairs[k]),
          b = point(pairs[k + 1])
        if (inside && !(inside(a[0], a[1]) && inside(b[0], b[1]))) continue
        // A grid vertex lying exactly on the level can give a zero-length segment; drop it.
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-12 * (hx + hy)) continue
        out.push([a[0], a[1], b[0], b[1]])
      }
    }
  return out
}

/** Classical fourth-order Runge–Kutta on a fixed step; stops when `keep` fails or the field is undefined. */
export function rk4(field: (x: number, y: number) => P2, start: P2, h: number, steps: number, keep: (x: number, y: number) => boolean = () => true, project?: (p: P2) => P2) {
  const pts: P2[] = [[start[0], start[1]]]
  let x = start[0],
    y = start[1]
  for (let i = 0; i < steps; i++) {
    const k1 = field(x, y)
    const k2 = field(x + (h / 2) * k1[0], y + (h / 2) * k1[1])
    const k3 = field(x + (h / 2) * k2[0], y + (h / 2) * k2[1])
    const k4 = field(x + h * k3[0], y + h * k3[1])
    let p: P2 = [x + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]), y + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])]
    if (project) p = project(p)
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !keep(p[0], p[1])) break
    x = p[0]
    y = p[1]
    pts.push([x, y])
  }
  return pts
}

/** Linear interpolation along a polyline at fraction k of its sample index. */
export function along(pts: P2[], k: number): P2 {
  if (pts.length === 1) return pts[0]
  const u = Math.max(0, Math.min(1, k)) * (pts.length - 1)
  const i = Math.min(pts.length - 2, Math.floor(u))
  const w = u - i
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * w, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * w]
}

/** Central finite difference (used for 'numerical' cross-checks, never to draw geometry). */
export const central = (g: (x: number) => number, x: number, h = 1e-5) => (g(x + h) - g(x - h)) / (2 * h)

/**
 * Join marching-squares segments that share endpoints into polylines. Shared grid-edge
 * vertices are matched on a rounded key (adjacent cells refine the same edge root).
 */
export function chain(segs: Seg2[], eps = 1e-7): P2[][] {
  const key = (x: number, y: number) => `${Math.round(x / eps)},${Math.round(y / eps)}`
  const ends = new Map<string, number[]>()
  segs.forEach((s, i) => {
    for (const k of [key(s[0], s[1]), key(s[2], s[3])]) {
      const l = ends.get(k)
      if (l) l.push(i)
      else ends.set(k, [i])
    }
  })
  const used = new Uint8Array(segs.length)
  const out: P2[][] = []
  const extend = (line: P2[], from: P2) => {
    let cur = from
    for (;;) {
      const cand = ends.get(key(cur[0], cur[1]))?.find((j) => !used[j])
      if (cand === undefined) return
      used[cand] = 1
      const s = segs[cand]
      const forward = key(s[0], s[1]) === key(cur[0], cur[1])
      cur = forward ? [s[2], s[3]] : [s[0], s[1]]
      line.push(cur)
    }
  }
  segs.forEach((s, i) => {
    if (used[i]) return
    used[i] = 1
    const line: P2[] = [
      [s[0], s[1]],
      [s[2], s[3]],
    ]
    extend(line, line[1])
    const back: P2[] = [line[0]]
    extend(back, line[0])
    out.push([...back.slice(1).reverse(), ...line])
  })
  return out
}

/** Keep polyline vertices at least `min` apart (endpoints always kept); kept vertices are original ones. */
export function decimate(line: P2[], min: number): P2[] {
  if (line.length <= 2) return line
  const out: P2[] = [line[0]]
  for (let i = 1; i < line.length - 1; i++) {
    const p = out[out.length - 1]
    if (Math.hypot(line[i][0] - p[0], line[i][1] - p[1]) >= min) out.push(line[i])
  }
  out.push(line[line.length - 1])
  return out
}

/** Contour segments → chained, decimated segments (fewer instances, same exact vertices). */
export function simplify(segs: Seg2[], min: number): Seg2[] {
  const out: Seg2[] = []
  for (const line of chain(segs)) {
    const d = decimate(line, min)
    for (let i = 1; i < d.length; i++) out.push([d[i - 1][0], d[i - 1][1], d[i][0], d[i][1]])
  }
  return out
}

// ---------------------------------------------------------------- scene helpers

const UP = new THREE.Vector3(0, 1, 0)
const tmpQ = new THREE.Quaternion()
const tmpM = new THREE.Matrix4()
const tmpD = new THREE.Vector3()
const tmpP = new THREE.Vector3()
const tmpS = new THREE.Vector3()

/**
 * Many thin cylinders in one draw call: contour lines, flow trails, gradient fields.
 * `set` writes one instance per segment and fixes `count`; per-instance colours are optional.
 */
export class Segments {
  readonly mesh: THREE.InstancedMesh
  constructor(
    kit: Kit,
    material: THREE.Material,
    readonly capacity: number,
    private radius: number,
    sides = 6,
  ) {
    // Thin open cylinders: few sides keep thousands of line instances cheap.
    this.mesh = kit.instanced(new THREE.CylinderGeometry(1, 1, 1, sides, 1, true), material, Math.max(1, capacity))
    this.mesh.castShadow = false
  }
  set(segments: readonly (readonly [THREE.Vector3, THREE.Vector3])[], colors?: readonly THREE.Color[] | THREE.Color, radius = this.radius) {
    const n = Math.min(this.capacity, segments.length)
    for (let i = 0; i < n; i++) {
      const [a, b] = segments[i]
      tmpD.subVectors(b, a)
      const len = tmpD.length()
      tmpP.addVectors(a, b).multiplyScalar(0.5)
      if (len < 1e-9) tmpS.set(0, 0, 0)
      else {
        tmpQ.setFromUnitVectors(UP, tmpD.divideScalar(len))
        tmpS.set(radius, len, radius)
      }
      tmpM.compose(tmpP, len < 1e-9 ? tmpQ.identity() : tmpQ, tmpS)
      this.mesh.setMatrixAt(i, tmpM)
      if (colors) this.mesh.setColorAt(i, colors instanceof THREE.Color ? colors : colors[i])
    }
    this.mesh.count = n
    this.mesh.visible = n > 0
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    return this
  }
  show(b: boolean) {
    this.mesh.visible = b && this.mesh.count > 0
    return this
  }
}

/** A translucent glass material owned by one object (safe to fade). */
export function glass(kit: Kit, color: THREE.ColorRepresentation, opacity = 0.25) {
  return kit.mat.fresh(color, {
    transparent: true,
    opacity,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
}

/** Dark, low-specular floor plate material (stays dark at grazing angles so contour lines read). */
export function plate(kit: Kit, color: THREE.ColorRepresentation = '#121821') {
  return kit.mat.fresh(color, { roughness: 0.92, clearcoat: 0, specularIntensity: 0.15, envMapIntensity: 0.3 })
}

/** A quad (or any small fixed-topology mesh) whose vertices are rewritten on update. */
export function dynamicMesh(kit: Kit, material: THREE.Material, vertices: number, index: number[]) {
  const geometry = kit.track(new THREE.BufferGeometry())
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3))
  geometry.setIndex(index)
  const mesh = kit.mesh(geometry, material)
  mesh.castShadow = false
  mesh.receiveShadow = false
  return {
    mesh,
    set(points: THREE.Vector3[]) {
      const a = geometry.attributes.position.array as Float32Array
      points.forEach((p, i) => a.set([p.x, p.y, p.z], i * 3))
      geometry.attributes.position.needsUpdate = true
      geometry.computeVertexNormals()
      geometry.computeBoundingSphere()
    },
    /** Vertex i in scene coordinates (for tests and inspection). */
    vertex(i: number) {
      const a = geometry.attributes.position.array as Float32Array
      return new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])
    },
  }
}
export const QUAD = [0, 1, 2, 0, 2, 3]

/** Points of a circular arc in a plane spanned by unit vectors e1, e2 around c. */
export function arc(c: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, r: number, a0: number, a1: number, n = 32) {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    pts.push(c.clone().addScaledVector(e1, r * Math.cos(a)).addScaledVector(e2, r * Math.sin(a)))
  }
  return pts
}

/** Small memo for expensive pure recomputation inside update(): same key → same result. */
export function memo<K, T>(make: (key: K) => T, same: (a: K, b: K) => boolean = (a, b) => a === b) {
  let has = false
  let key: K
  let value: T
  return (k: K) => {
    if (!has || !same(k, key)) {
      value = make(k)
      key = k
      has = true
    }
    return value
  }
}

export const deg = (r: number) => (r * 180) / Math.PI
/** Angle normalised to [0, 360). */
export const deg360 = (r: number) => ((deg(r) % 360) + 360) % 360

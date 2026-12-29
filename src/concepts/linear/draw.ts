// Scene helpers shared by the Linear Algebra concepts. Everything is created through
// the Kit (so it is released on dispose) and every update rewrites its buffers fully,
// keeping the rendered state a pure function of the current frame.
import * as THREE from 'three'
import type { Kit } from '../../visualization/kit'
import { cof3, cross3, dot3, norm3, sub3, unit3, type Mat3, type Vec2, type Vec3 } from './la'

const Y = new THREE.Vector3(0, 1, 0)
const tmpQ = new THREE.Quaternion()
const tmpM = new THREE.Matrix4()
const tmpS = new THREE.Vector3()
const tmpP = new THREE.Vector3()
const tmpD = new THREE.Vector3()

/** Mathematical (z-up) point to a scene vector. */
export const S = (p: Vec3 | number[], out = new THREE.Vector3()) => out.set(p[0], p[2] ?? 0, -p[1])

/**
 * A mesh authored in mathematical coordinates whose vertices are re-mapped by a 3×3
 * linear map (plus offset) every frame. Shear and singular maps cannot be expressed by
 * an object's position/rotation/scale, so the vertices themselves move. Normals use the
 * cofactor matrix (det·A⁻ᵀ), which stays defined when the map becomes singular.
 */
export class Deform {
  readonly mesh: THREE.Mesh
  readonly geometry: THREE.BufferGeometry
  readonly base: Float32Array
  private baseN: Float32Array
  constructor(kit: Kit, geometry: THREE.BufferGeometry, material: THREE.Material, parent?: THREE.Object3D) {
    this.geometry = geometry
    this.mesh = kit.mesh(geometry, material, parent)
    this.mesh.frustumCulled = false
    this.base = (geometry.getAttribute('position').array as Float32Array).slice()
    this.baseN = (geometry.getAttribute('normal').array as Float32Array).slice()
  }
  /** Apply x ↦ L·x + offset (mathematical coordinates). */
  apply(L: Mat3, offset: Vec3 = [0, 0, 0]) {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute
    const nor = this.geometry.getAttribute('normal') as THREE.BufferAttribute
    const p = pos.array as Float32Array,
      n = nor.array as Float32Array
    const C = cof3(L)
    const b = this.base,
      bn = this.baseN
    for (let i = 0; i < b.length; i += 3) {
      const x = b[i],
        y = b[i + 1],
        z = b[i + 2]
      const X = L[0] * x + L[1] * y + L[2] * z + offset[0]
      const Yv = L[3] * x + L[4] * y + L[5] * z + offset[1]
      const Z = L[6] * x + L[7] * y + L[8] * z + offset[2]
      p[i] = X
      p[i + 1] = Z
      p[i + 2] = -Yv
      const nx = bn[i],
        ny = bn[i + 1],
        nz = bn[i + 2]
      let mx = C[0] * nx + C[1] * ny + C[2] * nz
      let my = C[3] * nx + C[4] * ny + C[5] * nz
      let mz = C[6] * nx + C[7] * ny + C[8] * nz
      const l = Math.hypot(mx, my, mz)
      if (l < 1e-9) {
        mx = 0
        my = 0
        mz = 1
      } else {
        mx /= l
        my /= l
        mz /= l
      }
      n[i] = mx
      n[i + 1] = mz
      n[i + 2] = -my
    }
    pos.needsUpdate = true
    nor.needsUpdate = true
  }
  /** Current vertex positions mapped back to mathematical coordinates. */
  mathPositions() {
    const p = this.geometry.getAttribute('position').array as Float32Array
    const out = new Float32Array(p.length)
    for (let i = 0; i < p.length; i += 3) {
      out[i] = p[i]
      out[i + 1] = -p[i + 2]
      out[i + 2] = p[i + 1]
    }
    return out
  }
}

type Rgb = THREE.ColorRepresentation
/**
 * Extruded polygon (with optional holes) in mathematical coordinates, z from z0 to z1,
 * non-indexed with per-face colours: top cap, bottom cap and walls can differ so a
 * map that turns the slab over is visible as a colour change.
 */
export function extrude(contour: Vec2[], holes: Vec2[][], z0: number, z1: number, colors: { top: Rgb; bottom: Rgb; side: Rgb }, smooth = false) {
  const area = (r: Vec2[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)
  const outer = area(contour) < 0 ? contour.slice().reverse() : contour
  const inner = holes.map((h) => (area(h) > 0 ? h.slice().reverse() : h))
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = []
  const c = { top: new THREE.Color(colors.top), bottom: new THREE.Color(colors.bottom), side: new THREE.Color(colors.side) }
  const put = (p: Vec3, n: Vec3, k: THREE.Color) => {
    pos.push(...p)
    nor.push(...n)
    col.push(k.r, k.g, k.b)
  }
  const all = [outer, ...inner].flat()
  const tris = THREE.ShapeUtils.triangulateShape(
    outer.map(([x, y]) => new THREE.Vector2(x, y)),
    inner.map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))),
  )
  for (const [i, j, k] of tris) {
    const [a, b, d] = [all[i], all[j], all[k]]
    const ccw = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]) > 0
    const [p, q, r] = ccw ? [a, b, d] : [a, d, b]
    put([p[0], p[1], z1], [0, 0, 1], c.top)
    put([q[0], q[1], z1], [0, 0, 1], c.top)
    put([r[0], r[1], z1], [0, 0, 1], c.top)
    put([p[0], p[1], z0], [0, 0, -1], c.bottom)
    put([r[0], r[1], z0], [0, 0, -1], c.bottom)
    put([q[0], q[1], z0], [0, 0, -1], c.bottom)
  }
  for (const ring of [outer, ...inner]) {
    const n = ring.length
    const edgeN = ring.map((p, i) => {
      const q = ring[(i + 1) % n]
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l, 0] as Vec3
    })
    const vN = (i: number) => {
      const a = edgeN[(i - 1 + n) % n],
        b = edgeN[i % n]
      const s: Vec3 = [a[0] + b[0], a[1] + b[1], 0]
      return unit3(s) ?? b
    }
    for (let i = 0; i < n; i++) {
      const p = ring[i],
        q = ring[(i + 1) % n]
      const np = smooth ? vN(i) : edgeN[i],
        nq = smooth ? vN(i + 1) : edgeN[i]
      put([p[0], p[1], z0], np, c.side)
      put([q[0], q[1], z0], nq, c.side)
      put([q[0], q[1], z1], nq, c.side)
      put([p[0], p[1], z0], np, c.side)
      put([q[0], q[1], z1], nq, c.side)
      put([p[0], p[1], z1], np, c.side)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

/** Axis-aligned box (math coordinates) as non-indexed triangles with outward normals and one colour. */
export function boxTris(min: Vec3, max: Vec3, color: Rgb) {
  return extrude(
    [
      [min[0], min[1]],
      [max[0], min[1]],
      [max[0], max[1]],
      [min[0], max[1]],
    ],
    [],
    min[2],
    max[2],
    { top: color, bottom: color, side: color },
  )
}
/** Concatenate non-indexed geometries with matching attributes. */
export function merge(parts: THREE.BufferGeometry[]) {
  const g = new THREE.BufferGeometry()
  for (const name of ['position', 'normal', 'color']) {
    if (!parts.every((p) => p.getAttribute(name))) continue
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array)
    const out = new Float32Array(arrays.reduce((s, a) => s + a.length, 0))
    let o = 0
    for (const a of arrays) {
      out.set(a, o)
      o += a.length
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, 3))
  }
  for (const p of parts) p.dispose()
  return g
}

/** Many cylinders in one draw call (grid lines, lattice edges). */
export class Rods {
  readonly mesh: THREE.InstancedMesh
  private n = 0
  constructor(kit: Kit, material: THREE.Material, private capacity: number, private radius = 0.015, parent?: THREE.Object3D) {
    this.mesh = kit.instanced('cylinder', material, capacity, parent)
    this.mesh.receiveShadow = false
  }
  begin() {
    this.n = 0
    return this
  }
  /** Segment between two scene points. */
  push(a: THREE.Vector3, b: THREE.Vector3, radius = this.radius, color?: THREE.Color) {
    if (this.n >= this.capacity) return this
    tmpD.subVectors(b, a)
    const len = tmpD.length()
    if (len < 1e-6) return this
    tmpQ.setFromUnitVectors(Y, tmpD.divideScalar(len))
    tmpP.addVectors(a, b).multiplyScalar(0.5)
    tmpS.set(radius, len, radius)
    this.mesh.setMatrixAt(this.n, tmpM.compose(tmpP, tmpQ, tmpS))
    if (color) this.mesh.setColorAt(this.n, color)
    this.n++
    return this
  }
  end() {
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    return this.n
  }
}

/** Many arrows (shaft + cone head) in two draw calls, with per-arrow colours. */
export class Arrows {
  readonly shafts: THREE.InstancedMesh
  readonly heads: THREE.InstancedMesh
  private n = 0
  constructor(kit: Kit, material: THREE.Material, private capacity: number, private radius = 0.03, private head = 0.22, parent?: THREE.Object3D) {
    this.shafts = kit.instanced('cylinder', material, capacity, parent)
    this.heads = kit.instanced('cone', material, capacity, parent)
    const white = new THREE.Color('#ffffff')
    for (let i = 0; i < capacity; i++) {
      this.shafts.setColorAt(i, white)
      this.heads.setColorAt(i, white)
    }
  }
  begin() {
    this.n = 0
    return this
  }
  push(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, radius = this.radius, headLength = this.head) {
    if (this.n >= this.capacity) return this
    tmpD.subVectors(to, from)
    const len = tmpD.length()
    if (len < 1e-5) return this
    const head = Math.min(headLength, len * 0.45)
    const r = Math.min(radius, len * 0.12)
    tmpQ.setFromUnitVectors(Y, tmpD.divideScalar(len))
    tmpP.copy(from).addScaledVector(tmpD, (len - head) / 2)
    this.shafts.setMatrixAt(this.n, tmpM.compose(tmpP, tmpQ, tmpS.set(r, len - head, r)))
    tmpP.copy(from).addScaledVector(tmpD, len - head / 2)
    this.heads.setMatrixAt(this.n, tmpM.compose(tmpP, tmpQ, tmpS.set(r * 2.6, head, r * 2.6)))
    this.shafts.setColorAt(this.n, color)
    this.heads.setColorAt(this.n, color)
    this.n++
    return this
  }
  end() {
    for (const m of [this.shafts, this.heads]) {
      m.count = this.n
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    return this.n
  }
  set visible(v: boolean) {
    this.shafts.visible = this.heads.visible = v
  }
}

/** Dynamic convex polygon (triangle fan) with a fixed vertex capacity. */
export class Poly {
  readonly mesh: THREE.Mesh
  private geometry: THREE.BufferGeometry
  constructor(kit: Kit, material: THREE.Material, private capacity = 8, parent?: THREE.Object3D) {
    const g = (this.geometry = new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3))
    const idx: number[] = []
    for (let i = 1; i < capacity - 1; i++) idx.push(0, i, i + 1)
    g.setIndex(idx)
    this.mesh = kit.mesh(g, material, parent)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = false
  }
  /** Scene-space points in order around the polygon. */
  set(points: THREE.Vector3[]) {
    const k = Math.min(points.length, this.capacity)
    this.mesh.visible = k >= 3
    const p = this.geometry.getAttribute('position') as THREE.BufferAttribute
    const n = this.geometry.getAttribute('normal') as THREE.BufferAttribute
    const nrm = new THREE.Vector3()
    if (k >= 3) {
      for (let i = 1; i < k - 1; i++) nrm.add(tmpD.subVectors(points[i], points[0]).cross(tmpS.subVectors(points[i + 1], points[0])))
      nrm.normalize()
    }
    for (let i = 0; i < this.capacity; i++) {
      const q = points[Math.min(i, Math.max(0, k - 1))] ?? tmpP.set(0, 0, 0)
      p.setXYZ(i, q.x, q.y, q.z)
      n.setXYZ(i, nrm.x, nrm.y, nrm.z)
    }
    this.geometry.setDrawRange(0, Math.max(0, k - 2) * 3)
    p.needsUpdate = n.needsUpdate = true
  }
}

/** Liang–Barsky clip of the 2D segment p→q to the square [−w, w]². */
export function clipSquare(p: Vec2, q: Vec2, w: number): [Vec2, Vec2] | null {
  let t0 = 0,
    t1 = 1
  const dx = q[0] - p[0],
    dy = q[1] - p[1]
  const tests: [number, number][] = [
    [-dx, p[0] + w],
    [dx, w - p[0]],
    [-dy, p[1] + w],
    [dy, w - p[1]],
  ]
  for (const [pp, qq] of tests) {
    if (Math.abs(pp) < 1e-14) {
      if (qq < 0) return null
    } else {
      const r = qq / pp
      if (pp < 0) t0 = Math.max(t0, r)
      else t1 = Math.min(t1, r)
      if (t0 > t1) return null
    }
  }
  return [
    [p[0] + t0 * dx, p[1] + t0 * dy],
    [p[0] + t1 * dx, p[1] + t1 * dy],
  ]
}

/** Clip the infinite line p + s·d to the cube [−L, L]³. */
export function clipLineBox(p: Vec3, d: Vec3, L: number): [Vec3, Vec3] | null {
  let t0 = -Infinity,
    t1 = Infinity
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (p[i] < -L || p[i] > L) return null
      continue
    }
    let a = (-L - p[i]) / d[i],
      b = (L - p[i]) / d[i]
    if (a > b) [a, b] = [b, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, b)
  }
  if (!(t0 < t1)) return null
  return [
    [p[0] + t0 * d[0], p[1] + t0 * d[1], p[2] + t0 * d[2]],
    [p[0] + t1 * d[0], p[1] + t1 * d[1], p[2] + t1 * d[2]],
  ]
}

/** Polygon where the plane n·x = d cuts the cube [−L, L]³, ordered around its centre. */
export function clipPlaneBox(n: Vec3, d: number, L: number): Vec3[] {
  const nn = norm3(n)
  if (nn < 1e-9) return []
  const pts: Vec3[] = []
  const corners: Vec3[] = []
  for (let i = 0; i < 8; i++) corners.push([i & 1 ? L : -L, i & 2 ? L : -L, i & 4 ? L : -L])
  const f = (p: Vec3) => dot3(n, p) - d
  for (let i = 0; i < 8; i++)
    for (const bit of [1, 2, 4]) {
      const j = i | bit
      if (j === i) continue
      const a = corners[i],
        b = corners[j]
      const fa = f(a),
        fb = f(b)
      if ((fa < 0 && fb < 0) || (fa > 0 && fb > 0) || fa === fb) continue
      const s = fa / (fa - fb)
      pts.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s])
    }
  if (pts.length < 3) return []
  const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length] as Vec3, [0, 0, 0] as Vec3)
  const u = unit3(sub3(pts[0], c)) ?? [1, 0, 0]
  const v = cross3(unit3(n)!, u)
  const ang = (p: Vec3) => Math.atan2(dot3(sub3(p, c), v), dot3(sub3(p, c), u))
  const sorted = pts.sort((a, b) => ang(a) - ang(b))
  return sorted.filter((p, i) => i === 0 || norm3(sub3(p, sorted[i - 1])) > 1e-7)
}

/** Points on a circular arc centred at c in the plane spanned by unit vectors u, v. */
export function arcPoints(c: Vec3, u: Vec3, v: Vec3, r: number, a0: number, a1: number, n = 32): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    out.push([c[0] + r * (Math.cos(a) * u[0] + Math.sin(a) * v[0]), c[1] + r * (Math.cos(a) * u[1] + Math.sin(a) * v[1]), c[2] + r * (Math.cos(a) * u[2] + Math.sin(a) * v[2])])
  }
  return out
}

/** A dark plate (table top) with a thin metal rim whose top surface is the math plane z = 0. */
export function plate(kit: Kit, w: number, opts: { color?: string; thickness?: number } = {}) {
  const t = opts.thickness ?? 0.14
  const g = kit.add(new THREE.Group())
  const top = kit.box(2 * w + 0.5, t, 2 * w + 0.5, kit.mat.matte(opts.color ?? '#141a23', 0.92), g)
  top.position.y = -t / 2
  top.castShadow = false
  const rim = kit.mat.metal('#59606c', 0.42)
  for (const [x, z, sx, sz] of [
    [0, w + 0.25, 2 * w + 0.6, 0.05],
    [0, -w - 0.25, 2 * w + 0.6, 0.05],
    [w + 0.25, 0, 0.05, 2 * w + 0.6],
    [-w - 0.25, 0, 0.05, 2 * w + 0.6],
  ] as const) {
    const b = kit.box(sx, t + 0.04, sz, rim, g)
    b.position.set(x, -t / 2 + 0.02, z)
  }
  return g
}

/** Colour language shared by the Linear Algebra concepts. */
export const LA = {
  i: '#ff6b6b',
  j: '#7fe39a',
  k: '#63b4ff',
  grid: '#4f9dff',
  ghost: '#4a566b',
  axis: '#e9eef6',
  back: '#d66bff',
  side: '#2c3440',
  yellow: '#ffd166',
  amber: '#ffb369',
  teal: '#4ce7c2',
  violet: '#ab91ff',
  blue: '#63b4ff',
  rose: '#ff779e',
  red: '#ff6b6b',
  steel: '#9aa4b4',
}

/** Smooth sign in [−1, 1]: x / √(x² + ε²). */
export const softSign = (x: number, eps = 0.06) => x / Math.sqrt(x * x + eps * eps)
export const colorMix = (a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, k: number, out = new THREE.Color()) => out.set(a).lerp(new THREE.Color(b), Math.max(0, Math.min(1, k)))

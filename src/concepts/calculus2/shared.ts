// Helpers shared by the calculus2 concepts. Nothing here keeps state between
// scene updates: dynamic buffers are rewritten completely on every call.
import * as THREE from 'three'
import type { Kit } from '../../visualization/kit'
import { palette } from '../../visualization/materials'

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)

/** Colour language used across the calculus2 concepts. */
export const tone = {
  pos: '#5aa9ff',
  neg: palette.rose,
  curve: palette.teal,
  under: palette.amber,
  over: palette.violet,
  exact: palette.teal,
  value: palette.amber,
  board: '#121821',
}

/** Composite Simpson rule (reference quadrature for checks). */
export function simpson(f: (x: number) => number, a: number, b: number, n = 2000) {
  const m = n % 2 ? n + 1 : n
  const h = (b - a) / m
  let s = f(a) + f(b)
  for (let i = 1; i < m; i++) s += f(a + i * h) * (i % 2 ? 4 : 2)
  return (s * h) / 3
}

/** Evenly spaced "nice" tick values (1, 2, 5 × 10^k) inside [lo, hi]. */
export function niceTicks(lo: number, hi: number, count = 6) {
  const raw = (hi - lo) / Math.max(1, count)
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? 10 * p
  const out: number[] = []
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10))
  return out
}

/**
 * Dynamic triangle soup with flat normals and per-vertex colours. Call begin(),
 * add triangles, then end(): the unused tail is zeroed so the buffer contents
 * depend only on the current call (scrubbing reproduces the same geometry).
 */
export class Tris {
  readonly geometry = new THREE.BufferGeometry()
  private p: Float32Array
  private n: Float32Array
  private c: Float32Array
  private i = 0
  constructor(readonly capacity: number) {
    this.p = new Float32Array(capacity * 9)
    this.n = new Float32Array(capacity * 9)
    this.c = new Float32Array(capacity * 9)
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage))
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.n, 3).setUsage(THREE.DynamicDrawUsage))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.c, 3).setUsage(THREE.DynamicDrawUsage))
    this.geometry.setDrawRange(0, 0)
  }
  get triangles() {
    return this.i
  }
  begin() {
    this.i = 0
    return this
  }
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, col: THREE.Color) {
    if (this.i >= this.capacity) return
    const k = this.i * 9
    const p = this.p,
      n = this.n,
      c = this.c
    p[k] = ax
    p[k + 1] = ay
    p[k + 2] = az
    p[k + 3] = bx
    p[k + 4] = by
    p[k + 5] = bz
    p[k + 6] = cx
    p[k + 7] = cy
    p[k + 8] = cz
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az,
      vx = cx - ax,
      vy = cy - ay,
      vz = cz - az
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l
    ny /= l
    nz /= l
    for (let j = 0; j < 9; j += 3) {
      n[k + j] = nx
      n[k + j + 1] = ny
      n[k + j + 2] = nz
      c[k + j] = col.r
      c[k + j + 1] = col.g
      c[k + j + 2] = col.b
    }
    this.i++
  }
  /** Triangle with explicit per-vertex normals (smooth shading). */
  triN(a: Pt, b: Pt, c: Pt, na: Pt, nb: Pt, nc: Pt, col: THREE.Color) {
    if (this.i >= this.capacity) return
    const k = this.i * 9
    const vs = [a, b, c],
      ns = [na, nb, nc]
    for (let j = 0; j < 3; j++) {
      this.p.set(vs[j], k + j * 3)
      this.n.set(ns[j], k + j * 3)
      this.c[k + j * 3] = col.r
      this.c[k + j * 3 + 1] = col.g
      this.c[k + j * 3 + 2] = col.b
    }
    this.i++
  }
  quadN(a: Pt, b: Pt, c: Pt, d: Pt, na: Pt, nb: Pt, nc: Pt, nd: Pt, col: THREE.Color) {
    this.triN(a, b, c, na, nb, nc, col)
    this.triN(a, c, d, na, nc, nd, col)
  }
  /** Quad a-b-c-d (counter-clockwise seen from the side its normal faces). */
  quad(a: Pt, b: Pt, c: Pt, d: Pt, col: THREE.Color) {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col)
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], col)
  }
  /** Convex polygon in the xy-plane extruded between z0 < z1, outward normals. */
  prism(poly: [number, number][], z0: number, z1: number, col: THREE.Color) {
    let area = 0
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i],
        [x1, y1] = poly[(i + 1) % poly.length]
      area += x0 * y1 - x1 * y0
    }
    if (Math.abs(area) < 1e-10) return
    const P = area > 0 ? poly : poly.slice().reverse()
    for (let i = 1; i + 1 < P.length; i++) {
      this.tri(P[0][0], P[0][1], z1, P[i][0], P[i][1], z1, P[i + 1][0], P[i + 1][1], z1, col)
      this.tri(P[0][0], P[0][1], z0, P[i + 1][0], P[i + 1][1], z0, P[i][0], P[i][1], z0, col)
    }
    for (let i = 0; i < P.length; i++) {
      const [x0, y0] = P[i],
        [x1, y1] = P[(i + 1) % P.length]
      if (Math.hypot(x1 - x0, y1 - y0) < 1e-9) continue
      this.quad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1], col)
    }
  }
  end() {
    const k = this.i * 9
    this.p.fill(0, k)
    this.n.fill(0, k)
    this.c.fill(0, k)
    this.geometry.setDrawRange(0, this.i * 3)
    for (const a of ['position', 'normal', 'color']) (this.geometry.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true
    this.geometry.computeBoundingSphere()
  }
}
export type Pt = [number, number, number]

/** Matte backboard that catches shadows behind a 2D graph. */
export function backboard(kit: Kit, x0: number, x1: number, y0: number, y1: number, z: number, color = tone.board) {
  const m = kit.mesh(new THREE.PlaneGeometry(1, 1), kit.mat.matte(color, 0.94))
  m.scale.set(x1 - x0, y1 - y0, 1)
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z)
  m.castShadow = false
  m.receiveShadow = true
  m.name = 'backboard'
  return m
}

/** Thin 1-pixel line segments (grids, tick marks). pts = [x0,y0,z0, x1,y1,z1, ...]. */
export function segments(kit: Kit, pts: number[], color: THREE.ColorRepresentation = '#2c3644', opacity = 0.9) {
  const g = kit.track(new THREE.BufferGeometry())
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  const mat = kit.mat.own(new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }))
  const l = new THREE.LineSegments(g, mat)
  return kit.add(l)
}

/** Owned unlit material that may be faded per object. */
export function glowMat(kit: Kit, color: THREE.ColorRepresentation, opacity = 1, extra: THREE.MeshBasicMaterialParameters = {}) {
  return kit.mat.own(
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, ...extra }),
  )
}

/** Owned translucent glass (safe to fade). */
export function glassMat(kit: Kit, color: THREE.ColorRepresentation, opacity = 0.25) {
  return kit.mat.fresh(color, {
    transparent: true,
    opacity,
    roughness: 0.08,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
}

/** Points of a circle of radius r around an axis through c (axis: 'x' | 'y' | 'z'), angles [t0, t1]. */
export function arc(c: THREE.Vector3, r: number, axis: 'x' | 'y' | 'z', t0: number, t1: number, n = 64, out: THREE.Vector3[] = []) {
  out.length = 0
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n
    const a = r * Math.cos(t),
      b = r * Math.sin(t)
    out.push(axis === 'x' ? new THREE.Vector3(c.x, c.y + a, c.z + b) : axis === 'y' ? new THREE.Vector3(c.x + a, c.y, c.z + b) : new THREE.Vector3(c.x + a, c.y + b, c.z))
  }
  return out
}

const m4 = new THREE.Matrix4()
const q = new THREE.Quaternion()
const pv = new THREE.Vector3()
const sv = new THREE.Vector3()
/** Write an axis-aligned (optionally rotated) instance transform. */
export function setInstance(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rot?: THREE.Quaternion) {
  m4.compose(pv.set(x, y, z), rot ?? q.identity(), sv.set(sx, sy, sz))
  mesh.setMatrixAt(i, m4)
}

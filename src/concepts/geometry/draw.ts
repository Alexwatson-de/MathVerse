// Scene helpers shared by the geometry concepts. Every helper allocates its
// geometry once and rewrites it from (values, t) on each update, so object and
// geometry counts never change between frames and a scrubbed scene is
// identical to a fresh one (unused buffer tails are always zero-filled).
import * as THREE from 'three'
import type { Kit, Label, Arrow, Rod } from '../../visualization/kit'
import { add, cross, dot, len, mul, sub, unit, type P } from './math3'

/** Mathematical (z-up) point to scene (Y-up) vector. */
export const S = (p: P, out = new THREE.Vector3()) => out.set(p[0], p[2], -p[1])
const Yup = new THREE.Vector3(0, 1, 0)

/** Glassy, vertex-coloured material owned by one object (safe to fade). */
export function glassy(kit: Kit, opacity = 0.5, opts: THREE.MeshPhysicalMaterialParameters = {}) {
  return kit.mat.own(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      transparent: opacity < 1,
      opacity,
      roughness: 0.16,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      side: THREE.DoubleSide,
      depthWrite: opacity >= 1,
      ...opts,
    }),
  )
}
/** Solid (opaque) vertex-coloured material for tiles and slabs. */
export function solidColors(kit: Kit, opts: THREE.MeshPhysicalMaterialParameters = {}) {
  return kit.mat.own(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, side: THREE.DoubleSide, ...opts }))
}

/**
 * Fixed-capacity triangle soup written in mathematical coordinates.
 * begin() … tri()/quad()/fan() … end() each frame.
 */
export class Dyn {
  readonly mesh: THREE.Mesh
  readonly geometry: THREE.BufferGeometry
  private pos: Float32Array
  private nor: Float32Array
  private col: Float32Array | null
  private n = 0
  private c: [number, number, number] = [1, 1, 1]
  private overflow = false
  constructor(
    kit: Kit,
    material: THREE.Material,
    readonly capacity: number,
    colors = false,
    parent?: THREE.Object3D,
  ) {
    const g = (this.geometry = new THREE.BufferGeometry())
    this.pos = new Float32Array(capacity * 9)
    this.nor = new Float32Array(capacity * 9)
    this.col = colors ? new Float32Array(capacity * 9) : null
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage))
    if (this.col) g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage))
    this.mesh = kit.mesh(g, material, parent)
    this.mesh.frustumCulled = false
  }
  begin() {
    this.n = 0
    this.overflow = false
    return this
  }
  color(c: THREE.Color | string) {
    const k = typeof c === 'string' ? new THREE.Color(c) : c
    this.c = [k.r, k.g, k.b]
    return this
  }
  get triangles() {
    return this.n / 3
  }
  private vertex(p: P, nrm: P) {
    const i = this.n * 3
    this.pos[i] = p[0]
    this.pos[i + 1] = p[2]
    this.pos[i + 2] = -p[1]
    this.nor[i] = nrm[0]
    this.nor[i + 1] = nrm[2]
    this.nor[i + 2] = -nrm[1]
    if (this.col) {
      this.col[i] = this.c[0]
      this.col[i + 1] = this.c[1]
      this.col[i + 2] = this.c[2]
    }
    this.n++
  }
  /** Triangle with optional smooth normals (flat normal otherwise). */
  tri(a: P, b: P, c: P, na?: P, nb?: P, nc?: P) {
    if (this.n + 3 > this.capacity * 3) {
      this.overflow = true
      return this
    }
    if (!na) {
      const f = unit(cross(sub(b, a), sub(c, a)))
      na = nb = nc = f
    }
    this.vertex(a, na)
    this.vertex(b, nb ?? na)
    this.vertex(c, nc ?? na)
    return this
  }
  quad(a: P, b: P, c: P, d: P) {
    return this.tri(a, b, c).tri(a, c, d)
  }
  /** Convex polygon as a triangle fan with one flat normal. */
  fan(pts: P[], normal?: P) {
    if (pts.length < 3) return this
    const nrm = normal ?? unit(newellOf(pts))
    for (let i = 1; i < pts.length - 1; i++) this.tri(pts[0], pts[i], pts[i + 1], nrm, nrm, nrm)
    return this
  }
  /** Parametric grid (u, v ∈ [0,1]) with normals from central differences and optional per-vertex colour. */
  grid(fn: (u: number, v: number) => P, nu: number, nv: number, flip = false, paint?: (u: number, v: number) => THREE.Color) {
    const pts: P[] = []
    const nrm: P[] = []
    const cols: [number, number, number][] = []
    const e = 1e-4
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu,
          v = j / nv
        pts.push(fn(u, v))
        const du = sub(fn(Math.min(1, u + e), v), fn(Math.max(0, u - e), v))
        const dv = sub(fn(u, Math.min(1, v + e)), fn(u, Math.max(0, v - e)))
        let n = unit(cross(du, dv))
        if (len(n) < 0.5) n = [0, 0, 1]
        nrm.push(flip ? mul(n, -1) : n)
        if (paint) {
          const c = paint(u, v)
          cols.push([c.r, c.g, c.b])
        }
      }
    const keep = this.c
    const put = (k: number) => {
      if (paint) this.c = cols[k]
      this.vertex(pts[k], nrm[k])
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        if (this.n + 6 > this.capacity * 3) {
          this.overflow = true
          break
        }
        const a = j * (nu + 1) + i,
          b = a + 1,
          c = a + nu + 1,
          d = c + 1
        put(a), put(b), put(d), put(a), put(d), put(c)
      }
    this.c = keep
    return this
  }
  end() {
    this.pos.fill(0, this.n * 3)
    this.nor.fill(0, this.n * 3)
    this.col?.fill(0, this.n * 3)
    const g = this.geometry
    g.setDrawRange(0, this.n)
    g.attributes.position.needsUpdate = true
    g.attributes.normal.needsUpdate = true
    if (this.col) g.attributes.color.needsUpdate = true
    g.boundingSphere = null
    this.mesh.visible = this.n > 0
    if (this.overflow) console.warn('Dyn capacity exceeded', this.capacity)
    return this
  }
}
const newellOf = (pts: P[]): P => {
  let x = 0,
    y = 0,
    z = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length]
    x += (a[1] - b[1]) * (a[2] + b[2])
    y += (a[2] - b[2]) * (a[0] + b[0])
    z += (a[0] - b[0]) * (a[1] + b[1])
  }
  return [x, y, z]
}

const m4 = new THREE.Matrix4()
const q = new THREE.Quaternion()
const v1 = new THREE.Vector3()
const v2 = new THREE.Vector3()
const sc = new THREE.Vector3()
const hidden = new THREE.Matrix4().makeScale(0, 0, 0)

/** Many cylinders between point pairs (edges, ticks) in one draw call. */
export class Rods {
  readonly mesh: THREE.InstancedMesh
  private n = 0
  constructor(kit: Kit, material: THREE.Material, readonly capacity: number, readonly radius = 0.02, parent?: THREE.Object3D) {
    this.mesh = kit.instanced('cylinder', material, capacity, parent)
  }
  begin() {
    this.n = 0
    return this
  }
  add(a: P, b: P, r = this.radius) {
    if (this.n >= this.capacity) return this
    S(a, v1)
    S(b, v2)
    const d = v2.sub(v1)
    const l = d.length()
    if (l < 1e-7) return this
    q.setFromUnitVectors(Yup, d.divideScalar(l))
    v1.addScaledVector(d, l / 2)
    m4.compose(v1, q, sc.set(r, l, r))
    this.mesh.setMatrixAt(this.n++, m4)
    return this
  }
  /** Closed polygon outline. */
  loop(pts: P[], r = this.radius) {
    for (let i = 0; i < pts.length; i++) this.add(pts[i], pts[(i + 1) % pts.length], r)
    return this
  }
  path(pts: P[], r = this.radius) {
    for (let i = 0; i + 1 < pts.length; i++) this.add(pts[i], pts[i + 1], r)
    return this
  }
  end() {
    for (let i = this.n; i < this.capacity; i++) this.mesh.setMatrixAt(i, hidden)
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.visible = this.n > 0
    return this
  }
}

/** Many spheres (vertex markers) in one draw call. */
export class Dots {
  readonly mesh: THREE.InstancedMesh
  private n = 0
  constructor(kit: Kit, material: THREE.Material, readonly capacity: number, readonly radius = 0.05, parent?: THREE.Object3D) {
    this.mesh = kit.instanced('sphere', material, capacity, parent)
  }
  begin() {
    this.n = 0
    return this
  }
  add(p: P, r = this.radius) {
    if (this.n >= this.capacity) return this
    m4.compose(S(p, v1), q.identity(), sc.set(r, r, r))
    this.mesh.setMatrixAt(this.n++, m4)
    return this
  }
  end() {
    for (let i = this.n; i < this.capacity; i++) this.mesh.setMatrixAt(i, hidden)
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.visible = this.n > 0
    return this
  }
}

/** Instanced boxes / cylinders / custom geometry with per-instance position and scale. */
export class Blocks {
  readonly mesh: THREE.InstancedMesh
  private n = 0
  constructor(kit: Kit, shape: 'box' | 'cylinder' | THREE.BufferGeometry, material: THREE.Material, readonly capacity: number, parent?: THREE.Object3D) {
    this.mesh = kit.instanced(shape, material, capacity, parent)
    this.mesh.receiveShadow = true
  }
  begin() {
    this.n = 0
    return this
  }
  /** Centre (math), size along math x, y, z and rotation about math z. */
  add(c: P, sx: number, sy: number, sz: number, rotZ = 0, color?: THREE.Color) {
    if (this.n >= this.capacity) return this
    q.setFromAxisAngle(Yup, rotZ)
    m4.compose(S(c, v1), q, sc.set(sx, sz, sy))
    if (color) this.mesh.setColorAt(this.n, color)
    this.mesh.setMatrixAt(this.n++, m4)
    return this
  }
  end() {
    for (let i = this.n; i < this.capacity; i++) this.mesh.setMatrixAt(i, hidden)
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    this.mesh.visible = this.n > 0
    return this
  }
}

/** Measurement callout: double arrow, extension lines and a value label. */
export class Dim {
  private a: Arrow
  private b: Arrow
  private e1: Rod
  private e2: Rod
  readonly label: Label
  constructor(kit: Kit, color: string, parent?: THREE.Object3D) {
    const m = kit.mat.plastic(color, 0.3)
    this.a = kit.arrow(m, { radius: 0.013, head: 0.13 }, parent)
    this.b = kit.arrow(m, { radius: 0.013, head: 0.13 }, parent)
    const em = kit.mat.glow(color, 0.55)
    this.e1 = kit.rod(em, 0.006, parent)
    this.e2 = kit.rod(em, 0.006, parent)
    this.label = kit.label('', { kind: 'value', parent })
  }
  /** p, q: measured points; off: offset of the dimension line; k: reveal 0..1. */
  set(p: P, q2: P, off: P, text: string, k: number, labelOffset: P = [0, 0, 0.16]) {
    const show = k > 0.001
    this.a.group.visible = this.b.group.visible = show
    this.e1.mesh.visible = this.e2.mesh.visible = show && len(off) > 1e-6
    this.label.show(show && k > 0.55)
    if (!show) return this
    const P1 = add(p, off),
      P2 = add(q2, off)
    const mid = mul(add(P1, P2), 0.5)
    this.a.set(S(mid), S(add(mid, mul(sub(P1, mid), k))))
    this.b.set(S(mid), S(add(mid, mul(sub(P2, mid), k))))
    if (len(off) > 1e-6) {
      const o = mul(unit(off), 0.08)
      this.e1.set(S(p), S(add(P1, o)))
      this.e2.set(S(q2), S(add(P2, o)))
    }
    this.label.set(text).at(S(add(mid, labelOffset)))
    return this
  }
  hide() {
    this.a.group.visible = this.b.group.visible = this.e1.mesh.visible = this.e2.mesh.visible = false
    this.label.show(false)
    return this
  }
}

/** A flat glass board (in its own local x-y plane) used for 2D insets. */
export function board(kit: Kit, width: number, height: number, color = '#63b4ff', opacity = 0.1) {
  const group = kit.add(new THREE.Group())
  const plate = kit.mesh(
    new THREE.PlaneGeometry(width, height),
    kit.mat.fresh(color, { transparent: true, opacity, roughness: 0.05, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
    group,
  )
  plate.castShadow = false
  plate.receiveShadow = false
  const frame = kit.mat.matte('#5c6778', 0.6)
  const w = width / 2,
    h = height / 2
  const corners = [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ]
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = corners[i],
      [x2, y2] = corners[(i + 1) % 4]
    kit.rod(frame, 0.012, group).set(new THREE.Vector3(x1, y1, 0), new THREE.Vector3(x2, y2, 0))
  }
  return { group, plate }
}

/**
 * Unit-height prism over a math-plane polygon (counter-clockwise), centred on
 * scene y = 0, for instanced slabs. Smooth side normals suit many-sided bases.
 */
export function prismGeometry(base: [number, number][], smooth = false) {
  const pos: number[] = []
  const nor: number[] = []
  const n = base.length
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, z, -y)
    nor.push(nx, nz, -ny)
  }
  for (const [z, s] of [
    [0.5, 1],
    [-0.5, -1],
  ] as const)
    for (let i = 1; i < n - 1; i++) {
      const tri = s > 0 ? [0, i, i + 1] : [0, i + 1, i]
      for (const k of tri) push(base[k][0], base[k][1], z, 0, 0, s)
    }
  for (let i = 0; i < n; i++) {
    const [x1, y1] = base[i],
      [x2, y2] = base[(i + 1) % n]
    const fx = y2 - y1,
      fy = -(x2 - x1)
    const fl = Math.hypot(fx, fy) || 1
    const nA = smooth ? Math.hypot(x1, y1) || 1 : fl,
      nB = smooth ? Math.hypot(x2, y2) || 1 : fl
    const [ax, ay] = smooth ? [x1 / nA, y1 / nA] : [fx / fl, fy / fl]
    const [bx, by] = smooth ? [x2 / nB, y2 / nB] : [fx / fl, fy / fl]
    push(x1, y1, -0.5, ax, ay, 0)
    push(x2, y2, -0.5, bx, by, 0)
    push(x2, y2, 0.5, bx, by, 0)
    push(x1, y1, -0.5, ax, ay, 0)
    push(x2, y2, 0.5, bx, by, 0)
    push(x1, y1, 0.5, ax, ay, 0)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  return g
}

/** Points in a board's local plane (x right, y up, slightly in front). */
export const B = (x: number, y: number, z = 0.012) => new THREE.Vector3(x, y, z)

export const dotP = dot

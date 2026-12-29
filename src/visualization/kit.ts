import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { Materials, palette, type Quality } from './materials'
import type { Draggable, Host, Inspection } from './host'

export type V = THREE.Vector3
export type Color = THREE.ColorRepresentation
const Y = new THREE.Vector3(0, 1, 0)
const scratch = new THREE.Vector3()

/** Cylinder between two points: lines, rods, strings, tangent lines and axes. */
export class Rod {
  readonly mesh: THREE.Mesh
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, private radius: number) {
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.castShadow = true
  }
  set(a: V, b: V, radius = this.radius) {
    const d = scratch.subVectors(b, a)
    const len = d.length()
    this.mesh.visible = len > 1e-6
    if (!this.mesh.visible) return this
    this.mesh.position.addVectors(a, b).multiplyScalar(0.5)
    this.mesh.quaternion.setFromUnitVectors(Y, d.divideScalar(len))
    this.mesh.scale.set(radius, len, radius)
    return this
  }
}

/** Arrow with a shaft and a cone head; set(from, to) keeps the head size bounded. */
export class Arrow {
  readonly group = new THREE.Group()
  private shaft: THREE.Mesh
  private head: THREE.Mesh
  constructor(cyl: THREE.BufferGeometry, cone: THREE.BufferGeometry, material: THREE.Material, private radius: number, private headLength: number) {
    this.shaft = new THREE.Mesh(cyl, material)
    this.head = new THREE.Mesh(cone, material)
    this.shaft.castShadow = this.head.castShadow = true
    this.group.add(this.shaft, this.head)
  }
  set(from: V, to: V) {
    const d = scratch.subVectors(to, from)
    const len = d.length()
    this.group.visible = len > 1e-5
    if (!this.group.visible) return this
    const head = Math.min(this.headLength, len * 0.45)
    const r = Math.min(this.radius, len * 0.12)
    this.group.position.copy(from)
    this.group.quaternion.setFromUnitVectors(Y, d.divideScalar(len))
    this.shaft.scale.set(r, len - head, r)
    this.shaft.position.set(0, (len - head) / 2, 0)
    this.head.scale.set(r * 2.6, head, r * 2.6)
    this.head.position.set(0, len - head / 2, 0)
    return this
  }
  set material(m: THREE.Material) {
    this.shaft.material = this.head.material = m
  }
}

export class Label {
  readonly object: CSS2DObject
  private text = ''
  constructor(text: string, className: string) {
    const el = document.createElement('div')
    el.className = 'mv3dLabel ' + className
    this.object = new CSS2DObject(el)
    this.set(text)
  }
  set(text: string) {
    if (text !== this.text) this.object.element.textContent = this.text = text
    return this
  }
  at(p: V) {
    this.object.position.copy(p)
    return this
  }
  show(visible: boolean) {
    this.object.visible = visible
    return this
  }
}

export type SurfaceFn = (u: number, v: number) => [number, number, number] | null
export type SurfaceOptions = {
  u: [number, number]
  v: [number, number]
  nu?: number
  nv?: number
  /** Colour for a vertex (scene coordinates); defaults to a height ramp. */
  color?: (x: number, y: number, z: number) => Color
  grid?: number
  opacity?: number
  /** Coordinates written to the grid shader (defaults to u, v). */
  gridCoord?: (u: number, v: number) => [number, number]
}

/**
 * Concept toolkit. Everything a concept creates through the kit is attached to
 * `root` and released by `dispose()` when the concept closes or rebuilds.
 * Scene coordinates are Y-up; use `m(x, y, z)` to place mathematical z-up points.
 */
export class Kit {
  readonly root = new THREE.Group()
  readonly mat: Materials
  readonly THREE = THREE
  private geometries = new Set<THREE.BufferGeometry>()
  private unit = {
    cylinder: new THREE.CylinderGeometry(1, 1, 1, 18, 1),
    cone: new THREE.ConeGeometry(1, 1, 22, 1),
    sphere: new THREE.SphereGeometry(1, 40, 24),
    box: new THREE.BoxGeometry(1, 1, 1),
  }
  /** Set a concept parameter from a scene interaction (e.g. dragging a point). */
  setParam: (key: string, value: number) => void = () => {}

  constructor(readonly host: Host, quality: () => Quality) {
    this.mat = new Materials(quality)
    for (const g of Object.values(this.unit)) this.geometries.add(g)
    host.world.add(this.root)
  }
  get high() {
    return this.mat.high
  }
  /** Mathematical (x, y, z) with z up, to scene coordinates (Y up). */
  m(x: number, y: number, z: number) {
    return new THREE.Vector3(x, z, -y)
  }
  v(x = 0, y = 0, z = 0) {
    return new THREE.Vector3(x, y, z)
  }
  add<T extends THREE.Object3D>(o: T, parent: THREE.Object3D = this.root): T {
    parent.add(o)
    return o
  }
  track<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.add(g)
    return g
  }
  mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent?: THREE.Object3D) {
    this.track(geometry)
    const m = new THREE.Mesh(geometry, material)
    m.castShadow = m.receiveShadow = true
    return this.add(m, parent)
  }
  sphere(radius: number, material: THREE.Material, parent?: THREE.Object3D) {
    const m = new THREE.Mesh(this.unit.sphere, material)
    m.scale.setScalar(radius)
    m.castShadow = true
    return this.add(m, parent)
  }
  box(w: number, h: number, d: number, material: THREE.Material, parent?: THREE.Object3D) {
    const m = new THREE.Mesh(this.unit.box, material)
    m.scale.set(w, h, d)
    m.castShadow = m.receiveShadow = true
    return this.add(m, parent)
  }
  rod(material: THREE.Material | Color, radius = 0.025, parent?: THREE.Object3D) {
    const r = new Rod(this.unit.cylinder, material instanceof THREE.Material ? material : this.mat.plastic(material), radius)
    this.add(r.mesh, parent)
    return r
  }
  arrow(material: THREE.Material | Color, opts: { radius?: number; head?: number } = {}, parent?: THREE.Object3D) {
    const m = material instanceof THREE.Material ? material : this.mat.plastic(material, 0.3)
    const a = new Arrow(this.unit.cylinder, this.unit.cone, m, opts.radius ?? 0.035, opts.head ?? 0.26)
    this.add(a.group, parent)
    return a
  }
  label(text: string, opts: { kind?: 'label' | 'note' | 'value' | 'axis'; parent?: THREE.Object3D } = {}) {
    const l = new Label(text, opts.kind ?? 'label')
    this.add(l.object, opts.parent)
    return l
  }
  /**
   * Many copies of one shape in a single draw call (particles, field arrows,
   * Riemann rectangles…). Use setMatrixAt / setColorAt, then set
   * instanceMatrix.needsUpdate = true and `count` to the number in use.
   */
  instanced(shape: 'sphere' | 'box' | 'cylinder' | 'cone' | THREE.BufferGeometry, material: THREE.Material, capacity: number, parent?: THREE.Object3D) {
    const g = typeof shape === 'string' ? this.unit[shape] : this.track(shape)
    const m = new THREE.InstancedMesh(g, material, capacity)
    m.castShadow = true
    m.frustumCulled = false
    m.count = 0
    return this.add(m, parent)
  }
  /** Screen-space wide line (polyline), updatable. */
  line(color: Color, width = 2.5, opts: { dashed?: boolean; opacity?: number; parent?: THREE.Object3D } = {}) {
    const material = this.mat.line(color, width, opts)
    this.host.lines.add(material)
    const geometry = this.track(new LineGeometry())
    const line = new Line2(geometry, material)
    line.frustumCulled = false
    this.add(line, opts.parent)
    const set = (points: V[]) => {
      line.visible = points.length > 1
      if (!line.visible) return
      const flat = new Float32Array(points.length * 3)
      points.forEach((p, i) => flat.set([p.x, p.y, p.z], i * 3))
      const g = this.track(new LineGeometry())
      g.setPositions(flat)
      line.geometry.dispose()
      this.geometries.delete(line.geometry)
      line.geometry = g
      if (opts.dashed) line.computeLineDistances()
    }
    return { line, material: material as LineMaterial, set }
  }
  /** Tube along a path. reveal(k) draws a prefix without rebuilding geometry. */
  tube(points: V[], radius: number, material: THREE.Material, parent?: THREE.Object3D) {
    const radial = this.high ? 14 : 8
    let mesh: THREE.Mesh
    let segments = 1
    const build = (pts: V[]) => {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
      segments = Math.max(8, Math.min(this.high ? 600 : 240, pts.length * 2))
      return this.track(new THREE.TubeGeometry(curve, segments, radius, radial, false))
    }
    mesh = this.mesh(build(points), material, parent)
    mesh.receiveShadow = false
    return {
      mesh,
      set: (pts: V[]) => {
        if (pts.length < 2) return void (mesh.visible = false)
        mesh.visible = true
        const old = mesh.geometry
        mesh.geometry = build(pts)
        old.dispose()
        this.geometries.delete(old)
      },
      reveal: (k: number) => {
        const n = Math.round(Math.max(0, Math.min(1, k)) * segments)
        mesh.visible = n > 0
        mesh.geometry.setDrawRange(0, n * radial * 6)
      },
    }
  }
  /** Parametric surface with vertex colours, normals and a parameter grid. */
  surface(f: SurfaceFn, o: SurfaceOptions, parent?: THREE.Object3D) {
    const nu = o.nu ?? (this.high ? 96 : 48),
      nv = o.nv ?? (this.high ? 96 : 48)
    const geometry = this.track(new THREE.BufferGeometry())
    const count = (nu + 1) * (nv + 1)
    const pos = new Float32Array(count * 3),
      col = new Float32Array(count * 3),
      grid = new Float32Array(count * 2)
    const index: number[] = []
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i,
          b = a + 1,
          c = a + nu + 1,
          d = c + 1
        index.push(a, c, b, b, c, d)
      }
    geometry.setIndex(index)
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
    geometry.setAttribute('gridCoord', new THREE.BufferAttribute(grid, 2))
    const material = this.mat.surface({ opacity: o.opacity, grid: o.grid })
    const mesh = this.mesh(geometry, material, parent)
    const c = new THREE.Color()
    const set = (fn: SurfaceFn = f, colour = o.color) => {
      let lo = Infinity,
        hi = -Infinity
      const valid: boolean[] = []
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const k = j * (nu + 1) + i
          const u = o.u[0] + ((o.u[1] - o.u[0]) * i) / nu,
            v = o.v[0] + ((o.v[1] - o.v[0]) * j) / nv
          const p = fn(u, v)
          const ok = !!p && p.every(Number.isFinite)
          valid[k] = ok
          const [x, y, z] = ok ? p! : [NaN, NaN, NaN]
          pos.set([x, y, z], k * 3)
          grid.set(o.gridCoord ? o.gridCoord(u, v) : [u, v], k * 2)
          if (ok) {
            lo = Math.min(lo, y)
            hi = Math.max(hi, y)
          }
        }
      // Drop triangles touching undefined vertices rather than stretching them.
      const idx: number[] = []
      for (let i = 0; i < index.length; i += 3)
        if (valid[index[i]] && valid[index[i + 1]] && valid[index[i + 2]]) idx.push(index[i], index[i + 1], index[i + 2])
      geometry.setIndex(idx)
      for (let k = 0; k < count; k++) {
        if (!valid[k]) pos.set([0, 0, 0], k * 3)
        const y = pos[k * 3 + 1]
        if (colour) c.set(colour(pos[k * 3], y, pos[k * 3 + 2]))
        else heat(hi > lo ? (y - lo) / (hi - lo) : 0.5, c)
        col.set([c.r, c.g, c.b], k * 3)
      }
      geometry.attributes.position.needsUpdate = true
      geometry.attributes.color.needsUpdate = true
      geometry.attributes.gridCoord.needsUpdate = true
      geometry.computeVertexNormals()
      geometry.computeBoundingSphere()
    }
    set()
    return { mesh, material, set }
  }
  /** Axes with arrowheads and optional labels; z is mathematical z (scene Y). */
  axes(o: { x?: [number, number]; y?: [number, number]; z?: [number, number]; names?: [string, string, string]; math?: boolean; radius?: number } = {}) {
    const g = this.add(new THREE.Group())
    const r = o.radius ?? 0.018
    const mat = this.mat.matte('#8c96a8', 0.6)
    const names = o.names ?? ['x', 'y', 'z']
    const dirs: [string, [number, number] | undefined, (t: number) => V][] = o.math
      ? [
          [names[0], o.x, (t) => this.m(t, 0, 0)],
          [names[1], o.y, (t) => this.m(0, t, 0)],
          [names[2], o.z, (t) => this.m(0, 0, t)],
        ]
      : [
          [names[0], o.x, (t) => this.v(t, 0, 0)],
          [names[1], o.y, (t) => this.v(0, t, 0)],
          [names[2], o.z, (t) => this.v(0, 0, t)],
        ]
    for (const [name, range, at] of dirs) {
      if (!range) continue
      const a = this.arrow(mat, { radius: r, head: 0.2 }, g)
      a.set(at(range[0]), at(range[1]))
      this.label(name, { kind: 'axis', parent: g }).at(at(range[1] + 0.32))
    }
    return g
  }
  /** Click-to-inspect metadata for an object. */
  inspect(o: THREE.Object3D, info: () => Inspection) {
    o.userData.inspect = info
    return o
  }
  /** Allocation counters used by tests to detect leaks across updates. */
  stats() {
    let objects = 0
    this.root.traverse(() => objects++)
    return { geometries: this.geometries.size, objects }
  }
  /** Constrain a pointer drag to a world-space plane. */
  draggable(o: THREE.Object3D, d: Draggable) {
    o.userData.drag = d
    return o
  }
  dispose() {
    this.root.removeFromParent()
    this.root.traverse((o) => {
      if (o instanceof CSS2DObject) o.element.remove()
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose()
    })
    for (const g of this.geometries) g.dispose()
    this.geometries.clear()
    for (const m of this.mat.lines) this.host.lines.delete(m)
    this.mat.dispose()
  }
}

/** Perceptual teal → violet → amber ramp for heights. */
export function heat(k: number, out = new THREE.Color()) {
  const stops = ['#2a5bd7', '#3cc6c0', '#7fe39a', '#ffd166', '#ff7b72']
  const x = Math.max(0, Math.min(1, k)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return out.set(stops[i]).lerp(new THREE.Color(stops[i + 1]), x - i)
}
export { palette }

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Kit } from '../../visualization/kit'
import { palette } from '../../visualization/materials'

/** Stable colour per harmonic number (circles, comb lanes and spectrum bars share it). */
export const harmonicPalette = ['#4ce7c2', '#ab91ff', '#ffb369', '#63b4ff', '#ff779e', '#dae876', '#7ee0ff', '#ffd166', '#c58bff', '#8bf0a8']
export const harmonicColor = (i: number) => harmonicPalette[i % harmonicPalette.length]

const parsed = new Map<string, THREE.Color>()
const colorOf = (s: string) => {
  let c = parsed.get(s)
  if (!c) parsed.set(s, (c = new THREE.Color(s)))
  return c
}
/** Piecewise-linear colour ramp through `stops` for k in [0, 1]. */
export function ramp(stops: string[], k: number, out = new THREE.Color()) {
  const x = Math.max(0, Math.min(1, k)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return out.copy(colorOf(stops[i])).lerp(colorOf(stops[i + 1]), x - i)
}

const m4 = new THREE.Matrix4()
const q = new THREE.Quaternion()
const s = new THREE.Vector3()
const p = new THREE.Vector3()
const Y = new THREE.Vector3(0, 1, 0)
const d = new THREE.Vector3()
/** Write one instance transform: position, optional rotation and (uniform or vector) scale. */
export function place(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3 | [number, number, number], scale: number | [number, number, number] = 1, rot?: THREE.Quaternion) {
  if (Array.isArray(pos)) p.set(pos[0], pos[1], pos[2])
  else p.copy(pos)
  if (typeof scale === 'number') s.setScalar(scale)
  else s.set(scale[0], scale[1], scale[2])
  m4.compose(p, rot ?? q.identity(), s)
  mesh.setMatrixAt(i, m4)
}
/** Instance pointing its local +Y along `dir` with length `len` (uniform scale), based at `from`. */
export function placeAlong(mesh: THREE.InstancedMesh, i: number, from: THREE.Vector3, dir: THREE.Vector3, len: number, width = len) {
  d.copy(dir)
  const n = d.length()
  if (n < 1e-9) d.set(0, 1, 0)
  else d.divideScalar(n)
  q.setFromUnitVectors(Y, d)
  s.set(width, len, width)
  m4.compose(from, q, s)
  mesh.setMatrixAt(i, m4)
}
export function finish(mesh: THREE.InstancedMesh, count: number) {
  mesh.count = count
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

/** Unit arrow (length 1 along +Y from the origin) as one geometry, for instanced glyphs. */
export function arrowGeometry(shaft = 0.045, head = 0.13, headLength = 0.32) {
  const cyl = new THREE.CylinderGeometry(shaft, shaft, 1 - headLength, 10, 1)
  cyl.translate(0, (1 - headLength) / 2, 0)
  const cone = new THREE.ConeGeometry(head, headLength, 14, 1)
  cone.translate(0, 1 - headLength / 2, 0)
  const g = mergeGeometries([cyl, cone])
  cyl.dispose()
  cone.dispose()
  return g
}

/**
 * Flat ribbons along many polylines in one draw call (painted lines on a floor).
 * Capacity is fixed at build; `set` rewrites positions in place and uses a draw range.
 */
export function ribbons(kit: Kit, material: THREE.Material, capacity: number) {
  const geometry = new THREE.BufferGeometry()
  const pos = new Float32Array(capacity * 6 * 3)
  const nor = new Float32Array(capacity * 6 * 3)
  for (let i = 0; i < capacity * 6; i++) nor[i * 3 + 1] = 1
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  const mesh = kit.mesh(geometry, material)
  mesh.castShadow = false
  mesh.receiveShadow = false
  mesh.frustumCulled = false
  /** Polylines in scene coordinates lying in a horizontal plane. */
  const set = (lines: THREE.Vector3[][], width: number) => {
    let n = 0
    const h = width / 2
    for (const line of lines)
      for (let i = 0; i + 1 < line.length && n < capacity; i++) {
        const a = line[i],
          b = line[i + 1]
        const dx = b.x - a.x,
          dz = b.z - a.z
        const L = Math.hypot(dx, dz) || 1
        const nx = (-dz / L) * h,
          nz = (dx / L) * h
        const quad = [a.x + nx, a.y, a.z + nz, a.x - nx, a.y, a.z - nz, b.x + nx, b.y, b.z + nz, b.x + nx, b.y, b.z + nz, a.x - nx, a.y, a.z - nz, b.x - nx, b.y, b.z - nz]
        pos.set(quad, n * 18)
        n++
      }
    geometry.setDrawRange(0, n * 6)
    geometry.attributes.position.needsUpdate = true
    geometry.computeBoundingSphere()
    mesh.visible = n > 0
  }
  return { mesh, set }
}

/** A translucent, fadeable lit material. */
export function fadeable(kit: Kit, color: string, opts: THREE.MeshPhysicalMaterialParameters = {}) {
  return kit.mat.fresh(color, { transparent: true, opacity: 1, roughness: 0.3, clearcoat: 0.5, ...opts })
}
/** Set opacity of an owned material and hide the object when fully transparent. */
export function fade(o: THREE.Object3D, m: THREE.Material, k: number, max = 1) {
  m.opacity = Math.max(0, Math.min(1, k)) * max
  o.visible = k > 0.002
}

/** A metal post with a base plate and a cap, standing on y = base up to y = top. */
export function post(kit: Kit, x: number, z: number, base: number, top: number, radius = 0.09, parent?: THREE.Object3D) {
  const g = kit.add(new THREE.Group(), parent)
  const metal = kit.mat.metal('#aab4c3', 0.24)
  const dark = kit.mat.metal('#4a5260', 0.4)
  const plate = kit.mesh(new THREE.CylinderGeometry(radius * 3.2, radius * 3.6, 0.08, 32), dark, g)
  plate.position.set(x, base + 0.04, z)
  const rod = kit.mesh(new THREE.CylinderGeometry(radius, radius, top - base, 24), metal, g)
  rod.position.set(x, (top + base) / 2, z)
  const cap = kit.mesh(new THREE.SphereGeometry(radius * 1.5, 24, 16), metal, g)
  cap.position.set(x, top, z)
  return g
}

export const accent = palette

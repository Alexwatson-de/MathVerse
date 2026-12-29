import * as THREE from 'three'
import { Kit } from '../../src/visualization/kit'
import type { Host } from '../../src/visualization/host'
import { defaults, type Concept, type Frame, type SceneOptions, type Values } from '../../src/concepts/types'

export const options: SceneOptions = { labels: true, helpers: true, quality: 'low' }

/** Build a concept scene against a renderer-free host (geometry only, no WebGL). */
export function mount<D>(concept: Concept<D>, values: Values = defaults(concept)) {
  const host = { world: new THREE.Group(), lines: new Set() } as unknown as Host
  const kit = new Kit(host, () => 'low')
  const set: Record<string, number> = {}
  kit.setParam = (k, v) => (set[k] = v)
  const handle = concept.scene(kit, values)
  const model = concept.model(values)
  let frame: Frame<D> = model.at(0)
  const update = (t: number, o: Partial<SceneOptions> = {}) => {
    frame = model.at(t)
    handle.update(frame, values, { ...options, ...o })
    kit.root.updateMatrixWorld(true)
    return frame
  }
  return {
    host,
    kit,
    model,
    handle,
    update,
    set,
    get frame() {
      return frame
    },
    /** World position of a named object. */
    at(name: string) {
      const o = kit.root.getObjectByName(name)
      if (!o) throw Error(`No object named ${name}`)
      return o.getWorldPosition(new THREE.Vector3())
    },
    get(name: string) {
      const o = kit.root.getObjectByName(name)
      if (!o) throw Error(`No object named ${name}`)
      return o
    },
    dispose() {
      handle.dispose?.()
      kit.dispose()
    },
  }
}

/** Unit direction of a Rod / cylinder mesh (its local +Y axis in world space). */
export function axisOf(o: THREE.Object3D) {
  return new THREE.Vector3(0, 1, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())).normalize()
}

/** Snapshot of everything that is rendered: transforms, draw ranges and vertices of visible subtrees.
 * Hidden objects may keep stale values; they are recorded only by their absence. */
export function snapshot(root: THREE.Object3D) {
  const out: (number | string)[] = []
  root.traverseVisible((o) => {
    out.push(o.name || o.type, ...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray())
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
    if (g?.drawRange) out.push(g.drawRange.start, Number.isFinite(g.drawRange.count) ? g.drawRange.count : -1)
    const pos = g?.getAttribute?.('position') as THREE.BufferAttribute | undefined
    if (pos && pos.count < 5000) for (let i = 0; i < pos.count * pos.itemSize; i += 7) out.push(pos.array[i] as number)
    const inst = o as THREE.InstancedMesh
    if (inst.isInstancedMesh) {
      out.push(inst.count)
      const a = inst.instanceMatrix.array
      for (let i = 0; i < Math.min(inst.count * 16, 20000); i += 3) out.push(a[i])
    }
  })
  return out.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : String(x)))
}

export function finiteTransforms(root: THREE.Object3D) {
  const bad: string[] = []
  root.traverseVisible((o) => {
    const v = [...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray()]
    if (!v.every(Number.isFinite)) bad.push(`${o.type} ${o.name || '(unnamed)'}`)
  })
  return bad
}

export function times(duration: number, n = 24) {
  return Array.from({ length: n + 1 }, (_, i) => (duration * i) / n)
}

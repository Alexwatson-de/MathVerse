// Small Three.js helpers shared by the advanced concept scenes (scene side only).
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Kit } from '../../../visualization/kit'

const Y = new THREE.Vector3(0, 1, 0)
const tmpV = new THREE.Vector3()
const tmpQ = new THREE.Quaternion()
const tmpS = new THREE.Vector3()

/** Unit arrow along +Y from 0 to 1 (shaft radius 1 at scale 1 → use thin x/z scale). */
export function arrowGeometry(kit: Kit, radial = 10) {
  const shaft = new THREE.CylinderGeometry(0.32, 0.32, 0.7, radial, 1)
  shaft.translate(0, 0.35, 0)
  const head = new THREE.ConeGeometry(0.85, 0.3, radial + 4, 1)
  head.translate(0, 0.85, 0)
  const g = mergeGeometries([shaft, head])!
  shaft.dispose()
  head.dispose()
  return kit.track(g)
}

/** Matrix for an instanced unit arrow from `from` to `to` with shaft half-width `width`. */
export function arrowMatrix(out: THREE.Matrix4, from: THREE.Vector3, to: THREE.Vector3, width: number) {
  tmpV.subVectors(to, from)
  const len = tmpV.length()
  if (len < 1e-6) return out.makeScale(0, 0, 0)
  tmpQ.setFromUnitVectors(Y, tmpV.divideScalar(len))
  tmpS.set(width, len, width)
  return out.compose(from, tmpQ, tmpS)
}

/** Matrix for an instanced unit cylinder (Kit 'cylinder' shape, centred, height 1) between two points. */
export function rodMatrix(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  tmpV.subVectors(b, a)
  const len = tmpV.length()
  if (len < 1e-7) return out.makeScale(0, 0, 0)
  tmpQ.setFromUnitVectors(Y, tmpV.divideScalar(len))
  tmpS.set(radius, len, radius)
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
  return out.compose(mid, tmpQ, tmpS)
}

export const hidden = new THREE.Matrix4().makeScale(0, 0, 0)

/** Diverging colour: negative → blue, zero → slate, positive → amber/rose. k in [−1, 1]. */
export function diverging(k: number, out = new THREE.Color()) {
  const x = Math.max(-1, Math.min(1, k))
  const mid = new THREE.Color('#8b95a7')
  if (x >= 0) return out.copy(mid).lerp(new THREE.Color(x > 0.6 ? '#ff7b72' : '#ffb369'), Math.min(1, x / 0.6) * 0.9 + (x > 0.6 ? 0.1 : 0))
  return out.copy(mid).lerp(new THREE.Color(x < -0.6 ? '#3d6bff' : '#63b4ff'), Math.min(1, -x / 0.6) * 0.9 + (x < -0.6 ? 0.1 : 0))
}

/** Deterministic procedural wood grain (RGBA DataTexture). Dispose it with the scene. */
export function woodTexture(seed = 1, size = 256, tint: [number, number, number] = [176, 118, 68]) {
  let s = seed >>> 0
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let r = Math.imul(s ^ (s >>> 15), 1 | s)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
  const waves = Array.from({ length: 5 }, () => ({ a: rnd() * 6.28, f: 1 + rnd() * 3, amp: 0.003 + rnd() * 0.009 }))
  const data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) {
    // The grain warp varies along the board (v); a gentle cross term keeps rings from looking ruled.
    const v = j / size
    let warpRow = 0
    for (const w of waves) warpRow += w.amp * Math.sin(w.f * 6.283 * v + w.a)
    for (let i = 0; i < size; i++) {
      const u = i / size
      const warp = warpRow * (1 + 0.6 * u)
      const ring = 0.5 + 0.5 * Math.sin((u + warp) * 2 * Math.PI * 13)
      const fine = 0.5 + 0.5 * Math.sin((u + warp * 1.7) * 2 * Math.PI * 61)
      const k = 0.8 + 0.12 * ring ** 3 + 0.05 * fine - 0.05 * rnd()
      const o = (j * size + i) * 4
      data[o] = Math.min(255, tint[0] * k)
      data[o + 1] = Math.min(255, tint[1] * k)
      data[o + 2] = Math.min(255, tint[2] * k)
      data[o + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

/** Math (z-up) → scene (Y-up) into an existing vector. */
export const toScene = (out: THREE.Vector3, x: number, y: number, z: number) => out.set(x, z, -y)

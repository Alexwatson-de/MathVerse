import * as THREE from 'three'
import type { Kit, V } from '../../visualization/kit'
import { palette } from '../../visualization/materials'

/** Shared colour language for the dynamics concepts. */
export const C = {
  velocity: palette.blue,
  tangential: palette.amber,
  centripetal: palette.violet,
  gravity: palette.rose,
  force: palette.red,
  momentum: palette.lime,
  ke: palette.blue,
  pe: palette.amber,
  total: palette.white,
  lost: palette.rose,
  steel: '#b9c0ca',
  darkSteel: '#4a525e',
  brass: '#d6a84f',
  aluminium: '#c8ced6',
}

/**
 * Monotone map between timeline seconds t and physical seconds τ, built from a playback rate
 * r(τ) = dτ/dt (slow motion where r < 1). Tabulated once, so lookups are pure and cheap.
 */
export function timeMap(tauEnd: number, rate: (tau: number) => number, n = 4000) {
  const taus = new Float64Array(n + 1),
    ts = new Float64Array(n + 1)
  const h = tauEnd / n
  for (let i = 1; i <= n; i++) {
    taus[i] = i * h
    ts[i] = ts[i - 1] + (0.5 * h) / Math.max(1e-6, rate((i - 1) * h)) + (0.5 * h) / Math.max(1e-6, rate(i * h))
  }
  const find = (arr: Float64Array, x: number) => {
    let lo = 0,
      hi = n
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (arr[mid] <= x) lo = mid
      else hi = mid
    }
    return lo
  }
  return {
    duration: ts[n],
    tauEnd,
    /** Physical time at timeline offset t (clamped). */
    tau(t: number) {
      if (t <= 0) return 0
      if (t >= ts[n]) return tauEnd
      const i = find(ts, t)
      return taus[i] + ((t - ts[i]) / (ts[i + 1] - ts[i])) * h
    },
    /** Timeline offset of physical time τ (clamped). */
    t(tau: number) {
      if (tau <= 0) return 0
      if (tau >= tauEnd) return ts[n]
      const i = find(taus, tau)
      return ts[i] + ((tau - taus[i]) / h) * (ts[i + 1] - ts[i])
    },
    rate,
  }
}
export type TimeMap = ReturnType<typeof timeMap>

/** 1 on |u| ≤ ½, smooth fall-off to 0 at |u| = 1. */
export function plateau(u: number) {
  const a = Math.abs(u)
  if (a <= 0.5) return 1
  if (a >= 1) return 0
  const k = (1 - a) / 0.5
  return k * k * (3 - 2 * k)
}

/** Playback rate with smooth slow-motion windows around physical event times. */
export function slowMotion(base: number, events: number[], halfWidth: number, factor: number) {
  return (tau: number) => {
    let r = 1
    for (const e of events) r = Math.min(r, 1 - (1 - factor) * plateau((tau - e) / halfWidth))
    return base * r
  }
}

/** Nice playback factor ≤ 1 so that `period / rate` ≥ `minScreen` seconds. */
export function playback(period: number, minScreen: number) {
  for (const r of [1, 0.5, 0.25, 0.125]) if (period / r >= minScreen) return r
  return 0.0625
}

export const speedText = (rate: number) => (Math.abs(rate - 1) < 0.02 ? 'real time' : rate < 1 ? `slow motion ×${+rate.toFixed(rate < 0.1 ? 3 : 2)}` : `fast ×${+rate.toFixed(2)}`)

/** Points on a circular arc in the plane spanned by unit vectors u (angle 0) and w (angle 90°). */
export function arc(center: V, radius: number, a0: number, a1: number, u: V, w: V, n = 48) {
  const pts: V[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    pts.push(center.clone().addScaledVector(u, radius * Math.cos(a)).addScaledVector(w, radius * Math.sin(a)))
  }
  return pts
}

/**
 * Helical compression/extension spring as a real tube whose vertices are recomputed from its
 * current length: the coil count is fixed, so pitch changes and the coils visibly close up.
 * End turns are closed (pitch ≈ wire diameter) like a real spring. Local axis is +Y.
 */
export function coil(kit: Kit, material: THREE.Material, o: { turns: number; radius: number; wire: number; deadTurns?: number; parent?: THREE.Object3D }) {
  const seg = kit.high ? 30 : 18
  const radial = kit.high ? 10 : 7
  const N = Math.max(8, Math.round(o.turns * seg))
  const rings = N + 1
  const count = rings * (radial + 1)
  const geometry = new THREE.BufferGeometry()
  const pos = new Float32Array(count * 3),
    nor = new Float32Array(count * 3)
  const index: number[] = []
  for (let i = 0; i < N; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j,
        b = a + 1,
        c = a + radial + 1,
        d = c + 1
      index.push(a, b, c, b, d, c)
    }
  geometry.setIndex(index)
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  const mesh = kit.mesh(geometry, material, o.parent)
  mesh.receiveShadow = false
  const dead = o.deadTurns ?? 0.75
  const Y = new THREE.Vector3(0, 1, 0)
  const T = new THREE.Vector3(),
    Nn = new THREE.Vector3(),
    B = new THREE.Vector3(),
    d = new THREE.Vector3()
  const set = (a: V, b: V) => {
    d.subVectors(b, a)
    const len = d.length()
    mesh.visible = len > 1e-4
    if (!mesh.visible) return
    mesh.position.copy(a)
    mesh.quaternion.setFromUnitVectors(Y, d.divideScalar(len))
    mesh.userData.length = len
    const w = o.wire,
      R = o.radius
    const usable = Math.max(1e-4, len - 2 * w)
    const pe = Math.min(2.05 * w, usable / o.turns)
    const active = Math.max(1e-3, o.turns - 2 * dead)
    const pm = (usable - 2 * dead * pe) / active
    const yOf = (k: number) => (k < dead ? k * pe : k > o.turns - dead ? usable - (o.turns - k) * pe : dead * pe + (k - dead) * pm)
    const pitchOf = (k: number) => (k < dead || k > o.turns - dead ? pe : pm)
    for (let i = 0; i < rings; i++) {
      const k = (o.turns * i) / N
      const phi = 2 * Math.PI * k
      const c = Math.cos(phi),
        s = Math.sin(phi)
      const cy = w + yOf(k)
      T.set(-R * s * 2 * Math.PI, pitchOf(k), R * c * 2 * Math.PI).normalize()
      Nn.set(c, 0, s)
      B.crossVectors(T, Nn)
      for (let j = 0; j <= radial; j++) {
        const psi = (2 * Math.PI * j) / radial
        const nx = Nn.x * Math.cos(psi) + B.x * Math.sin(psi),
          ny = Nn.y * Math.cos(psi) + B.y * Math.sin(psi),
          nz = Nn.z * Math.cos(psi) + B.z * Math.sin(psi)
        const q = (i * (radial + 1) + j) * 3
        pos[q] = R * c + w * nx
        pos[q + 1] = cy + w * ny
        pos[q + 2] = R * s + w * nz
        nor[q] = nx
        nor[q + 1] = ny
        nor[q + 2] = nz
      }
    }
    geometry.attributes.position.needsUpdate = true
    geometry.attributes.normal.needsUpdate = true
    geometry.computeBoundingSphere()
  }
  return { mesh, set }
}

export type BarSpec = { label: string; color: string }

/**
 * Upright bar gauge (energy, KE before/after…) standing on a small plinth.
 * Bars are drawn relative to `max`; an optional reference line marks e.g. the initial energy.
 */
export function bars(kit: Kit, specs: BarSpec[], o: { width?: number; gap?: number; height?: number; parent?: THREE.Object3D; title?: string } = {}) {
  const group = kit.add(new THREE.Group(), o.parent)
  const w = o.width ?? 0.24,
    gap = o.gap ?? 0.1,
    H = o.height ?? 1.3
  const span = specs.length * w + (specs.length - 1) * gap
  const plinth = kit.box(span + 0.28, 0.06, w + 0.3, kit.mat.metal(C.darkSteel, 0.55), group)
  plinth.position.y = 0.03
  const back = kit.box(span + 0.28, H * 1.12, 0.025, kit.mat.matte('#1d232c', 0.9), group)
  back.position.set(0, 0.06 + (H * 1.12) / 2, -w / 2 - 0.08)
  back.castShadow = false
  for (const k of [0.25, 0.5, 0.75, 1]) {
    const tick = kit.box(span + 0.2, 0.006, 0.006, kit.mat.glow('#5b6676', 0.9), group)
    tick.position.set(0, 0.06 + k * H, -w / 2 - 0.06)
    tick.castShadow = false
  }
  const ref = kit.box(span + 0.24, 0.014, w + 0.06, kit.mat.glow(palette.white, 0.75), group)
  ref.castShadow = false
  const items = specs.map((s, i) => {
    const x = -span / 2 + w / 2 + i * (w + gap)
    const bar = kit.box(w, 1, w, kit.mat.plastic(s.color, 0.32), group)
    bar.name = 'bar:' + s.label
    bar.position.x = x
    const label = kit.label(s.label, { kind: 'label', parent: group }).at(new THREE.Vector3(x, -0.02, w / 2 + 0.16))
    const value = kit.label('', { kind: 'value', parent: group })
    return { bar, label, value, x }
  })
  const title = o.title ? kit.label(o.title, { kind: 'note', parent: group }).at(new THREE.Vector3(0, 0.06 + H * 1.12 + 0.16, -w / 2 - 0.08)) : null
  return {
    group,
    height: H,
    title,
    /** values in physical units; texts shown above each bar; ref draws a horizontal reference level. */
    set(values: number[], max: number, texts: string[] = [], refValue: number | null = null, showValues = true) {
      const m = max > 0 ? max : 1
      items.forEach((it, i) => {
        const h = Math.max(0, Math.min(1.1, (values[i] ?? 0) / m)) * H
        it.bar.visible = h > 1e-4
        it.bar.scale.set(w, Math.max(h, 1e-4), w)
        it.bar.position.set(it.x, 0.06 + Math.max(h, 1e-4) / 2, 0)
        it.value
          .set(texts[i] ?? '')
          .at(new THREE.Vector3(it.x, 0.06 + h + 0.13, 0))
          .show(showValues && !!texts[i])
      })
      ref.visible = refValue !== null && refValue > 0
      if (ref.visible) ref.position.set(0, 0.06 + Math.min(1.1, (refValue as number) / m) * H, 0)
    },
  }
}

/** Arrow plus a label that follows its head. Hidden when shorter than `min`. */
export function labelled(kit: Kit, color: string, text: string, o: { radius?: number; head?: number; parent?: THREE.Object3D; kind?: 'label' | 'value' } = {}) {
  const arrow = kit.arrow(kit.mat.plastic(color, 0.3), { radius: o.radius ?? 0.028, head: o.head ?? 0.16 }, o.parent)
  const label = kit.label(text, { kind: o.kind ?? 'label', parent: o.parent })
  const off = new THREE.Vector3()
  return {
    arrow,
    label,
    set(from: V, to: V, show = true, offset?: V, min = 0.04) {
      const visible = show && from.distanceTo(to) > min
      arrow.group.visible = visible
      label.show(visible)
      if (!visible) return
      arrow.set(from, to)
      off.copy(offset ?? new THREE.Vector3(0, 0.12, 0))
      label.at(to.clone().add(off))
    },
  }
}

/** Compact bar value: two decimals, tiny values shown as 0 rather than in exponent form. */
export const short = (x: number) => (Math.abs(x) < 0.005 ? '0' : (+x.toFixed(2)).toString().replace('-', '−'))
export const deg = (rad: number) => (rad * 180) / Math.PI
export const rad = (d: number) => (d * Math.PI) / 180
/** Sample a function of physical time for a chart. */
export function series(f: (tau: number) => number, tauEnd: number, n = 240): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const t = (tauEnd * i) / n
    out.push([t, f(t)])
  }
  return out
}

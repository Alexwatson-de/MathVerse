import * as THREE from 'three'
import { ease, lerp, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Chart, Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { backboard, clamp, niceTicks, segments, setInstance, tone } from './shared'

export type Motion = {
  name: string
  tex: string
  vtex: string
  atex: string
  s: (t: number) => number
  v: (t: number) => number
  a: (t: number) => number
  T: number
  /** Times in (0, T) where v changes sign (the car stops and reverses). */
  zeros: number[]
  sSub: (t: string) => string
  vSub: (t: string) => string
  aSub: (t: string) => string
}

export const motionNames = ['s = t³/3 − 2t² + 3t + 1', 's = 2 sin t + t', 's = v₀t + ½at² (uniform acceleration)']

export function motionOf(v: Values): Motion {
  const which = clamp(Math.round(v.motion ?? 0), 0, 2)
  if (which === 0)
    return {
      name: motionNames[0],
      tex: '\\tfrac{t^3}{3} - 2t^2 + 3t + 1',
      vtex: 't^2 - 4t + 3',
      atex: '2t - 4',
      s: (t) => t ** 3 / 3 - 2 * t * t + 3 * t + 1,
      v: (t) => t * t - 4 * t + 3,
      a: (t) => 2 * t - 4,
      T: 4.5,
      zeros: [1, 3],
      sSub: (t) => `\\tfrac{(${t})^3}{3} - 2(${t})^2 + 3(${t}) + 1`,
      vSub: (t) => `(${t})^2 - 4(${t}) + 3`,
      aSub: (t) => `2(${t}) - 4`,
    }
  if (which === 1)
    return {
      name: motionNames[1],
      tex: '2\\sin t + t',
      vtex: '2\\cos t + 1',
      atex: '-2\\sin t',
      s: (t) => 2 * Math.sin(t) + t,
      v: (t) => 2 * Math.cos(t) + 1,
      a: (t) => -2 * Math.sin(t),
      T: 2 * Math.PI,
      zeros: [(2 * Math.PI) / 3, (4 * Math.PI) / 3],
      sSub: (t) => `2\\sin(${t}) + ${t}`,
      vSub: (t) => `2\\cos(${t}) + 1`,
      aSub: (t) => `-2\\sin(${t})`,
    }
  const v0 = clamp(v.v0 ?? -2, -4, 4),
    acc = clamp(v.acc ?? 1, -2, 2)
  const T = 6
  const tz = acc !== 0 ? -v0 / acc : NaN
  return {
    name: `s = ${fmt(v0, 2)}t + ½(${fmt(acc, 2)})t²`,
    tex: `${tn(v0, 2)}t + \\tfrac12(${tn(acc, 2)})t^2`,
    vtex: `${tn(v0, 2)} + ${tn(acc, 2)}t`,
    atex: tn(acc, 2),
    s: (t) => v0 * t + 0.5 * acc * t * t,
    v: (t) => v0 + acc * t,
    a: () => acc,
    T,
    zeros: tz > 1e-9 && tz < T - 1e-9 ? [tz] : [],
    sSub: (t) => `${tn(v0, 2)}(${t}) + \\tfrac12(${tn(acc, 2)})(${t})^2`,
    vSub: (t) => `${tn(v0, 2)} + ${tn(acc, 2)}(${t})`,
    aSub: () => tn(acc, 2),
  }
}

/** Distance travelled on [0, τ]: v keeps one sign between consecutive zeros, so it is a sum of |Δs| over legs. */
export function odometer(m: Motion, tau: number) {
  const pts = [0, ...m.zeros.filter((z) => z < tau), tau]
  let d = 0
  for (let i = 0; i + 1 < pts.length; i++) d += Math.abs(m.s(pts[i + 1]) - m.s(pts[i]))
  return d
}

export const WHEEL_R = 0.16 // scene units
const ROAD_HALF = 4.7

export function motionSetup(v: Values) {
  const m = motionOf(v)
  const key = [0, m.T, ...m.zeros]
  const sv = key.map(m.s)
  const sMin = Math.min(...sv),
    sMax = Math.max(...sv)
  const span = Math.max(sMax - sMin, 1)
  const k = 7 / (span + 1.4)
  const sc = (sMin + sMax) / 2
  const X = (s: number) => (s - sc) * k
  let vmax = 0,
    amax = 0
  for (let i = 0; i <= 400; i++) {
    const t = (m.T * i) / 400
    vmax = Math.max(vmax, Math.abs(m.v(t)))
    amax = Math.max(amax, Math.abs(m.a(t)))
  }
  // Time warp: playback slows near the instants where v = 0.
  const N = 800
  const W = new Float64Array(N + 1)
  const w = (t: number) => 1 + 1.6 * m.zeros.reduce((s, z) => s + Math.exp(-(((t - z) / 0.3) ** 2)), 0)
  for (let i = 1; i <= N; i++) W[i] = W[i - 1] + (w((m.T * (i - 0.5)) / N) * m.T) / N
  const total = W[N]
  const warp = (p: number) => {
    const target = clamp(p, 0, 1) * total
    let lo = 0,
      hi = N
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (W[mid] <= target) lo = mid
      else hi = mid
    }
    const f = W[hi] > W[lo] ? (target - W[lo]) / (W[hi] - W[lo]) : 0
    return (m.T * (lo + f)) / N
  }
  const rMeters = WHEEL_R / k
  return { m, sMin, sMax, k, sc, X, vmax, amax, warp, rMeters, s0: m.s(0) }
}
export type MSetup = ReturnType<typeof motionSetup>

export type MotionData = {
  g: MSetup
  tau: number
  sDraw: number
  vDraw: number
  aDraw: number
  vArrow: number
  aArrow: number
  sTangent: boolean
  vTangent: boolean
  stopMarks: number
  odo: number
}

export function motionModel(values: Values) {
  const g = motionSetup(values)
  const { m } = g
  const z1 = m.zeros[0]
  // Without a reversal, study the instant of smallest speed instead.
  let tStop = z1 ?? 0
  if (z1 === undefined) {
    let best = Infinity
    for (let i = 0; i <= 400; i++) {
      const t = (m.T * i) / 400
      if (Math.abs(m.v(t)) < best) {
        best = Math.abs(m.v(t))
        tStop = t
      }
    }
  }
  const reverses = m.zeros.length > 0
  const s0 = g.s0
  const total = odometer(m, m.T)
  const disp = m.s(m.T) - s0
  const PASS = 7.5
  const stages = sequence([
    {
      id: 'road',
      label: 'Position on a road',
      duration: 3,
      view: 'road',
      simple: `A toy car sits on a straight road with distance markers. Its position s is simply the marker reading under the centre of the car: right now s = ${fmt(s0, 3)} m.`,
      math: `The motion is given by s(t) = ${m.name.replace(/^s = /, '')} for 0 ≤ t ≤ ${fmt(m.T, 2)} s. Positive s is to the right; s can decrease (the car reverses).`,
      advanced: 'One-dimensional kinematics: the car is a point moving along a line (its size is only for display). The wheels roll without slipping, so their rotation angle is the displacement divided by the wheel radius.',
      tex: `\\textcolor{${palette.blue}}{s(t) = ${m.tex}}`,
    },
    {
      id: 'position',
      label: 'Position s(t)',
      duration: PASS,
      simple: 'The car drives according to the formula while the top graph records its position at every instant. Where the graph rises the car moves right; where it falls the car backs up.',
      math: `The graph is the set of points (t, s(t)). Over the trip the position goes from ${fmt(s0, 3)} m to ${fmt(m.s(m.T), 3)} m${reverses ? `, turning around ${m.zeros.length === 1 ? 'once' : 'twice'}` : ''}.`,
      advanced: 'Playback slows down around the turning instants so they can be seen; the scene and readouts always show the exact state s(t) for the displayed t.',
      tex: `\\textcolor{${palette.blue}}{s(t)}`,
    },
    {
      id: 'velocity',
      label: 'Velocity v = ds/dt',
      duration: PASS + 0.9,
      simple: 'Time rewinds and the car drives again, now with a velocity arrow. The arrow is long when the car is fast, points the way it moves, and matches the steepness of the position graph.',
      math: `v(t) = ds/dt = ${m.vtex.replace(/\\/g, '')}. On the position graph the teal line is the tangent; its slope is v. The finite difference Δs/Δt with Δt = 0.01 s agrees to about 4 digits.`,
      advanced: 'Velocity is the limit of average velocity: v(t) = lim(Δt→0) [s(t + Δt) − s(t)]/Δt. Its sign gives direction; |v| is speed. The central difference [s(t+Δt) − s(t−Δt)]/(2Δt) has error O(Δt²).',
      tex: `\\textcolor{${tone.curve}}{v(t) = \\frac{ds}{dt}} = ${m.vtex}`,
    },
    {
      id: 'stop',
      label: reverses ? 'v = 0: stop and reverse' : 'Slowest moment',
      duration: 4.2,
      view: 'road',
      simple: reverses
        ? `At t = ${fmt(tStop, 3)} s the car stops for an instant — the velocity arrow vanishes — and then drives the other way. The acceleration is not zero, which is why it does not stay stopped.`
        : `This motion never stops (v keeps one sign). The slowest moment is t = ${fmt(tStop, 3)} s, where |v| = ${fmt(Math.abs(m.v(tStop)), 3)} m/s.`,
      math: reverses
        ? `v(${fmt(tStop, 3)}) = 0 while a(${fmt(tStop, 3)}) = ${fmt(m.a(tStop), 3)} m/s². The position graph has a horizontal tangent: s(${fmt(tStop, 3)}) = ${fmt(m.s(tStop), 4)} m is a local ${m.a(tStop) < 0 ? 'maximum' : 'minimum'}.`
        : `v never changes sign, so s(t) is monotonic and the odometer equals |displacement|.`,
      advanced: 'v = 0 alone does not mean a turnaround: v must change sign (e.g. s = t³ has v(0) = 0 but keeps moving forward). Here a ≠ 0 at the instant, so v changes sign and s has a local extremum (first-derivative test).',
      tex: `\\textcolor{${tone.curve}}{v = 0}\\ \\text{ but }\\ \\textcolor{${tone.value}}{a \\neq 0}`,
    },
    {
      id: 'acceleration',
      label: 'Acceleration a = dv/dt',
      duration: PASS + 0.8,
      simple: 'Now the amber arrow shows acceleration: how quickly the velocity changes. When the two arrows point the same way the car speeds up; when they point opposite ways it slows down.',
      math: `a(t) = dv/dt = d²s/dt² = ${m.atex.replace(/\\/g, '')}. On the velocity graph the amber tangent has slope a.`,
      advanced: 'a is the second derivative of s, so it measures the concavity of the position graph: a > 0 where s(t) curves upward, a < 0 where it curves downward. Speed increases exactly when v and a have the same sign.',
      tex: `\\textcolor{${tone.value}}{a(t) = \\frac{dv}{dt} = \\frac{d^2 s}{dt^2}} = ${m.atex}`,
    },
    {
      id: 'odometer',
      label: 'Odometer vs displacement',
      duration: 4,
      view: 'road',
      simple: `The blue arrow is the displacement: where the car ended up compared with where it started (${fmt(disp, 3)} m). The odometer counts every metre driven, forwards and backwards: ${fmt(total, 3)} m.`,
      math: `Displacement = s(T) − s(0) = ∫₀ᵀ v dt = ${fmt(disp, 4)} m. Distance = ∫₀ᵀ |v| dt = ${fmt(total, 4)} m (sum of |Δs| over the legs between stops).`,
      advanced: 'The two integrals differ only where v < 0. The odometer tape on the road is folded at each stop so every leg is visible; its total length is the distance travelled.',
      tex: `\\int_0^T \\textcolor{${tone.curve}}{v}\\,dt\\ \\text{ vs }\\ \\int_0^T \\textcolor{${tone.curve}}{|v|}\\,dt`,
    },
    {
      id: 'summary',
      label: 'The derivative chain',
      duration: 3.5,
      view: 'graphs',
      simple: 'Position, velocity and acceleration are one chain: each graph is the slope of the one above it.',
      math: `s(t) = ${m.name.replace(/^s = /, '')}  →  v = ds/dt  →  a = dv/dt. Integrating goes back up the chain (with the starting values s(0), v(0)).`,
      advanced: 'The chain continues: da/dt is called jerk. Going backwards needs initial conditions: v(t) = v(0) + ∫a dt and s(t) = s(0) + ∫v dt, which is exactly how a simulation would rebuild the motion from measured acceleration.',
      tex: `\\textcolor{${palette.blue}}{s} \\xrightarrow{d/dt} \\textcolor{${tone.curve}}{v} \\xrightarrow{d/dt} \\textcolor{${tone.value}}{a}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const forward = (t: number, a: number, b: number) => g.warp(phase(t, a, b))
  const tauAt = (t: number) => {
    if (t < S.position.start) return 0
    if (t < S.velocity.start) return forward(t, S.position.start + 0.2, S.position.end - 0.3)
    if (t < S.velocity.start + 0.8) return m.T * (1 - ease.inOut(phase(t, S.velocity.start, S.velocity.start + 0.8)))
    if (t < S.stop.start) return forward(t, S.velocity.start + 0.9, S.velocity.end - 0.3)
    if (t < S.acceleration.start) {
      const pre = Math.max(0, tStop - 0.45)
      if (t < S.stop.start + 1) return lerp(m.T, pre, ease.inOut(phase(t, S.stop.start, S.stop.start + 1)))
      return lerp(pre, tStop, ease.out(phase(t, S.stop.start + 1, S.stop.start + 2.6)))
    }
    if (t < S.acceleration.start + 0.7) return tStop * (1 - ease.inOut(phase(t, S.acceleration.start, S.acceleration.start + 0.7)))
    if (t < S.odometer.start) return forward(t, S.acceleration.start + 0.8, S.acceleration.end - 0.3)
    return m.T
  }
  const charts: Chart[] = [
    { title: 'Position s(t)', unit: 'm', xLabel: 't (s)', x: tauAt, series: [{ label: 's(t)', color: palette.blue, points: sample(m.s, 0, m.T, 160) }] },
    { title: 'Velocity v(t) = s′(t)', unit: 'm/s', xLabel: 't (s)', x: tauAt, series: [{ label: 'v(t)', color: tone.curve, points: sample(m.v, 0, m.T, 160) }] },
    { title: 'Acceleration a(t) = v′(t)', unit: 'm/s²', xLabel: 't (s)', x: tauAt, series: [{ label: 'a(t)', color: tone.value, points: sample(m.a, 0, m.T, 160) }] },
  ]
  return {
    duration: S.summary.end,
    stages,
    charts,
    at(t: number) {
      const tau = tauAt(t)
      const s = m.s(tau),
        v = m.v(tau),
        a = m.a(tau)
      const dt = 0.01
      const fd = (m.s(tau + dt) - m.s(tau - dt)) / (2 * dt)
      const odo = odometer(m, tau)
      const showV = t >= S.velocity.start
      const showA = t >= S.acceleration.start
      const stopped = Math.abs(v) < 0.02 * Math.max(g.vmax, 1e-9) || (t >= S.stop.start + 2.6 && t < S.acceleration.start && reverses)
      const values: Readout[] = [
        { label: 'Time t', value: tau, unit: 's', kind: 'model', digits: 3 },
        { label: 'Position s(t)', value: s, unit: 'm', kind: 'exact', digits: 4 },
      ]
      if (showV)
        values.push(
          { label: 'Velocity v = ds/dt', value: v, unit: 'm/s', kind: 'exact', digits: 4, emphasis: stopped },
          { label: 'Δs/Δt (Δt = 0.01 s)', value: fd, unit: 'm/s', kind: 'numerical', digits: 4 },
          { label: 'Speed |v|', value: Math.abs(v), unit: 'm/s', kind: 'exact', digits: 4 },
        )
      if (showA || (t >= S.stop.start && reverses)) values.push({ label: 'Acceleration a = dv/dt', value: a, unit: 'm/s²', kind: 'exact', digits: 4, emphasis: stopped && t >= S.stop.start && t < S.acceleration.start })
      values.push(
        { label: 'Displacement s − s(0)', value: s - s0, unit: 'm', kind: 'exact', digits: 4, emphasis: t >= S.odometer.start && t < S.summary.start },
        { label: 'Distance (odometer)', value: odo, unit: 'm', kind: 'exact', digits: 4, emphasis: t >= S.odometer.start && t < S.summary.start },
        { label: 'Wheel angle φ = (s − s₀)/r', value: (s - s0) / g.rMeters, unit: 'rad', kind: 'exact', digits: 3 },
        { label: 'Wheel radius r (scale)', value: g.rMeters, unit: 'm', kind: 'model', digits: 3 },
      )
      const T3 = tn(tau, 2)
      let tex = `s(${T3}) = ${m.sSub(T3)} = ${tn(s, 3)}\\,\\text{m}`
      const dir = Math.abs(v) < 1e-3 * Math.max(1, g.vmax) ? 'momentarily at rest' : v > 0 ? 'moving right (forward)' : 'moving left (reversing)'
      let note = t < S.position.start ? `Start: s(0) = ${fmt(s0, 3)} m. Position is the marker reading under the car.` : `t = ${fmt(tau, 2)} s: s = ${fmt(s, 3)} m, ${dir}.`
      if (showV) {
        tex = `v(${T3}) = ${m.vSub(T3)} = ${tn(v, 3)}\\,\\text{m/s}`
        if (t < S.velocity.start + 0.8) note = 'Rewinding time: the car retraces its path backwards.'
        else note = `v = ${fmt(v, 3)} m/s = slope of the s–t tangent; finite difference ${fmt(fd, 4)}. Car ${dir}.`
      }
      if (t >= S.stop.start && t < S.acceleration.start) {
        tex = `v(${tn(tau, 3)}) = ${tn(v, 4)},\\quad a(${tn(tau, 3)}) = ${m.aSub(tn(tau, 3))} = ${tn(a, 3)}`
        note = reverses
          ? t < S.stop.start + 2.6
            ? `Approaching t = ${fmt(tStop, 3)} s: the car slows down (v = ${fmt(v, 3)} m/s) because a = ${fmt(a, 3)} opposes v.`
            : `t = ${fmt(tStop, 3)} s: v = 0, the car is momentarily at rest — but a = ${fmt(a, 3)} m/s² ≠ 0, so it reverses.`
          : `Slowest moment t = ${fmt(tStop, 3)} s: |v| = ${fmt(Math.abs(v), 3)} m/s, never zero — no reversal.`
      }
      if (showA) {
        tex = `a(${T3}) = ${m.aSub(T3)} = ${tn(a, 3)}\\,\\text{m/s}^2`
        if (t < S.acceleration.start + 0.7) note = 'Rewinding to t = 0 for the acceleration pass.'
        else note = `a = ${fmt(a, 3)} m/s², v = ${fmt(v, 3)} m/s: ${Math.abs(a) < 1e-6 || Math.abs(v) < 1e-6 ? 'speed momentarily not changing' : a * v > 0 ? 'same sign — speeding up' : 'opposite signs — slowing down'}.`
      }
      if (t >= S.odometer.start) {
        tex = `\\Delta s = ${tn(s - s0, 3)}\\,\\text{m},\\qquad \\text{distance} = ${tn(odo, 3)}\\,\\text{m}`
        note = `Displacement ${fmt(s - s0, 4)} m, odometer ${fmt(odo, 4)} m${reverses ? ' — the backward legs count toward distance but subtract from displacement' : ' — equal, because the car never reversed'}.`
      }
      if (t >= S.summary.start) {
        tex = `s = ${m.tex},\\quad v = ${m.vtex},\\quad a = ${m.atex}`
        note = 'Each graph is the slope of the one above it: v = ds/dt, a = dv/dt.'
      }
      const inV = t >= S.velocity.start + 0.8 && t < S.stop.start
      const inA = t >= S.acceleration.start + 0.7 && t < S.odometer.start
      const data: MotionData = {
        g,
        tau,
        sDraw: t < S.position.start ? 0 : t < S.velocity.start ? tau : m.T,
        vDraw: t < S.velocity.start ? 0 : inV ? tau : t < S.stop.start ? 0 : m.T,
        aDraw: t < S.acceleration.start ? 0 : inA ? tau : t < S.odometer.start ? 0 : m.T,
        vArrow: ease.out(phase(t, S.velocity.start, S.velocity.start + 0.6)),
        aArrow: ease.out(phase(t, S.stop.start, S.stop.start + 0.6)),
        sTangent: (t >= S.velocity.start + 0.8 && t < S.acceleration.start) || t >= S.summary.start,
        vTangent: inA || t >= S.summary.start,
        stopMarks: t >= S.stop.start ? 1 : 0,
        odo: ease.out(phase(t, S.odometer.start, S.odometer.start + 0.8)),
      }
      return { values, tex, note, data }
    },
  }
}

export const motionDerivatives: Concept<MotionData> = {
  id: 'motion-derivatives',
  title: 'Position, velocity and acceleration',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'Read velocity and acceleration as derivatives of position by watching a car whose motion follows s(t), with arrows, rolling wheels and synchronized s, v and a graphs.',
  summary: 'A low-poly car drives along a marked road according to s(t), stopping and reversing where v = 0; velocity and acceleration arrows, tangent lines on live graphs and an odometer tape make the derivative chain concrete.',
  formula: 'v(t) = \\frac{ds}{dt},\\qquad a(t) = \\frac{dv}{dt} = \\frac{d^2 s}{dt^2}',
  expected: [
    'The car centre is at the road marker reading s(t) for the displayed t.',
    'The wheels turn by φ = (s − s₀)/r: forwards when s increases, backwards when it decreases.',
    'The velocity arrow has length ∝ v(t) = s′(t) and vanishes exactly when the car reverses.',
    'The tangent on the s–t graph has slope v; the tangent on the v–t graph has slope a.',
  ],
  related: ['derivative', 'projectile', 'riemann', 'limits'],
  keywords: [
    'velocity',
    'acceleration',
    'position',
    'displacement',
    'distance travelled',
    'odometer',
    'speed',
    'car',
    'moving car',
    'kinematics',
    'motion',
    'rate of change',
    'derivative',
    'second derivative',
    'ds/dt',
    'dv/dt',
    'reverse',
    'stops',
    'uniform acceleration',
    'rolling wheel',
    'tangent slope',
  ],
  params: [
    { key: 'motion', label: 'Position function', min: 0, max: 2, step: 1, value: 0, options: motionNames, group: 'Motion' },
    { key: 'v0', label: 'Initial velocity v₀ (uniform acceleration)', min: -4, max: 4, step: 0.1, value: -2, unit: 'm/s', group: 'Uniform acceleration' },
    { key: 'acc', label: 'Acceleration a (uniform acceleration)', min: -2, max: 2, step: 0.05, value: 1, unit: 'm/s²', group: 'Uniform acceleration' },
  ],
  views: {
    default: { position: [0.6, 3.7, 12.4], target: [0, 2.25, -0.9] },
    road: { position: [1.6, 2.5, 8.4], target: [0, 0.55, 0] },
    graphs: { position: [0.2, 3.3, 7.4], target: [0, 3.05, -2.3] },
    chase: { position: [-7.2, 1.7, 4.6], target: [0, 0.6, 0] },
  },
  environment: { ground: -0.09, radius: 7 },
  model: motionModel,
  scene(kit) {
    const v3 = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    // Road with edge lines, centre dashes, roadside distance posts.
    const road = kit.box(2 * ROAD_HALF + 0.4, 0.08, 1.9, kit.mat.matte('#2a3038', 0.92))
    road.position.set(0, -0.04, 0)
    road.name = 'road'
    const lineMat = kit.mat.matte('#d9dee6', 0.6)
    for (const z of [-0.88, 0.88]) kit.box(2 * ROAD_HALF + 0.4, 0.006, 0.04, lineMat).position.set(0, 0.003, z)
    const dashes = kit.instanced('box', kit.mat.matte('#c9a24a', 0.6), 40)
    dashes.castShadow = false
    let dc = 0
    for (let x = -ROAD_HALF; x <= ROAD_HALF; x += 0.6) setInstance(dashes, dc++, x, 0.004, -0.32, 0.3, 0.006, 0.035)
    dashes.count = dc
    const posts = kit.instanced('box', kit.mat.plastic('#e9edf3', 0.4), 32)
    posts.name = 'distancePosts'
    const postCaps = kit.instanced('box', kit.mat.plastic(tone.value, 0.3), 32)
    const ticks = kit.instanced('box', kit.mat.matte('#e6ebf2', 0.5), 32)
    ticks.castShadow = false
    const postLabels = Array.from({ length: 32 }, () => kit.label('', { kind: 'axis' }))
    const startLine = kit.box(0.04, 0.008, 1.7, kit.mat.glow(tone.value, 0.9))
    startLine.castShadow = false
    const startLabel = kit.label('start s(0)', { kind: 'label' })

    // Low-poly car: painted body, glass cabin, rubber tyres on metal rims.
    const car = kit.add(new THREE.Group())
    car.name = 'car'
    const paint = kit.mat.fresh('#e3474f', { roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 })
    const dark = kit.mat.matte('#1d2128', 0.7)
    const body = kit.box(1.04, 0.2, 0.5, paint, car)
    body.position.set(0, 0.27, 0)
    const nose = kit.box(0.34, 0.06, 0.46, paint, car)
    nose.position.set(0.32, 0.395, 0)
    nose.rotation.z = -0.16
    const cabin = kit.box(0.52, 0.22, 0.44, kit.mat.glass('#9fd3ff', 0.38), car)
    cabin.position.set(-0.08, 0.48, 0)
    cabin.castShadow = false
    const roof = kit.box(0.5, 0.035, 0.46, paint, car)
    roof.position.set(-0.09, 0.607, 0)
    for (const [x, z] of [
      [0.16, 0.21],
      [0.16, -0.21],
      [-0.32, 0.21],
      [-0.32, -0.21],
    ])
      kit.box(0.035, 0.22, 0.035, paint, car).position.set(x, 0.48, z)
    for (const z of [0.1, -0.1]) kit.box(0.14, 0.13, 0.14, kit.mat.matte('#3b4350', 0.8), car).position.set(-0.13, 0.43, z)
    kit.box(0.05, 0.08, 0.52, dark, car).position.set(0.535, 0.21, 0)
    kit.box(0.05, 0.08, 0.52, dark, car).position.set(-0.535, 0.21, 0)
    for (const z of [0.16, -0.16]) {
      kit.box(0.02, 0.05, 0.1, kit.mat.glow('#fff4d6'), car).position.set(0.522, 0.31, z)
      kit.box(0.02, 0.05, 0.1, kit.mat.glow('#ff4040'), car).position.set(-0.522, 0.31, z)
    }
    const tyreGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.09, kit.high ? 32 : 20)
    tyreGeo.rotateX(Math.PI / 2)
    const rimGeo = new THREE.CylinderGeometry(WHEEL_R * 0.6, WHEEL_R * 0.6, 0.1, kit.high ? 24 : 16)
    rimGeo.rotateX(Math.PI / 2)
    const rubber = kit.mat.matte('#15171b', 0.95)
    const rimMetal = kit.mat.metal('#cfd6df', 0.22)
    const wheels: THREE.Group[] = []
    for (const [x, z] of [
      [0.33, 0.27],
      [0.33, -0.27],
      [-0.33, 0.27],
      [-0.33, -0.27],
    ]) {
      const w = kit.add(new THREE.Group(), car)
      w.position.set(x, WHEEL_R, z)
      w.name = `wheel${wheels.length}`
      kit.mesh(tyreGeo, rubber, w)
      kit.mesh(rimGeo, rimMetal, w)
      const sz = Math.sign(z) * 0.052
      kit.box(WHEEL_R * 1.15, 0.026, 0.012, kit.mat.metal('#59626f', 0.3), w).position.set(0, 0, sz)
      kit.box(0.026, WHEEL_R * 1.15, 0.012, kit.mat.metal('#59626f', 0.3), w).position.set(0, 0, sz)
      wheels.push(w)
    }
    kit.inspect(body, () => ({ name: 'Car', lines: [`s = ${fmt(last.s, 4)} m`, `v = ${fmt(last.v, 4)} m/s`, `a = ${fmt(last.a, 4)} m/s²`, `wheel angle φ = ${fmt(last.phi, 3)} rad`] }))

    // Velocity and acceleration arrows above the car.
    const vArrow = kit.arrow(kit.mat.plastic(tone.curve, 0.25), { radius: 0.04, head: 0.22 })
    vArrow.group.name = 'velocityArrow'
    const aArrow = kit.arrow(kit.mat.plastic(tone.value, 0.25), { radius: 0.04, head: 0.22 })
    aArrow.group.name = 'accelerationArrow'
    const vLabel = kit.label('', { kind: 'value' })
    const aLabel = kit.label('', { kind: 'value' })
    const stopLabel = kit.label('', { kind: 'note' })

    // Displacement arrow and folded odometer tape on the road surface.
    const dispArrow = kit.arrow(kit.mat.plastic(palette.blue, 0.3), { radius: 0.035, head: 0.2 })
    const dispLabel = kit.label('', { kind: 'value' })
    const tape = kit.line(tone.curve, 3, { opacity: 0.9 })
    const odoLabel = kit.label('', { kind: 'value' })
    const stopPlates = [0, 1].map(() => {
      const p = kit.mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.012, 32), kit.mat.glow(tone.value, 0.55))
      p.castShadow = false
      return p
    })
    const stopPlateLabels = [0, 1].map(() => kit.label('', { kind: 'label' }))

    // Graph board: s(t), v(t), a(t) panels with ghost curves, live curves, playhead, dots and tangents.
    const ZB = -2.3
    const GX0 = -3.6,
      GX1 = 3.6
    backboard(kit, -4.35, 4.35, 0.85, 5.35, ZB - 0.02)
    const panels = [
      { key: 's', y0: 3.95, y1: 5.1, color: palette.blue, title: 's(t)  m' },
      { key: 'v', y0: 2.55, y1: 3.7, color: tone.curve, title: 'v(t)  m/s' },
      { key: 'a', y0: 1.15, y1: 2.3, color: tone.value, title: 'a(t)  m/s²' },
    ] as const
    const frame: number[] = []
    for (const p of panels) frame.push(GX0, p.y0, ZB, GX0, p.y1, ZB)
    segments(kit, frame, '#56627a', 1)
    const G = panels.map((p) => ({
      ...p,
      ghost: kit.line(p.color, 1.3, { dashed: true, opacity: 0.4 }),
      live: kit.line(p.color, 3),
      axis: kit.line('#56627a', 1.2),
      dot: kit.sphere(0.07, kit.mat.plastic(p.color, 0.2)),
      label: kit.label(p.title, { kind: 'label' }),
      value: kit.label('', { kind: 'value' }),
    }))
    G[0].dot.name = 'sDot'
    G[1].dot.name = 'vDot'
    const playhead = kit.line(palette.white, 1.2, { dashed: true, opacity: 0.7 })
    const sTan = kit.rod(kit.mat.glow(tone.curve, 0.95), 0.016)
    sTan.mesh.name = 'sTangent'
    const vTan = kit.rod(kit.mat.glow(tone.value, 0.95), 0.016)
    vTan.mesh.name = 'vTangent'
    const zeroRings = [0, 1, 2, 3].map(() => {
      const r = kit.mesh(new THREE.TorusGeometry(0.08, 0.016, 8, 28), kit.mat.glow(tone.value, 0.95))
      r.castShadow = false
      return r
    })
    const tLabel = kit.label('t (s)', { kind: 'axis' }).at(v3(GX1 + 0.35, panels[2].y0 - 0.05, ZB))

    let last = { s: 0, v: 0, a: 0, phi: 0 }
    let staticKey = ''
    return {
      update({ data: d }, _values, opts) {
        const g = d.g
        const { m, X, k } = g
        const tau = d.tau
        const s = m.s(tau),
          v = m.v(tau),
          a = m.a(tau)
        const phi = (s - g.s0) / g.rMeters
        last = { s, v, a, phi }

        // Distance markers (depend only on the motion's scale).
        const key = `${g.sMin}|${g.sMax}|${m.T}`
        if (key !== staticKey) {
          staticKey = key
          const lo = g.sc - ROAD_HALF / k,
            hi = g.sc + ROAD_HALF / k
          const marks = niceTicks(lo, hi, 9).filter((x) => X(x) > -ROAD_HALF + 0.1 && X(x) < ROAD_HALF - 0.1)
          marks.forEach((x, i) => {
            setInstance(posts, i, X(x), 0.2, -1.0, 0.05, 0.4, 0.05)
            setInstance(postCaps, i, X(x), 0.42, -1.0, 0.08, 0.05, 0.08)
            setInstance(ticks, i, X(x), 0.005, -0.72, 0.025, 0.006, 0.3)
            postLabels[i].set(`${fmt(x, 2)} m`).at(v3(X(x), 0.68, -1.0))
          })
          posts.count = postCaps.count = ticks.count = marks.length
          postLabels.forEach((l, i) => l.show(i < marks.length))
          for (const im of [posts, postCaps, ticks]) im.instanceMatrix.needsUpdate = true
        }
        startLine.position.set(X(g.s0), 0.004, 0)
        startLabel.at(v3(X(g.s0), 0.03, 1.62))

        // Car: centre at s(t); wheels roll without slipping.
        car.position.set(X(s), 0, 0.15)
        for (const w of wheels) w.rotation.z = -phi

        // Arrows.
        const kv = 1.5 / Math.max(g.vmax, 1e-9),
          ka = 1.3 / Math.max(g.amax, 1e-9)
        const cx = X(s)
        vArrow.group.visible = d.vArrow > 0 && Math.abs(v) * kv > 0.02
        // Arrows start above the roof; labels sit above each arrow's midpoint so they never meet the posts.
        vArrow.set(v3(cx, 0.92, 0.15), v3(cx + v * kv * d.vArrow, 0.92, 0.15))
        vLabel.show(d.vArrow > 0.5).set(`v = ${fmt(v, 2)} m/s`).at(v3(cx + (v * kv * d.vArrow) / 2, 1.07, 0.15))
        aArrow.group.visible = d.aArrow > 0 && Math.abs(a) * ka > 0.02
        aArrow.set(v3(cx, 1.32, 0.15), v3(cx + a * ka * d.aArrow, 1.32, 0.15))
        aLabel.show(d.aArrow > 0.5).set(`a = ${fmt(a, 2)} m/s²`).at(v3(cx + (a * ka * d.aArrow) / 2, 1.47, 0.15))
        const atRest = d.vArrow > 0 && Math.abs(v) < 0.02 * Math.max(g.vmax, 1e-9)
        stopLabel.show(atRest).set('v = 0  (momentarily at rest)').at(v3(cx, 1.78, 0.15))

        // Displacement and odometer tape (legs offset sideways, folded at each stop).
        const showRoad = tau > 1e-6
        dispArrow.group.visible = showRoad && Math.abs(s - g.s0) * k > 0.03
        dispArrow.set(v3(X(g.s0), 0.03, -0.6), v3(X(s), 0.03, -0.6))
        dispLabel.show(showRoad && (d.odo > 0.3 || opts.helpers)).set(`Δs = ${fmt(s - g.s0, 3)} m`).at(v3((X(g.s0) + X(s)) / 2, 0.2, -0.6))
        const tp: THREE.Vector3[] = []
        if (showRoad) {
          const n = 120
          for (let i = 0; i <= n; i++) {
            const t = (tau * i) / n
            const leg = m.zeros.filter((z) => z < t).length
            tp.push(v3(X(m.s(t)), 0.012, 0.55 + 0.12 * leg))
          }
        }
        tape.set(tp)
        tape.material.linewidth = 2.5 + 2 * d.odo
        const odo = odometer(m, tau)
        odoLabel.show(showRoad).set(`odometer ${fmt(odo, 3)} m`).at(v3(X(s), 0.03, 1.3))
        stopPlates.forEach((p, i) => {
          const z = m.zeros[i]
          const show = d.stopMarks > 0 && z !== undefined && z <= tau + 1e-9
          p.visible = show
          stopPlateLabels[i].show(show && opts.helpers)
          if (z !== undefined) {
            p.position.set(X(m.s(z)), 0.008, 0.15)
            stopPlateLabels[i].set(`v = 0 at t = ${fmt(z, 2)} s`).at(v3(X(m.s(z)), 0.05, 0.95 + 0.0 * i))
          }
        })

        // Graphs.
        const GX = (t: number) => GX0 + ((GX1 - GX0) * t) / m.T
        const pad = (lo: number, hi: number): [number, number] => {
          const r = Math.max(hi - lo, 1e-6)
          return [lo - 0.1 * r, hi + 0.1 * r]
        }
        const ranges: [number, number][] = [pad(g.sMin, g.sMax), pad(-Math.max(g.vmax, 1e-6), Math.max(g.vmax, 1e-6)), pad(-Math.max(g.amax, 0.5), Math.max(g.amax, 0.5))]
        const fns = [m.s, m.v, m.a]
        const draws = [d.sDraw, d.vDraw, d.aDraw]
        const GY = (i: number, y: number) => {
          const [lo, hi] = ranges[i]
          return G[i].y0 + ((G[i].y1 - G[i].y0) * (y - lo)) / (hi - lo)
        }
        G.forEach((p, i) => {
          const pts = (t1: number) => Array.from({ length: 121 }, (_, j) => v3(GX((t1 * j) / 120), GY(i, fns[i]((t1 * j) / 120)), ZB + 0.01))
          p.ghost.set(opts.helpers ? pts(m.T) : [])
          p.live.set(draws[i] > 1e-6 ? pts(draws[i]) : [])
          const [lo, hi] = ranges[i]
          const yAxis = lo <= 0 && hi >= 0 ? GY(i, 0) : p.y0
          p.axis.set([v3(GX0, yAxis, ZB + 0.005), v3(GX1 + 0.15, yAxis, ZB + 0.005)])
          p.label.at(v3(GX0 - 0.05, p.y1 + 0.02, ZB + 0.02))
          const active = draws[i] > 1e-6 && tau <= draws[i] + 1e-9
          p.dot.visible = active
          const y = fns[i](tau)
          p.dot.position.set(GX(tau), GY(i, y), ZB + 0.03)
          p.value.show(active).set(fmt(y, 3)).at(v3(GX(tau) + 0.45, GY(i, y) + 0.2, ZB + 0.05))
        })
        playhead.set(tau > 0 || d.sDraw > 0 ? [v3(GX(tau), panels[2].y0, ZB + 0.02), v3(GX(tau), panels[0].y1, ZB + 0.02)] : [])
        // Tangents: slope in scene units = derivative × (panel scale / time scale).
        const tanAt = (i: number, slope: number) => {
          const [lo, hi] = ranges[i]
          const sy = (G[i].y1 - G[i].y0) / (hi - lo),
            sx = (GX1 - GX0) / m.T
          const dir = v3(sx, slope * sy, 0).normalize().multiplyScalar(0.6)
          const c = v3(GX(tau), GY(i, fns[i](tau)), ZB + 0.04)
          return [c.clone().sub(dir), c.clone().add(dir)] as const
        }
        sTan.mesh.visible = d.sTangent
        if (d.sTangent) sTan.set(...tanAt(0, v))
        vTan.mesh.visible = d.vTangent
        if (d.vTangent) vTan.set(...tanAt(1, a))
        zeroRings.forEach((r, j) => {
          const z = m.zeros[j % 2]
          const onS = j < 2
          const show = z !== undefined && d.vDraw >= z && (onS || d.vDraw > 0)
          r.visible = show
          if (z !== undefined) r.position.set(GX(z), onS ? GY(0, m.s(z)) : GY(1, 0), ZB + 0.03)
        })
        tLabel.show(true)
      },
    }
  },
}

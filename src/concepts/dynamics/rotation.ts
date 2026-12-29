import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { momentOfInertia, spinUp, stringDrive, wheelShapes } from '../../simulations/rotation'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { arc, C, labelled, series, speedText } from './common'

export const ROT_LEAD = 3
export const SR = 2.2 // scene units per metre for the apparatus
export const AXLE_Y = 2.05
export const DROP = 0.62 // physical drop height of the hanging mass (m)
const WHEEL_T = 0.12
const PAD_Y = 0.05
export const drives = ['Falling mass on a string', 'Applied torque'] as const

type Wheel = { I: number; alpha: number; tOff: number; torque: number; tension: number; accel: number; shape: number; at: (t: number) => { theta: number; omega: number; alpha: number } }
export type RotationData = {
  compare: boolean
  drive: number
  R: number
  r: number
  rp: number
  mh: number
  A: { theta: number; omega: number; alpha: number; drop: number; landed: boolean; torqueOn: boolean; shape: number; I: number; T: number }
  B: { theta: number; omega: number; alpha: number; drop: number; landed: boolean; torqueOn: boolean; shape: number; I: number; T: number } | null
  kw: number
  ka: number
  kf: number
  g: number
  tau: number
  setup: number
}

export const wheelX = (compare: boolean, i: number) => (compare ? (i ? 1.55 : -1.55) : 0)

export function rotationModel(v: Values) {
  const compare = v.compare === 1
  const drive = v.drive
  const rp = Math.min(v.rp, v.R - 0.03)
  const g = v.g
  const make = (shape: number): Omit<Wheel, 'tOff' | 'at'> => {
    const I = momentOfInertia(shape, v.M, v.R, v.mp, rp)
    if (drive === 0) {
      const d = stringDrive(I, v.mh, v.r, g)
      return { I, alpha: d.alpha, torque: d.torque, tension: d.tension, accel: d.accel, shape }
    }
    return { I, alpha: v.tau / I, torque: v.tau, tension: 0, accel: 0, shape }
  }
  const a0 = make(v.shape)
  const b0 = compare ? make(v.shapeB) : null
  const alphaMax = Math.max(a0.alpha, b0?.alpha ?? 0)
  const tOn = Math.min(6, 18 / alphaMax)
  const tOffOf = (w: Omit<Wheel, 'tOff' | 'at'>) => (drive === 0 ? Math.sqrt((2 * DROP) / w.accel) : tOn)
  const finish = (w: Omit<Wheel, 'tOff' | 'at'>): Wheel => {
    const tOff = tOffOf(w)
    return { ...w, tOff, at: spinUp(w.alpha, tOff) }
  }
  const A = finish(a0)
  const B = b0 ? finish(b0) : null
  const t1 = Math.max(A.tOff, B?.tOff ?? 0)
  let r = 1
  while (t1 / r < 7 && r > 1 / 64) r /= 2
  while (t1 / r > 22 && r < 8) r *= 2
  const coast = Math.max(10, 20.5 - ROT_LEAD - t1 / r)
  const LEAD = ROT_LEAD
  const S1 = t1 / r
  const duration = LEAD + S1 + coast
  const tauEnd = t1 + coast * r
  const tauOf = (t: number) => Math.max(0, t - LEAD) * r
  const omegaMax = Math.max(A.alpha * A.tOff, B ? B.alpha * B.tOff : 0, 1e-6)
  const name = (w: Wheel) => wheelShapes[w.shape]
  const Iformula = (shape: number) => (shape === 1 ? 'MR²' : shape === 2 ? '½MR² + 4m_p r_p²' : '½MR²')
  const drop = (w: Wheel, tau: number) => (drive === 0 ? Math.min(DROP, v.r * w.at(tau).theta) : 0)
  const ratio = B ? A.I / B.I : 1
  const torqueText = drive === 0 ? `τ = rT, with string tension T = mgI/(I + mr²) = ${fmt(A.tension, 4)} N, so τ = ${fmt(A.torque, 4)} N·m` : `τ = ${fmt(v.tau, 3)} N·m applied for ${fmt(tOn, 2)} s`
  const b = [LEAD, LEAD + 0.24 * S1, LEAD + 0.6 * S1, LEAD + S1, LEAD + S1 + 3.6, LEAD + S1 + 6.8]
  const texts = [
    {
      id: 'setup',
      label: 'Flywheel and its moment of inertia',
      simple: `A steel flywheel (${name(A)}) turns on a ball-bearing axle. How hard it is to spin up depends not just on its mass but on how far that mass sits from the axle.`,
      math: `I = ${Iformula(A.shape)} = ${fmt(A.I, 5)} kg·m² for M = ${fmt(v.M, 2)} kg, R = ${fmt(v.R, 3)} m${A.shape === 2 ? `, four ${fmt(v.mp, 2)} kg masses at r_p = ${fmt(rp, 3)} m` : ''}.${B ? ` Wheel B (${name(B)}): I = ${fmt(B.I, 5)} kg·m².` : ''}`,
      advanced: 'I = ∫ r² dm about the axle. A thin ring puts all its mass at R (I = MR²); a uniform disc spreads it from 0 to R, ∫₀ᴿ r²·(2M r/R²) dr = ½MR². Point masses add mᵢrᵢ² each. Spokes, hub and axle are treated as massless here; real flywheels add their contributions the same way.',
      tex: `I = \\textstyle\\sum m_i r_i^2 = \\textcolor{${palette.violet}}{${A.shape === 1 ? 'MR^2' : A.shape === 2 ? '\\tfrac12MR^2 + 4m_pr_p^2' : '\\tfrac12 MR^2'}}`,
      view: 'default',
    },
    {
      id: 'torque',
      label: drive === 0 ? 'Torque from the falling mass: τ = rT' : 'Applying a torque τ',
      simple: drive === 0 ? 'The hanging mass pulls the string, the string pulls the rim of the hub, and that off-centre pull twists the wheel.' : 'A constant twisting effort (torque) is applied to the axle.',
      math: `${torqueText}. Angular acceleration α = τ/I = ${fmt(A.alpha, 4)} rad/s².`,
      advanced:
        drive === 0
          ? `Three equations: mg − T = ma (mass), Tr = Iα (wheel), a = rα (string does not slip). Eliminating gives α = mgr/(I + mr²) = ${fmt(A.alpha, 4)} rad/s² and a = ${fmt(A.accel, 5)} m/s² ≪ g. The tension is a little less than the weight mg = ${fmt(v.mh * g, 4)} N because the mass is accelerating down.`
          : 'Torque is the rotational analogue of force: τ = r × F. Only the component of force perpendicular to the radius twists the wheel.',
      tex: `\\textcolor{${palette.amber}}{\\tau = rT}\\;\\Rightarrow\\;\\alpha = \\frac{\\tau}{I}`,
      view: 'close',
    },
    {
      id: 'spinup',
      label: 'α constant: ω grows linearly',
      simple: 'Because the torque stays the same, the wheel gains the same amount of spin every second. The arrow along the axle (right-hand rule) grows steadily.',
      math: `ω(t) = αt and θ(t) = ½αt². Curl the fingers of your right hand with the rotation: the thumb points along +z, the direction of the ω vector.`,
      advanced: 'These are the rotational versions of v = at and x = ½at². They hold because I and τ are constant: a rigid wheel about a fixed axis, constant string tension (the mass accelerates uniformly), no bearing friction.',
      tex: `\\textcolor{${C.velocity}}{\\omega = \\alpha t},\\quad \\theta = \\tfrac12\\alpha t^2`,
      view: 'default',
    },
    {
      id: 'compare',
      label: B ? 'Same torque, different I' : 'θ grows quadratically',
      simple: B
        ? `Wheel B (${name(B)}) has ${B.I > A.I ? 'more' : 'less'} rotational inertia, so it spins up ${B.I > A.I ? 'more slowly' : 'faster'}${drive === 0 ? ' (its mass also falls more slowly)' : ''}.`
        : 'The angle turned grows like the square of time: twice the time, four times the angle. The marker on the rim makes this visible.',
      math: B
        ? `I_A/I_B = ${fmt(ratio, 4)}. ${drive === 1 ? `With the same τ, α_B/α_A = I_A/I_B = ${fmt(B.alpha / A.alpha, 4)}.` : `With a falling mass the torques differ slightly (T depends on I): α_A = ${fmt(A.alpha, 4)}, α_B = ${fmt(B.alpha, 4)} rad/s².`}`
        : `After ${fmt(A.tOff / 2, 2)} s θ = ${fmt(A.at(A.tOff / 2).theta, 3)} rad; after ${fmt(A.tOff, 2)} s θ = ${fmt(A.at(A.tOff).theta, 3)} rad — four times as much.`,
      advanced: B
        ? 'Moment of inertia is to rotation what mass is to translation. Moving the same mass outward (disc → ring, or point masses further out) raises I quadratically in radius and lowers α for a given torque.'
        : 'The rim marker’s arc length is s = Rθ, its speed v = Rω and its tangential acceleration a_t = Rα; every point of the wheel shares the same θ, ω and α.',
      tex: B ? `\\frac{\\alpha_B}{\\alpha_A} = \\frac{\\textcolor{${palette.violet}}{I_A}}{\\textcolor{${palette.violet}}{I_B}}\\;(\\text{same }\\tau)` : `\\textcolor{${palette.amber}}{\\theta(2t) = 4\\,\\theta(t)}`,
      view: 'default',
    },
    {
      id: 'coast',
      label: drive === 0 ? 'Mass lands: free coasting' : 'Torque removed: free coasting',
      simple: 'Once the pull stops, nothing twists the wheel any more, so it keeps turning at a steady rate: rotational inertia.',
      math: `τ = 0 ⇒ α = 0 ⇒ ω stays at αt_off = ${fmt(A.alpha * A.tOff, 4)} rad/s${B ? ` (B: ${fmt(B.alpha * B.tOff, 4)} rad/s)` : ''}; θ then grows linearly.`,
      advanced: `Angular momentum L = Iω is conserved when no external torque acts. ${drive === 0 ? 'Here the string is assumed to slip off the hub when the mass lands (no jerk). ' : ''}Real flywheels slow down because of bearing friction and air drag, which are neglected.`,
      tex: `\\tau = 0 \\Rightarrow \\textcolor{${C.velocity}}{L = I\\omega = \\text{const}}`,
      view: 'default',
    },
    {
      id: 'energy',
      label: 'Rotational kinetic energy',
      simple: drive === 0 ? 'The falling mass gives up potential energy. Most of it ends up in the spinning wheel, a little in the moving mass.' : 'The work done by the torque is stored as rotational kinetic energy.',
      math:
        drive === 0
          ? `mgh = ½Iω² + ½mv²: ${fmt(v.mh * g * DROP, 4)} J = ${fmt(0.5 * A.I * (A.alpha * A.tOff) ** 2, 4)} + ${fmt(0.5 * v.mh * (A.accel * A.tOff) ** 2, 4)} J.`
          : `Work W = τθ = ${fmt(v.tau * A.at(A.tOff).theta, 4)} J = ½Iω² = ${fmt(0.5 * A.I * (A.alpha * A.tOff) ** 2, 4)} J.`,
      advanced: 'KE_rot = Σ½mᵢvᵢ² = Σ½mᵢ(rᵢω)² = ½Iω². The work–energy theorem for rotation is W = ∫τ dθ = ΔKE_rot, the analogue of ∫F dx.',
      tex: `\\textcolor{${palette.teal}}{KE_{rot} = \\tfrac12 I\\omega^2},\\quad W = \\tau\\,\\theta`,
      view: 'energy',
    },
    {
      id: 'summary',
      label: "Newton's second law for rotation",
      simple: 'Torque plays the role of force, moment of inertia the role of mass, and angular acceleration the role of acceleration.',
      math: 'F = ma ↔ τ = Iα;  v = at ↔ ω = αt;  x = ½at² ↔ θ = ½αt²;  ½mv² ↔ ½Iω²;  p = mv ↔ L = Iω.',
      advanced: 'For a rigid body about a fixed axis these follow from summing F = ma over every mass element and taking moments. For rotation about a moving or non-principal axis, I becomes a tensor and L need not be parallel to ω.',
      tex: `\\textcolor{${palette.amber}}{\\tau} = \\textcolor{${palette.violet}}{I}\\,\\textcolor{${C.tangential}}{\\alpha}`,
      view: 'default',
    },
  ]
  const stages = sequence(texts.map((x, i) => ({ ...x, duration: (i === 0 ? b[0] : (b[i] ?? duration) - b[i - 1]) })))
  stages[stages.length - 1] = { ...stages[stages.length - 1], end: duration }
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const state = (w: Wheel, tau: number) => {
    const s = w.at(tau)
    return { ...s, drop: drop(w, tau), landed: tau >= w.tOff, torqueOn: tau < w.tOff, shape: w.shape, I: w.I, T: drive === 0 && tau < w.tOff ? w.tension : 0 }
  }
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Angular velocity ω(t)',
        unit: 'rad/s',
        xLabel: 't (s)',
        x: tauOf,
        series: [{ label: 'ω A', color: C.velocity, points: series((t) => A.at(t).omega, tauEnd, 200) }, ...(B ? [{ label: 'ω B', color: palette.violet, points: series((t) => B.at(t).omega, tauEnd, 200) }] : [])],
      },
      {
        title: 'Angle θ(t)',
        unit: 'rad',
        xLabel: 't (s)',
        x: tauOf,
        series: [{ label: 'θ A', color: palette.teal, points: series((t) => A.at(t).theta, tauEnd, 200) }, ...(B ? [{ label: 'θ B', color: palette.rose, points: series((t) => B.at(t).theta, tauEnd, 200) }] : [])],
      },
    ],
    at(t: number) {
      const tau = tauOf(t)
      const a = state(A, tau)
      const bs = B ? state(B, tau) : null
      const landA = Math.abs(tau - A.tOff) < 0.35 * r
      const landB = !!B && Math.abs(tau - B.tOff) < 0.35 * r
      const values: Readout[] = [
        { label: 't', value: tau, unit: 's', kind: 'model', digits: 3 },
        { label: 'θ A', value: a.theta, unit: 'rad', kind: 'exact', digits: 4 },
        { label: 'revolutions A', value: a.theta / (2 * Math.PI), unit: 'rev', kind: 'exact', digits: 3 },
        { label: 'ω A', value: a.omega, unit: 'rad/s', kind: 'exact', digits: 4, emphasis: landA },
        { label: 'α A = τ/I', value: a.alpha, unit: 'rad/s²', kind: 'exact', digits: 4, emphasis: landA },
        { label: 'I A', value: A.I, unit: 'kg·m²', kind: 'exact', digits: 5 },
        { label: 'τ A', value: a.torqueOn ? A.torque : 0, unit: 'N·m', kind: drive === 0 ? 'exact' : 'model', digits: 4 },
        { label: 'KE_rot A = ½Iω²', value: 0.5 * A.I * a.omega ** 2, unit: 'J', kind: 'exact', digits: 4 },
      ]
      if (drive === 0)
        values.push(
          { label: 'String tension T', value: a.T, unit: 'N', kind: 'exact', digits: 4 },
          { label: 'Mass drop (of 0.62 m)', value: a.drop, unit: 'm', kind: 'exact', digits: 4 },
          { label: 'mg·drop', value: v.mh * g * a.drop, unit: 'J', kind: 'exact', digits: 4 },
          { label: '½Iω² + ½mv²', value: 0.5 * A.I * a.omega ** 2 + (a.landed ? 0 : 0.5 * v.mh * (v.r * a.omega) ** 2), unit: 'J', kind: 'exact', digits: 4 },
        )
      if (B && bs)
        values.push(
          { label: 'θ B', value: bs.theta, unit: 'rad', kind: 'exact', digits: 4 },
          { label: 'ω B', value: bs.omega, unit: 'rad/s', kind: 'exact', digits: 4, emphasis: landB },
          { label: 'α B', value: bs.alpha, unit: 'rad/s²', kind: 'exact', digits: 4, emphasis: landB },
          { label: 'I B', value: B.I, unit: 'kg·m²', kind: 'exact', digits: 5 },
          { label: 'I A / I B', value: ratio, kind: 'exact', digits: 4 },
        )
      values.push({ label: 'Drive', value: drives[drive], kind: 'model' })
      let tex: string
      if (t < LEAD) tex = `I = ${tn(A.I, 5)}\\,\\text{kg·m}^2,\\;\\alpha = \\frac{${tn(A.torque, 4)}}{${tn(A.I, 5)}} = ${tn(A.alpha, 4)}\\,\\text{rad/s}^2`
      else if (t >= S.energy.start && t < S.summary.start) tex = `KE_{rot} = \\tfrac12(${tn(A.I, 5)})(${tn(a.omega, 3)})^2 = ${tn(0.5 * A.I * a.omega ** 2, 4)}\\,\\text{J}`
      else if (a.torqueOn) tex = `\\omega = \\alpha t = ${tn(A.alpha, 4)}(${tn(tau, 3)}) = ${tn(a.omega, 4)},\\;\\theta = \\tfrac12\\alpha t^2 = ${tn(a.theta, 3)}\\,\\text{rad}`
      else tex = `\\omega = ${tn(a.omega, 4)}\\,\\text{rad/s (const)},\\; \\theta = ${tn(a.theta, 3)}\\,\\text{rad}`
      let note: string
      if (t < LEAD) note = `${drive === 0 ? `A ${fmt(v.mh, 2)} kg mass hangs from a string wound on a ${fmt(v.r * 100, 1)} cm hub.` : `A torque of ${fmt(v.tau, 2)} N·m is about to be applied.`} I = ${fmt(A.I, 4)} kg·m²${B ? `; wheel B: ${fmt(B.I, 4)} kg·m²` : ''}.`
      else if (landA || landB) {
        const w = landA ? 'A' : 'B'
        const om = landA ? a.omega : bs!.omega
        note = `${drive === 0 ? `Mass ${w} lands: the string slips off and the torque stops` : `Torque on wheel ${w} switched off`} — ω${w} stays ${fmt(om, 3)} rad/s from now on.`
      } else if (t >= S.energy.start && t < S.summary.start) note = drive === 0 ? `Energy check: mg·drop = ${fmt(v.mh * g * a.drop, 4)} J went into ½Iω² = ${fmt(0.5 * A.I * a.omega ** 2, 4)} J plus the mass's ${fmt(a.landed ? 0.5 * v.mh * (A.accel * A.tOff) ** 2 : 0.5 * v.mh * (v.r * a.omega) ** 2, 4)} J.` : `Rotational KE ½Iω² = ${fmt(0.5 * A.I * a.omega ** 2, 4)} J = work τθ done while the torque acted.`
      else if (a.torqueOn) note = `Spinning up: α = ${fmt(A.alpha, 3)} rad/s², ω = ${fmt(a.omega, 3)} rad/s, ${fmt(a.theta / (2 * Math.PI), 2)} rev so far${B && bs ? `; B: ω = ${fmt(bs.omega, 3)} rad/s` : ''} (${speedText(r)}).`
      else note = `Coasting at ω = ${fmt(a.omega, 3)} rad/s: no torque, so α = 0 and L = Iω = ${fmt(A.I * a.omega, 4)} kg·m²/s is constant.`
      const data: RotationData = {
        compare,
        drive,
        R: v.R,
        r: v.r,
        rp,
        mh: v.mh,
        A: a,
        B: bs,
        kw: 1.25 / omegaMax,
        ka: 0.9 / alphaMax,
        kf: 0.75 / (v.mh * g),
        g,
        tau,
        setup: ease.out(phase(t, 0, 1.2)),
      }
      return { values, tex, note, data }
    },
  }
}

export const rotationConcept: Concept<RotationData> = {
  id: 'rotational-motion',
  title: 'Rotational motion: torque, moment of inertia and τ = Iα',
  category: 'Classical Mechanics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'See a torque produce a constant angular acceleration α = τ/I, compare wheels with different moments of inertia, and follow θ, ω and rotational kinetic energy.',
  summary: 'A heavy steel flywheel on a bearing is spun up by a falling mass on a string (or an applied torque). Spokes turn by exactly θ(t) = ½αt², the ω vector grows along the axle, and a second wheel with a different I runs alongside.',
  formula: '\\tau = I\\alpha,\\qquad \\theta = \\tfrac12\\alpha t^2,\\quad \\omega = \\alpha t',
  expected: [
    'The wheel and its spokes are rotated by exactly θ(t) = ½αt² while the torque acts, then by a linearly growing angle.',
    'α = τ/I; with the falling mass α = mgr/(I + mr²).',
    'The ω arrow lies along the axle (right-hand rule) with length ∝ ω; it stops growing when the torque stops.',
    'The wheel with the larger moment of inertia spins up more slowly under the same torque.',
  ],
  related: ['circular-motion', 'collisions', 'spring-mass'],
  keywords: [
    'rotation',
    'rotational motion',
    'torque',
    'moment of inertia',
    'flywheel',
    'wheel',
    'angular acceleration',
    'angular velocity',
    'angular momentum',
    'right hand rule',
    'spin',
    'disc',
    'ring',
    'rotational kinetic energy',
    'pulley',
    'falling mass',
    'tau = I alpha',
  ],
  params: [
    { key: 'shape', label: 'Wheel A shape', min: 0, max: 2, step: 1, value: 0, options: [...wheelShapes], group: 'Wheel' },
    { key: 'M', label: 'Wheel mass M', min: 0.5, max: 10, step: 0.1, value: 4, unit: 'kg', group: 'Wheel' },
    { key: 'R', label: 'Wheel radius R', min: 0.15, max: 0.5, step: 0.01, value: 0.36, unit: 'm', group: 'Wheel' },
    { key: 'mp', label: 'Point mass (each of 4)', min: 0.05, max: 1.5, step: 0.05, value: 0.4, unit: 'kg', group: 'Wheel' },
    { key: 'rp', label: 'Point-mass radius', min: 0.05, max: 0.47, step: 0.01, value: 0.28, unit: 'm', group: 'Wheel' },
    { key: 'compare', label: 'Compare with wheel B', min: 0, max: 1, step: 1, value: 1, options: ['Off', 'On'], group: 'Comparison' },
    { key: 'shapeB', label: 'Wheel B shape (same M, R)', min: 0, max: 2, step: 1, value: 1, options: [...wheelShapes], group: 'Comparison' },
    { key: 'drive', label: 'Drive', min: 0, max: 1, step: 1, value: 0, options: [...drives], group: 'Drive' },
    { key: 'mh', label: 'Hanging mass m', min: 0.05, max: 2, step: 0.05, value: 0.4, unit: 'kg', group: 'Drive' },
    { key: 'r', label: 'Hub radius r', min: 0.02, max: 0.12, step: 0.005, value: 0.06, unit: 'm', group: 'Drive' },
    { key: 'tau', label: 'Applied torque τ', min: 0.02, max: 3, step: 0.01, value: 0.4, unit: 'N·m', group: 'Drive' },
    { key: 'g', label: 'Gravity', min: 1.6, max: 25, step: 0.01, value: 9.81, unit: 'm/s²', group: 'Drive' },
  ],
  views: {
    default: { position: [2.2, 2.55, 8.3], target: [0, 1.6, 0] },
    close: { position: [1.4, 2.3, 4.6], target: [-0.9, 1.6, 0.2] },
    energy: { position: [-2.4, 2.4, 6.6], target: [0.2, 1.3, 0] },
  },
  environment: { ground: 0, radius: 6 },
  rebuild: ['shape', 'shapeB', 'compare', 'drive'],
  model: rotationModel,
  scene(kit, values) {
    const compare = values.compare === 1
    const drive = values.drive
    const steel = kit.mat.metal('#aeb6c1', 0.24)
    const dark = kit.mat.metal(C.darkSteel, 0.42)
    const base = kit.box(compare ? 6.4 : 3.2, 0.06, 1.7, kit.mat.metal('#2b313a', 0.5))
    base.position.set(0, 0.03, -0.25)
    const zPed = -(WHEEL_T / 2 + 0.24)
    const zFront = WHEEL_T / 2 + 0.44
    const zStr = WHEEL_T / 2 + 0.11

    const build = (i: number, shape: number) => {
      const x0 = wheelX(compare, i)
      const ped = kit.box(0.2, AXLE_Y - 0.06, 0.16, kit.mat.metal('#59616d', 0.4))
      ped.position.set(x0, (AXLE_Y - 0.06) / 2 + 0.06, zPed)
      const foot = kit.box(0.6, 0.05, 0.46, dark)
      foot.position.set(x0, 0.085, zPed)
      const bearing = kit.mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 28), dark)
      bearing.rotation.x = Math.PI / 2
      bearing.position.set(x0, AXLE_Y, zPed)
      const axle = kit.rod(kit.mat.metal('#e3e7ec', 0.12), 0.03)
      axle.set(kit.v(x0, AXLE_Y, zPed - 0.12), kit.v(x0, AXLE_Y, zFront))
      const spin = kit.add(new THREE.Group())
      spin.name = i ? 'wheelB' : 'wheelA'
      spin.position.set(x0, AXLE_Y, 0)
      const body = kit.add(new THREE.Group(), spin) // scaled by R
      const metal = kit.mat.metal(i ? '#9aa6b6' : '#b7bec8', 0.26)
      const spokes: THREE.Mesh[] = []
      if (shape === 1) {
        const ring = new THREE.Shape()
        ring.absarc(0, 0, 1, 0, Math.PI * 2, false)
        const hole = new THREE.Path()
        hole.absarc(0, 0, 0.86, 0, Math.PI * 2, true)
        ring.holes.push(hole)
        const rim = kit.mesh(new THREE.ExtrudeGeometry(ring, { depth: WHEEL_T, bevelEnabled: false, curveSegments: kit.high ? 64 : 32 }), metal, body)
        rim.position.z = -WHEEL_T / 2
        for (let k = 0; k < 6; k++) {
          const sp = kit.box(0.82, 0.045, 0.035, steel, body)
          const a = (k * Math.PI) / 3
          sp.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0)
          sp.rotation.z = a
          spokes.push(sp)
        }
      } else {
        const disc = kit.mesh(new THREE.CylinderGeometry(1, 1, shape === 2 ? WHEEL_T * 0.55 : WHEEL_T, kit.high ? 72 : 40), metal, body)
        disc.rotation.x = Math.PI / 2
        for (let k = 0; k < 6; k++) {
          const sp = kit.box(0.78, 0.022, 0.01, kit.mat.metal('#5d6672', 0.4), body)
          const a = (k * Math.PI) / 3 + Math.PI / 6
          sp.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, (shape === 2 ? WHEEL_T * 0.55 : WHEEL_T) / 2 + 0.003)
          sp.rotation.z = a
          spokes.push(sp)
        }
      }
      spokes.forEach((sp, k) => (sp.name = `spoke${i ? 'B' : 'A'}${k}`))
      const masses: THREE.Mesh[] = []
      if (shape === 2)
        for (let k = 0; k < 4; k++) {
          const pm = kit.mesh(new THREE.CylinderGeometry(1, 1, 1, 24), kit.mat.metal(C.brass, 0.25), spin)
          pm.rotation.x = Math.PI / 2
          masses.push(pm)
        }
      const hub = kit.mesh(new THREE.CylinderGeometry(1, 1, 0.2, 28), kit.mat.metal('#3b424d', 0.35), spin)
      hub.rotation.x = Math.PI / 2
      const flangeA = kit.mesh(new THREE.CylinderGeometry(1, 1, 0.02, 28), dark, spin)
      flangeA.rotation.x = Math.PI / 2
      const flangeB = kit.mesh(new THREE.CylinderGeometry(1, 1, 0.02, 28), dark, spin)
      flangeB.rotation.x = Math.PI / 2
      const wound = kit.mesh(new THREE.CylinderGeometry(1, 1, 0.14, 28), kit.mat.matte('#d8cfb8', 0.8), spin)
      wound.rotation.x = Math.PI / 2
      const marker = kit.box(0.07, 0.07, WHEEL_T + 0.02, kit.mat.plastic(palette.amber, 0.3), spin)
      marker.name = i ? 'markerB' : 'markerA'
      const pointer = kit.mesh(new THREE.ConeGeometry(0.05, 0.13, 16), kit.mat.glow(palette.white))
      pointer.rotation.x = Math.PI
      const arcLine = kit.line(palette.amber, 3)
      const arcLabel = kit.label('', { kind: 'value' })
      const tag = kit.label(i ? 'B' : 'A', { kind: 'label' })
      const w = labelled(kit, C.velocity, 'ω', { radius: 0.035, head: 0.18 })
      w.arrow.group.name = i ? 'omegaB' : 'omegaA'
      const al = labelled(kit, C.tangential, 'α', { radius: 0.022, head: 0.13 })
      // Right-hand-rule curl around the axle tip.
      const curl = kit.add(new THREE.Group())
      const curlPts = arc(kit.v(0, 0, 0), 0.17, 0.3, Math.PI * 1.75, kit.v(1, 0, 0), kit.v(0, 1, 0), 30)
      kit.tube(curlPts, 0.012, kit.mat.plastic(C.velocity, 0.3), curl)
      const curlHead = kit.mesh(new THREE.ConeGeometry(0.035, 0.08, 14), kit.mat.plastic(C.velocity, 0.3), curl)
      const endA = Math.PI * 1.75
      curlHead.position.set(0.17 * Math.cos(endA), 0.17 * Math.sin(endA), 0)
      curlHead.rotation.z = endA
      // Drive hardware.
      const string = kit.rod(kit.mat.matte('#e8e1cc', 0.8), 0.006)
      string.mesh.name = i ? 'stringB' : 'stringA'
      const hang = kit.add(new THREE.Group())
      hang.name = i ? 'massB' : 'massA'
      const slot = kit.mesh(new THREE.CylinderGeometry(1, 1, 1, 28), kit.mat.metal(C.brass, 0.28), hang)
      const hook = kit.rod(dark, 0.008, hang)
      const pad = kit.box(0.42, PAD_Y, 0.42, kit.mat.matte('#1c1f24', 0.9))
      const T = labelled(kit, palette.rose, 'T', { radius: 0.022, head: 0.12 })
      const W = labelled(kit, palette.red, 'mg', { radius: 0.022, head: 0.12 })
      const torque = kit.add(new THREE.Group())
      const tPts = arc(kit.v(0, 0, 0), 1, Math.PI * 0.15, Math.PI * 1.55, kit.v(1, 0, 0), kit.v(0, 1, 0), 40)
      kit.tube(tPts, 0.035, kit.mat.plastic(palette.amber, 0.3), torque)
      const tHead = kit.mesh(new THREE.ConeGeometry(0.08, 0.18, 16), kit.mat.plastic(palette.amber, 0.3), torque)
      tHead.position.set(Math.cos(Math.PI * 1.55), Math.sin(Math.PI * 1.55), 0)
      tHead.rotation.z = Math.PI * 1.55
      const tLabel = kit.label('', { kind: 'value' })
      if (drive !== 0) {
        string.mesh.visible = false
        hang.visible = false
        pad.visible = false
      }
      return { x0, spin, body, masses, hub, flangeA, flangeB, wound, marker, pointer, arcLine, arcLabel, tag, w, al, curl, string, hang, slot, hook, pad, T, W, torque, tLabel, shape }
    }
    const wheels = [build(0, values.shape), ...(compare ? [build(1, values.shapeB)] : [])]
    let last: RotationData | null = null
    wheels.forEach((wh, i) =>
      kit.inspect(wh.body.children[0] ?? wh.hub, () => {
        const s = last ? (i ? last.B : last.A) : null
        return { name: `Wheel ${i ? 'B' : 'A'}: ${wheelShapes[wh.shape]}`, lines: s ? [`I = ${fmt(s.I, 5)} kg·m²`, `θ = ${fmt(s.theta, 3)} rad`, `ω = ${fmt(s.omega, 3)} rad/s`, `α = ${fmt(s.alpha, 3)} rad/s²`] : [] }
      }),
    )

    return {
      update({ data }, _values, opts) {
        last = data
        const helpers = opts.helpers
        const Rs = data.R * SR,
          rs = data.r * SR
        wheels.forEach((wh, i) => {
          const s = i ? data.B : data.A
          if (!s) return
          wh.spin.rotation.set(0, 0, s.theta)
          wh.body.scale.set(Rs, Rs, 1)
          wh.masses.forEach((pm, k) => {
            const a = Math.PI / 4 + (k * Math.PI) / 2
            pm.scale.set(0.075, 0.18, 0.075)
            pm.position.set(Math.cos(a) * data.rp * SR, Math.sin(a) * data.rp * SR, 0)
          })
          wh.hub.scale.set(rs, 1, rs)
          wh.hub.position.set(0, 0, WHEEL_T / 2 + 0.1)
          wh.flangeA.scale.set(rs + 0.045, 1, rs + 0.045)
          wh.flangeA.position.set(0, 0, WHEEL_T / 2 + 0.02)
          wh.flangeB.scale.set(rs + 0.045, 1, rs + 0.045)
          wh.flangeB.position.set(0, 0, WHEEL_T / 2 + 0.2)
          const woundR = data.drive === 0 && !s.landed ? rs + 0.012 : rs + 0.002
          wh.wound.scale.set(woundR, 1, woundR)
          wh.wound.position.set(0, 0, WHEEL_T / 2 + 0.11)
          wh.marker.position.set(0, Rs - 0.035, 0)
          const x0 = wh.x0
          wh.pointer.position.set(x0, AXLE_Y + Rs + 0.15, WHEEL_T / 2)
          wh.tag.set(`${wheels.length > 1 ? (i ? 'B · ' : 'A · ') : ''}${wheelShapes[wh.shape].split(' (')[0]} · I = ${fmt(s.I, 4)} kg·m²`).at(kit.v(x0, 0.3, zFront + 0.15))
          // Angle swept, measured from the top reference pointer.
          const turns = s.theta / (2 * Math.PI)
          const frac = s.theta - 2 * Math.PI * Math.floor(turns)
          const center = kit.v(x0, AXLE_Y, WHEEL_T / 2 + 0.03)
          wh.arcLine.set(helpers && s.theta > 0.01 ? arc(center, Rs + 0.09, Math.PI / 2, Math.PI / 2 + Math.min(frac, 2 * Math.PI - 1e-3), kit.v(1, 0, 0), kit.v(0, 1, 0), 64) : [])
          const endAng = Math.PI / 2 + frac
          wh.arcLabel
            .set(`θ = ${fmt(s.theta, 2)} rad · ${fmt(turns, 2)} rev`)
            .show(s.theta > 0.01)
            .at(kit.v(x0, AXLE_Y + Rs + 0.42, 0))
          void endAng
          // Angular velocity along the axle (+z toward the viewer: counter-clockwise from the front).
          const tip = kit.v(x0, AXLE_Y, zFront)
          wh.w.set(tip, tip.clone().add(kit.v(0, 0, s.omega * data.kw)), s.omega > 1e-4, kit.v(0.16, 0.04, 0))
          wh.w.label.set(`ω = ${fmt(s.omega, 2)} rad/s`)
          const aFrom = kit.v(x0 + 0.26, AXLE_Y - 0.26, zFront - 0.05)
          wh.al.set(aFrom, aFrom.clone().add(kit.v(0, 0, s.alpha * data.ka * 0.8)), s.alpha > 0 && helpers, kit.v(0.14, -0.06, 0))
          wh.curl.visible = helpers && s.omega > 1e-4
          wh.curl.position.set(x0, AXLE_Y, zFront + 0.02)
          // Drive.
          if (data.drive === 0) {
            const hm = 0.11 + 0.07 * Math.cbrt(data.mh)
            const rad = 0.06 + 0.03 * Math.cbrt(data.mh)
            const bottom = PAD_Y + SR * (DROP - s.drop)
            const sx = x0 - (rs + 0.012)
            wh.hang.position.set(sx, bottom, zStr)
            wh.slot.scale.set(rad, hm, rad)
            wh.slot.position.set(0, hm / 2, 0)
            wh.hook.set(kit.v(0, hm, 0), kit.v(0, hm + 0.06, 0))
            wh.pad.position.set(sx, PAD_Y / 2, zStr)
            wh.string.mesh.visible = !s.landed
            wh.string.set(kit.v(sx, AXLE_Y, zStr), kit.v(sx, bottom + hm + 0.06, zStr))
            const Tlen = s.T * data.kf,
              Wlen = data.mh * data.g * data.kf
            const top = kit.v(sx, bottom + hm + 0.06, zStr + 0.02)
            wh.T.set(top, top.clone().add(kit.v(0, Tlen, 0)), helpers && !s.landed, kit.v(-0.16, -Tlen * 0.5, 0))
            const bot = kit.v(sx, bottom, zStr + 0.02)
            wh.W.set(bot, bot.clone().add(kit.v(0, -Wlen, 0)), helpers && !s.landed && bottom - Wlen > 0.02, kit.v(-0.16, 0, 0))
            wh.torque.visible = false
            wh.tLabel.show(false)
          } else {
            wh.T.set(kit.v(), kit.v(), false)
            wh.W.set(kit.v(), kit.v(), false)
            wh.torque.visible = s.torqueOn
            wh.torque.position.set(x0, AXLE_Y, WHEEL_T / 2 + 0.24)
            const tr = Math.max(0.3, Rs * 0.62)
            wh.torque.scale.set(tr, tr, 1)
            wh.tLabel
              .set(`τ = ${fmt(s.I * s.alpha, 3)} N·m`)
              .show(s.torqueOn)
              .at(kit.v(x0 - tr - 0.2, AXLE_Y + tr * 0.6, WHEEL_T / 2 + 0.24))
          }
        })
      },
    }
  },
}

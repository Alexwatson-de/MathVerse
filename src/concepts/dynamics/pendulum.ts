import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { signChanges } from '../../simulations/dynamics-rk4'
import { exactPeriod, pendulumEnergy, pendulumRK4, smallAngleError, smallAngleLimit, smallAngleModel, smallAnglePeriod, type PendulumSpec } from '../../simulations/pendulum'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { arc, bars, C, deg, labelled, playback, rad, series, short, speedText } from './common'

export const PENDULUM_LEAD = 2.4 // pull-back and hold before release (timeline seconds)
export const modes = ['Full nonlinear (RK4)', 'Small-angle approximation', 'Compare both'] as const
const Z_MAIN = 0.3,
  Z_GHOST = 0.02,
  Z_POST = -0.85
const LIMIT = smallAngleLimit(0.01) // amplitude where the small-angle period error reaches 1 %

type State = { theta: number; omega: number; alpha: number }
export type PendulumData = {
  mode: number
  L: number
  pivotY: number
  bobR: number
  /** 0 → 1 while the bob is pulled aside, 1 afterwards. */
  pull: number
  held: boolean
  main: State
  ghost: State | null
  trail: number[]
  energy: { ke: number; pe: number; total: number }
  E0: number
  theta0: number
  g: number
  kv: number
  ka: number
  tau: number
}

export const pivotHeight = (L: number) => L + 0.75
export const bobRadius = (m: number, L: number) => Math.min(0.11 * Math.cbrt(m), 0.3 * L)

export function pendulumModel(v: Values) {
  const mode = v.model
  const p: PendulumSpec = { L: v.L, g: v.g, m: v.m, b: v.b, theta0: rad(v.theta0) }
  const T0 = smallAnglePeriod(p.L, p.g)
  const Tex = exactPeriod(p.L, p.g, p.theta0)
  const errSmall = smallAngleError(p.theta0)
  const valid = p.theta0 <= LIMIT
  const r = playback(Tex, 2.3)
  const screen = Math.min(48, Math.max(24, (7 * Tex) / r))
  const tauEnd = screen * r
  const LEAD = PENDULUM_LEAD
  const duration = LEAD + screen
  const tauOf = (t: number) => Math.max(0, t - LEAD) * r
  const tOf = (tau: number) => LEAD + tau / r

  const run = pendulumRK4(p, tauEnd)
  const lin = smallAngleModel(p)
  // Events of the linear model, found the same way as for RK4 (sampled, then refined).
  const ns = 20000,
    hs = tauEnd / ns
  const lx = new Float64Array(ns + 1),
    lv = new Float64Array(ns + 1)
  for (let i = 0; i <= ns; i++) {
    const s = lin.at(i * hs)
    lx[i] = s.x
    lv[i] = s.v
  }
  const linEvents = {
    crossings: signChanges(lx, hs, (t) => lin.at(t).x),
    turns: signChanges(lv, hs, (t) => lin.at(t).v).filter((t) => t > 1e-9),
  }
  const ev = mode === 1 ? linEvents : { crossings: run.crossings, turns: run.turns }
  /** Period from the zero crossings of the displayed model up to τ: 2(c_k − c_0)/k. */
  const measuredAt = (upTo: number) => {
    const c = ev.crossings.filter((x) => x <= upTo)
    return c.length < 3 ? null : (2 * (c[c.length - 1] - c[0])) / (c.length - 1)
  }
  const mainAt = (tau: number): State => {
    if (mode === 1) {
      const s = lin.at(tau)
      return { theta: s.x, omega: s.v, alpha: s.a }
    }
    const s = run.at(tau)
    return { theta: s.x, omega: s.v, alpha: s.a }
  }
  const ghostAt = (tau: number): State => {
    const s = lin.at(tau)
    return { theta: s.x, omega: s.v, alpha: s.a }
  }
  const energyOf = (s: State) => {
    if (mode !== 1) return pendulumEnergy(p, s.theta, s.omega)
    const ke = 0.5 * p.m * p.L * p.L * s.omega * s.omega
    const pe = 0.5 * p.m * p.g * p.L * s.theta * s.theta // harmonic potential of the linear model
    return { ke, pe, total: ke + pe }
  }
  const E0 = energyOf({ theta: p.theta0, omega: 0, alpha: 0 })
  const Tmeas = measuredAt(Infinity)
  const kinds = mode === 1 ? ('exact' as const) : ('simulation' as const)
  const measuredKind = mode === 1 ? ('numerical' as const) : ('simulation' as const)
  const measuredLabel = mode === 1 ? 'T measured (zero crossings)' : 'T measured (RK4 zero crossings)'
  const vmax = 2 * Math.sqrt(p.g * p.L) * Math.sin(Math.min(Math.PI, p.theta0) / 2)
  const amax = Math.max(p.g, p.g * Math.sin(Math.min(p.theta0, Math.PI / 2)), (vmax * vmax) / p.L)
  const arrowMax = Math.min(0.9, 0.55 * p.L + 0.25)
  const kv = arrowMax / Math.max(vmax, 1e-6),
    ka = arrowMax / amax

  // Stage boundaries tied to the first swing of the displayed model.
  const [c1, c2, c3] = ev.crossings
  const p1 = ev.turns[0]
  const oscillates = c3 !== undefined && p1 !== undefined && c2 !== undefined && tOf(c3) < duration - 9
  const b: number[] = [LEAD]
  if (oscillates) b.push(tOf(0.55 * c1), tOf(0.5 * (c1 + p1)), tOf(0.5 * (p1 + c2)), tOf(c3) + 1.8)
  else b.push(LEAD + 2.5, LEAD + 5, LEAD + 7.5, LEAD + 10.5)
  for (let i = 1; i < b.length; i++) b[i] = Math.max(b[i], b[i - 1] + 0.6)
  const rest = duration - b[b.length - 1]
  b.push(b[b.length - 1] + rest * 0.36, b[b.length - 1] + rest * 0.36 + rest * 0.34)
  const name = modes[mode]
  const regime = lin.regime
  const overdamped = regime === 'overdamped' || regime === 'critically damped'
  const errPct = errSmall * 100
  const limitDeg = deg(LIMIT)
  const stageTexts = [
    {
      id: 'setup',
      label: 'Pull back and hold',
      simple: `The bob is pulled aside to ${fmt(v.theta0, 0)}° and held still by a release magnet. A light rigid rod keeps it exactly ${fmt(p.L, 2)} m from the pivot, so it can only move along a circle.`,
      math: `Position of the bob: (x, y) = pivot + L(sin θ, −cos θ). Held at θ₀ = ${fmt(v.theta0, 0)}° = ${fmt(p.theta0, 4)} rad with ω = 0, its height above the lowest point is L(1 − cos θ₀) = ${fmt(p.L * (1 - Math.cos(p.theta0)), 3)} m, so it stores E₀ = ${fmt(E0.total, 3)} J.`,
      advanced: `Assumptions: point-like bob of mass ${fmt(p.m, 2)} kg on a massless rigid rod (a string would go slack above 90°), frictionless pivot, uniform gravity g = ${fmt(p.g, 2)} m/s², optional linear drag force −b v with b = ${fmt(p.b, 2)} kg/s. The bob is drawn with constant density, so its radius grows as m^{1/3}; for a point mass the motion does not depend on m except through the drag ratio b/m.`,
      tex: `\\vec r = \\textcolor{${palette.white}}{\\text{pivot}} + L(\\sin\\theta,\\,-\\cos\\theta),\\quad \\textcolor{${C.tangential}}{\\theta_0 = ${tn(v.theta0, 0)}^\\circ}`,
      view: 'default',
    },
    {
      id: 'release',
      label: 'Release: gravity pulls along the arc',
      simple: 'Once released, only the part of gravity that points along the arc can speed the bob up. The rod cancels the rest. The amber arrow shows that tangential acceleration.',
      math: `Newton's law along the tangent: m L θ'' = −m g sin θ − b L θ'. At release a_t = −g sin θ₀ = ${fmt(-p.g * Math.sin(p.theta0), 3)} m/s², and the velocity is still zero, so the centripetal part L θ'² is zero too.`,
      advanced: `Dividing by mL gives θ'' = −(g/L) sin θ − (b/m) θ'. Its right-hand side is nonlinear in θ, so there is no elementary closed form for θ(t). It is solved by classical RK4 on a fixed step h = ${fmt(run.h * 1000, 3)} ms (${fmt(T0 / run.h, 0)} steps per small-angle period), once, and the timeline reads it back with cubic Hermite interpolation.`,
      tex: `\\textcolor{${C.tangential}}{\\ddot\\theta = -\\frac{g}{L}\\sin\\theta} - \\frac{b}{m}\\dot\\theta`,
      view: 'default',
    },
    {
      id: 'bottom',
      label: overdamped ? 'Creeping toward the bottom' : 'Lowest point: fastest',
      simple: overdamped
        ? 'With this much damping the bob does not swing through. It slides back toward the bottom and stops there without overshooting.'
        : 'At the bottom the bob is moving fastest. Gravity now points straight along the rod, so nothing speeds it up or slows it down for that instant, but its path is still curving, so it has an acceleration toward the pivot.',
      math: overdamped
        ? `The linearised damping ratio is ζ = (b/2m)/√(g/L) = ${fmt(lin.zeta, 3)} ≥ 1, so the motion is ${regime}: θ decays to 0 without crossing it.`
        : `θ = 0 ⇒ a_t = 0. Speed v = L|θ'|; undamped energy conservation gives v_max = 2√(gL) sin(θ₀/2) = ${fmt(vmax, 3)} m/s. Centripetal acceleration a_c = v²/L = Lθ'² points to the pivot (violet).`,
      advanced: overdamped
        ? 'In the overdamped regime the drag dominates inertia; the time to settle is governed by the slow root −γ + √(γ² − g/L) of the linearised characteristic equation.'
        : 'The rod tension at the bottom is T = m(g + v²/L), larger than the weight: the rod must both hold the bob up and bend its path. That is why pendulum rods and swing chains are stressed most at the lowest point.',
      tex: `\\textcolor{${C.centripetal}}{a_c = \\frac{v^2}{L} = L\\dot\\theta^2},\\qquad \\textcolor{${C.tangential}}{a_t = L\\ddot\\theta = 0}`,
      view: 'close',
    },
    {
      id: 'turning',
      label: overdamped ? 'No turning points' : 'Turning point: momentarily at rest',
      simple: overdamped
        ? 'An overdamped pendulum never reaches a far side: its speed peaks once and then dies away.'
        : 'On the far side the bob slows, stops for an instant and swings back. At that moment its velocity is zero, but its acceleration is not: gravity is already pulling it back.',
      math: overdamped
        ? 'Without a sign change of θ there are no zero crossings, so no period can be measured from this run.'
        : `θ' = 0 at the turning point, so v = 0 and a_c = 0, while a_t = −g sin θ_turn is largest. Without damping θ_turn = −θ₀; with damping it is a little smaller each swing.`,
      advanced: 'Zero velocity does not mean zero acceleration. The turning points are the times where θ′ changes sign; they are located on the RK4 data by bisection on the Hermite interpolant.',
      tex: `\\dot\\theta = 0 \\;\\Rightarrow\\; \\textcolor{${C.velocity}}{v = 0},\\; \\textcolor{${C.tangential}}{a_t = -g\\sin\\theta}`,
      view: 'default',
    },
    {
      id: 'period',
      label: 'Measuring the period',
      simple: 'The time for one complete back-and-forth swing is the period. Here it is measured from the simulated motion by timing successive passes through the bottom, and compared with two formulas.',
      math: `Small-angle formula T₀ = 2π√(L/g) = ${fmt(T0, 4)} s. Exact undamped period T = 4√(L/g) K(sin(θ₀/2)) = ${fmt(Tex, 4)} s. Measured from the ${mode === 1 ? 'linear model' : 'RK4'} zero crossings: ${Tmeas !== null ? fmt(Tmeas, 4) + ' s' : 'not available (no oscillation)'}.`,
      advanced: `K is the complete elliptic integral of the first kind, computed exactly with the arithmetic–geometric mean: K(k) = π / (2 AGM(1, √(1 − k²))). The measured value averages 2(c_k − c_0)/k over all zero crossings c of the run; damping lowers the amplitude and lengthens each swing slightly (ω_d < ω₀), so with b > 0 it differs from the undamped exact period.`,
      tex: `T = 4\\sqrt{\\frac{L}{g}}\\,K\\!\\left(\\sin\\frac{\\theta_0}{2}\\right) \\;\\text{vs}\\; \\textcolor{${palette.violet}}{T_0 = 2\\pi\\sqrt{\\frac{L}{g}}}`,
      view: 'default',
    },
    {
      id: 'energy',
      label: 'Energy: kinetic ⇄ potential',
      simple: 'Height is traded for speed and back again. The bars show kinetic energy, potential energy and their total. Without damping the total stays level.',
      math: `KE = ½ m L² θ'², PE = m g L (1 − cos θ)${mode === 1 ? ' (the linear model uses its own potential ½ m g L θ²)' : ''}, E = KE + PE. E₀ = ${fmt(E0.total, 3)} J.`,
      advanced: `Differentiating E along a solution: dE/dt = m L² θ'θ'' + m g L sin θ θ' = −b L² θ'² ≤ 0. So energy is exactly conserved for b = 0 (RK4 keeps it to about 1e-9 relative here) and decreases monotonically for b > 0, fastest where the bob moves fastest.`,
      tex: `E = \\textcolor{${C.ke}}{\\tfrac12 mL^2\\dot\\theta^2} + \\textcolor{${C.pe}}{mgL(1-\\cos\\theta)},\\quad \\dot E = -bL^2\\dot\\theta^2`,
      view: 'energy',
    },
    {
      id: 'validity',
      label: 'When is sin θ ≈ θ valid?',
      simple: valid
        ? `At ${fmt(v.theta0, 0)}° the small-angle model is a good approximation: its period is only ${fmt(errPct, 2)}% short. ${mode === 2 ? 'The ghost bob stays almost in step.' : ''}`
        : `At ${fmt(v.theta0, 0)}° the small-angle model is NOT valid: it predicts a period ${fmt(errPct, 1)}% too short. ${mode === 2 ? 'Watch the glass ghost bob run ahead of the real one.' : 'Switch the model to “Compare both” to see the drift.'}`,
      math: `Replacing sin θ by θ gives θ'' = −(g/L)θ, a simple harmonic oscillator with T₀ = 2π√(L/g), independent of amplitude. The true period grows with amplitude: T/T₀ = (2/π)K(sin(θ₀/2)) ≈ 1 + θ₀²/16 + 11θ₀⁴/3072. The error passes 1% at θ₀ ≈ ${fmt(limitDeg, 1)}°.`,
      advanced: `sin θ = θ − θ³/6 + …, so the relative force error is about θ²/6 (${fmt((p.theta0 ** 2 / 6) * 100, 1)}% at θ₀). Over n periods the phase error accumulates linearly: after ${fmt(screen * r / Tex, 1)} periods the ghost is ${fmt(((screen * r) / T0 - (screen * r) / Tex) * 360, 0)}° of phase ahead. Use the small-angle model only when amplitudes stay below about ${fmt(limitDeg, 0)}° (1% period error) — rule of thumb 15–20°.`,
      tex: `\\sin\\theta \\approx \\textcolor{${palette.violet}}{\\theta}\\;\\Rightarrow\\; \\frac{T-T_0}{T} = ${tn(errPct, 2)}\\%`,
      view: 'compare',
    },
    {
      id: 'damping',
      label: p.b > 0 ? 'Damping and the long run' : 'The long run: no damping',
      simple:
        p.b > 0
          ? `Drag slowly drains the energy, so each swing is a little smaller. ${overdamped ? 'Here the drag is so strong that the bob just settles.' : 'The period barely changes; the amplitude shrinks.'}`
          : 'With no drag nothing removes energy, so the pendulum would swing like this forever with the same amplitude and period.',
      math:
        p.b > 0
          ? `For small amplitudes the envelope decays like e^{−γt}, γ = b/(2m) = ${fmt(p.b / (2 * p.m), 4)} s⁻¹; the energy like e^{−2γt}. Linearised damping ratio ζ = ${fmt(lin.zeta, 4)} (${regime}).`
          : `b = 0: E(t) = E₀ = ${fmt(E0.total, 4)} J for all t, and every swing reaches ±θ₀.`,
      advanced: `Model limits: real pendulums also lose energy to pivot friction (roughly constant torque, linear amplitude decay) and quadratic air drag (∝ v²), and a real rod has mass (use the physical-pendulum length I/(m d)). The ${mode === 1 ? 'closed-form' : 'RK4'} solution here is exact for the stated idealised equation, up to round-off.`,
      tex: `\\textcolor{${palette.white}}{\\frac{E(t)}{E_0}}\\;${p.b > 0 ? '\\searrow' : '= 1'},\\qquad \\gamma = \\frac{b}{2m}`,
      view: 'default',
    },
  ]
  const stages = sequence(stageTexts.map((s, i) => ({ ...s, duration: (i === 0 ? b[0] : (b[i] ?? duration) - b[i - 1]) })))
  stages[stages.length - 1] = { ...stages[stages.length - 1], end: duration }
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))

  const near = (list: number[], tau: number, w: number) => list.find((x) => Math.abs(x - tau) <= w)
  const win = 0.035 * Tex
  const sampleN = 260
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Angle θ(t)',
        unit: '°',
        xLabel: 't (s)',
        x: tauOf,
        series: [
          { label: mode === 1 ? 'θ small-angle' : 'θ RK4', color: palette.teal, points: series((t) => deg(mainAt(t).theta), tauEnd, sampleN) },
          ...(mode === 1 ? [] : [{ label: 'θ small-angle', color: palette.violet, points: series((t) => deg(ghostAt(t).theta), tauEnd, sampleN) }]),
        ],
      },
      {
        title: 'Energy vs time',
        unit: 'J',
        xLabel: 't (s)',
        x: tauOf,
        series: [
          { label: 'KE', color: C.ke, points: series((t) => energyOf(mainAt(t)).ke, tauEnd, sampleN) },
          { label: 'PE', color: C.pe, points: series((t) => energyOf(mainAt(t)).pe, tauEnd, sampleN) },
          { label: 'E', color: palette.white, points: series((t) => energyOf(mainAt(t)).total, tauEnd, sampleN) },
        ],
      },
    ],
    at(t: number) {
      const tau = tauOf(t)
      const released = t > LEAD
      const pull = ease.inOut(phase(t, 0.2, 1.7))
      const live = mainAt(tau)
      const main: State = released ? live : { theta: p.theta0 * pull, omega: 0, alpha: 0 }
      const ghost = mode === 2 ? (released ? ghostAt(tau) : main) : null
      const E = released ? energyOf(main) : energyOf({ theta: main.theta, omega: 0, alpha: 0 })
      const speed = p.L * Math.abs(main.omega)
      const at = p.L * main.alpha
      const ac = p.L * main.omega * main.omega
      const turning = released && near(ev.turns, tau, win) !== undefined
      const bottom = released && near(ev.crossings, tau, win) !== undefined
      const measured = measuredAt(tau)
      const periodDone = released && c3 !== undefined && tau >= c3 && tau < c3 + 0.6 * Tex
      const values: Readout[] = [
        { label: 't', value: tau, unit: 's', kind: 'model', digits: 3 },
        { label: 'θ', value: deg(main.theta), unit: '°', kind: kinds, digits: 2 },
        { label: "ω = θ'", value: main.omega, unit: 'rad/s', kind: kinds, digits: 3, emphasis: turning },
        { label: 'speed v = L|ω|', value: speed, unit: 'm/s', kind: kinds, digits: 3, emphasis: turning || bottom },
        { label: 'a_t = Lθ″', value: at, unit: 'm/s²', kind: kinds, digits: 3, emphasis: bottom },
        { label: 'a_c = v²/L', value: ac, unit: 'm/s²', kind: kinds, digits: 3, emphasis: bottom },
      ]
      if (ghost) values.push({ label: 'θ small-angle', value: deg(ghost.theta), unit: '°', kind: 'exact', digits: 2 })
      values.push(
        { label: 'KE', value: E.ke, unit: 'J', kind: kinds, digits: 3 },
        { label: 'PE', value: E.pe, unit: 'J', kind: kinds, digits: 3 },
        { label: 'E total', value: E.total, unit: 'J', kind: kinds, digits: 4 },
        { label: 'E / E₀', value: (100 * E.total) / E0.total, unit: '%', kind: kinds, digits: 2 },
        { label: 'T₀ = 2π√(L/g)', value: T0, unit: 's', kind: 'exact', digits: 4 },
        { label: 'T exact (elliptic K, b = 0)', value: Tex, unit: 's', kind: 'exact', digits: 4 },
      )
      values.push(
        measured !== null
          ? { label: measuredLabel, value: measured, unit: 's', kind: measuredKind, digits: 4, emphasis: periodDone }
          : { label: measuredLabel, value: released ? 'needs 3 zero crossings' : 'after release', kind: measuredKind },
      )
      values.push(
        { label: 'Small-angle period error', value: errPct, unit: '%', kind: 'exact', digits: 3 },
        { label: 'Small-angle model', value: valid ? `valid (< 1% at ${fmt(v.theta0, 0)}°)` : `invalid above ${fmt(limitDeg, 1)}°`, kind: 'exact', emphasis: S.validity && t >= S.validity.start && !valid },
        { label: 'Model', value: name, kind: 'model' },
      )
      const thetaDeg = deg(main.theta)
      let tex: string
      if (!released) tex = `\\theta_0 = ${tn(v.theta0, 0)}^\\circ \\Rightarrow a_t = -g\\sin\\theta_0 = ${tn(-p.g * Math.sin(p.theta0), 3)}\\,\\text{m/s}^2`
      else if (S.period && t >= S.period.start && t < S.energy.start)
        tex = `T_{\\text{meas}} = ${measured !== null ? tn(measured, 4) : '\\,?'}\\,\\text{s},\\;\\; T = ${tn(Tex, 4)}\\,\\text{s},\\;\\; T_0 = ${tn(T0, 4)}\\,\\text{s}`
      else if (t >= S.energy.start && t < S.validity.start)
        tex = `E = ${tn(E.ke, 3)} + ${tn(E.pe, 3)} = ${tn(E.total, 4)}\\,\\text{J}\\;(${tn((100 * E.total) / E0.total, 2)}\\%\\,E_0)`
      else if (mode === 1) tex = `\\ddot\\theta = -\\tfrac{${tn(p.g)}}{${tn(p.L)}}(${tn(main.theta, 3)}) - \\tfrac{${tn(p.b)}}{${tn(p.m)}}(${tn(main.omega, 3)}) = ${tn(main.alpha, 3)}\\,\\text{rad/s}^2`
      else tex = `\\ddot\\theta = -\\tfrac{${tn(p.g)}}{${tn(p.L)}}\\sin(${tn(thetaDeg, 1)}^\\circ) - \\tfrac{${tn(p.b)}}{${tn(p.m)}}(${tn(main.omega, 3)}) = ${tn(main.alpha, 3)}\\,\\text{rad/s}^2`

      let note: string
      const ghostLead = ghost ? deg(ghost.theta - main.theta) : 0
      if (t < 1.7) note = `Pulling the bob aside to θ₀ = ${fmt(v.theta0, 0)}°.`
      else if (!released) note = `Held at rest at θ₀ = ${fmt(v.theta0, 0)}°. At release the tangential acceleration will be g sin θ₀ = ${fmt(p.g * Math.sin(p.theta0), 3)} m/s².`
      else if (periodDone && t < S.energy.start)
        note = `One full period measured from the zero crossings: T = ${measured !== null ? fmt(measured, 4) : '—'} s${mode === 1 ? ` (small-angle model; 2π√(L/g) = ${fmt(T0, 4)} s, the real pendulum: ${fmt(Tex, 4)} s)` : ` (RK4) vs ${fmt(Tex, 4)} s exact and ${fmt(T0, 4)} s small-angle`}.`
      else if (t < S.energy.start && turning) note = `Turning point: v = 0 for an instant at θ = ${fmt(thetaDeg, 1)}°, yet a_t = ${fmt(Math.abs(at), 3)} m/s² is at its largest.`
      else if (t < S.energy.start && bottom) note = `Lowest point: speed is maximal (${fmt(speed, 3)} m/s), a_t = 0, and a_c = v²/L = ${fmt(ac, 3)} m/s² points up to the pivot.`
      else if (t >= S.validity.start && t < S.damping.start)
        note = valid
          ? `Small-angle model valid here: θ₀ = ${fmt(v.theta0, 0)}° < ${fmt(limitDeg, 1)}° (period error ${fmt(errPct, 2)}%).`
          : `Small-angle model invalid: θ₀ = ${fmt(v.theta0, 0)}° > ${fmt(limitDeg, 1)}°; its period is ${fmt(errPct, 1)}% too short${ghost ? `, the ghost is now ${fmt(Math.abs(ghostLead), 1)}° ${Math.abs(ghostLead) < 0.05 ? 'apart' : 'away'}` : ''}.`
      else if (t >= S.damping.start)
        note = p.b > 0 ? `Damping has removed ${fmt(100 - (100 * E.total) / E0.total, 1)}% of the energy after ${fmt(tau, 1)} s.` : `No damping: total energy stays at E₀ = ${fmt(E0.total, 3)} J (now ${fmt((100 * E.total) / E0.total, 6)}%).`
      else if (t >= S.energy.start) note = `KE ${fmt(E.ke, 3)} J + PE ${fmt(E.pe, 3)} J = ${fmt(E.total, 3)} J.`
      else note = `${main.omega > 0 ? 'Swinging right' : 'Swinging left'} at ${fmt(speed, 2)} m/s, θ = ${fmt(thetaDeg, 1)}° (${speedText(r)}).`

      const trail: number[] = []
      if (released) for (let i = 0; i <= 24; i++) trail.push(mainAt(Math.max(0, tau - (0.5 * r * (24 - i)) / 24)).theta)
      const data: PendulumData = {
        mode,
        L: p.L,
        pivotY: pivotHeight(p.L),
        bobR: bobRadius(p.m, p.L),
        pull,
        held: !released,
        main,
        ghost,
        trail,
        energy: E,
        E0: E0.total,
        theta0: p.theta0,
        g: p.g,
        kv,
        ka,
        tau,
      }
      return { values, tex, note, data }
    },
  }
}

export const pendulumConcept: Concept<PendulumData> = {
  id: 'pendulum',
  title: 'The pendulum: nonlinear swing vs small-angle model',
  category: 'Classical Mechanics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'Follow the forces, velocity and energy of a real pendulum, measure its period, and see exactly when the small-angle formula 2π√(L/g) stops being valid.',
  summary: 'A brass bob on a steel rod swings from a bracket. RK4 integrates the full nonlinear equation; a ghost bob follows the small-angle model, and the period is compared with the exact elliptic-integral formula.',
  formula: '\\ddot\\theta = -\\frac{g}{L}\\sin\\theta - \\frac{b}{m}\\dot\\theta',
  expected: [
    'The bob stays on the circle of radius L about the pivot: position = pivot + L(sin θ, −cos θ).',
    'The velocity arrow is tangent to the arc and vanishes at the turning points; the centripetal arrow points at the pivot with length ∝ Lω².',
    'The measured period matches 4√(L/g)K(sin(θ₀/2)) for b = 0 and exceeds 2π√(L/g) noticeably above about 23°.',
    'Total energy is constant for b = 0 and decreases monotonically for b > 0.',
  ],
  related: ['spring-mass', 'circular-motion', 'projectile'],
  keywords: [
    'pendulum',
    'simple pendulum',
    'swing',
    'swinging',
    'bob',
    'pendulum length doubled',
    'period',
    'oscillation',
    'small angle',
    'small-angle approximation',
    'nonlinear',
    'elliptic integral',
    'runge kutta',
    'rk4',
    'damped pendulum',
    'energy conservation',
    'kinetic energy',
    'potential energy',
    'clock',
    'grandfather clock',
    'gravity',
    'harmonic motion',
  ],
  params: [
    { key: 'L', label: 'Length', min: 0.3, max: 3, step: 0.05, value: 1.5, unit: 'm', group: 'Pendulum' },
    { key: 'theta0', label: 'Initial angle θ₀', min: 2, max: 170, step: 1, value: 50, unit: '°', group: 'Pendulum' },
    { key: 'm', label: 'Bob mass', min: 0.2, max: 5, step: 0.1, value: 1, unit: 'kg', group: 'Pendulum' },
    { key: 'g', label: 'Gravity (Earth 9.81, Mars 3.71, Moon 1.62)', min: 1.6, max: 25, step: 0.01, value: 9.81, unit: 'm/s²', group: 'Environment' },
    { key: 'b', label: 'Damping coefficient b', min: 0, max: 2, step: 0.01, value: 0, unit: 'kg/s', group: 'Environment' },
    { key: 'model', label: 'Model', min: 0, max: 2, step: 1, value: 2, options: [...modes], group: 'Model' },
  ],
  views: {
    default: { position: [0.1, 2.15, 6.3], target: [-0.25, 1.3, -0.35] },
    close: { position: [1.2, 1.5, 3.9], target: [0.2, 1.15, 0.1] },
    energy: { position: [-3.3, 2.0, 4.6], target: [-1.1, 1.05, -0.6] },
    compare: { position: [-1.9, 2.3, 6.4], target: [-0.6, 1.3, -0.3] },
  },
  environment: { ground: 0, radius: 6 },
  model: pendulumModel,
  scene(kit) {
    const metal = kit.mat.metal(C.steel, 0.22)
    const dark = kit.mat.metal(C.darkSteel, 0.45)
    // Lab floor plate so the apparatus and its shadows sit on something.
    const floor = kit.box(6.4, 0.02, 4.4, kit.mat.matte('#1d232b', 0.92))
    floor.position.set(0.3, 0.01, -0.4)
    floor.castShadow = false
    // Stand: heavy base plate, post, boss clamp, horizontal arm, clevis and a polished pin.
    const base = kit.box(1.25, 0.06, 0.85, kit.mat.metal('#2d333c', 0.5))
    base.name = 'standBase'
    const feet = [-0.5, 0.5].flatMap((x) => [-0.32, 0.32].map((z) => kit.mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.03, 16), kit.mat.matte('#15181d'), undefined).translateX(x).translateZ(z)))
    const post = kit.rod(metal, 0.042)
    const clamp = kit.box(0.17, 0.17, 0.17, dark)
    const arm = kit.rod(metal, 0.03)
    const clevis = kit.box(0.13, 0.28, 0.11, dark)
    const pin = kit.rod(kit.mat.metal('#e3e7ec', 0.12), 0.017)
    const pinCap = kit.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 20), dark)
    pinCap.rotation.x = Math.PI / 2
    const pivot = kit.add(new THREE.Object3D())
    pivot.name = 'pivot'
    kit.inspect(clevis, () => ({ name: 'Pivot bracket', lines: ['Steel clevis with a polished pin', 'Assumed frictionless', `Pivot height ${fmt(last.pivotY, 2)} m`] }))

    const makeArm = (z: number, ghost: boolean) => {
      const g = kit.add(new THREE.Group())
      const hub = kit.mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.07, 24), ghost ? kit.mat.glass(palette.violet, 0.32) : dark, g)
      hub.rotation.x = Math.PI / 2
      const rod = kit.rod(ghost ? kit.mat.glass(palette.violet, 0.4) : metal, 0.012, g)
      const bob = kit.sphere(1, ghost ? kit.mat.glass(palette.violet, 0.34) : kit.mat.metal(C.brass, 0.24), g)
      const collar = kit.mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.05, 16), ghost ? kit.mat.glass(palette.violet, 0.4) : dark, g)
      g.position.z = z
      return { g, hub, rod, bob, collar }
    }
    const A = makeArm(Z_MAIN, false)
    const G = makeArm(Z_GHOST, true)
    A.g.name = 'pendulumArm'
    A.bob.name = 'bob'
    A.rod.mesh.name = 'rod'
    G.bob.name = 'ghostBob'
    let last = { theta: 0, omega: 0, pivotY: 2, L: 1.5, m: 1 }
    kit.inspect(A.bob, () => ({ name: 'Brass bob', lines: [`θ = ${fmt(deg(last.theta), 2)}°`, `ω = ${fmt(last.omega, 3)} rad/s`, `mass ${fmt(last.m, 2)} kg (radius ∝ m^1/3)`] }))
    kit.inspect(G.bob, () => ({ name: 'Ghost bob: small-angle model', lines: ['θ(t) from θ″ = −(g/L)θ − (b/m)θ′', 'Exact closed form of the linearised equation'] }))
    const legend = kit.label('', { kind: 'note' })

    // Release magnet on a slim stand behind the swing plane (only before release).
    const magnet = kit.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 20), kit.mat.plastic('#a8322d', 0.4))
    const magnetArm = kit.rod(dark, 0.014)
    const magnetPost = kit.rod(dark, 0.018)

    // Guides.
    const vertical = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.7 })
    const swing = kit.line(palette.steel, 1.3, { dashed: true, opacity: 0.55 })
    const trail = kit.line(palette.amber, 3, { opacity: 0.8 })
    const angleArc = kit.line(C.tangential, 3)
    const angleLabel = kit.label('', { kind: 'value' })
    const lengthLabel = kit.label('', { kind: 'label' })
    const ampTicks = [kit.rod(kit.mat.glow(palette.steel, 0.8), 0.008), kit.rod(kit.mat.glow(palette.steel, 0.8), 0.008)]
    const ampLabel = kit.label('', { kind: 'label' })

    const v = labelled(kit, C.velocity, 'v')
    const at = labelled(kit, C.tangential, 'a_t')
    const ac = labelled(kit, C.centripetal, 'a_c')
    const g = labelled(kit, C.gravity, 'g')
    v.arrow.group.name = 'velocityArrow'
    ac.arrow.group.name = 'centripetalArrow'
    at.arrow.group.name = 'tangentialArrow'

    const energy = bars(kit, [
      { label: 'KE', color: C.ke },
      { label: 'PE', color: C.pe },
      { label: 'E', color: C.total },
    ], { title: 'Energy (J)', height: 1.05, gap: 0.16 })
    energy.group.position.set(-2.15, 0.02, -1.2)

    const P = (y: number, x = 0, z = 0) => new THREE.Vector3(x, y, z)
    return {
      update({ data }, values, opts) {
        const { L, pivotY: H, bobR } = data
        last = { theta: data.main.theta, omega: data.main.omega, pivotY: H, L, m: values.m }
        base.position.set(0, 0.03, Z_POST)
        feet.forEach((f, i) => f.position.set(i < 2 ? -0.5 : 0.5, 0.015, Z_POST + (i % 2 ? 0.32 : -0.32)))
        post.set(P(0.06, 0, Z_POST), P(H + 0.17, 0, Z_POST))
        clamp.position.set(0, H + 0.17, Z_POST)
        arm.set(P(H + 0.17, 0, Z_POST), P(H + 0.17, 0, -0.1))
        clevis.position.set(0, H + 0.06, -0.1)
        pin.set(P(H, 0, -0.17), P(H, 0, Z_MAIN + 0.07))
        pinCap.position.set(0, H, Z_MAIN + 0.075)
        pivot.position.set(0, H, Z_MAIN)

        const place = (arm: typeof A, s: State, show: boolean) => {
          arm.g.visible = show
          if (!show) return
          arm.g.position.set(0, H, arm === A ? Z_MAIN : Z_GHOST)
          arm.g.rotation.set(0, 0, s.theta)
          arm.rod.set(P(-0.03), P(-L + bobR * 0.8))
          arm.collar.position.set(0, -L + bobR + 0.012, 0)
          arm.bob.scale.setScalar(bobR)
          arm.bob.position.set(0, -L, 0)
        }
        place(A, data.main, true)
        place(G, data.ghost ?? data.main, !!data.ghost)
        const bobAt = (s: State, z: number) => new THREE.Vector3(L * Math.sin(s.theta), H - L * Math.cos(s.theta), z)
        const pos = bobAt(data.main, Z_MAIN)
        legend
          .set(data.ghost ? 'brass bob: full nonlinear (RK4) · glass bob: small-angle model' : `brass bob: ${modes[data.mode].toLowerCase()}`)
          .at(P(H + 0.5, 0, Z_POST))

        // Magnet holds the bob before release.
        const showMagnet = data.held && data.pull > 0.98
        magnet.visible = magnetArm.mesh.visible = magnetPost.mesh.visible = showMagnet
        if (showMagnet) {
          const th = data.theta0
          const tan = new THREE.Vector3(Math.cos(th), Math.sin(th), 0)
          const m = bobAt({ theta: th, omega: 0, alpha: 0 }, Z_MAIN).addScaledVector(tan, bobR + 0.06)
          magnet.position.copy(m)
          magnet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan)
          const back = new THREE.Vector3(m.x + tan.x * 0.12, m.y + tan.y * 0.12, Z_MAIN - 0.28)
          magnetArm.set(m.clone().addScaledVector(tan, 0.06), back)
          magnetPost.set(back, new THREE.Vector3(back.x, 0, back.z))
        }

        // Guides: vertical reference, amplitude arc, recent trail, angle indicator.
        const helpers = opts.helpers
        const zc = Z_MAIN + 0.012
        const center = P(H, 0, zc)
        const down = new THREE.Vector3(0, -1, 0),
          right = new THREE.Vector3(1, 0, 0)
        vertical.set(helpers ? [center, P(H - L - 0.3, 0, zc)] : [])
        swing.set(helpers ? arc(center, L, -data.theta0, data.theta0, down, right, 96) : [])
        ampTicks.forEach((tick, i) => {
          const s = i ? -1 : 1
          const a = s * data.theta0
          const d = new THREE.Vector3(Math.sin(a), -Math.cos(a), 0)
          tick.mesh.visible = helpers
          tick.set(center.clone().addScaledVector(d, L - 0.08), center.clone().addScaledVector(d, L + 0.08))
        })
        ampLabel
          .set(`swing range ±θ₀ = ±${fmt(deg(data.theta0), 0)}°`)
          .show(helpers)
          .at(P(H - L - 0.42, 0, zc))
        trail.set(data.trail.length > 1 ? data.trail.map((th) => bobAt({ theta: th, omega: 0, alpha: 0 }, zc)) : [])
        const ra = Math.min(0.55, 0.42 * L)
        const showAngle = Math.abs(data.main.theta) > 0.005
        angleArc.set(showAngle ? arc(center, ra, 0, data.main.theta, down, right, 40) : [])
        angleLabel
          .set(`θ = ${fmt(deg(data.main.theta), 1)}°`)
          .show(showAngle)
          .at(center.clone().add(new THREE.Vector3(Math.sin(data.main.theta / 2) * (ra + 0.3), -Math.cos(data.main.theta / 2) * (ra + 0.2), 0)))
        lengthLabel
          .set(`L = ${fmt(L, 2)} m`)
          .show(helpers && data.held)
          .at(center.clone().add(new THREE.Vector3(Math.sin(data.main.theta) * L * 0.55 + 0.32 * Math.cos(data.main.theta), -Math.cos(data.main.theta) * L * 0.55 + 0.32 * Math.sin(data.main.theta), 0)))

        // Vectors on the bob: velocity (tangent), tangential and centripetal acceleration, gravity.
        const th = data.main.theta
        const tan = new THREE.Vector3(Math.cos(th), Math.sin(th), 0)
        const inward = new THREE.Vector3(-Math.sin(th), Math.cos(th), 0)
        const moving = !data.held
        const front = pos.clone().add(P(0, 0, 0.02))
        v.set(front, front.clone().addScaledVector(tan, L * data.main.omega * data.kv), moving, new THREE.Vector3(0.06, 0.13, 0))
        at.set(front, front.clone().addScaledVector(tan, L * data.main.alpha * data.ka), moving && helpers, new THREE.Vector3(0.05, -0.14, 0))
        ac.set(front, front.clone().addScaledVector(inward, L * data.main.omega ** 2 * data.ka), moving && helpers, new THREE.Vector3(0.12, 0.05, 0))
        g.set(front, front.clone().add(P(-data.g * data.ka)), data.pull > 0.98, new THREE.Vector3(0.12, -0.06, 0))

        const E0 = data.E0 > 0 ? data.E0 : 1
        energy.set([data.energy.ke, data.energy.pe, data.energy.total], E0, [short(data.energy.ke), short(data.energy.pe), short(data.energy.total)], E0)
      },
    }
  },
}

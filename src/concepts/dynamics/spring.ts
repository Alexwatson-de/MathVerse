import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { signChanges } from '../../simulations/dynamics-rk4'
import { dampedOscillator, oscillatorRK4 } from '../../simulations/spring-mass'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { bars, C, coil, labelled, playback, series, short, speedText } from './common'

export const SPRING_LEAD = 2.2
export const presets = ['Use the c slider', 'Undamped (ζ = 0)', 'Underdamped (ζ = 0.2)', 'Critically damped (ζ = 1)', 'Overdamped (ζ = 2)'] as const
const presetZeta = [NaN, 0, 0.2, 1, 2]
export const mounts = ['Horizontal low-friction track', 'Hanging vertically'] as const
export const WALL_X = -2.45
export const TOP_Y = 3.85
const PANEL_Z = -1.25
const COIL_WIRE = 0.016

/** Damping actually used: preset ζ (if chosen) converted with c = 2ζ√(km). */
export function dampingOf(v: Values) {
  const z = presetZeta[v.preset] ?? NaN
  return Number.isFinite(z) ? 2 * z * Math.sqrt(v.k * v.m) : v.c
}

export type SpringData = {
  vertical: boolean
  x: number
  v: number
  a: number
  /** Scene units per metre. */
  s: number
  L0: number
  delta: number
  A: number
  block: number
  vmax: number
  amax: number
  fmax: number
  k: number
  c: number
  m: number
  held: boolean
  tau: number
  tauEnd: number
  energy: { ke: number; pe: number; total: number; lost: number }
  E0: number
  /** Phase trajectory up to now, as (x, v) pairs. */
  path: [number, number][]
  /** 0 → 1 fade-in of the time-extruded phase curve. */
  extrude: number
  key: string
  full: [number, number, number][]
}

export const blockSize = (m: number) => 0.42 * Math.cbrt(m)

export function springModel(v: Values) {
  const vertical = v.mount === 1
  const m = v.m,
    k = v.k,
    c = dampingOf(v)
  const osc = dampedOscillator(m, c, k, v.x0, v.v0)
  const T0 = osc.naturalPeriod
  const r = playback(T0, 1.6)
  const screen = Math.min(46, Math.max(22, (8 * T0) / r))
  const tauEnd = screen * r
  const LEAD = SPRING_LEAD
  const duration = LEAD + screen
  const tauOf = (t: number) => Math.max(0, t - LEAD) * r
  const tOf = (tau: number) => LEAD + tau / r
  const rk = oscillatorRK4(m, c, k, v.x0, v.v0, tauEnd, Math.min(1e-3, T0 / 2000))

  const A = Math.max(osc.amplitude, 1e-3)
  const L0 = Math.max(1.5, A + 0.6)
  const delta = vertical ? (m * v.g) / k : 0
  const b = blockSize(m)
  const s = vertical ? Math.min(1.25, (TOP_Y - 0.3 - b * 1.1) / (L0 + delta + A)) : Math.min(1.25, 4.3 / (L0 + A + 0.35))
  const vmax = Math.max(osc.w0 * A, 1e-6)
  const amax = (k * A + c * vmax) / m
  const fmax = k * A + c * vmax

  // Events of the exact solution: equilibrium crossings and turning points.
  const ns = 16000,
    hs = tauEnd / ns
  const xs = new Float64Array(ns + 1),
    vs = new Float64Array(ns + 1)
  for (let i = 0; i <= ns; i++) {
    const q = osc.at(i * hs)
    xs[i] = q.x
    vs[i] = q.v
  }
  const crossings = signChanges(xs, hs, (t) => osc.at(t).x)
  const turns = signChanges(vs, hs, (t) => osc.at(t).v).filter((t) => t > 1e-9)
  const z1 = crossings[0]
  const oscillating = Number.isFinite(osc.wd) && crossings.length >= 2
  const bnd: number[] = [LEAD]
  if (z1 !== undefined && tOf(z1) < LEAD + 0.4 * screen) bnd.push(Math.max(LEAD + 1.2, tOf(z1) - 0.5), tOf(z1) + 1.2)
  else bnd.push(LEAD + 2.6, LEAD + 5)
  const rest = duration - bnd[2]
  bnd.push(bnd[2] + rest * 0.2, bnd[2] + rest * 0.45, bnd[2] + rest * 0.72)
  const label = { undamped: 'Undamped', underdamped: 'Underdamped', 'critically damped': 'Critically damped', overdamped: 'Overdamped' }[osc.regime]
  const dir = vertical ? 'downward' : 'to the right'
  const sol =
    osc.regime === 'critically damped'
      ? `x(t) = (A + Bt)e^{−γt} with A = x₀ = ${fmt(v.x0, 3)} m, B = v₀ + γx₀ = ${fmt(v.v0 + osc.gamma * v.x0, 4)} m/s`
      : osc.regime === 'overdamped'
        ? `x(t) = C₁e^{r₁t} + C₂e^{r₂t}, r₁,₂ = −γ ± √(γ² − ω₀²) = ${fmt(-osc.gamma + Math.sqrt(osc.gamma ** 2 - osc.w0 ** 2), 4)}, ${fmt(-osc.gamma - Math.sqrt(osc.gamma ** 2 - osc.w0 ** 2), 4)} s⁻¹`
        : `x(t) = e^{−γt}(x₀ cos ω_d t + ((v₀ + γx₀)/ω_d) sin ω_d t), ω_d = ω₀√(1 − ζ²) = ${fmt(osc.wd, 4)} rad/s`
  const texSol =
    osc.regime === 'critically damped'
      ? `x(t) = (A + Bt)\\,e^{-\\gamma t}`
      : osc.regime === 'overdamped'
        ? `x(t) = C_1 e^{r_1 t} + C_2 e^{r_2 t},\\; r_{1,2} = -\\gamma \\pm \\sqrt{\\gamma^2-\\omega_0^2}`
        : `x(t) = e^{-\\gamma t}\\left(x_0\\cos\\omega_d t + \\tfrac{v_0+\\gamma x_0}{\\omega_d}\\sin\\omega_d t\\right)`
  const texts = [
    {
      id: 'setup',
      label: 'Mass, spring and damper',
      simple: `A ${fmt(m, 2)} kg block is attached to a steel coil spring ${vertical ? 'hanging from a bracket' : 'on a low-friction track'}. It is pulled ${fmt(Math.abs(v.x0), 2)} m ${v.x0 >= 0 ? dir : 'the other way'} from its equilibrium and ${v.v0 !== 0 ? `given a push of ${fmt(v.v0, 2)} m/s` : 'released from rest'}.`,
      math: `Newton's second law with a Hooke spring (−kx) and a viscous damper (−cx'): m x'' = −kx − cx', i.e. m x'' + c x' + k x = 0 with m = ${fmt(m, 2)} kg, c = ${fmt(c, 3)} N·s/m, k = ${fmt(k, 2)} N/m.`,
      advanced: `A linear, constant-coefficient, homogeneous second-order ODE. Its solutions form a 2-D vector space, so the two initial conditions x(0) = ${fmt(v.x0, 3)} m and x'(0) = ${fmt(v.v0, 3)} m/s fix the solution uniquely.${vertical ? ` Hanging: gravity stretches the spring by δ = mg/k = ${fmt(delta, 3)} m to the new equilibrium; measured from there (x positive downward) the equation is identical, because the constant force mg only shifts the equilibrium.` : ''} Assumptions: massless ideal spring (rest length here ${fmt(L0, 2)} m, chosen so it never goes solid), linear damping, no dry friction.`,
      tex: `\\textcolor{${palette.white}}{m\\ddot x} + \\textcolor{${C.tangential}}{c\\dot x} + \\textcolor{${C.force}}{kx} = 0`,
      view: vertical ? 'hang' : 'default',
    },
    {
      id: 'release',
      label: 'Release: restoring force F = −kx',
      simple: 'The stretched (or squeezed) spring pushes the block back toward the middle. The further it is displaced, the harder the spring pulls.',
      math: `Spring force F = −kx: at x₀ it is ${fmt(-k * v.x0, 3)} N, giving an initial acceleration a = (−kx₀ − cv₀)/m = ${fmt((-k * v.x0 - c * v.v0) / m, 3)} m/s².`,
      advanced: 'Hooke’s law is the first-order Taylor term of any smooth restoring force about a stable equilibrium, which is why the same ODE describes so many oscillators (pendulums at small angles, LC circuits, molecular vibrations).',
      tex: `\\textcolor{${C.force}}{F = -kx}\\;\\Rightarrow\\; a = \\frac{-kx - c\\dot x}{m}`,
      view: vertical ? 'hang' : 'default',
    },
    {
      id: 'equilibrium',
      label: oscillating ? 'Through equilibrium: maximum speed' : 'Back to equilibrium without overshoot',
      simple: oscillating
        ? 'At the equilibrium mark the spring force is zero, so the block is not being pushed at all, but it is moving fastest and coasts straight through.'
        : `This much damping stops the block from overshooting: it ${crossings.length ? 'crosses equilibrium at most once and then' : ''} creeps back to x = 0.`,
      math: oscillating
        ? `x = 0 ⇒ F_spring = 0 and |v| is near its maximum (≤ ω₀A = ${fmt(vmax, 3)} m/s). Only the damper force −cv acts there.`
        : `ζ = ${fmt(osc.zeta, 3)} ≥ 1, so the characteristic roots are real and negative: no oscillation.`,
      advanced: 'Energy view: ½kx² is zero at equilibrium, so (minus what the damper has dissipated) all the energy is kinetic there.',
      tex: `x = 0 \\;\\Rightarrow\\; \\textcolor{${C.force}}{F = 0},\\; \\textcolor{${C.velocity}}{|v| \\approx v_{max}}`,
    },
    {
      id: 'regime',
      label: `Damping ratio ζ: ${label.toLowerCase()}`,
      simple: `How quickly the motion dies out depends on the damping ratio ζ. Here ζ = ${fmt(osc.zeta, 3)}: ${osc.regime === 'undamped' ? 'no damping, it would oscillate forever' : osc.regime === 'underdamped' ? 'it oscillates while the swings shrink' : osc.regime === 'critically damped' ? 'the fastest return to rest without overshoot' : 'it creeps back slowly without oscillating'}.`,
      math: `Trying x = e^{λt} gives mλ² + cλ + k = 0, λ = −γ ± √(γ² − ω₀²) with γ = c/2m = ${fmt(osc.gamma, 4)} s⁻¹ and ω₀ = √(k/m) = ${fmt(osc.w0, 4)} rad/s. ζ = γ/ω₀ = c/(2√(km)) = ${fmt(osc.zeta, 4)}.`,
      advanced: `ζ < 1: complex roots, decaying oscillation at ω_d = ω₀√(1 − ζ²). ζ = 1: repeated root −γ, solution (A + Bt)e^{−γt}. ζ > 1: two real roots, sum of two decaying exponentials. Exact solution used here: ${sol}. Every point of the block's motion is this closed form evaluated at t — no time stepping.`,
      tex: `\\textcolor{${C.tangential}}{\\zeta = \\frac{c}{2\\sqrt{km}}} = ${tn(osc.zeta, 3)}\\;\\Rightarrow\\;\\text{${label}}`,
    },
    {
      id: 'phase',
      label: 'Phase space (x, v)',
      simple: 'Plot speed against position and the motion becomes a curve: a closed loop without damping, a spiral into the centre with damping. Stretched out along time it becomes a 3D coil.',
      math: `The state (x, v) moves on the glass panel; the tube behind it is the same curve extruded along t. Without damping ½mv² + ½kx² = E is constant, so the loop is an ellipse with semi-axes A and ω₀A.`,
      advanced: 'Writing y = (x, v) turns the ODE into y′ = My with M = [[0, 1], [−k/m, −c/m]]. The eigenvalues of M are the characteristic roots; the origin is a stable focus (ζ < 1), a degenerate node (ζ = 1) or a stable node (ζ > 1). Trajectories never cross because the solution is unique.',
      tex: `\\frac{d}{dt}\\begin{pmatrix}\\textcolor{${palette.lime}}{x}\\\\ \\textcolor{${C.velocity}}{v}\\end{pmatrix} = \\begin{pmatrix}0 & 1\\\\ -k/m & -c/m\\end{pmatrix}\\begin{pmatrix}x\\\\ v\\end{pmatrix}`,
      view: vertical ? 'hangPhase' : 'phase',
    },
    {
      id: 'energy',
      label: 'Energy: ½kx² ⇄ ½mv²',
      simple: 'Energy moves back and forth between the spring (stretch) and the block (motion). The damper turns some of it into heat on every swing.',
      math: `E = ½mv² + ½kx², E₀ = ${fmt(osc.E0, 4)} J. dE/dt = v(mx'' + kx) = −cv² ≤ 0.`,
      advanced: `${vertical ? 'For the hanging spring ½kx² measured from equilibrium already includes the gravitational potential energy: ½k(δ + x)² − mg(δ + x) = ½kx² + const. ' : ''}The energy lost per cycle in the underdamped case is about 2πζ·2E for small ζ; the quality factor Q = 1/(2ζ) = ${osc.zeta > 0 ? fmt(1 / (2 * osc.zeta), 3) : '∞'} counts radians of oscillation per e-fold of energy.`,
      tex: `E = \\textcolor{${C.ke}}{\\tfrac12 m v^2} + \\textcolor{${C.pe}}{\\tfrac12 k x^2},\\quad \\dot E = -c v^2`,
      view: vertical ? 'hang' : 'energy',
    },
    {
      id: 'solution',
      label: 'Closed form vs RK4',
      simple: 'The block follows a formula that is exact at every instant. A step-by-step numerical method (RK4) gives the same curve to within millionths of a millimetre.',
      math: `${sol}. RK4 with step ${fmt(rk.h * 1000, 3)} ms reproduces it; the readouts show both and their difference.`,
      advanced: 'RK4 has local error O(h⁵) and global error O(h⁴); halving h reduces the difference about 16×. The closed form is the reference; RK4 is shown to make the distinction between an exact solution and a numerical simulation visible.',
      tex: `\\textcolor{${palette.lime}}{${texSol}}`,
      view: vertical ? 'hang' : 'default',
    },
  ]
  const stages = sequence(texts.map((x, i) => ({ ...x, duration: (i === 0 ? bnd[0] : (bnd[i] ?? duration) - bnd[i - 1]) })))
  stages[stages.length - 1] = { ...stages[stages.length - 1], end: duration }
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const win = 0.04 * (Number.isFinite(osc.period) ? osc.period : T0)
  const near = (list: number[], tau: number) => list.some((x) => Math.abs(x - tau) <= win)
  const full: [number, number, number][] = []
  for (let i = 0; i <= 420; i++) {
    const tt = (tauEnd * i) / 420
    const q = osc.at(tt)
    full.push([q.x, q.v, tt])
  }
  const key = [m, k, c, v.x0, v.v0, v.mount, v.g].join('|')
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Displacement x(t)',
        unit: 'm',
        xLabel: 't (s)',
        x: tauOf,
        series: [
          { label: 'x exact', color: palette.lime, points: series((t) => osc.at(t).x, tauEnd) },
          ...(Number.isFinite(osc.wd) && c > 0 ? [{ label: '± envelope', color: palette.steel, points: series((t) => osc.envelope(t), tauEnd, 60) }] : []),
        ],
      },
      { title: 'Velocity v(t)', unit: 'm/s', xLabel: 't (s)', x: tauOf, series: [{ label: 'v exact', color: C.velocity, points: series((t) => osc.at(t).v, tauEnd) }] },
      { title: 'Acceleration a(t)', unit: 'm/s²', xLabel: 't (s)', x: tauOf, series: [{ label: 'a exact', color: C.centripetal, points: series((t) => osc.at(t).a, tauEnd) }] },
      {
        title: 'Energy',
        unit: 'J',
        xLabel: 't (s)',
        x: tauOf,
        series: [
          { label: '½mv²', color: C.ke, points: series((t) => osc.energy(t).ke, tauEnd) },
          { label: '½kx²', color: C.pe, points: series((t) => osc.energy(t).pe, tauEnd) },
          { label: 'E', color: palette.white, points: series((t) => osc.energy(t).total, tauEnd) },
        ],
      },
    ],
    at(t: number) {
      const tau = tauOf(t)
      const released = t > LEAD
      const pull = ease.inOut(phase(t, 0.2, 1.6))
      const q = released ? osc.at(tau) : { x: v.x0 * pull, v: 0, a: 0 }
      const num = rk.at(tau)
      const en = released ? osc.energy(tau) : { ke: 0, pe: 0.5 * k * q.x * q.x, total: 0.5 * k * q.x * q.x }
      const lost = released ? Math.max(0, osc.E0 - en.total) : 0
      const turning = released && near(turns, tau)
      const crossing = released && near(crossings, tau)
      const Fs = -k * q.x,
        Fd = -c * q.v
      const values: Readout[] = [
        { label: 't', value: tau, unit: 's', kind: 'model', digits: 3 },
        { label: 'x (exact)', value: q.x, unit: 'm', kind: 'exact', digits: 4, emphasis: crossing },
        { label: 'v (exact)', value: q.v, unit: 'm/s', kind: 'exact', digits: 4, emphasis: turning || crossing },
        { label: 'a = −(kx + cv)/m', value: released ? q.a : (-k * q.x) / m, unit: 'm/s²', kind: 'exact', digits: 4, emphasis: turning },
        { label: 'Spring force −kx', value: Fs, unit: 'N', kind: 'exact', digits: 3 },
        { label: 'Damper force −cv', value: Fd, unit: 'N', kind: 'exact', digits: 3 },
        { label: 'x (RK4)', value: released ? num.x : q.x, unit: 'm', kind: 'simulation', digits: 4 },
        { label: '|x exact − x RK4|', value: released ? Math.abs(num.x - q.x) : 0, unit: 'm', kind: 'simulation', digits: 3 },
        { label: '½mv²', value: en.ke, unit: 'J', kind: 'exact', digits: 4 },
        { label: '½kx²', value: en.pe, unit: 'J', kind: 'exact', digits: 4 },
        { label: 'E total', value: en.total, unit: 'J', kind: 'exact', digits: 4 },
        { label: 'Dissipated by damper', value: lost, unit: 'J', kind: 'exact', digits: 4 },
        { label: 'ζ = c / 2√(km)', value: osc.zeta, kind: 'exact', digits: 4, emphasis: t >= S.regime.start && t < S.phase.start },
        { label: 'Regime', value: label, kind: 'exact' },
        { label: 'ω₀ = √(k/m)', value: osc.w0, unit: 'rad/s', kind: 'exact', digits: 4 },
        Number.isFinite(osc.wd)
          ? { label: 'Damped period 2π/ω_d', value: osc.period, unit: 's', kind: 'exact', digits: 4 }
          : { label: 'Damped period 2π/ω_d', value: 'no oscillation', kind: 'exact' },
        { label: 'c (damping used)', value: c, unit: 'N·s/m', kind: 'model', digits: 3 },
      ]
      if (vertical) values.push({ label: 'Static stretch δ = mg/k', value: delta, unit: 'm', kind: 'exact', digits: 4 })
      let tex: string
      if (!released) tex = `F = -kx_0 = -${tn(k)}(${tn(q.x, 3)}) = ${tn(Fs, 3)}\\,\\text{N}`
      else if (t >= S.regime.start && t < S.phase.start) tex = `\\zeta = \\frac{${tn(c, 3)}}{2\\sqrt{${tn(k)}\\cdot ${tn(m)}}} = ${tn(osc.zeta, 4)}`
      else if (t >= S.energy.start && t < S.solution.start) tex = `E = \\tfrac12(${tn(m)})(${tn(q.v, 3)})^2 + \\tfrac12(${tn(k)})(${tn(q.x, 3)})^2 = ${tn(en.total, 4)}\\,\\text{J}`
      else if (t >= S.solution.start) tex = `x_{exact} = ${tn(q.x, 5)}\\,\\text{m},\\; x_{RK4} = ${tn(num.x, 5)}\\,\\text{m}`
      else tex = `${tn(m)}(${tn(q.a, 3)}) + ${tn(c, 3)}(${tn(q.v, 3)}) + ${tn(k)}(${tn(q.x, 3)}) = ${tn(m * q.a + c * q.v + k * q.x, 6)}`
      let note: string
      const motion = vertical ? (q.v > 0 ? 'moving down' : 'moving up') : q.v > 0 ? 'moving right' : 'moving left'
      const springState = Math.abs(q.x) < 1e-3 ? 'at its rest length' : q.x > 0 ? 'stretched' : 'compressed'
      if (t < 1.6) note = `Pulling the block to x₀ = ${fmt(v.x0, 3)} m (spring ${v.x0 > 0 ? 'stretched' : v.x0 < 0 ? 'compressed' : 'at rest length'}).`
      else if (!released) note = `Held at x₀ = ${fmt(v.x0, 3)} m: the spring force is −kx₀ = ${fmt(Fs, 3)} N.${v.v0 !== 0 ? ` On release the block is pushed at ${fmt(v.v0, 2)} m/s.` : ''}`
      else if (t < S.phase.start && turning) note = `Turning point: v = 0 for an instant at x = ${fmt(q.x, 3)} m; the acceleration |a| = ${fmt(Math.abs(q.a), 3)} m/s² is largest here.`
      else if (t < S.phase.start && crossing) note = `Passing equilibrium: x = 0 so the spring force is zero; speed ${fmt(Math.abs(q.v), 3)} m/s is near its maximum.`
      else if (t >= S.phase.start && t < S.energy.start)
        note = Number.isFinite(osc.wd) && c > 0 ? `Phase point spirals inward: each loop lasts ${fmt(osc.period, 3)} s and shrinks by e^{−γT_d} = ${fmt(Math.exp(-osc.gamma * osc.period), 3)}.` : c === 0 ? 'No damping: the phase point circles the same ellipse forever.' : 'Overdamped/critical: the phase point slides into the origin without circling it.'
      else if (t >= S.energy.start && t < S.solution.start) note = `½mv² ${fmt(en.ke, 3)} J + ½kx² ${fmt(en.pe, 3)} J = ${fmt(en.total, 3)} J; the damper has turned ${fmt(lost, 3)} J into heat.`
      else if (t >= S.solution.start) note = `Closed form and RK4 agree to ${fmt(Math.abs(num.x - q.x), 2)} m at t = ${fmt(tau, 2)} s.`
      else note = `Spring ${springState}, block ${motion} at ${fmt(Math.abs(q.v), 2)} m/s (${speedText(r)}).`

      const path: [number, number][] = []
      if (released) {
        const n = Math.max(2, Math.ceil((tau / tauEnd) * 400) + 1)
        for (let i = 0; i < n; i++) {
          const z = osc.at((tau * i) / (n - 1))
          path.push([z.x, z.v])
        }
      }
      const data: SpringData = {
        vertical,
        x: q.x,
        v: q.v,
        a: released ? q.a : (-k * q.x) / m,
        s,
        L0,
        delta,
        A,
        block: b,
        vmax,
        amax: Math.max(amax, 1e-6),
        fmax: Math.max(fmax, 1e-6),
        k,
        c,
        m,
        held: !released,
        tau,
        tauEnd,
        energy: { ...en, lost },
        E0: Math.max(osc.E0, 1e-9),
        path,
        extrude: ease.out(phase(t, S.phase.start, S.phase.start + 1.2)),
        key,
        full,
      }
      return { values, tex, note, data }
    },
  }
}

export const springConcept: Concept<SpringData> = {
  id: 'spring-mass',
  title: 'Spring–mass–damper: m x″ + c x′ + k x = 0',
  category: 'Differential Equations',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'Connect a real coil spring and block to the second-order linear ODE, its exact solutions in every damping regime, the phase plane and the energy balance.',
  summary: 'A steel coil spring compresses and stretches exactly with the closed-form solution x(t); arrows show x, v, a and the forces, while the (x, v) trajectory is drawn in a phase plane and extruded along time.',
  formula: 'm\\ddot x + c\\dot x + kx = 0',
  expected: [
    'The spring length equals rest length + x(t) at every instant; the number of coils is fixed so the pitch changes.',
    'Underdamped, critically damped and overdamped responses follow their exact closed forms and agree with RK4.',
    'The phase trajectory is an ellipse for c = 0 and spirals into the origin for 0 < ζ < 1.',
    'Total mechanical energy decreases monotonically when c > 0.',
  ],
  related: ['pendulum', 'circular-motion', 'rotational-motion'],
  keywords: [
    'spring',
    'mass spring',
    'spring mass',
    'hooke',
    "hooke's law",
    'oscillation',
    'oscillator',
    'harmonic oscillator',
    'simple harmonic motion',
    'damped',
    'damping',
    'damper',
    'dashpot',
    'critical damping',
    'overdamped',
    'underdamped',
    'second order ode',
    'differential equation',
    'phase space',
    'phase plane',
    'stiffness',
    'shock absorber',
    'vibration',
  ],
  params: [
    { key: 'm', label: 'Mass', min: 0.2, max: 4, step: 0.05, value: 1, unit: 'kg', group: 'Oscillator' },
    { key: 'k', label: 'Spring stiffness k', min: 4, max: 80, step: 0.5, value: 16, unit: 'N/m', group: 'Oscillator' },
    { key: 'c', label: 'Damping c', min: 0, max: 20, step: 0.05, value: 0.8, unit: 'N·s/m', group: 'Oscillator' },
    { key: 'preset', label: 'Damping regime', min: 0, max: 4, step: 1, value: 0, options: [...presets], group: 'Oscillator' },
    { key: 'x0', label: 'Initial displacement x₀', min: -0.6, max: 0.6, step: 0.01, value: 0.4, unit: 'm', group: 'Initial conditions' },
    { key: 'v0', label: 'Initial velocity v₀', min: -1.5, max: 1.5, step: 0.05, value: 0, unit: 'm/s', group: 'Initial conditions' },
    { key: 'mount', label: 'Mounting', min: 0, max: 1, step: 1, value: 0, options: [...mounts], group: 'Setup' },
    { key: 'g', label: 'Gravity (hanging only)', min: 1.6, max: 25, step: 0.01, value: 9.81, unit: 'm/s²', group: 'Setup' },
  ],
  views: {
    default: { position: [-0.15, 2.4, 7.9], target: [-0.15, 1.05, -0.5] },
    phase: { position: [5.2, 2.9, 3.8], target: [-0.5, 1.45, -2.3] },
    energy: { position: [3.0, 1.8, 4.4], target: [1.9, 0.8, -1.2] },
    hang: { position: [0.3, 2.3, 8.9], target: [0.25, 1.85, -0.4] },
    hangPhase: { position: [5.6, 3.0, 4.6], target: [1.4, 1.9, -2.3] },
  },
  environment: { ground: 0, radius: 6 },
  rebuild: ['mount'],
  model: springModel,
  scene(kit, values) {
    const vertical = values.mount === 1
    const steel = kit.mat.metal(C.steel, 0.2)
    const dark = kit.mat.metal(C.darkSteel, 0.45)
    const anodised = kit.mat.metal('#2b313a', 0.5)
    const springMat = kit.mat.metal('#d9dde3', 0.16)
    const spring = coil(kit, springMat, { turns: 14, radius: 0.1, wire: COIL_WIRE })
    spring.mesh.name = 'spring'
    kit.inspect(spring.mesh, () => ({ name: 'Coil spring', lines: [`k = ${fmt(cur.k, 2)} N/m, 14 turns`, `length ${fmt((spring.mesh.userData.length ?? 0) / cur.s, 4)} m`, `rest length ${fmt(cur.L0, 3)} m${vertical ? ` (+ static stretch ${fmt(cur.delta, 3)} m)` : ''}`] }))
    const block = kit.box(1, 1, 1, kit.mat.metal('#8d97a6', 0.32))
    block.name = 'block'
    const blockStripe = kit.box(1, 1, 1, kit.mat.plastic(palette.lime, 0.4))
    const plateA = kit.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 28), dark)
    const plateB = kit.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 28), dark)
    const massLabel = kit.label('', { kind: 'label' })
    let cur = { k: 16, s: 1, L0: 1.5, delta: 0, m: 1, x: 0 }
    kit.inspect(block, () => ({ name: 'Mass block', lines: [`m = ${fmt(cur.m, 2)} kg`, `x = ${fmt(cur.x, 4)} m from equilibrium`, 'Size drawn ∝ m^1/3 (constant density)'] }))

    // Support hardware.
    const wheels: THREE.Mesh[] = []
    let wall: THREE.Mesh | null = null
    const bolts: THREE.Mesh[] = []
    if (!vertical) {
      const base = kit.box(5.6, 0.08, 1.0, anodised)
      base.position.set(WALL_X + 2.65, 0.04, 0)
      for (const z of [-0.16, 0.16]) kit.rod(steel, 0.018).set(kit.v(WALL_X + 0.1, 0.13, z), kit.v(WALL_X + 5.3, 0.13, z))
      for (const x of [WALL_X + 0.2, WALL_X + 5.2]) for (const z of [-0.16, 0.16]) kit.box(0.06, 0.05, 0.06, dark).position.set(x, 0.105, z)
      wall = kit.box(0.16, 1.2, 0.96, kit.mat.metal('#59616d', 0.4))
      wall.position.set(WALL_X - 0.08, 0.68, 0)
      const gusset = kit.box(0.5, 0.06, 0.9, dark)
      gusset.position.set(WALL_X - 0.3, 0.11, 0)
      for (const y of [0.3, 1.1]) for (const z of [-0.34, 0.34]) {
        const b = kit.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 6), kit.mat.metal('#d0d5dc', 0.2))
        b.rotation.z = Math.PI / 2
        b.position.set(WALL_X + 0.005, y, z)
        bolts.push(b)
      }
      for (let i = 0; i < 4; i++) {
        const w = kit.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 18), kit.mat.matte('#15181d', 0.6))
        w.rotation.x = Math.PI / 2
        wheels.push(w)
      }
    } else {
      const base = kit.box(1.1, 0.07, 0.9, anodised)
      base.position.set(-1.0, 0.035, -0.4)
      kit.rod(steel, 0.05).set(kit.v(-1.0, 0.07, -0.4), kit.v(-1.0, TOP_Y + 0.16, -0.4))
      kit.box(0.18, 0.18, 0.18, dark).position.set(-1.0, TOP_Y + 0.16, -0.4)
      kit.rod(steel, 0.035).set(kit.v(-1.0, TOP_Y + 0.16, -0.4), kit.v(0.12, TOP_Y + 0.16, -0.4))
      kit.rod(steel, 0.03).set(kit.v(0, TOP_Y + 0.16, -0.4), kit.v(0, TOP_Y + 0.16, 0.08))
      kit.box(0.34, 0.05, 0.34, dark).position.set(0, TOP_Y + 0.11, 0)
    }
    // Damper (dashpot): cylinder fixed at the support, piston rod attached to the block.
    const pot = kit.rod(kit.mat.metal('#3b4350', 0.35), 0.055)
    const potCap = kit.rod(dark, 0.062)
    const piston = kit.rod(kit.mat.metal('#e6e9ee', 0.12), 0.014)
    const tab = kit.box(1, 1, 1, dark)
    kit.inspect(pot.mesh, () => ({ name: 'Damper (dashpot)', lines: ['Force −c v opposes the velocity', 'Turns mechanical energy into heat'] }))

    // Equilibrium marker and ruler.
    const eqLine = kit.line(palette.lime, 1.6, { dashed: true, opacity: 0.85 })
    const eqLabel = kit.label('equilibrium x = 0', { kind: 'label' })
    const eqMark = kit.mesh(new THREE.ConeGeometry(0.05, 0.1, 16), kit.mat.glow(palette.lime))
    eqMark.name = 'equilibrium'
    const ticks = Array.from({ length: 33 }, () => kit.box(1, 1, 1, kit.mat.glow('#c9d2df', 0.85)))
    const tickLabels = Array.from({ length: 9 }, () => kit.label('', { kind: 'axis' }))

    const xArrow = labelled(kit, palette.lime, 'x')
    const vArrow = labelled(kit, C.velocity, 'v')
    const aArrow = labelled(kit, C.centripetal, 'a')
    const fArrow = labelled(kit, C.force, 'F = −kx')
    const dArrow = labelled(kit, C.tangential, '−cv')
    vArrow.arrow.group.name = 'velocityArrow'
    fArrow.arrow.group.name = 'springForceArrow'

    // Phase plane panel with the trajectory and its time-extruded tube.
    const panel = kit.mesh(new THREE.PlaneGeometry(1, 1), kit.mat.fresh(palette.blue, { transparent: true, opacity: 0.07, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }))
    panel.castShadow = panel.receiveShadow = false
    const frame = Array.from({ length: 4 }, () => kit.rod(kit.mat.glow('#4a5566', 0.9), 0.006))
    const axX = kit.rod(kit.mat.glow('#8c96a8', 0.9), 0.007)
    const axV = kit.rod(kit.mat.glow('#8c96a8', 0.9), 0.007)
    const axXLabel = kit.label('x', { kind: 'axis' })
    const axVLabel = kit.label('v', { kind: 'axis' })
    const panelTitle = kit.label('phase plane (x, v)', { kind: 'note' })
    const traj = kit.line(palette.teal, 2.6)
    const dot = kit.sphere(0.055, kit.mat.glow(palette.white))
    dot.name = 'phasePoint'
    const link = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.6 })
    const tubeMat = kit.mat.fresh(palette.teal, { transparent: true, opacity: 0.85, emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.15 })
    const tube = kit.tube([kit.v(0, 0, 0), kit.v(0, 0, -1)], 0.016, tubeMat)
    tube.mesh.name = 'phaseTube'
    const tAxis = kit.rod(kit.mat.glow('#6d7788', 0.8), 0.006)
    const tAxisLabel = kit.label('t', { kind: 'axis' })
    let tubeKey = ''
    let tubeLengths: number[] = [0]

    const energy = bars(kit, [
      { label: '½mv²', color: C.ke },
      { label: '½kx²', color: C.pe },
      { label: 'E', color: C.total },
      { label: 'heat', color: C.lost },
    ], { title: 'Energy (J)', height: 1.0, width: 0.22, gap: 0.22 })
    energy.group.position.set(vertical ? -2.15 : 2.2, 0, vertical ? -1.0 : -1.55)

    return {
      update({ data }, _values, opts) {
        const { s, x, block: b } = data
        cur = { k: data.k, s, L0: data.L0, delta: data.delta, m: data.m, x }
        const helpers = opts.helpers
        // Geometry of this mounting: +x direction, anchor, and a perpendicular "up" for stacking arrows.
        const dir = vertical ? kit.v(0, -1, 0) : kit.v(1, 0, 0)
        const side = vertical ? kit.v(1, 0, 0) : kit.v(0, 1, 0)
        const yc = vertical ? 0 : 0.155 + b / 2
        const anchor = vertical ? kit.v(0, TOP_Y + 0.085, 0) : kit.v(WALL_X + 0.0125, yc, 0)
        const len = s * (data.L0 + data.delta + x)
        const end = anchor.clone().addScaledVector(dir, len)
        // The coil spans exactly anchor → end (its end turns sit inside the two mounting plates).
        spring.set(anchor, end)
        const q = new THREE.Quaternion().setFromUnitVectors(kit.v(0, 1, 0), dir)
        plateA.quaternion.copy(q)
        plateA.position.copy(anchor)
        plateB.quaternion.copy(q)
        plateB.position.copy(end)
        const along = b * 1.1
        const center = end.clone().addScaledVector(dir, along / 2 + 0.0125)
        block.position.copy(center)
        block.scale.set(vertical ? b : along, vertical ? along : b, b)
        blockStripe.position.copy(center).add(vertical ? kit.v(0, 0, b / 2 + 0.003) : kit.v(0, 0, b / 2 + 0.003))
        blockStripe.scale.set(vertical ? b * 0.98 : along * 0.98, (vertical ? along : b) * 0.16, 0.006)
        massLabel.set(`${fmt(data.m, 2)} kg`).at(center.clone().addScaledVector(side, -b * 0.2).add(kit.v(0, 0, b / 2 + 0.02)))
        wheels.forEach((w, i) => {
          w.position.set(center.x + (i < 2 ? -1 : 1) * along * 0.32, 0.165, i % 2 ? 0.16 : -0.16)
        })
        // Dashpot behind the spring.
        const showPot = data.c > 1e-9
        const potZ = vertical ? -0.3 : -0.33
        pot.mesh.visible = potCap.mesh.visible = piston.mesh.visible = tab.visible = showPot
        if (showPot) {
          const a0 = anchor.clone().add(kit.v(0, 0, potZ))
          const potLen = s * (data.L0 + data.delta) * 0.42
          const a1 = a0.clone().addScaledVector(dir, potLen)
          pot.set(a0, a1)
          potCap.set(a1.clone().addScaledVector(dir, -0.03), a1.clone().addScaledVector(dir, 0.01))
          const rodEnd = end.clone().add(kit.v(0, 0, potZ)).addScaledVector(dir, 0.02)
          piston.set(a1.clone().addScaledVector(dir, -potLen * 0.5), rodEnd)
          tab.position.copy(end.clone().addScaledVector(dir, 0.04)).add(kit.v(0, 0, (potZ - b / 2) / 2))
          tab.scale.set(vertical ? 0.06 : 0.04, vertical ? 0.04 : 0.06, Math.abs(potZ) - b / 2 + 0.06)
        }

        // Equilibrium and ruler (x measured from the equilibrium position of the block's centre).
        const eq = anchor.clone().addScaledVector(dir, s * (data.L0 + data.delta) + along / 2 + 0.0125)
        if (vertical) {
          eqLine.set(helpers ? [eq.clone().add(kit.v(-0.75, 0, 0)), eq.clone().add(kit.v(0.95, 0, 0))] : [])
          eqMark.position.copy(eq).add(kit.v(0.95, 0, 0))
          eqMark.rotation.set(0, 0, Math.PI / 2)
          eqLabel.at(eq.clone().add(kit.v(1.15, 0.12, 0)))
        } else {
          eqLine.set(helpers ? [kit.v(eq.x, 0.09, 0.5), kit.v(eq.x, 1.25, 0.5)] : [])
          eqMark.position.set(eq.x, 0.14, 0.52)
          eqMark.rotation.set(Math.PI, 0, 0)
          eqLabel.at(kit.v(eq.x, 1.38, 0.5))
        }
        eqLabel.show(helpers)
        const step = data.A * s > 0.9 ? 0.2 : 0.1
        // Label spacing ≥ 0.5 scene units so the numbers never collide.
        const labelEvery = [1, 2, 5, 10].find((k) => k * step * s >= 0.5) ?? 10
        let li = 0
        ticks.forEach((tick, i) => {
          const k = i - 16
          const off = k * step * s
          const show = Math.abs(k * step) <= data.A + 0.051 && helpers
          tick.visible = show
          if (!show) return
          const major = k % labelEvery === 0
          if (vertical) {
            tick.position.copy(eq).add(kit.v(0.62, -off, 0))
            tick.scale.set(major ? 0.14 : 0.08, 0.008, 0.008)
          } else {
            tick.position.set(eq.x + off, 0.085, 0.47)
            tick.scale.set(0.008, 0.008, major ? 0.1 : 0.05)
          }
          if (major && li < tickLabels.length) {
            const L = tickLabels[li++]
            L.set(k === 0 ? '0 m' : `${fmt(k * step, 1)}`).show(true)
            L.at(vertical ? eq.clone().add(kit.v(0.82, -off, 0)) : kit.v(eq.x + off, 0.09, 0.66))
          }
        })
        for (; li < tickLabels.length; li++) tickLabels[li].show(false)

        // Arrows: displacement along the ruler, v and a beside the block, forces on its face.
        const lift = b / 2
        const xFrom = vertical ? eq.clone().add(kit.v(0.42, 0, 0)) : kit.v(eq.x, 0.1, 0.56)
        xArrow.set(xFrom, xFrom.clone().addScaledVector(dir, s * x), !data.held || Math.abs(x) > 0.01, vertical ? kit.v(0.12, 0, 0) : kit.v(0, 0.1, 0.06))
        const kv = 0.85 / data.vmax,
          ka = 0.85 / data.amax,
          kf = 0.85 / data.fmax
        const vFrom = center.clone().addScaledVector(side, lift + 0.18)
        vArrow.set(vFrom, vFrom.clone().addScaledVector(dir, data.v * kv), !data.held, vertical ? kit.v(0.12, 0.05, 0) : kit.v(0.06, 0.1, 0))
        const aFrom = center.clone().addScaledVector(side, lift + 0.42)
        aArrow.set(aFrom, aFrom.clone().addScaledVector(dir, data.a * ka), helpers, vertical ? kit.v(0.12, 0.05, 0) : kit.v(0.06, 0.1, 0))
        const face = center.clone().add(kit.v(0, 0, b / 2 + 0.05))
        const fFrom = face.clone().addScaledVector(side, b * 0.2)
        fArrow.set(fFrom, fFrom.clone().addScaledVector(dir, -data.k * x * kf), true, vertical ? kit.v(0.2, 0, 0) : kit.v(0, 0.13, 0))
        const dFrom = face.clone().addScaledVector(side, -b * 0.2)
        dArrow.set(dFrom, dFrom.clone().addScaledVector(dir, -data.c * data.v * kf), helpers && data.c > 0, vertical ? kit.v(0.2, 0, 0) : kit.v(0, -0.13, 0))

        // Phase plane: horizontal mounting aligns its x axis with the block motion.
        const pc = vertical ? kit.v(2.25, 2.1, PANEL_Z) : kit.v(eq.x, 1.78, PANEL_Z)
        const sx = vertical ? 0.95 / data.A : s
        const sv = (vertical ? 0.95 : 0.78) / data.vmax
        const half = kit.v(sx * data.A + 0.28, vertical ? 1.2 : 0.95, 0)
        panel.position.copy(pc)
        panel.scale.set(half.x * 2, half.y * 2, 1)
        const corners = [kit.v(-1, -1, 0), kit.v(1, -1, 0), kit.v(1, 1, 0), kit.v(-1, 1, 0)].map((c) => pc.clone().add(kit.v(c.x * half.x, c.y * half.y, 0)))
        frame.forEach((f, i) => f.set(corners[i], corners[(i + 1) % 4]))
        axX.set(pc.clone().add(kit.v(-half.x + 0.06, 0, 0.002)), pc.clone().add(kit.v(half.x - 0.06, 0, 0.002)))
        axV.set(pc.clone().add(kit.v(0, -half.y + 0.06, 0.002)), pc.clone().add(kit.v(0, half.y - 0.06, 0.002)))
        axXLabel.at(pc.clone().add(kit.v(half.x - 0.02, 0.12, 0)))
        axVLabel.at(pc.clone().add(kit.v(0.1, half.y - 0.08, 0)))
        panelTitle.at(pc.clone().add(kit.v(0, half.y + 0.16, 0)))
        const P = (xx: number, vv: number, z = 0.004) => pc.clone().add(kit.v(sx * xx, sv * vv, z))
        traj.set(data.path.map(([xx, vv]) => P(xx, vv)))
        dot.position.copy(P(x, data.v, 0.01))
        link.set(helpers ? [center.clone().addScaledVector(side, lift), dot.position.clone()] : [])

        // Time-extruded trajectory (x, v, t) behind the panel; rebuilt only when parameters change.
        const depth = 3.2
        if (tubeKey !== data.key + '|' + sx.toFixed(9) + pc.x.toFixed(9)) {
          tubeKey = data.key + '|' + sx.toFixed(9) + pc.x.toFixed(9)
          const pts = data.full.map(([xx, vv, tt]) => P(xx, vv, -(tt / data.tauEnd) * depth))
          tube.set(pts)
          tubeLengths = [0]
          for (let i = 1; i < pts.length; i++) tubeLengths.push(tubeLengths[i - 1] + pts[i].distanceTo(pts[i - 1]))
        }
        const show3d = data.extrude > 0 && !data.held
        tube.mesh.visible = show3d
        if (show3d) {
          const f = (data.tau / data.tauEnd) * (data.full.length - 1)
          const i = Math.min(data.full.length - 2, Math.floor(f))
          const lenNow = tubeLengths[i] + (tubeLengths[i + 1] - tubeLengths[i]) * (f - i)
          tube.reveal(lenNow / tubeLengths[tubeLengths.length - 1])
          tubeMat.opacity = 0.85 * data.extrude
        }
        tAxis.mesh.visible = show3d && helpers
        tAxis.set(pc.clone().add(kit.v(0, 0, 0.01)), pc.clone().add(kit.v(0, 0, -depth - 0.2)))
        tAxisLabel.show(show3d && helpers).at(pc.clone().add(kit.v(0.1, 0.1, -depth - 0.3)))

        const E0 = data.E0
        energy.set(
          [data.energy.ke, data.energy.pe, data.energy.total, data.energy.lost],
          E0,
          [short(data.energy.ke), short(data.energy.pe), short(data.energy.total), short(data.energy.lost)],
          E0,
        )
      },
    }
  },
}

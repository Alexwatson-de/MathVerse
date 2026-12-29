import { rk4Second, signChanges, type Sampled2 } from './dynamics-rk4'
import { dampedOscillator } from './spring-mass'

/** Arithmetic–geometric mean, iterated to machine precision. */
export function agm(a: number, b: number) {
  for (let i = 0; i < 60 && Math.abs(a - b) > 1e-15 * Math.abs(a); i++) {
    const m = 0.5 * (a + b)
    b = Math.sqrt(a * b)
    a = m
  }
  return 0.5 * (a + b)
}

/** Complete elliptic integral of the first kind K(k) = π / (2·AGM(1, √(1 − k²))), modulus k. */
export function ellipticK(k: number) {
  if (Math.abs(k) >= 1) return Infinity
  return Math.PI / (2 * agm(1, Math.sqrt(1 - k * k)))
}

export const smallAnglePeriod = (L: number, g: number) => 2 * Math.PI * Math.sqrt(L / g)

/** Exact period of the undamped pendulum released from rest at amplitude θ₀ (radians). */
export const exactPeriod = (L: number, g: number, theta0: number) => 4 * Math.sqrt(L / g) * ellipticK(Math.sin(Math.abs(theta0) / 2))

export type PendulumSpec = { L: number; g: number; m: number; b: number; theta0: number }

export function pendulumEnergy(p: PendulumSpec, theta: number, omega: number) {
  const ke = 0.5 * p.m * p.L * p.L * omega * omega
  const pe = p.m * p.g * p.L * (1 - Math.cos(theta))
  return { ke, pe, total: ke + pe }
}

export type PendulumRun = Sampled2 & {
  /** Times where θ = 0 (bob passes the lowest point). */
  crossings: number[]
  /** Times where ω = 0 after release (turning points). */
  turns: number[]
  /** Period from zero crossings up to `upTo`: 2(c_k − c_0)/k, needs ≥ 3 crossings. */
  measuredPeriod(upTo?: number): number | null
}

/**
 * Full nonlinear pendulum θ'' = −(g/L) sin θ − (b/m) θ', integrated once with RK4 on a fixed fine
 * step (≥ 3000 steps per small-angle period), released from rest at θ₀.
 */
export function pendulumRK4(p: PendulumSpec, tEnd: number, stepsPerPeriod = 3000): PendulumRun {
  const T0 = smallAnglePeriod(p.L, p.g)
  const dt = Math.max(T0 / stepsPerPeriod, tEnd / 400000)
  const k = p.g / p.L,
    d = p.b / p.m
  const run = rk4Second((_t, th, om) => -k * Math.sin(th) - d * om, p.theta0, 0, tEnd, dt)
  const crossings = signChanges(run.x, run.h, (t) => run.at(t).x)
  const turns = signChanges(run.v, run.h, (t) => run.at(t).v).filter((t) => t > 1e-9)
  const measuredPeriod = (upTo = Infinity) => {
    const c = crossings.filter((t) => t <= upTo)
    if (c.length < 3) return null
    return (2 * (c[c.length - 1] - c[0])) / (c.length - 1)
  }
  return Object.assign(run, { crossings, turns, measuredPeriod })
}

/** Linearised (sin θ ≈ θ) damped pendulum, exact closed form: θ'' + (b/m)θ' + (g/L)θ = 0. */
export function smallAngleModel(p: PendulumSpec) {
  return dampedOscillator(1, p.b / p.m, p.g / p.L, p.theta0, 0)
}

/** Relative period error of the small-angle model at amplitude θ₀: (T − T₀)/T. */
export const smallAngleError = (theta0: number) => 1 - smallAnglePeriod(1, 1) / exactPeriod(1, 1, theta0)

/** Largest amplitude (radians) whose small-angle period error stays below `tolerance` (bisection). */
export function smallAngleLimit(tolerance = 0.01) {
  let a = 1e-6,
    b = Math.PI * 0.999
  for (let i = 0; i < 80; i++) {
    const c = 0.5 * (a + b)
    if (smallAngleError(c) < tolerance) a = c
    else b = c
  }
  return a
}

import { rk4Second } from './dynamics-rk4'

/**
 * Linear damped oscillator m x'' + c x' + k x = 0 with x(0) = x0, x'(0) = v0.
 * Exact closed forms for every regime; ζ = c / (2√(km)).
 */
export type Regime = 'undamped' | 'underdamped' | 'critically damped' | 'overdamped'

export function dampedOscillator(m: number, c: number, k: number, x0: number, v0: number) {
  const w0 = Math.sqrt(k / m)
  const gamma = c / (2 * m)
  const zeta = gamma / w0
  let regime: Regime
  let wd = NaN
  let at: (t: number) => { x: number; v: number; a: number }
  const accel = (x: number, v: number) => -(c * v + k * x) / m
  if (Math.abs(zeta - 1) < 1e-9) {
    regime = 'critically damped'
    const A = x0,
      B = v0 + gamma * x0
    at = (t) => {
      const e = Math.exp(-gamma * t)
      const x = (A + B * t) * e
      const v = (B - gamma * (A + B * t)) * e
      return { x, v, a: accel(x, v) }
    }
  } else if (zeta < 1) {
    regime = c === 0 ? 'undamped' : 'underdamped'
    wd = w0 * Math.sqrt(1 - zeta * zeta)
    const A = x0,
      B = (v0 + gamma * x0) / wd
    at = (t) => {
      const e = Math.exp(-gamma * t)
      const cs = Math.cos(wd * t),
        sn = Math.sin(wd * t)
      const x = e * (A * cs + B * sn)
      const v = e * ((-gamma * A + wd * B) * cs + (-gamma * B - wd * A) * sn)
      return { x, v, a: accel(x, v) }
    }
  } else {
    regime = 'overdamped'
    const s = w0 * Math.sqrt(zeta * zeta - 1)
    const r1 = -gamma + s,
      r2 = -gamma - s
    const C1 = (v0 - r2 * x0) / (r1 - r2),
      C2 = x0 - C1
    at = (t) => {
      const e1 = Math.exp(r1 * t),
        e2 = Math.exp(r2 * t)
      const x = C1 * e1 + C2 * e2
      const v = r1 * C1 * e1 + r2 * C2 * e2
      return { x, v, a: accel(x, v) }
    }
  }
  /** Energy bound: ½kx² ≤ E(0) for c ≥ 0, so |x| ≤ A for all t ≥ 0. */
  const amplitude = Math.sqrt(x0 * x0 + (m * v0 * v0) / k)
  const energy = (t: number) => {
    const s = at(t)
    const ke = 0.5 * m * s.v * s.v,
      pe = 0.5 * k * s.x * s.x
    return { ke, pe, total: ke + pe }
  }
  return {
    m,
    c,
    k,
    x0,
    v0,
    w0,
    gamma,
    zeta,
    wd,
    regime,
    /** Damped period 2π/ω_d (NaN unless oscillating). */
    period: Number.isFinite(wd) ? (2 * Math.PI) / wd : NaN,
    naturalPeriod: (2 * Math.PI) / w0,
    amplitude,
    E0: 0.5 * m * v0 * v0 + 0.5 * k * x0 * x0,
    at,
    energy,
    /** Exponential envelope ±A e^{−γt} of an underdamped solution. */
    envelope: (t: number) => (Number.isFinite(wd) ? Math.hypot(x0, (v0 + gamma * x0) / wd) * Math.exp(-gamma * t) : NaN),
  }
}
export type Oscillator = ReturnType<typeof dampedOscillator>

/** Independent RK4 solution of the same ODE, used to cross-check the closed form. */
export function oscillatorRK4(m: number, c: number, k: number, x0: number, v0: number, tEnd: number, dt = 1e-3) {
  return rk4Second((_t, x, v) => -(c * v + k * x) / m, x0, v0, tEnd, dt)
}

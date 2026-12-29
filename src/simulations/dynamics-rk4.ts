/**
 * Fixed-step classical Runge–Kutta (RK4) for scalar second-order ODEs x'' = f(t, x, v),
 * sampled once on a fine grid and read back with cubic Hermite interpolation.
 * Pure: the result depends only on its arguments, so scrubbing a timeline never integrates.
 */
export type Accel = (t: number, x: number, v: number) => number

export type Sampled2 = {
  /** Grid step actually used (tEnd / n). */
  h: number
  n: number
  tEnd: number
  x: Float64Array
  v: Float64Array
  a: Float64Array
  /** Interpolated state; t is clamped to [0, tEnd]. */
  at(t: number): { x: number; v: number; a: number }
}

/** Cubic Hermite interpolation on [0, h] with values p and slopes m, at s ∈ [0, 1]. */
export function hermite(p0: number, m0: number, p1: number, m1: number, h: number, s: number) {
  const s2 = s * s,
    s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * h * m1
}

/** Bisection on a sign change of g over [a, b] (assumes g(a)·g(b) ≤ 0). */
export function refineRoot(g: (t: number) => number, a: number, b: number, iterations = 60) {
  let ga = g(a)
  if (ga === 0) return a
  for (let i = 0; i < iterations; i++) {
    const c = 0.5 * (a + b)
    const gc = g(c)
    if (gc === 0) return c
    if (ga * gc < 0) b = c
    else {
      a = c
      ga = gc
    }
  }
  return 0.5 * (a + b)
}

export function rk4Second(f: Accel, x0: number, v0: number, tEnd: number, dt: number): Sampled2 {
  const T = Math.max(tEnd, 1e-9)
  const n = Math.max(1, Math.ceil(T / dt - 1e-9))
  const h = T / n
  const X = new Float64Array(n + 1),
    Vv = new Float64Array(n + 1),
    A = new Float64Array(n + 1)
  let x = x0,
    v = v0
  X[0] = x
  Vv[0] = v
  A[0] = f(0, x, v)
  for (let i = 0; i < n; i++) {
    const t = i * h
    const k1x = v,
      k1v = f(t, x, v)
    const k2x = v + 0.5 * h * k1v,
      k2v = f(t + 0.5 * h, x + 0.5 * h * k1x, v + 0.5 * h * k1v)
    const k3x = v + 0.5 * h * k2v,
      k3v = f(t + 0.5 * h, x + 0.5 * h * k2x, v + 0.5 * h * k2v)
    const k4x = v + h * k3v,
      k4v = f(t + h, x + h * k3x, v + h * k3v)
    x += (h / 6) * (k1x + 2 * k2x + 2 * k3x + k4x)
    v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v)
    X[i + 1] = x
    Vv[i + 1] = v
    A[i + 1] = f(t + h, x, v)
  }
  const at = (t: number) => {
    const c = Math.min(Math.max(t, 0), T)
    const i = Math.min(n - 1, Math.floor(c / h))
    const s = (c - i * h) / h
    const xi = hermite(X[i], Vv[i], X[i + 1], Vv[i + 1], h, s)
    const vi = hermite(Vv[i], A[i], Vv[i + 1], A[i + 1], h, s)
    return { x: xi, v: vi, a: f(c, xi, vi) }
  }
  return { h, n, tEnd: T, x: X, v: Vv, a: A, at }
}

/** Times where a sampled signal changes sign (refined on the interpolant). Excludes t = 0. */
export function signChanges(values: Float64Array, h: number, interp: (t: number) => number) {
  const out: number[] = []
  for (let i = 0; i + 1 < values.length; i++) {
    const a = values[i],
      b = values[i + 1]
    if (a === 0) continue
    if (a * b < 0 || b === 0) out.push(refineRoot(interp, i * h, (i + 1) * h))
  }
  return out
}

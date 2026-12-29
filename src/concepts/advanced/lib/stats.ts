// Probability helpers shared by the advanced concepts. Pure functions, no Three.js.

const SQRT_PI = Math.sqrt(Math.PI)
export const SQRT2 = Math.SQRT2

/** Error function to ~1e-14 absolute: Maclaurin series for |x| < 3, continued fraction for erfc beyond. */
export function erf(x: number): number {
  if (Number.isNaN(x)) return NaN
  const ax = Math.abs(x)
  if (ax >= 3) return Math.sign(x) * (1 - erfcTail(ax))
  const x2 = x * x
  let term = x,
    sum = x
  for (let n = 1; n < 200; n++) {
    term *= -x2 / n
    const add = term / (2 * n + 1)
    sum += add
    if (Math.abs(add) < 1e-17) break
  }
  return (2 / SQRT_PI) * sum
}

/** Complementary error function; accurate in the tails (relative error ~1e-13 for x ≥ 3). */
export function erfc(x: number): number {
  if (Number.isNaN(x)) return NaN
  if (x >= 3) return erfcTail(x)
  if (x <= -3) return 2 - erfcTail(-x)
  return 1 - erf(x)
}

// erfc(x) = e^{-x²}/√π · 1/(x + ½/(x + 1/(x + 3/2/(x + 2/(x + …))))), evaluated bottom-up.
function erfcTail(x: number) {
  if (x > 27) return 0
  let f = x
  for (let k = 120; k >= 1; k--) f = x + k / 2 / f
  return Math.exp(-x * x) / SQRT_PI / f
}

/** Standard normal CDF Φ(z) = ½(1 + erf(z/√2)). */
export const Phi = (z: number) => (z < -3 ? 0.5 * erfc(-z / SQRT2) : 0.5 * (1 + erf(z / SQRT2)))

/** Standard normal quantile by bisection on Φ (monotone), |error| < 1e-13. */
export function PhiInv(p: number): number {
  if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN
  let lo = -40,
    hi = 40
  for (let i = 0; i < 120; i++) {
    const mid = (lo + hi) / 2
    if (Phi(mid) < p) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export const normalPdf = (x: number, mu = 0, sigma = 1) => Math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (sigma * Math.sqrt(2 * Math.PI))

/** P(a ≤ X ≤ b) for X ~ N(μ, σ²). */
export function normalProb(a: number, b: number, mu: number, sigma: number) {
  const lo = Math.min(a, b),
    hi = Math.max(a, b)
  const za = (lo - mu) / sigma,
    zb = (hi - mu) / sigma
  // Use the tail that keeps precision.
  if (za > 0) return 0.5 * (erfc(za / SQRT2) - erfc(zb / SQRT2))
  if (zb < 0) return 0.5 * (erfc(-zb / SQRT2) - erfc(-za / SQRT2))
  return 0.5 * (erf(zb / SQRT2) - erf(za / SQRT2))
}

/** Bivariate normal density with means (mx, my), deviations (sx, sy) and correlation rho. */
export function bivariatePdf(x: number, y: number, mx: number, my: number, sx: number, sy: number, rho: number) {
  const u = (x - mx) / sx,
    v = (y - my) / sy
  const q = (u * u - 2 * rho * u * v + v * v) / (1 - rho * rho)
  return Math.exp(-q / 2) / (2 * Math.PI * sx * sy * Math.sqrt(1 - rho * rho))
}

export function binomial(n: number, k: number) {
  if (k < 0 || k > n) return 0
  let c = 1
  for (let i = 1; i <= Math.min(k, n - k); i++) c = (c * (n - i + 1)) / i
  return Math.round(c)
}
export const binomialPmf = (n: number, k: number, p: number) => binomial(n, k) * p ** k * (1 - p) ** (n - k)

const glCache = new Map<number, { x: number[]; w: number[] }>()
/** Gauss–Legendre nodes and weights on [−1, 1] (Newton iteration on P_n). */
export function gaussLegendre(n: number) {
  const hit = glCache.get(n)
  if (hit) return hit
  const x: number[] = [],
    w: number[] = []
  for (let i = 1; i <= n; i++) {
    let z = Math.cos((Math.PI * (i - 0.25)) / (n + 0.5))
    let dp = 1
    for (let it = 0; it < 100; it++) {
      let p0 = 1,
        p1 = z
      for (let k = 2; k <= n; k++) {
        const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k
        p0 = p1
        p1 = p2
      }
      dp = (n * (z * p1 - p0)) / (z * z - 1)
      const dz = p1 / dp
      z -= dz
      if (Math.abs(dz) < 1e-16) break
    }
    x.push(z)
    w.push(2 / ((1 - z * z) * dp * dp))
  }
  const r = { x, w }
  glCache.set(n, r)
  return r
}

/** Composite Gauss–Legendre quadrature of f over [a,b]×[c,d] with panels×panels cells. */
export function integrate2(f: (u: number, v: number) => number, a: number, b: number, c: number, d: number, panels = 24, order = 8) {
  const { x, w } = gaussLegendre(order)
  const hu = (b - a) / panels,
    hv = (d - c) / panels
  let sum = 0
  for (let i = 0; i < panels; i++)
    for (let j = 0; j < panels; j++) {
      const u0 = a + (i + 0.5) * hu,
        v0 = c + (j + 0.5) * hv
      for (let p = 0; p < order; p++)
        for (let q = 0; q < order; q++) sum += w[p] * w[q] * f(u0 + (x[p] * hu) / 2, v0 + (x[q] * hv) / 2)
    }
  return (sum * hu * hv) / 4
}

/** Composite Gauss–Legendre quadrature of f over [a,b]. */
export function integrate1(f: (u: number) => number, a: number, b: number, panels = 32, order = 10) {
  const { x, w } = gaussLegendre(order)
  const h = (b - a) / panels
  let sum = 0
  for (let i = 0; i < panels; i++) {
    const m = a + (i + 0.5) * h
    for (let p = 0; p < order; p++) sum += w[p] * f(m + (x[p] * h) / 2)
  }
  return (sum * h) / 2
}

/** Box–Muller standard normal draws from a uniform generator. */
export function gaussian(rand: () => number) {
  const u = Math.max(1e-12, rand()),
    v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

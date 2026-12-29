import type { Point } from './types'

export type Fn = (x: number) => number

const finite = Number.isFinite
const eps = Number.EPSILON

// A plot can be undefined on part (or all) of the requested interval.
function value(f: Fn, x: number): number {
  if (!finite(x)) return NaN
  try {
    const y = f(x)
    return finite(y) ? y : NaN
  } catch {
    return NaN
  }
}

function opposite(a: number, b: number) {
  return (a < 0 && b > 0) || (a > 0 && b < 0)
}

// Follow a suspicious interval's largest change. A jump retains most of it
// even under magnification; a large slope alone is not evidence of a gap.
function hasJump(f: Fn, [a, ya]: Point, [b, yb]: Point): boolean {
  let change = Math.abs(ya - yb)
  for (let i = 0; i < 24; i++) {
    const m = a + (b - a) / 2
    if (m === a || m === b) break
    const y = value(f, m)
    if (!finite(y)) return true
    change = Math.max(change, Math.abs(ya - y), Math.abs(yb - y))
    if (Math.abs(ya - y) > Math.abs(yb - y)) {
      b = m
      yb = y
    } else {
      a = m
      ya = y
    }
  }
  const noise = 32 * eps * Math.max(Math.abs(ya), Math.abs(yb))
  return Math.abs(ya - yb) > 0.01 * change + noise
}

// A sign change brackets poles too. Require the residuals to shrink on BOTH
// sides instead of accepting convergence of the abscissas alone.
function crossing(f: Fn, [a, ya]: Point, [b, yb]: Point): number | null {
  const scale = Math.max(Math.abs(ya), Math.abs(yb))
  for (let i = 0; i < 80; i++) {
    const m = a + (b - a) / 2
    if (m === a || m === b) break
    const y = value(f, m)
    if (!finite(y)) return null
    if (y === 0) return m
    if (opposite(ya, y)) {
      b = m
      yb = y
    } else {
      a = m
      ya = y
    }
  }
  if (Math.max(Math.abs(ya), Math.abs(yb)) > scale * 1e-4) return null
  return Math.abs(ya) < Math.abs(yb) ? a : b
}

// Golden-section search inside a sampled turning bracket. Shrink ties
// symmetrically to avoid drifting to the edge of a rounded-off minimum.
function turn(f: Fn, a: number, b: number, sign: number): Point | null {
  const r = (3 - Math.sqrt(5)) / 2
  for (let i = 0; i < 60; i++) {
    const l = a + r * (b - a),
      h = b - r * (b - a)
    if (l === a || h === b) break
    const yl = value(f, l),
      yh = value(f, h)
    if (!finite(yl) || !finite(yh)) return null
    if (sign * yl <= sign * yh) b = h
    if (sign * yh <= sign * yl) a = l
  }
  const x = a + (b - a) / 2
  const y = value(f, x)
  return finite(y) ? [x, y] : null
}

/**
 * Window estimates, not a complete root isolation or a continuity proof.
 * Range is the finite sampled [low, high] including refined turns, NOT a
 * bound across gaps. Only isolated zeros and interior turns are enumerated.
 * Sub-grid features, point holes and badly scaled/aliased functions can fool
 * any finite sampling scheme. The y-intercept is independent of the window.
 */
export function analyze(f: Fn, xmin: number, xmax: number) {
  const roots: number[] = [],
    maxima: Point[] = [],
    minima: Point[] = []
  let low = Infinity,
    high = -Infinity,
    gaps = false
  const y0 = value(f, 0)
  const intercept = finite(y0) ? y0 : null
  function observe(y: number) {
    if (!finite(y)) gaps = true
    else {
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  }
  const [a, b] = xmin <= xmax ? [xmin, xmax] : [xmax, xmin]
  const samples: Point[] = []
  const n = 2048
  if (!finite(b - a)) gaps = true
  else {
    for (let i = 0; i <= n; i++) {
      const x = i === n ? b : a + (b - a) * (i / n)
      const prev = samples.at(-1)
      if (prev && x === prev[0]) continue
      if (prev && prev[0] < 0 && x > 0) samples.push([0, y0])
      samples.push([x, x === 0 ? y0 : value(f, x)])
    }
  }
  for (const [, y] of samples) observe(y)
  const dy = samples.slice(1).map((p, i) => Math.abs(p[1] - samples[i][1]))
  const broken = dy.map((d, i) => {
    if (!finite(d)) return true
    const neighbor = Math.min(dy[i - 1] ?? Infinity, dy[i + 1] ?? Infinity)
    if (d === 0 || d <= 4 * neighbor) return false
    return hasJump(f, samples[i], samples[i + 1])
  })
  if (broken.some(Boolean)) gaps = true

  function bracket(p: Point, q: Point) {
    if (!opposite(p[1], q[1])) return
    const root = crossing(f, p, q)
    if (root === null) gaps = true
    else roots.push(root)
  }
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i],
      left = samples[i - 1],
      right = samples[i + 1]
    const [x, y] = p
    if (!finite(y)) continue
    if (y === 0 && left?.[1] !== 0 && right?.[1] !== 0) roots.push(x)
    // sin(pi), for example, isn't exactly zero in binary arithmetic.
    if ((!left || !right) && y !== 0 && Math.abs(y) < 1e-11 * (dy[i] ?? dy[i - 1])) roots.push(x)
    if (right && !broken[i]) bracket(p, right)
    if (!left || !right || broken[i - 1] || broken[i]) continue
    // Include a tie between adjacent samples straddling the true turn.
    const end = right[1] === y ? i + 2 : i + 1
    const q = samples[end]
    if (!q || broken[end - 1] || !opposite(y - left[1], q[1] - y)) continue
    const sign = y < left[1] ? 1 : -1
    const t = turn(f, left[0], q[0], sign)
    if (!t || hasJump(f, left, t) || hasJump(f, t, q)) {
      gaps = true
      continue
    }
    observe(t[1])
    if (sign > 0) minima.push(t)
    else maxima.push(t)
    if (opposite(left[1], y) || opposite(y, q[1]) || left[1] === 0 || q[1] === 0 || y === 0) continue
    // An even-multiplicity root need not change sign. Conversely, two
    // nearby simple roots can hide in one cell on either side of a turn.
    const prominence = Math.max(Math.abs(left[1] - t[1]), Math.abs(q[1] - t[1]))
    if (Math.abs(t[1]) <= prominence * 1e-10) roots.push(t[0])
    else {
      bracket(left, t)
      bracket(t, q)
    }
  }
  roots.sort((x, y) => x - y)
  const unique = roots.filter(
    (x, i) => i === 0 || x - roots[i - 1] > 16 * eps * Math.max(Math.abs(x), Math.abs(roots[i - 1]), b - a),
  )
  const range: Point | null = low <= high ? [low, high] : null
  return { roots: unique, maxima, minima, range, gaps, intercept }
}

/** Two-sided finite differences. Prefer agreement between step sizes before
 * roundoff dominates. Also check one-sided stencils: a symmetric difference
 * alone would happily report zero at a corner. NaN means unresolved. */
export function derivative(f: Fn, x: number, order = 1): number {
  const y = value(f, x)
  if (!finite(y) || (order !== 1 && order !== 2)) return NaN
  let answer = NaN,
    error = Infinity
  let l2 = NaN,
    r2 = NaN,
    l4 = NaN,
    r4 = NaN,
    previous = NaN,
    central = NaN
  // Binary steps reduce the asymmetry of x +/- h after rounding.
  let h = 2 ** (Math.floor(Math.log2(Math.max(1, Math.abs(x)))) - 4)
  for (let i = 0; i < 38 && x + h !== x && x - h !== x; i++, h /= 2) {
    const a = value(f, x - h),
      b = value(f, x + h)
    const l = (y - a) / h,
      r = (b - y) / h
    const d = order === 1 ? (r + l) / 2 : (r - l) / h
    const refined = (4 * d - central) / 3
    const noise = (8 * eps * Math.max(Math.abs(y), Math.abs(a), Math.abs(b))) / h ** order
    const change = Math.abs(refined - previous)
    const score = change / 15 + noise
    const disagreement =
      order === 1
        ? Math.abs(8 * (r - l) - 6 * (r2 - l2) + (r4 - l4)) / 3
        : Math.abs(5 * (r2 + l2) - 4 * (r + l) - (r4 + l4)) / h
    const scale = Math.max(1, Math.abs(refined))
    // At large x an early, very wide stencil can look spuriously flat.
    // Discard it if smaller, still well-resolved steps contradict it.
    if (noise < 1e-6 * scale && Math.abs(answer - refined) > 1e-4 * scale) {
      answer = NaN
      error = Infinity
    }
    if (
      score < error &&
      noise < 1e-5 * scale &&
      change < 1e-6 * scale &&
      disagreement < 2e-5 * Math.max(1e-6, Math.abs(refined)) + 8 * noise
    ) {
      answer = refined + (refined - previous) / 15
      error = score
    }
    central = d
    previous = refined
    l4 = l2
    r4 = r2
    l2 = l
    r2 = r
  }
  return finite(answer) ? answer : NaN
}

/**
 * Proper finite-interval quadrature only, not a principal value. Compare
 * Boole and five-point Lobatto rules (different interior nodes, both sample
 * endpoints), subdividing locally. Seed multiple panels to reduce aliasing.
 * Reject undefined samples, unresolved jumps and exhausted budgets, even
 * when an improper integral might exist. Very narrow spikes can be missed.
 */
export function integrate(f: Fn, a: number, b: number): number {
  if (!finite(b - a)) return NaN
  if (a === b) return 0
  if (a > b) return -integrate(f, b, a)
  if (a < 0 && b > 0 && !finite(value(f, 0))) return NaN
  let budget = 100_000
  const sample = (x: number) => (--budget >= 0 ? value(f, x) : NaN)
  const offset = (1 - Math.sqrt(3 / 7)) / 2
  function panel(l: number, r: number, u: number, v: number, depth: number, absolute?: number): number {
    if (!finite(u) || !finite(v)) return NaN
    const w = r - l,
      m = l + w / 2
    if (m === l || m === r) return NaN
    const y = sample(m)
    const p = sample(l + w / 4),
      q = sample(r - w / 4)
    const s = sample(l + w * offset),
      t = sample(r - w * offset)
    const boole = (7 * (u + v) + 32 * (p + q) + 12 * y) / 90
    const lobatto = (9 * (u + v) + 49 * (s + t) + 64 * y) / 180
    if (!finite(boole) || !finite(lobatto)) return NaN
    const high = Math.max(u, v, y, p, q, s, t),
      low = Math.min(u, v, y, p, q, s, t)
    const variation = high - low
    // Scale the absolute floor once per seed panel, so multiplying a pole
    // by a tiny constant cannot make its quadrature error look acceptable.
    absolute ??= Math.min(1e-14, 1e-12 * w * Math.max(Math.abs(high), Math.abs(low)))
    const tol = 1e-11 * Math.abs(lobatto) + absolute / w
    if (Math.abs(boole - lobatto) <= tol) {
      // The two rules can cancel the same antisymmetric discontinuity.
      // Also check deep panels before accepting on absolute tolerance.
      if (
        variation > 0 &&
        (depth < 16 || Math.abs(p - q) > 0.85 * variation || Math.abs(u - v) < 0.1 * variation)
      ) {
        if (hasJump(sample, [l, u], [m, y]) || hasJump(sample, [m, y], [r, v])) return NaN
      }
      return w * lobatto
    }
    if (depth === 0) return NaN
    const left = panel(l, m, u, y, depth - 1, absolute)
    if (!finite(left)) return NaN
    return left + panel(m, r, y, v, depth - 1, absolute)
  }
  let sum = 0,
    l = a,
    u = sample(a)
  for (let i = 1; i <= 16; i++) {
    const r = i === 16 ? b : a + (b - a) * (i / 16)
    const v = sample(r)
    sum += panel(l, r, u, v, 32)
    if (!finite(sum)) return NaN
    l = r
    u = v
  }
  return sum
}

/** Literal finite sum, not a check that the underlying integral exists. */
export function riemann(
  f: Fn,
  a: number,
  b: number,
  n: number,
  rule: 'left' | 'right' | 'midpoint' | 'trapezoid',
): number {
  if (!finite(b - a) || !Number.isInteger(n) || n < 1 || n > 1_000_000) return NaN
  if (a === b) return 0
  const h = (b - a) / n
  let sum = 0,
    correction = 0
  const end = rule === 'left' || rule === 'midpoint' ? n - 1 : n
  for (let i = rule === 'right' ? 1 : 0; i <= end; i++) {
    const x = rule === 'midpoint' ? a + (i + 0.5) * h : i === n ? b : a + i * h
    const weight = rule === 'trapezoid' && (i === 0 || i === n) ? 0.5 : 1
    const term = h * weight * value(f, x) - correction
    const next = sum + term
    if (!finite(next)) return NaN
    correction = next - sum - term
    sum = next
  }
  return sum
}

function oneSide(f: Fn, x: number, direction: number): number {
  const ys: number[] = []
  // A non-dyadic ratio reduces repeated sampling at the same phase.
  let h = Math.max(0.125, Math.abs(x) * 1e-6)
  for (let i = 0; i < 16 && h > 128 * eps * Math.abs(x); i++, h *= 0.23) {
    const y = value(f, x + direction * h)
    if (finite(y)) ys.push(y)
    else ys.length = 0
  }
  if (ys.length < 6) return NaN
  const last = ys[ys.length - 1]
  const changes = ys.slice(1).map((y, i) => y - ys[i])
  const ratios = changes.slice(1).map((d, i) => d / changes[i])
  const tail = ratios.slice(-5)
  const growth = Math.min(...tail)
  // Sustained geometric growth (poles) or essentially constant nonzero
  // increments under geometric zoom (log singularities), not magnitude alone.
  const pole = growth > 1.1 && Math.max(...tail) < 1.02 * growth
  const log = tail.every((r) => Math.abs(r - 1) < 1e-5)
  const delta = changes[changes.length - 1]
  if ((pole || log) && last * Math.sign(delta) > 0 && Math.abs(delta) > 1e-5 * Math.abs(last)) {
    return Math.sign(last) * Infinity
  }

  // Aitken extrapolation for a contracting leading error term (including
  // fractional powers). Compare several successive estimates and require
  // the closest raw observations to corroborate them. Don't just use f(x).
  const limits = ratios.map((r, i) => ys[i + 2] + (Math.abs(r) < 0.8 ? (changes[i + 1] * r) / (1 - r) : 0))
  let best = NaN,
    error = Infinity
  // A large vertical offset must not conceal bounded oscillation.
  const scale = Math.max(...ys) - Math.min(...ys)
  const noise = 16 * eps * Math.abs(last)
  if (!finite(scale)) return NaN
  // A sudden collapse to exactly zero after a nonzero plateau is often
  // catastrophic cancellation, e.g. (1 - cos(h)) / h^2, not convergence.
  const nonzero = ys.findLast((y) => y !== 0)
  if (last === 0 && nonzero !== undefined && Math.abs(nonzero) > 0.01 * scale) return NaN
  const contracting = growth > 0 && growth < 0.8 && Math.max(...tail) - growth < 1e-4
  for (let i = 2; i < limits.length; i++) {
    const estimate = limits[i]
    const spread = Math.max(Math.abs(estimate - limits[i - 1]), Math.abs(estimate - limits[i - 2]))
    if (spread > 1e-7 * scale + noise || spread > error) continue
    if (ys.slice(-3).some((y) => Math.abs(y - estimate) > (contracting ? 0.01 : 0.002) * scale + noise))
      continue
    if (Math.abs(ys[i + 2] - estimate) > 0.002 * scale + noise) continue
    best = estimate
    error = spread
  }
  return best
}

/** Heuristic punctured limit. NaN denotes an unresolved side; infinities
 * indicate apparent divergence. Only agreeing finite sides yield an estimate.
 * Slow convergence, roundoff and oscillation below sampling scale can mislead. */
export function approach(f: Fn, x: number) {
  const left = oneSide(f, x, -1),
    right = oneSide(f, x, 1)
  const scale = Math.max(Math.abs(left), Math.abs(right))
  const tolerance = 1e-8 * Math.min(1, scale) + 64 * eps * Math.max(1, scale)
  const estimate =
    finite(left) && finite(right) && Math.abs(left - right) <= tolerance ? left / 2 + right / 2 : null
  return { left, right, estimate }
}

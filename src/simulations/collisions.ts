/**
 * One-dimensional collisions with a coefficient of restitution e ∈ [0, 1].
 * Cart i (left) with velocity u1 meets cart j (right) with u2 < u1:
 *   v1 = (m1u1 + m2u2 + m2 e (u2 − u1)) / (m1 + m2)
 *   v2 = (m1u1 + m2u2 + m1 e (u1 − u2)) / (m1 + m2)
 * so momentum is conserved exactly and v2 − v1 = −e (u2 − u1).
 */
export function collide1D(m1: number, u1: number, m2: number, u2: number, e: number) {
  const M = m1 + m2
  const p = m1 * u1 + m2 * u2
  return { v1: (p + m2 * e * (u2 - u1)) / M, v2: (p + m1 * e * (u1 - u2)) / M }
}

/** Kinetic energy lost in a two-body collision: ½ μ (1 − e²) (u1 − u2)². */
export const energyLoss = (m1: number, u1: number, m2: number, u2: number, e: number) => 0.5 * ((m1 * m2) / (m1 + m2)) * (1 - e * e) * (u1 - u2) ** 2

export type CollisionEvent = {
  t: number
  /** Index of the left cart of the contact (contact between i and i + 1). */
  i: number
  /** Velocities of all carts just before and just after. */
  before: number[]
  after: number[]
  /** Approach speed u_i − u_{i+1} (> 0) and separation speed v_{i+1} − v_i after. */
  approach: number
  separation: number
  /** Whether the latch engaged (carts stay together). */
  latched: boolean
}
type Segment = { t: number; y: number[]; v: number[] }

/**
 * Event-driven motion of carts on a frictionless track, in contact coordinates: cart i touches
 * cart i + 1 when y_i = y_{i+1} (the fixed contact distance between centres is removed).
 * Between events every cart moves uniformly; at each event the earliest approaching neighbour
 * pair collides with the exact formula. With e = 0 the carts latch and move as one body
 * (clusters), so later impacts on a latched train involve the whole train.
 */
export function simulateCarts(m: number[], y0: number[], u: number[], e: number, maxEvents = 80) {
  const n = m.length
  const y = y0.slice(),
    v = u.slice()
  const stuck: boolean[] = Array(Math.max(0, n - 1)).fill(false)
  const segments: Segment[] = [{ t: 0, y: y.slice(), v: v.slice() }]
  const events: CollisionEvent[] = []
  let t = 0
  let truncated = false
  const latch = e === 0
  const cluster = (i: number) => {
    let a = i,
      b = i
    while (a > 0 && stuck[a - 1]) a--
    while (b < n - 1 && stuck[b]) b++
    return [a, b] as const
  }
  for (let k = 0; k < maxEvents; k++) {
    let best = Infinity,
      which = -1
    for (let i = 0; i < n - 1; i++) {
      if (stuck[i]) continue
      const closing = v[i] - v[i + 1]
      if (closing <= 1e-12) continue
      const dt = Math.max(0, (y[i + 1] - y[i]) / closing)
      if (dt < best) {
        best = dt
        which = i
      }
    }
    if (which < 0) break
    t += best
    for (let i = 0; i < n; i++) y[i] += v[i] * best
    // Contact is exact: snap the touching pair together (removes round-off drift).
    y[which + 1] = y[which]
    const before = v.slice()
    const [a0, a1] = cluster(which),
      [b0, b1] = cluster(which + 1)
    let mA = 0,
      mB = 0
    for (let i = a0; i <= a1; i++) mA += m[i]
    for (let i = b0; i <= b1; i++) mB += m[i]
    const r = collide1D(mA, v[which], mB, v[which + 1], e)
    for (let i = a0; i <= a1; i++) v[i] = r.v1
    for (let i = b0; i <= b1; i++) v[i] = r.v2
    if (latch) {
      stuck[which] = true
      const common = r.v1
      for (let i = a0; i <= b1; i++) v[i] = common
    }
    events.push({ t, i: which, before, after: v.slice(), approach: before[which] - before[which + 1], separation: v[which + 1] - v[which], latched: latch })
    segments.push({ t, y: y.slice(), v: v.slice() })
    if (k === maxEvents - 1) truncated = true
  }
  if (truncated) {
    // Pathological cascades (inelastic collapse): merge everything still approaching.
    const P = v.reduce((s, vi, i) => s + m[i] * vi, 0),
      M = m.reduce((s, x) => s + x, 0)
    for (let i = 0; i < n; i++) v[i] = P / M
    segments.push({ t, y: y.slice(), v: v.slice() })
  }
  const at = (time: number) => {
    const s = Math.max(0, time)
    let lo = 0,
      hi = segments.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (segments[mid].t <= s) lo = mid
      else hi = mid - 1
    }
    const seg = segments[lo]
    return { y: seg.y.map((yi, i) => yi + seg.v[i] * (s - seg.t)), v: seg.v.slice() }
  }
  const momentum = (vs: number[]) => vs.reduce((s, vi, i) => s + m[i] * vi, 0)
  const kinetic = (vs: number[]) => vs.reduce((s, vi, i) => s + 0.5 * m[i] * vi * vi, 0)
  const M = m.reduce((s, x) => s + x, 0)
  return {
    m,
    e,
    events,
    segments,
    truncated,
    at,
    momentum,
    kinetic,
    totalMass: M,
    initial: u.slice(),
    final: v.slice(),
    /** Centre-of-mass velocity, constant because no external horizontal force acts. */
    vcm: momentum(u) / M,
  }
}
export type CartRun = ReturnType<typeof simulateCarts>

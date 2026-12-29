// Point-charge electrostatics in units with Coulomb's constant k = 1:
//   E(r) = Σ q_i (r − r_i)/|r − r_i|³,   V(r) = Σ q_i/|r − r_i|.
// Field lines and test-charge trajectories are integrated once with RK4 on fixed or
// deterministic adaptive steps, so callers can interpolate them as pure functions of time.

export type Vec = [number, number, number]
export type Charge = { q: number; p: Vec }

export function field(charges: readonly Charge[], p: Vec): Vec {
  let ex = 0,
    ey = 0,
    ez = 0
  for (const c of charges) {
    const dx = p[0] - c.p[0],
      dy = p[1] - c.p[1],
      dz = p[2] - c.p[2]
    const r2 = dx * dx + dy * dy + dz * dz
    const s = c.q / (r2 * Math.sqrt(r2))
    ex += s * dx
    ey += s * dy
    ez += s * dz
  }
  return [ex, ey, ez]
}
export function potential(charges: readonly Charge[], p: Vec) {
  let v = 0
  for (const c of charges) v += c.q / Math.hypot(p[0] - c.p[0], p[1] - c.p[1], p[2] - c.p[2])
  return v
}
export const norm = (v: Vec) => Math.hypot(v[0], v[1], v[2])
const add = (a: Vec, b: Vec, s = 1): Vec => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
function unit(v: Vec): Vec {
  const n = norm(v)
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0]
}

export type FieldLine = {
  points: Vec[]
  /** Cumulative arc length at each point. */
  arc: number[]
  length: number
  /** Why integration stopped. */
  end: 'negative' | 'positive' | 'bounds' | 'steps' | 'null'
  /** Index of the charge the line ends on, or −1. */
  endCharge: number
  /** Index of the charge the line starts from. */
  from: number
}

/**
 * Trace dr/ds = E/|E| (unit tangent, arc-length parameter) with classical RK4 from `start`.
 * Stops on reaching a negative charge (snapped to its surface), another positive charge,
 * the bounding sphere, a field null, or the step limit.
 */
export function traceFieldLine(
  charges: readonly Charge[],
  start: Vec,
  from: number,
  o: { h?: number; maxSteps?: number; bound?: number; stop?: number; snap?: number; inside?: (p: Vec) => boolean } = {},
): FieldLine {
  const h = o.h ?? 0.03,
    maxSteps = o.maxSteps ?? 900,
    bound = o.bound ?? 6,
    stop = o.stop ?? 0.14,
    snap = o.snap ?? 0.1
  const inside = o.inside ?? ((q: Vec) => norm(q) <= bound)
  const dir = (p: Vec) => unit(field(charges, p))
  const points: Vec[] = [start]
  const arc = [0]
  let p = start
  let end: FieldLine['end'] = 'steps'
  let endCharge = -1
  let previous: Vec | null = null
  for (let i = 0; i < maxSteps; i++) {
    const k1 = dir(p)
    // A reversal of direction means the line has run into a field null (saddle point).
    if (previous && k1[0] * previous[0] + k1[1] * previous[1] + k1[2] * previous[2] < -0.5) {
      end = 'null'
      break
    }
    previous = k1
    const k2 = dir(add(p, k1, h / 2))
    const k3 = dir(add(p, k2, h / 2))
    const k4 = dir(add(p, k3, h))
    const step: Vec = [(k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) / 6, (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) / 6, (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]) / 6]
    if (norm(step) < 1e-6) {
      end = 'null'
      break
    }
    let next = add(p, step, h)
    let hit = -1
    charges.forEach((c, j) => {
      if (hit < 0 && dist(next, c.p) < stop && !(j === from && i < 8)) hit = j
    })
    if (hit >= 0) {
      const c = charges[hit]
      if (c.q < 0) {
        next = add(c.p, unit([next[0] - c.p[0], next[1] - c.p[1], next[2] - c.p[2]]), snap)
        end = 'negative'
      } else end = 'positive'
      endCharge = hit
      arc.push(arc[arc.length - 1] + dist(p, next))
      points.push(next)
      break
    }
    arc.push(arc[arc.length - 1] + dist(p, next))
    points.push(next)
    p = next
    if (!inside(p)) {
      end = 'bounds'
      break
    }
  }
  return { points, arc, length: arc[arc.length - 1], end, endCharge, from }
}

/** Seed directions in rings of latitude, symmetric about the z = 0 plane (where the charges lie). */
export function seedDirections(high: boolean): Vec[] {
  const rings: [number, number, number][] = high
    ? [
        [0, 10, 0.5],
        [36, 7, 0.5],
        [-36, 7, 0.5],
        [70, 3, 0.25],
        [-70, 3, 0.25],
      ]
    : [
        [0, 8, 0.5],
        [45, 5, 0.5],
        [-45, 5, 0.5],
      ]
  const out: Vec[] = []
  for (const [el, n, off] of rings) {
    const e = (el * Math.PI) / 180
    for (let i = 0; i < n; i++) {
      const a = ((i + off) / n) * Math.PI * 2
      out.push([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)])
    }
  }
  return out
}

/** Field lines from every positive charge (seeds on a small sphere around it). */
export function fieldLines(charges: readonly Charge[], seeds: Vec[], o: { radius?: number; h?: number; bound?: number; inside?: (p: Vec) => boolean } = {}) {
  const r = o.radius ?? 0.16
  const lines: FieldLine[] = []
  charges.forEach((c, i) => {
    if (c.q <= 0) return
    for (const d of seeds) lines.push(traceFieldLine(charges, add(c.p, d, r), i, { h: o.h, bound: o.bound, inside: o.inside }))
  })
  return lines
}

/** Point at arc length s along a traced line (linear interpolation) and its unit tangent. */
export function alongLine(line: FieldLine, s: number): { p: Vec; t: Vec } {
  const { arc, points } = line
  const x = Math.max(0, Math.min(line.length, s))
  let lo = 0,
    hi = arc.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (arc[mid] <= x) lo = mid
    else hi = mid
  }
  const seg = arc[hi] - arc[lo] || 1
  const k = (x - arc[lo]) / seg
  const a = points[lo],
    b = points[hi]
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], t: unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) }
}

export type Trajectory = {
  samples: { t: number; p: Vec; v: Vec }[]
  dt: number
  end: 'running' | 'collision' | 'escaped'
  endTime: number
  /** Index of the charge hit, or −1. */
  hit: number
  at(t: number): { p: Vec; v: Vec; t: number }
  energy(p: Vec, v: Vec): { kinetic: number; potential: number; total: number }
}

/**
 * Motion of a test charge (charge qt, mass m) in the static field: m r'' = qt E(r).
 * Classical RK4 with deterministic adaptive sub-steps (shorter near charges) between stored
 * samples every `dt` seconds; positions between samples use cubic Hermite interpolation.
 * The test charge's own field is neglected (test-charge approximation).
 */
export function trajectory(
  charges: readonly Charge[],
  qt: number,
  m: number,
  r0: Vec,
  v0: Vec,
  duration: number,
  o: { dt?: number; collide?: number; bound?: number } = {},
): Trajectory {
  const dt = o.dt ?? 1 / 60,
    collide = o.collide ?? 0.3,
    bound = o.bound ?? 8
  const qmax = Math.max(...charges.map((c) => Math.abs(c.q)))
  const acc = (p: Vec): Vec => {
    const e = field(charges, p)
    return [(qt * e[0]) / m, (qt * e[1]) / m, (qt * e[2]) / m]
  }
  const nearest = (p: Vec) => {
    let best = Infinity,
      idx = -1
    charges.forEach((c, i) => {
      const d = dist(p, c.p)
      if (d < best) {
        best = d
        idx = i
      }
    })
    return { d: best, i: idx }
  }
  const samples: Trajectory['samples'] = [{ t: 0, p: r0, v: v0 }]
  let p = r0,
    v = v0,
    t = 0
  let end: Trajectory['end'] = 'running'
  let hit = -1
  const steps = Math.ceil(duration / dt)
  outer: for (let i = 1; i <= steps; i++) {
    const target = i * dt
    while (t < target - 1e-12) {
      const r = nearest(p).d
      const speed = norm(v)
      const tc = Math.min(speed > 1e-9 ? r / speed : Infinity, Math.sqrt((m * r * r * r) / Math.max(1e-9, Math.abs(qt) * qmax)))
      const h = Math.min(target - t, Math.max(1e-6, 0.01 * tc), dt / 2)
      const a1 = acc(p),
        v1 = v
      const a2 = acc(add(p, v1, h / 2)),
        v2 = add(v, a1, h / 2)
      const a3 = acc(add(p, v2, h / 2)),
        v3 = add(v, a2, h / 2)
      const a4 = acc(add(p, v3, h)),
        v4 = add(v, a3, h)
      p = [p[0] + (h / 6) * (v1[0] + 2 * v2[0] + 2 * v3[0] + v4[0]), p[1] + (h / 6) * (v1[1] + 2 * v2[1] + 2 * v3[1] + v4[1]), p[2] + (h / 6) * (v1[2] + 2 * v2[2] + 2 * v3[2] + v4[2])]
      v = [v[0] + (h / 6) * (a1[0] + 2 * a2[0] + 2 * a3[0] + a4[0]), v[1] + (h / 6) * (a1[1] + 2 * a2[1] + 2 * a3[1] + a4[1]), v[2] + (h / 6) * (a1[2] + 2 * a2[2] + 2 * a3[2] + a4[2])]
      t += h
      const n = nearest(p)
      if (n.d < collide) {
        end = 'collision'
        hit = n.i
        samples.push({ t, p, v })
        break outer
      }
      if (norm(p) > bound) {
        end = 'escaped'
        samples.push({ t, p, v })
        break outer
      }
    }
    samples.push({ t: target, p, v })
  }
  const endTime = samples[samples.length - 1].t
  const at = (time: number) => {
    const s = Math.max(0, Math.min(time, endTime))
    let lo = Math.min(samples.length - 2, Math.max(0, Math.floor(s / dt)))
    while (lo > 0 && samples[lo].t > s) lo--
    while (lo < samples.length - 2 && samples[lo + 1].t < s) lo++
    const A = samples[lo],
      B = samples[Math.min(samples.length - 1, lo + 1)]
    const h = B.t - A.t
    if (h <= 0) return { p: B.p, v: B.v, t: s }
    const u = (s - A.t) / h
    // Cubic Hermite for position, linear for velocity.
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1,
      h10 = u ** 3 - 2 * u ** 2 + u,
      h01 = -2 * u ** 3 + 3 * u ** 2,
      h11 = u ** 3 - u ** 2
    const P = [0, 1, 2].map((k) => h00 * A.p[k] + h10 * h * A.v[k] + h01 * B.p[k] + h11 * h * B.v[k]) as Vec
    const V = [0, 1, 2].map((k) => A.v[k] + (B.v[k] - A.v[k]) * u) as Vec
    return { p: P, v: V, t: s }
  }
  const energy = (pp: Vec, vv: Vec) => {
    const kinetic = 0.5 * m * (vv[0] ** 2 + vv[1] ** 2 + vv[2] ** 2)
    const pot = qt * potential(charges, pp)
    return { kinetic, potential: pot, total: kinetic + pot }
  }
  return { samples, dt, end, endTime, hit, at, energy }
}

// ─── Magnetic field of a long straight wire ────────────────────────────────

export const MU0 = 4e-7 * Math.PI
/** |B| = μ₀ I / (2π r) in tesla for current I (A) at distance r (m). */
export const wireField = (I: number, r: number) => (MU0 * I) / (2 * Math.PI * r)

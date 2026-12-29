// Deterministic Galton board: seeded left/right bounces, board layout, ball schedule
// and time-parameterized ball positions. Pure functions, no Three.js.
import { random } from '../../../animations/timeline'

export type GaltonLayout = {
  rows: number
  dx: number
  dy: number
  /** y of the top peg row */
  y0: number
  rPeg: number
  rb: number
  binTop: number
  floor: number
  cols: number
  entryY: number
}

export type GaltonBall = {
  /** 1 = bounce right, 0 = bounce left, one entry per row */
  path: number[]
  bin: number
  release: number
  hop: number
  enterBin: number
  land: number
  slot: number
  layer: number
  col: number
}

export type GaltonSim = {
  layout: GaltonLayout
  balls: GaltonBall[]
  counts: number[]
  /** Ball indices sorted by landing time. */
  order: number[]
  lands: number[]
}

export const G = 26 // scene units / s², for the final drop into a bin

/** Bounce outcomes only (the experiment itself): rows × balls Bernoulli(p) draws from one seeded stream. */
export function galtonPaths(rows: number, p: number, balls: number, seed: number) {
  const rnd = random(seed * 7919 + 17)
  const paths: number[][] = []
  for (let b = 0; b < balls; b++) {
    const path: number[] = []
    for (let r = 0; r < rows; r++) path.push(rnd() < p ? 1 : 0)
    paths.push(path)
  }
  return paths
}

export function galtonLayout(rows: number, maxCount: number): GaltonLayout {
  const dx = 6.6 / (rows + 2)
  const dy = dx * 0.866
  const y0 = 9.0
  const rPeg = Math.max(0.04, 0.1 * dx)
  const binTop = y0 - (rows - 1) * dy - 0.85 * dy
  const floor = 0.34
  const Hb = binTop - floor - 0.05
  const wall = 0.06 * dx
  let rb = 0.19 * dx,
    cols = 1
  for (let k = 0; k < 400; k++) {
    cols = Math.max(1, Math.floor((dx - wall) / (2 * rb * 1.04)))
    const layers = Math.ceil(Math.max(1, maxCount) / cols)
    if (layers * 2 * rb <= Hb) break
    rb *= 0.99
  }
  return { rows, dx, dy, y0, rPeg, rb, binTop, floor, cols, entryY: y0 + 1.4 * dy }
}

export const pegX = (L: GaltonLayout, r: number, j: number) => (j - r / 2) * L.dx
export const pegY = (L: GaltonLayout, r: number) => L.y0 - r * L.dy
export const binX = (L: GaltonLayout, k: number) => (k - L.rows / 2) * L.dx
/** Column order fills from the middle of a bin outward, so stacks grow as even mounds. */
export function columnOrder(cols: number) {
  const mid = (cols - 1) / 2
  return Array.from({ length: cols }, (_, c) => c).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
}
export function slotPosition(L: GaltonLayout, bin: number, slot: number): [number, number] {
  const order = columnOrder(L.cols)
  const layer = Math.floor(slot / L.cols),
    col = order[slot % L.cols]
  const x = binX(L, bin) + (col - (L.cols - 1) / 2) * 2 * L.rb * 1.04
  return [x, L.floor + L.rb + layer * 2 * L.rb]
}

export type Schedule = { single: number; few: number; many: number; manyLength: number }
export const HOP = { single: 0.42, few: 0.2, many: 0.12 }
export const FEW = 9

/** Release time and hop duration for ball b. */
export function releaseOf(b: number, n: number, s: Schedule) {
  if (b === 0) return { release: s.single + 0.5, hop: HOP.single }
  const F = Math.min(FEW, n - 1)
  if (b <= F) return { release: s.few + 0.3 + (b - 1) * 0.55, hop: HOP.few }
  const M = n - 1 - F
  const q = M > 1 ? (b - F - 1) / (M - 1) : 0
  return { release: s.many + 0.2 + (s.manyLength - 2.6) * q ** 0.8, hop: HOP.many }
}

export function simulateGalton(rows: number, p: number, n: number, seed: number, s: Schedule): GaltonSim {
  const paths = galtonPaths(rows, p, n, seed)
  const counts = new Array(rows + 1).fill(0)
  for (const path of paths) counts[path.reduce((a, b) => a + b, 0)]++
  const layout = galtonLayout(rows, Math.max(...counts))
  const balls: GaltonBall[] = paths.map((path, b) => {
    const { release, hop } = releaseOf(b, n, s)
    return { path, bin: path.reduce((a, c) => a + c, 0), release, hop, enterBin: release + hop * (0.8 + rows), land: 0, slot: 0, layer: 0, col: 0 }
  })
  // Slots are assigned in the order balls enter their bin.
  const byEntry = balls.map((_, i) => i).sort((a, b) => balls[a].enterBin - balls[b].enterBin || a - b)
  const filled = new Array(rows + 1).fill(0)
  for (const i of byEntry) {
    const ball = balls[i]
    ball.slot = filled[ball.bin]++
    ball.layer = Math.floor(ball.slot / layout.cols)
    ball.col = ball.slot % layout.cols
    const [, y] = slotPosition(layout, ball.bin, ball.slot)
    ball.land = ball.enterBin + Math.sqrt((2 * Math.max(0, layout.binTop - y)) / G)
  }
  const order = balls.map((_, i) => i).sort((a, b) => balls[a].land - balls[b].land || a - b)
  return { layout, balls, counts, order, lands: order.map((i) => balls[i].land) }
}

/** Ball position (board plane) at time t, or null before release. Pure in t. */
export function ballPosition(sim: GaltonSim, b: number, t: number): [number, number] | null {
  const L = sim.layout
  const ball = sim.balls[b]
  const tau = t - ball.release
  if (tau < 0) return null
  const h = ball.hop
  const contact = (r: number, j: number): [number, number] => [pegX(L, r, j), pegY(L, r) + L.rPeg + L.rb]
  const first = 0.8 * h
  if (tau < first) {
    // Free fall from the funnel onto the first peg.
    const s = tau / first
    const [x, y] = contact(0, 0)
    return [x, L.entryY + (y - L.entryY) * s * s]
  }
  const rows = L.rows
  const k = (tau - first) / h
  if (k < rows) {
    const r = Math.floor(k),
      s = k - r
    let j = 0
    for (let i = 0; i < r; i++) j += ball.path[i]
    const [xa, ya] = contact(r, j)
    const jb = j + ball.path[r]
    const [xb, yb] = r + 1 < rows ? contact(r + 1, jb) : [binX(L, jb), L.binTop]
    // Smooth bounce arc: a small hop up off the peg, then down onto the next one.
    const bounce = 0.34 * L.dy
    const ease = s * s * (3 - 2 * s) * 0.35 + s * 0.65
    return [xa + (xb - xa) * ease, ya + (yb - ya) * s + 4 * bounce * s * (1 - s)]
  }
  // Drop into the bin, drifting sideways to the assigned column.
  const [sx, sy] = slotPosition(L, ball.bin, ball.slot)
  const td = t - ball.enterBin
  const T = ball.land - ball.enterBin
  if (td >= T) return [sx, sy]
  const y = L.binTop - 0.5 * G * td * td
  const q = T > 0 ? td / T : 1
  const x0 = binX(L, ball.bin)
  return [x0 + (sx - x0) * q * q * (3 - 2 * q), Math.max(sy, y)]
}

/** Prefix statistics in landing order: counts, mean and sample variance after m landings. */
export function prefixStats(sim: GaltonSim) {
  const n = sim.balls.length
  const counts: number[][] = [new Array(sim.layout.rows + 1).fill(0)]
  const mean: number[] = [NaN],
    variance: number[] = [NaN]
  let sum = 0,
    sum2 = 0
  for (let m = 1; m <= n; m++) {
    const k = sim.balls[sim.order[m - 1]].bin
    const c = counts[m - 1].slice()
    c[k]++
    counts.push(c)
    sum += k
    sum2 += k * k
    mean.push(sum / m)
    variance.push(m > 1 ? (sum2 - (sum * sum) / m) / (m - 1) : NaN)
  }
  return { counts, mean, variance }
}

export function landedAt(sim: GaltonSim, t: number) {
  // Binary search on sorted landing times.
  let lo = 0,
    hi = sim.lands.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sim.lands[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

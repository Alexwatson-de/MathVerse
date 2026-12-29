// Small, dependency-free linear algebra used by the Linear Algebra concepts.
// Pure functions only (no Three.js): models and tests import these directly.

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
/** Row-major 2×2: [a, b, c, d] = [[a, b], [c, d]]. */
export type Mat2 = [number, number, number, number]
/** Row-major 3×3. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

export const EPS = 1e-9
export const I2: Mat2 = [1, 0, 0, 1]
export const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
/** Snap floating-point round-off (|x| < 1e-12) to exact zero. */
export const clean = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x)

// ---------- 2×2 ----------
export const mul2 = (A: Mat2, v: Vec2): Vec2 => [A[0] * v[0] + A[1] * v[1], A[2] * v[0] + A[3] * v[1]]
export const det2 = (A: Mat2) => clean(A[0] * A[3] - A[1] * A[2])
export const tr2 = (A: Mat2) => A[0] + A[3]
export const matmul2 = (A: Mat2, B: Mat2): Mat2 => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3]]
export function inv2(A: Mat2): Mat2 | null {
  const d = det2(A)
  if (Math.abs(d) < EPS) return null
  return [A[3] / d, -A[1] / d, -A[2] / d, A[0] / d]
}
/** Straight-line blend (1 − u)I + uA. */
export const blend2 = (A: Mat2, u: number): Mat2 => [1 - u + u * A[0], u * A[1], u * A[2], 1 - u + u * A[3]]
export const rot2 = (theta: number): Mat2 => [Math.cos(theta), -Math.sin(theta), Math.sin(theta), Math.cos(theta)]
export const len2 = (v: Vec2) => Math.hypot(v[0], v[1])
/** Signed area of a polygon (shoelace formula); positive for counter-clockwise order. */
export function shoelace(points: Vec2[]) {
  let s = 0
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[(i + 1) % points.length]
    s += x0 * y1 - x1 * y0
  }
  return s / 2
}

export type Eigen2 = {
  tr: number
  det: number
  /** tr² − 4 det */
  disc: number
  kind: 'distinct' | 'repeated' | 'scalar' | 'complex'
  /** Real eigenvalues, dominant (largest |λ|) first; one entry for a repeated root. */
  values: number[]
  /** Unit eigenvectors matching `values` (none listed for a scalar matrix, where every vector qualifies). */
  vectors: Vec2[]
  /** Complex pair re ± i·im (im > 0) when kind = 'complex'. */
  re: number
  im: number
  /** Eigenvector for re + i·im as [[Re v₁, Im v₁], [Re v₂, Im v₂]]. */
  cvec?: [Vec2, Vec2]
}

/** Eigen-decomposition of a real 2×2 matrix from λ² − tr λ + det = 0. */
export function eig2(A: Mat2): Eigen2 {
  const [a, b, c, d] = A
  const tr = a + d,
    det = det2(A)
  const disc = tr * tr - 4 * det
  const scale = Math.max(1, Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(d)) ** 2
  const base = { tr, det, disc, re: tr / 2, im: 0 }
  const vecFor = (l: number): Vec2 | null => {
    const u: Vec2 = [b, l - a],
      w: Vec2 = [l - d, c]
    const v = len2(u) >= len2(w) ? u : w
    const n = len2(v)
    return n < 1e-9 ? null : [v[0] / n, v[1] / n]
  }
  if (disc < -1e-10 * scale) {
    const im = Math.sqrt(-disc) / 2
    return { ...base, kind: 'complex', values: [], vectors: [], im, cvec: [[b, 0], [tr / 2 - a, im]] }
  }
  if (disc <= 1e-10 * scale) {
    const l = tr / 2
    const v = vecFor(l)
    if (!v || (Math.abs(a - l) < 1e-9 && Math.abs(d - l) < 1e-9 && Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9))
      return { ...base, kind: 'scalar', values: [l], vectors: [] }
    return { ...base, kind: 'repeated', values: [l], vectors: [v] }
  }
  const r = Math.sqrt(disc)
  const ls = [(tr + r) / 2, (tr - r) / 2].sort((x, y) => Math.abs(y) - Math.abs(x) || y - x)
  return { ...base, kind: 'distinct', values: ls, vectors: ls.map((l) => vecFor(l)!) }
}

// ---------- 3-vectors ----------
export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm3 = (a: Vec3) => Math.hypot(a[0], a[1], a[2])
export const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
export function unit3(a: Vec3): Vec3 | null {
  const n = norm3(a)
  return n < EPS ? null : scale3(a, 1 / n)
}
/** Angle between two vectors in radians, or NaN when either is zero. */
export function angle3(a: Vec3, b: Vec3) {
  const n = norm3(a) * norm3(b)
  if (n < EPS) return NaN
  return Math.acos(Math.max(-1, Math.min(1, dot3(a, b) / n)))
}
/** Orthogonal projection of a onto the line spanned by b (null if b = 0). */
export function proj3(a: Vec3, b: Vec3): Vec3 | null {
  const bb = dot3(b, b)
  return bb < EPS ? null : scale3(b, dot3(a, b) / bb)
}
/** Any unit vector perpendicular to n. */
export function perp3(n: Vec3): Vec3 {
  const a: Vec3 = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]
  return unit3(cross3(n, a)) ?? [0, 0, 1]
}

// ---------- 3×3 ----------
export const mul3 = (A: Mat3, v: Vec3): Vec3 => [
  A[0] * v[0] + A[1] * v[1] + A[2] * v[2],
  A[3] * v[0] + A[4] * v[1] + A[5] * v[2],
  A[6] * v[0] + A[7] * v[1] + A[8] * v[2],
]
export const det3 = (A: Mat3) => clean(A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]))
/** Cofactor matrix C with C = det(A)·A⁻ᵀ (defined even when A is singular). */
export const cof3 = (A: Mat3): Mat3 => [
  A[4] * A[8] - A[5] * A[7],
  -(A[3] * A[8] - A[5] * A[6]),
  A[3] * A[7] - A[4] * A[6],
  -(A[1] * A[8] - A[2] * A[7]),
  A[0] * A[8] - A[2] * A[6],
  -(A[0] * A[7] - A[1] * A[6]),
  A[1] * A[5] - A[2] * A[4],
  -(A[0] * A[5] - A[2] * A[3]),
  A[0] * A[4] - A[1] * A[3],
]
export const transpose3 = (A: Mat3): Mat3 => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]
export function inv3(A: Mat3): Mat3 | null {
  const d = det3(A)
  if (Math.abs(d) < EPS) return null
  return transpose3(cof3(A)).map((x) => x / d) as Mat3
}
export function matmul3(A: Mat3, B: Mat3): Mat3 {
  const out = new Array(9).fill(0) as Mat3
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]
  return out
}
export const blend3 = (A: Mat3, u: number): Mat3 => A.map((x, i) => (1 - u) * I3[i] + u * x) as Mat3
export const rotZ = (t: number): Mat3 => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1]
export const rotX = (t: number): Mat3 => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)]
export const col3 = (A: Mat3, j: number): Vec3 => [A[j], A[3 + j], A[6 + j]]
/** Signed volume of a closed triangle mesh (divergence theorem). */
export function meshVolume(positions: ArrayLike<number>, index?: ArrayLike<number>) {
  let v = 0
  const n = index ? index.length : positions.length / 3
  const p = (i: number): Vec3 => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]
  for (let k = 0; k < n; k += 3) {
    const a = p(index ? index[k] : k),
      b = p(index ? index[k + 1] : k + 1),
      c = p(index ? index[k + 2] : k + 2)
    v += dot3(a, cross3(b, c))
  }
  return v / 6
}

// ---------- Row reduction ----------
export type Row = [number, number, number, number]
export type RowOp =
  | { type: 'add'; target: number; source: number; factor: number }
  | { type: 'scale'; target: number; factor: number }
  | { type: 'swap'; a: number; b: number }
export type Step = { op: RowOp; before: Row[]; after: Row[]; phase: 'forward' | 'backward' }
export type Solution =
  | { kind: 'unique'; point: Vec3 }
  | { kind: 'line'; point: Vec3; direction: Vec3 }
  | { kind: 'plane'; point: Vec3; directions: [Vec3, Vec3] }
  | { kind: 'all' }
  | { kind: 'none' }
export type Reduction = { steps: Step[]; rref: Row[]; pivots: number[]; rank: number; rankAug: number; solution: Solution }

const copy = (M: Row[]) => M.map((r) => [...r] as Row)
export function applyOp(M: Row[], op: RowOp): Row[] {
  const out = copy(M)
  if (op.type === 'swap') [out[op.a], out[op.b]] = [out[op.b], out[op.a]]
  else if (op.type === 'scale') out[op.target] = out[op.target].map((x) => clean(x * op.factor)) as Row
  else out[op.target] = out[op.target].map((x, j) => clean(x + op.factor * M[op.source][j])) as Row
  return out
}

/**
 * Gauss–Jordan elimination of an augmented 3×4 system, recording every row operation.
 * Forward phase: pivots left to right (swapping only when a pivot is zero), each pivot
 * scaled to 1 and cleared below. A contradiction row [0 0 0 | δ] is scaled to [0 0 0 | 1].
 * Backward phase: entries above each coefficient pivot are cleared.
 */
export function reduce(system: Row[]): Reduction {
  let M = copy(system).map((r) => r.map(clean) as Row)
  const steps: Step[] = []
  const push = (op: RowOp, phase: Step['phase']) => {
    const after = applyOp(M, op)
    steps.push({ op, before: M, after, phase })
    M = after
  }
  const pivots: number[] = []
  let r = 0
  for (let c = 0; c < 4 && r < 3; c++) {
    let p = -1
    for (let i = r; i < 3; i++)
      if (Math.abs(M[i][c]) > EPS) {
        p = i
        break
      }
    if (p < 0) continue
    if (p !== r) push({ type: 'swap', a: r, b: p }, 'forward')
    if (Math.abs(M[r][c] - 1) > EPS) push({ type: 'scale', target: r, factor: 1 / M[r][c] }, 'forward')
    for (let i = r + 1; i < 3; i++) if (Math.abs(M[i][c]) > EPS) push({ type: 'add', target: i, source: r, factor: -M[i][c] }, 'forward')
    pivots.push(c)
    r++
  }
  for (let k = pivots.length - 1; k >= 0; k--) {
    const c = pivots[k]
    if (c === 3) continue
    for (let i = 0; i < k; i++) if (Math.abs(M[i][c]) > EPS) push({ type: 'add', target: i, source: k, factor: -M[i][c] }, 'backward')
  }
  const rank = pivots.filter((c) => c < 3).length
  const rankAug = pivots.length
  return { steps, rref: M, pivots, rank, rankAug, solution: solutionOf(M, pivots) }
}

function solutionOf(M: Row[], pivots: number[]): Solution {
  if (pivots.includes(3)) return { kind: 'none' }
  const free = [0, 1, 2].filter((c) => !pivots.includes(c))
  const point: Vec3 = [0, 0, 0]
  pivots.forEach((c, i) => (point[c] = M[i][3]))
  const dir = (f: number): Vec3 => {
    const d: Vec3 = [0, 0, 0]
    d[f] = 1
    pivots.forEach((c, i) => (d[c] = -M[i][f]))
    return d
  }
  if (free.length === 0) return { kind: 'unique', point }
  if (free.length === 1) return { kind: 'line', point, direction: dir(free[0]) }
  if (free.length === 2) return { kind: 'plane', point, directions: [dir(free[0]), dir(free[1])] }
  return { kind: 'all' }
}

/** Rank of a 3×3 matrix (by elimination with the same tolerance). */
export function rank3(A: Mat3) {
  const rows: Row[] = [0, 1, 2].map((i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2], 0])
  return reduce(rows).rank
}

// ---------- Formatting for KaTeX ----------
/** A short terminating decimal (≤ 3 places) when x is one, else null. */
function shortDecimal(x: number) {
  const k = Math.round(x * 1000)
  return Math.abs(x * 1000 - k) < 1e-6 ? (k / 1000).toString() : null
}
/** Smallest-denominator fraction p/q (q ≤ max) equal to x within 1e-9, else null. */
function fraction(x: number, max: number): [number, number] | null {
  for (let q = 2; q <= max; q++) {
    const p = Math.round(x * q)
    if (Math.abs(x - p / q) < 1e-9) return [p, q]
  }
  return null
}
/**
 * Exact-looking number for KaTeX: terminating decimals as decimals (2.5), repeating
 * rationals with denominator ≤ 48 as fractions (5/6), anything else rounded.
 */
export function texNum(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return '\\text{undefined}'
  if (Math.abs(x) < 1e-10) return '0'
  const d = shortDecimal(x)
  if (d !== null) return d
  const f = fraction(x, 48)
  if (f) return `${f[0] < 0 ? '-' : ''}\\tfrac{${Math.abs(f[0])}}{${f[1]}}`
  return (+x.toFixed(digits)).toString()
}
/** Plain-text number with the same rule (for readouts and notes). */
export function txtNum(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '—'
  if (Math.abs(x) < 1e-10) return '0'
  const d = shortDecimal(x)
  const f = d === null ? fraction(x, 12) : null
  return (d ?? (f ? `${f[0]}/${f[1]}` : (+x.toFixed(digits)).toString())).replace('-', '−')
}
export const bmatrix = (rows: string[][]) => `\\begin{bmatrix}${rows.map((r) => r.join(' & ')).join(' \\\\ ')}\\end{bmatrix}`
export const texMat2 = (A: Mat2, d = 2) => bmatrix([[texNum(A[0], d), texNum(A[1], d)], [texNum(A[2], d), texNum(A[3], d)]])
export const texMat3 = (A: Mat3, d = 2) => bmatrix([0, 1, 2].map((i) => [0, 1, 2].map((j) => texNum(A[i * 3 + j], d))))
export const texVec = (v: number[], d = 2) => bmatrix(v.map((x) => [texNum(x, d)]))
export const txtVec = (v: number[], d = 3) => `(${v.map((x) => txtNum(x, d)).join(', ')})`
export const txtMat2 = (A: Mat2) => `[${txtNum(A[0])}, ${txtNum(A[1])}; ${txtNum(A[2])}, ${txtNum(A[3])}]`
export const txtMat3 = (A: Mat3) => `[${[0, 1, 2].map((i) => [0, 1, 2].map((j) => txtNum(A[i * 3 + j])).join(', ')).join('; ')}]`

import type { Point } from '../engine/types'

export function points(raw: unknown, max: number, fallback: Point[], min = 0): Point[] {
  if (typeof raw === 'string' && raw.length <= 3000)
    try {
      const rows = JSON.parse(raw)
      if (
        Array.isArray(rows) &&
        rows.length >= min &&
        rows.length <= max &&
        rows.every(
          (q) =>
            Array.isArray(q) &&
            q.length === 2 &&
            q.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e8 && (n === 0 || Math.abs(n) >= 1e-60)),
        )
      )
        return rows
    } catch {
      /* Invalid project setting */
    }
  return fallback
}
export const add = ([x, y]: Point, [u, v]: Point): Point => [x + u, y + v]
export const mul = ([x, y]: Point, k: number): Point => [x * k, y * k]
export const sub = (p: Point, q: Point) => add(p, mul(q, -1))
export const perp = ([x, y]: Point): Point => [-y, x]
export const norm = ([x, y]: Point) => Math.hypot(x, y)
export const dot = ([x, y]: Point, [u, v]: Point) => x * u + y * v
// Suppress cancellation at machine precision, without a fixed absolute zero threshold.
const diff = (a: number, b: number) =>
  Math.abs(a - b) <= 4 * Number.EPSILON * (Math.abs(a) + Math.abs(b)) ? 0 : a - b
const cross = ([x, y]: Point, [u, v]: Point) => diff(x * v, y * u)
export const apply = ([a, b]: Point[], p: Point): Point => [dot(a, p), dot(b, p)]
export const project = (u: Point, v: Point) => (norm(v) ? mul(v, dot(u, v) / dot(v, v)) : undefined)
export function analyze(rows: Point[]) {
  const [[a, b], [c, d]] = rows,
    det = cross(rows[0], rows[1]),
    trace = a + d
  const rank = det ? 2 : a || b || c || d ? 1 : 0
  const inverse = det ? [mul([d, -b], 1 / det), mul([-c, a], 1 / det)] : undefined
  const disc = diff((a - d) ** 2, -4 * b * c),
    imag = Math.sqrt(Math.max(0, -disc)) / 2
  const root = (trace + (trace < 0 ? -1 : 1) * Math.sqrt(Math.max(0, disc))) / 2
  const values = imag ? [] : disc ? [root, det / root] : [root]
  const directions = values.map((l) => {
    const u: Point = [a - l, b],
      v: Point = [c, d - l],
      r = norm(u) > norm(v) ? u : v
    return norm(r) ? mul(perp(r), 1 / norm(r)) : undefined
  })
  function solve(p: Point) {
    if (inverse) return apply(inverse, p)
    return (rank ? cross([a, c], p) || cross([b, d], p) : norm(p)) ? 'No solution' : 'Infinitely many'
  }
  return { det, trace, rank, inverse, values, imag, directions, solve }
}
export function circumcenter([a, b, c]: Point[]) {
  const u = sub(b, a),
    v = sub(c, a),
    k = 2 * cross(u, v)
  if (k) return add(a, mul(perp(sub(mul(u, dot(v, v)), mul(v, dot(u, u)))), 1 / k))
}
export function polygon(p: Point[]) {
  const n = p.length,
    next = (i: number) => p[(i + 1) % n],
    edges = p.map((a, i) => sub(next(i), a))
  const lengths = edges.map(norm),
    perimeter = lengths.reduce((s, x) => s + x, 0)
  const twice = p.reduce((s, a, i) => s + cross(sub(a, p[0]), sub(next(i), p[0])), 0)
  function straddles(a: Point, b: Point, c: Point, d: Point) {
    return cross(sub(b, a), sub(c, a)) * cross(sub(b, a), sub(d, a)) <= 0
  }
  const invalid =
    !twice ||
    !lengths.every(Boolean) ||
    p.some((a, i) => {
      const b = next(i),
        v = edges[(i + 1) % n]
      if (!cross(edges[i], v) && dot(edges[i], v) < 0) return true
      return p.some((c, j) => {
        if (j <= i + 1 || (!i && j === n - 1)) return false
        const d = next(j)
        return (
          a.every(
            (_, k) =>
              Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k])) <=
              Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])),
          ) &&
          straddles(a, b, c, d) &&
          straddles(c, d, a, b)
        )
      })
    })
  const angles = invalid
    ? []
    : edges.map((v, i) => {
        const u = edges[(i + n - 1) % n]
        return 180 - (Math.sign(twice) * Math.atan2(cross(u, v), dot(u, v)) * 180) / Math.PI
      })
  return { lengths, angles, perimeter, area: Math.abs(twice) / 2, invalid }
}

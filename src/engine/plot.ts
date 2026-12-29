import type { Point, Plot, Bounds } from './types'
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
export function ticks(min: number, max: number, pixels: number) {
  const target = ((max - min) * 53) / pixels,
    mag = 10 ** Math.floor(Math.log10(target)),
    step = ([1, 2, 5, 10].find((x) => x * mag > target * 0.81) ?? 10) * mag
  const values = Array.from(
    { length: Math.max(0, Math.floor(max / step) - Math.ceil(min / step) + 1) },
    (_, i) => (Math.ceil(min / step) + i) * step,
  )
  return { step, values }
}
export function mapping(b: Bounds, w: number, h: number) {
  const sx = w / (b.xmax - b.xmin),
    sy = h / (b.ymax - b.ymin)
  return {
    w,
    h,
    b,
    sx,
    sy,
    X: (x: number) => (x - b.xmin) * sx,
    Y: (y: number) => (b.ymax - y) * sy,
    x: (u: number) => u / sx + b.xmin,
    y: (v: number) => b.ymax - v / sy,
  }
}
export type Map2D = ReturnType<typeof mapping>
const pair = (x: number, y: number) => `${clamp(x, -1e6, 1e6).toFixed(2)},${clamp(y, -1e6, 1e6).toFixed(2)}`
// Curvature-adaptive midpoint test: do not draw a line through a pole or unresolved jump.
export function pathFor(m: Map2D, get: (t: number) => Point, lo: number, hi: number, count: number) {
  let d = '',
    last = NaN,
    budget = 8 * count
  const at = (t: number) => {
    const [x, y] = get(t)
    return [m.X(x), m.Y(y)] as Point
  }
  function span(t: number, a: Point, s: number, b: Point, depth: number) {
    if (--budget < 0) return
    const u = (t + s) / 2,
      c = at(u),
      error = Math.max(Math.abs(c[0] - (a[0] + b[0]) / 2), Math.abs(c[1] - (a[1] + b[1]) / 2))
    if (!isFinite(error)) return
    if (error > 0.65) {
      if (depth < 9) {
        span(t, a, u, c, depth + 1)
        span(u, c, s, b, depth + 1)
      }
      return
    }
    if (last !== t) d += 'M' + pair(...a)
    d += 'L' + pair(...b)
    last = s
  }
  let a = at(lo),
    t = lo
  for (let i = 1; i <= count; i++) {
    const s = lo + ((hi - lo) * i) / count,
      b = at(s)
    span(t, a, s, b, 0)
    t = s
    a = b
  }
  return d
}
// Marching triangles. Clip each triangle against positive residuals; interpolated
// boundary vertices are shared by the line and shaded region.
function contour(p: Plot, m: Map2D) {
  let d = '',
    fill = ''
  const { w, h, x, y } = m,
    step = Math.max(6, Math.ceil(Math.sqrt((w * h) / 24000))),
    nx = Math.ceil(w / step),
    ny = Math.ceil(h / step),
    shade = p.kind === 'inequality'
  type Vertex = [number, number, number]
  const row = (v: number) =>
    Array.from({ length: nx + 1 }, (_, i): Vertex => [i * step, v, p.value(x(i * step), y(v))])
  let a = row(0)
  function tri(v: Vertex[]) {
    const edges: Point[] = [],
      poly: Point[] = []
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = v[i],
        [xx, yy, zz] = v[(i + 1) % 3]
      if (!isFinite(z)) return
      if (z >= 0) poly.push([x, y])
      if (z >= 0 !== zz >= 0) {
        const t = z / (z - zz),
          q: Point = [x + t * (xx - x), y + t * (yy - y)]
        edges.push(q)
        poly.push(q)
      }
    }
    if (edges.length === 2) {
      const [u, w] = edges[0]
      if (Math.abs(p.value(m.x(u), m.y(w))) <= Math.max(...v.map((v: Vertex) => Math.abs(v[2]))) * 0.6 + 1e-9)
        d += 'M' + pair(...edges[0]) + 'L' + pair(...edges[1])
    }
    if (shade && poly.length >= 3) fill += 'M' + poly.map((q) => pair(...q)).join('L') + 'Z'
  }
  for (let j = 1; j <= ny; j++) {
    const b = row(j * step)
    let start = -1
    for (let i = 0; i < nx; i++) {
      const v = [a[i], a[i + 1], b[i + 1], b[i]]
      if (v.every((q) => q[2] >= 0)) {
        if (shade && start < 0) start = i
        continue
      }
      if (start >= 0) {
        fill += `M${start * step},${(j - 1) * step}H${i * step}v${step}H${start * step}Z`
        start = -1
      }
      if (v.some((q) => q[2] >= 0)) {
        tri([v[0], v[1], v[2]])
        tri([v[2], v[3], v[0]])
      }
    }
    if (start >= 0) fill += `M${start * step},${(j - 1) * step}H${nx * step}v${step}H${start * step}Z`
    a = b
  }
  return { d, fill }
}
export function makePath(p: Plot, m: Map2D) {
  const { X, Y, b } = m
  if (p.kind === 'implicit' || p.kind === 'inequality') return contour(p, m)
  let d = ''
  if (p.kind === 'field' && p.pair) {
    for (let i = 15; i < m.w; i += 35)
      for (let j = 15; j < m.h; j += 35) {
        const [a, c] = p.pair(m.x(i), m.y(j))
        const t = Math.atan2(-c * m.sy, a * m.sx)
        if (!isFinite(t) || !Math.hypot(a, c)) continue
        const dx = Math.cos(t),
          dy = Math.sin(t)
        d += `M${pair(i - 9 * dx, j - 9 * dy)}l${pair(dx * 18, dy * 18)}m${pair(-dx * 4 + dy * 3, -dy * 4 - dx * 3)}l${pair(dx * 4 - dy * 3, dy * 4 + dx * 3)}l${pair(-dx * 4 - dy * 3, -dy * 4 + dx * 3)}`
      }
  } else if (p.kind === 'cartesian')
    d = pathFor(m, (x) => [x, p.value(x)], b.xmin, b.xmax, Math.min(Math.ceil(m.w / 1.6), 1600))
  else if (p.pair) d = pathFor(m, p.pair, ...(p.interval ?? ([0, 2 * Math.PI] as Point)), 800)
  return { d, fill: '' }
}
export function fit(plots: Plot[], b: Bounds) {
  const pts: Point[] = []
  for (const p of plots) {
    if (p.points) pts.push(...p.points)
    if (p.kind === 'cartesian' || (p.pair && p.kind !== 'field')) {
      const [l, r] = p.interval ?? [b.xmin, b.xmax]
      for (let i = 0; i <= 500; i++) {
        const t = l + ((r - l) * i) / 500
        pts.push(p.pair ? p.pair(t) : [t, p.value(t)])
      }
    }
  }
  const data = pts.filter(([x, y]) => isFinite(x) && isFinite(y) && Math.max(Math.abs(x), Math.abs(y)) < 1e7)
  if (!data.length) return
  function pad(k: number) {
    const v = data.map((p) => p[k])
    let a = Math.min(...v),
      b = Math.max(...v),
      p = (b - a) * 0.12 || 2
    return [a - p, b + p]
  }
  const [xmin, xmax] = pad(0),
    [ymin, ymax] = pad(1)
  return { xmin, xmax, ymin, ymax }
}

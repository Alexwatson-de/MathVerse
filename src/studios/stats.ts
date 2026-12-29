import { erf } from 'mathjs'

export function parseData(text: string, header = false) {
  const rows = text
    .split(/\r\n?|\n/)
    .filter((s) => s.trim())
    .map((s) =>
      (/[,;\t]/.test(s) ? s.split(/[,;\t]/) : s.trim().split(/\s+/)).map((t) =>
        t
          .trim()
          .replace(/^"([^"]*)"$/, '$1')
          .trim(),
      ),
    )
  const width = rows[0]?.length
  if (header) rows.shift()
  if (!rows.length) return 'Enter observations to begin.'
  const table = header || rows.length > 1
  if (table && width > 2) return 'Use one or two numeric columns.'
  const x: number[] = [],
    y: number[] = []
  for (const [i, row] of rows.entries()) {
    if (table && row.length !== width) return `Data row ${i + 1}: expected ${width} columns.`
    for (const [j, s] of row.entries()) {
      const v = Number(s)
      if (
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ||
        Math.abs(v) > 1e12 ||
        (Math.abs(v) < 1e-50 && /[1-9]/.test(s.split(/e/i)[0]))
      )
        return `Data row ${i + 1}: use numbers (zero or magnitude 1e−50 to 1e12).`
      if (table && j) y.push(v)
      else x.push(v)
    }
  }
  return x.length > 2000 ? 'Use up to 2,000 observations.' : { x, y }
}

function sum(a: number[]) {
  let s = 0,
    c = 0
  for (const v of a) {
    const t = s + v
    c += Math.abs(s) >= Math.abs(v) ? s - t + v : v - t + s
    s = t
  }
  return s + c
}
export function describe(a: number[]) {
  const n = a.length,
    sorted = a.slice().sort((a, b) => a - b),
    min = sorted[0],
    max = sorted[n - 1]
  const q = (p: number) => {
    const t = (n - 1) * p,
      i = Math.floor(t)
    return sorted[i] + (t - i) * (sorted[Math.ceil(t)] - sorted[i])
  }
  // Center before summing to retain small variations on large offsets.
  const base = min <= 0 && max >= 0 ? 0 : sorted[Math.floor(n / 2)],
    d = a.map((v) => v - base),
    m = sum(d) / n
  const delta = d.map((v) => v - m),
    ss = sum(delta.map((v) => v * v)),
    variance = n > 1 ? ss / (n - 1) : NaN
  return { n, min, max, q1: q(0.25), median: q(0.5), q3: q(0.75), mean: base + m, delta, ss, variance }
}

type Summary = ReturnType<typeof describe>
export function fit(x: Summary, y: Summary) {
  if (!x.ss) return null
  const xy = sum(x.delta.map((v, i) => v * y.delta[i])),
    slope = xy / x.ss
  const r = y.ss ? Math.max(-1, Math.min(1, xy / Math.sqrt(x.ss) / Math.sqrt(y.ss))) : NaN
  return { slope, intercept: y.mean - slope * x.mean, r }
}

export function histogram(a: number[], bins: number) {
  const min = Math.min(...a),
    span = Math.max(...a) - min
  if (!span) return [a.length]
  const counts = Array<number>(bins).fill(0)
  for (const v of a) {
    const t = ((v - min) / span) * bins
    counts[Math.min(bins - 1, Math.floor(t + 2 * Number.EPSILON * t))]++
  }
  return counts
}

export const density = (z: number) => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)
export function normalCDF(z: number): number {
  if (Math.abs(z) < 3) return (1 + erf(z / Math.SQRT2)) / 2
  // Mills ratio continued fraction avoids subtracting nearly equal values.
  const x = Math.abs(z)
  let f = 0
  for (let i = 64; i; i--) f = i / (x + f)
  const tail = density(x) / (x + f)
  return z < 0 ? tail : 1 - tail
}

export function binomial(n: number, p: number) {
  let choose = 1
  return Array.from({ length: n + 1 }, (_, k) => {
    if (k) choose *= (n - k + 1) / k
    return choose * p ** k * (1 - p) ** (n - k)
  })
}
// λ ≤ 20; extra terms beyond the viewport for upper-tail probabilities.
export function poisson(lambda: number) {
  const mass = [Math.exp(-lambda)]
  for (let k = 1; k <= 160; k++) mass.push((mass[k - 1] * lambda) / k)
  return mass
}

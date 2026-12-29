import * as THREE from 'three'
import { ease, lerp, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Chart, Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { Tris, backboard, clamp, glassMat, glowMat, niceTicks, segments, setInstance, tone } from './shared'

export type RFn = {
  name: string
  tex: string
  /** Antiderivative F with F′ = f (KaTeX and plain). */
  Ftex: string
  Fplain: string
  f: (x: number) => number
  F: (x: number) => number
  /** Zeros of f inside the plotted domain (closed form). */
  roots: number[]
  domain: [number, number]
  range: [number, number]
  d2: (x: number) => number
}

const c9 = (k: number) => 2 * Math.cos((k * Math.PI) / 9)
export const riemannFunctions: RFn[] = [
  {
    name: 'x²',
    tex: 'x^2',
    Ftex: '\\frac{x^3}{3}',
    Fplain: 'x³/3',
    f: (x) => x * x,
    F: (x) => x ** 3 / 3,
    d2: () => 2,
    roots: [0],
    domain: [-1.5, 2.5],
    range: [0, 6.25],
  },
  {
    name: 'sin x + 1.2',
    tex: '\\sin x + 1.2',
    Ftex: '-\\cos x + 1.2x',
    Fplain: '−cos x + 1.2x',
    f: (x) => Math.sin(x) + 1.2,
    F: (x) => -Math.cos(x) + 1.2 * x,
    d2: (x) => -Math.sin(x),
    roots: [],
    domain: [0, 6.4],
    range: [0, 2.2],
  },
  {
    name: 'x³ − 3x + 1',
    tex: 'x^3 - 3x + 1',
    Ftex: '\\frac{x^4}{4} - \\frac{3x^2}{2} + x',
    Fplain: 'x⁴/4 − 3x²/2 + x',
    f: (x) => x ** 3 - 3 * x + 1,
    F: (x) => x ** 4 / 4 - 1.5 * x * x + x,
    d2: (x) => 6 * x,
    // x = 2cos φ turns x³ − 3x + 1 = 0 into cos 3φ = −½.
    roots: [c9(8), c9(4), c9(2)],
    domain: [-2, 2],
    range: [-1, 3],
  },
  {
    name: '√x',
    tex: '\\sqrt{x}',
    Ftex: '\\tfrac{2}{3}x^{3/2}',
    Fplain: '(2/3)x^{3/2}',
    f: (x) => Math.sqrt(Math.max(0, x)),
    F: (x) => (2 / 3) * Math.max(0, x) ** 1.5,
    d2: (x) => -0.25 * Math.max(x, 1e-9) ** -1.5,
    roots: [0],
    domain: [0, 4],
    range: [0, 2],
  },
]
export const ruleNames = ['Left endpoint', 'Right endpoint', 'Midpoint', 'Trapezoid'] as const

export const CAP = 256
const DEPTH = 0.8
const PLOT_W = 6.0
const PLOT_H = 4
const X0 = -3.75
/** Seconds for a landed block's area to pour into the column. */
const POUR = 0.35

/** Sample abscissa of strip i (left, right or midpoint rule). */
export function samplePoint(A: number, B: number, n: number, i: number, rule: number) {
  const xl = A + ((B - A) * i) / n,
    xr = A + ((B - A) * (i + 1)) / n
  return rule === 0 ? xl : rule === 1 ? xr : (xl + xr) / 2
}

/** Riemann sum of f over [A, B] with n equal strips; rule 0 left, 1 right, 2 midpoint, 3 trapezoid. */
export function riemannSum(f: (x: number) => number, A: number, B: number, n: number, rule: number) {
  let s = 0
  for (let i = 0; i < n; i++) {
    if (rule === 3) s += (f(A + ((B - A) * i) / n) + f(A + ((B - A) * (i + 1)) / n)) / 2
    else s += f(samplePoint(A, B, n, i, rule))
  }
  return (s * (B - A)) / n
}

export function riemannSetup(v: Values) {
  const fi = clamp(Math.round(v.fn ?? 0), 0, riemannFunctions.length - 1)
  const fn = riemannFunctions[fi]
  const rule = clamp(Math.round(v.rule ?? 0), 0, 3)
  const [lo, hi] = fn.domain
  const A = clamp(Math.min(v.a, v.b), lo, hi - 0.2)
  const B = clamp(Math.max(v.a, v.b), A + 0.2, hi)
  const adjusted = Math.abs(A - Math.min(v.a, v.b)) > 1e-9 || Math.abs(B - Math.max(v.a, v.b)) > 1e-9
  const n0 = clamp(Math.round(v.n ?? 4), 1, 64)
  const levels = [n0]
  while (levels.length < 7) {
    const last = levels[levels.length - 1]
    if (last * 2 > CAP || (last >= 64 && levels.length >= 3)) break
    levels.push(last * 2)
  }
  const kx = PLOT_W / (hi - lo)
  const yMin = Math.min(0, fn.range[0]),
    yMax = fn.range[1]
  const ky = PLOT_H / (yMax - yMin)
  const X = (x: number) => X0 + (x - lo) * kx
  const Y = (y: number) => y * ky
  const exact = fn.F(B) - fn.F(A)
  const cuts = [A, ...fn.roots.filter((r) => r > A + 1e-12 && r < B - 1e-12), B]
  let above = 0,
    below = 0
  for (let i = 0; i + 1 < cuts.length; i++) {
    const piece = fn.F(cuts[i + 1]) - fn.F(cuts[i])
    if (piece >= 0) above += piece
    else below += piece
  }
  const sums = levels.map((n) => riemannSum(fn.f, A, B, n, rule))
  // Strip areas of the first partition and their prefix sums (for the column scale).
  const first = stripHeights({ fn, A, B, rule }, n0)
  const areas = Array.from(first.hl, (h, i) => ((h + first.hr[i]) / 2) * ((B - A) / n0))
  const prefix: number[] = []
  areas.reduce((s, x) => (prefix.push(s + x), s + x), 0)
  const all = [exact, ...sums, ...prefix]
  const maxPos = Math.max(0.25, ...all),
    maxNeg = Math.max(0.25, ...all.map((x) => -x))
  const kc = Math.min(3.4 / maxPos, 1.15 / maxNeg)
  return { fi, fn, rule, A, B, adjusted, n0, levels, kx, ky, X, Y, lo, hi, exact, above, below, sums, areas, prefix, kc, maxPos, maxNeg, colX: X(hi) + 1.05, depth: DEPTH }
}
export type RSetup = ReturnType<typeof riemannSetup>

/**
 * Endpoint heights (math units) of every strip of an n-strip partition. During
 * refinement (parent = n/2, morph < 1) each child starts at its parent's top
 * (or the parent's chord for the trapezoid rule) and moves to its own.
 */
export function stripHeights(g: { fn: RFn; A: number; B: number; rule: number }, n: number, parent = 0, morph = 1) {
  const { A, B, rule } = g
  const f = g.fn.f
  const hl = new Float64Array(n),
    hr = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let l: number, r: number
    if (rule === 3) {
      l = f(A + ((B - A) * i) / n)
      r = f(A + ((B - A) * (i + 1)) / n)
    } else l = r = f(samplePoint(A, B, n, i, rule))
    if (parent && morph < 1) {
      const p = i >> 1
      let ql: number, qr: number
      if (rule === 3) {
        const fl = f(A + ((B - A) * p) / parent),
          fr = f(A + ((B - A) * (p + 1)) / parent),
          fm = (fl + fr) / 2
        ql = i % 2 ? fm : fl
        qr = i % 2 ? fr : fm
      } else ql = qr = f(samplePoint(A, B, parent, p, rule))
      l = lerp(ql, l, morph)
      r = lerp(qr, r, morph)
    }
    hl[i] = l
    hr[i] = r
  }
  return { hl, hr }
}

export type RiemannData = {
  g: RSetup
  draw: number
  interval: number
  region: number
  strips: number
  planes: boolean
  n: number
  parent: number
  split: number
  morph: number
  /** 0 = no boxes yet, 1 = building, 2 = complete */
  mode: 0 | 1 | 2
  tb: number
  spacing: number
  riseDur: number
  current: number
  sliver: number
  column: number
  columnShow: number
  exactShow: number
  converge: number
}

/** Rise progress of strip i while the first partition is being built. */
export function riseOf(d: Pick<RiemannData, 'mode' | 'tb' | 'spacing' | 'riseDur'>, i: number) {
  if (d.mode === 0) return 0
  if (d.mode === 2) return 1
  const s = 0.3 + i * d.spacing
  return ease.out(phase(d.tb, s, s + d.riseDur))
}
/** Fraction of block i's area already poured into the column (starts when the block has landed). */
export function pourOf(d: Pick<RiemannData, 'mode' | 'tb' | 'spacing' | 'riseDur'>, i: number) {
  if (d.mode === 0) return 0
  if (d.mode === 2) return 1
  const s = 0.3 + i * d.spacing + d.riseDur
  return ease.inOut(phase(d.tb, s, s + POUR))
}

export function riemannModel(v: Values) {
  const g = riemannSetup(v)
  const { fn, rule, A, B, levels, n0, exact } = g
  const steps = levels.length - 1
  const buildDur = clamp(4.6 + 0.08 * n0, 5, 10)
  const STEP = 2.1,
    LEAD = 0.7
  const spacing = (buildDur - 0.8) / n0
  const riseDur = Math.min(0.9, spacing * 0.9)
  const ruleName = ruleNames[rule]
  const trap = rule === 3
  const width = B - A
  const a2 = tn(A, 2),
    b2 = tn(B, 2)
  const sampleTex = ['x_{i-1}', 'x_i', '\\tfrac{x_{i-1}+x_i}{2}'][rule] ?? ''
  const termTex = trap ? '\\frac{f(x_{i-1})+f(x_i)}{2}' : 'f(x_i^*)'
  const order = rule >= 2 ? 2 : 1
  const finalN = levels[levels.length - 1]
  const finalS = g.sums[g.sums.length - 1]
  const sqrtEdge = g.fi === 3 && A < 1e-9
  const errorBound = [
    'Left and right sums: |E| ≤ (b − a)²·max|f′| / (2n), so the error is O(1/n). For an increasing f the left sum is a lower sum and the right sum an upper sum.',
    'Left and right sums: |E| ≤ (b − a)²·max|f′| / (2n), so the error is O(1/n). For an increasing f the right sum is an upper sum and the left sum a lower sum.',
    'Midpoint rule: E = −(b − a)·f″(ξ)·Δx²/24 for some ξ in [a, b], so the error is O(1/n²) and the rule is exact for straight lines. Over- and under-shoot inside each strip nearly cancel.',
    'Trapezoid rule: E = (b − a)·f″(ξ)·Δx²/12, so the error is O(1/n²), about twice the midpoint error with the opposite sign. T_n = (L_n + R_n)/2.',
  ][rule]
  const stages = sequence([
    {
      id: 'curve',
      label: 'The curve',
      duration: 3,
      simple: 'Integration answers an accumulation question: if f(x) is a height (or a rate), how much builds up between two points? Start with the curve itself — every point of the tube is (x, f(x)).',
      math: `The function is f(x) = ${fn.name}. Its integral will measure signed area between the curve and the x-axis: area above the axis counts as positive, area below counts as negative.`,
      advanced: 'We assume f is continuous on the interval, which guarantees it is Riemann integrable: every sequence of partitions whose widths shrink to zero gives sums with the same limit. The plot uses separate horizontal and vertical scales, so compare areas with the readouts (math units), not by eye.',
      tex: `\\textcolor{${tone.curve}}{f(x) = ${fn.tex}}`,
    },
    {
      id: 'interval',
      label: 'Choose the interval',
      duration: 2.5,
      simple: `Pick where accumulation starts and stops: a = ${fmt(A, 2)} and b = ${fmt(B, 2)}. Pause and drag the amber markers along the axis to change them.`,
      math: `The integral ∫ₐᵇ f(x) dx is taken over [a, b] = [${fmt(A, 2)}, ${fmt(B, 2)}], an interval of width b − a = ${fmt(width, 3)}.${g.adjusted ? ' Your inputs were reordered or clamped to the plotted domain of this function.' : ''}`,
      advanced: 'Swapping the limits changes the sign: ∫ᵇₐ f dx = −∫ₐᵇ f dx, and ∫ₐᵃ f dx = 0. This scene always integrates from the smaller to the larger endpoint; √x is only defined for x ≥ 0, so its interval is clamped to start at or after 0.',
      tex: `\\int_{\\textcolor{${tone.value}}{a}}^{\\textcolor{${tone.value}}{b}} f(x)\\,dx`,
    },
    {
      id: 'region',
      label: 'The region to measure',
      duration: 3.5,
      simple: 'The glass slab is the exact region whose size we want. Teal glass above the axis counts as positive area, rose glass below the axis counts as negative. The column on the right marks the exact total we are aiming for.',
      math: `By the Fundamental Theorem of Calculus ∫ₐᵇ f(x) dx = F(b) − F(a) with F(x) = ${fn.Fplain}: ${fmt(fn.F(B), 4)} − ${fmt(fn.F(A), 4)} = ${fmt(exact, 5)}. Area above the axis: ${fmt(g.above, 4)}; below: ${fmt(g.below, 4)}.`,
      advanced: 'F is an antiderivative (F′ = f). The theorem turns a limit of sums into two evaluations, but it needs a closed-form F. Most functions (e.g. e^(−x²)) have no elementary antiderivative, which is why numerical sums like the ones below matter in practice.',
      tex: `\\textcolor{${tone.exact}}{\\int_a^b f(x)\\,dx} = F(b) - F(a)`,
    },
    {
      id: 'strips',
      label: 'Divide into strips',
      duration: 3,
      simple: `Slice the interval into n = ${n0} equal strips. If the strips are thin, the curve hardly changes across one of them.`,
      math: `Δx = (b − a)/n = ${fmt(width, 3)}/${n0} = ${fmt(width / n0, 4)}. The cut points are xᵢ = a + iΔx for i = 0, 1, …, ${n0}.`,
      advanced: 'Equal widths are a convenience. The Riemann integral allows any partition and any sample point in each strip; as the widest strip shrinks to zero, every choice gives the same limit for a continuous function.',
      tex: `\\textcolor{${palette.white}}{\\Delta x = \\frac{b-a}{n}}`,
    },
    {
      id: 'build',
      label: trap ? 'Trapezoids accumulate' : 'Rectangles accumulate',
      duration: buildDur,
      view: 'oblique',
      simple: trap
        ? 'Each strip becomes a slanted-top block that touches the curve at both edges. Blocks are added one at a time and their areas pour into the column.'
        : `Each strip becomes a flat-topped block whose height is the curve's height at one chosen point (${ruleName.toLowerCase()}). Blocks are added one at a time and their areas pour into the column on the right.`,
      math: trap
        ? `Tₙ = Σ [f(xᵢ₋₁) + f(xᵢ)]/2 · Δx. Each block's area is the average of its two edge heights times Δx; a block below the axis has negative height and subtracts.`
        : `Sₙ = Σ f(xᵢ*) Δx with xᵢ* = ${['xᵢ₋₁ (left end)', 'xᵢ (right end)', '(xᵢ₋₁ + xᵢ)/2 (centre)'][rule]}. Each block has area f(xᵢ*)·Δx; blocks below the axis (rose) have negative height and subtract.`,
      advanced:
        rule === 2
          ? 'The midpoint rule is exact for every straight line, because the triangles the flat top cuts off on either side of the midpoint have equal area.'
          : trap
            ? 'The trapezoid rule replaces f by its linear interpolant on each strip; it equals the average of the left and right sums, Tₙ = (Lₙ + Rₙ)/2.'
            : 'For a monotonic f the left and right sums bracket the integral: one is a lower sum (every block under the curve) and the other an upper sum. Their difference is |f(b) − f(a)|·Δx.',
      tex: `S_n = \\sum_{i=1}^{n} \\textcolor{${tone.pos}}{${termTex}}\\,\\textcolor{${palette.white}}{\\Delta x}`,
    },
    {
      id: 'error',
      label: 'Where the error lives',
      duration: 4,
      view: 'front',
      simple: 'Compare the block tops with the curve. Amber slivers are area the blocks missed; violet slivers are area they counted but should not have. The error is the difference of those two totals.',
      math: `Eₙ = Sₙ − ∫ₐᵇ f dx = ${fmt(g.sums[0], 5)} − ${fmt(exact, 5)} = ${fmt(g.sums[0] - exact, 5)}. In one strip the error is ∫(h(x) − f(x)) dx, where h is the block top.`,
      advanced: `${errorBound}${sqrtEdge ? ' Caution: √x has an infinite slope at 0, so these bounds do not apply on [0, b]; the observed convergence near 0 is slower (about O(n^−1.5)).' : ''}`,
      tex: `\\textcolor{${tone.neg}}{E_n = S_n - \\int_a^b f(x)\\,dx}`,
    },
    {
      id: 'refine',
      label: 'Refine: n doubles',
      duration: LEAD + steps * STEP + 0.4,
      view: 'front',
      simple: 'Now every strip splits in two, again and again. The slivers shrink and the column settles onto the exact value.',
      math: `n: ${levels.join(' → ')}. Each doubling halves Δx. Sums: ${g.sums.map((s) => fmt(s, 4)).join(', ')} → ${fmt(exact, 5)}.`,
      advanced: `For the ${ruleName.toLowerCase()} rule the error falls by about a factor ${order === 1 ? '2' : '4'} each time n doubles (order O(1/n${order === 2 ? '²' : ''})). Knowing the order allows Richardson extrapolation: for example (4T₂ₙ − Tₙ)/3 cancels the leading trapezoid error and gives Simpson's rule.`,
      tex: `S_{\\textcolor{${tone.value}}{2n}}:\\ \\Delta x \\to \\tfrac{\\Delta x}{2}`,
    },
    {
      id: 'limit',
      label: 'The limit is the integral',
      duration: 4.5,
      view: 'column',
      simple: 'With ever thinner strips the sum becomes the exact area. That limit is the definite integral — accumulation made precise.',
      math: `∫ₐᵇ f(x) dx = lim(n→∞) Sₙ = ${fmt(exact, 5)}. With n = ${finalN} the sum is ${fmt(finalS, 5)}, error ${fmt(Math.abs(finalS - exact), 5)}.`,
      advanced: 'In floating point, very large n eventually loses accuracy to rounding in Σ f(xᵢ)Δx, so practical quadrature uses higher-order rules (Simpson, Gauss–Legendre, adaptive schemes) instead of brute force. The chart of log₁₀|error| against log₂ n shows each rule\'s order as the slope.',
      tex: `\\lim_{n\\to\\infty} \\sum_{i=1}^{n} f(x_i^*)\\,\\Delta x = \\textcolor{${tone.exact}}{\\int_a^b f(x)\\,dx}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const first = stripHeights(g, n0)

  const state = (t: number) => {
    if (t < S.refine.start + LEAD) return { n: n0, parent: 0, split: 1, morph: 1, shown: 0 }
    const k = Math.min(steps - 1, Math.floor((t - S.refine.start - LEAD) / STEP))
    const t0 = S.refine.start + LEAD + k * STEP
    const split = ease.inOut(phase(t, t0, t0 + 0.5))
    const morph = ease.inOut(phase(t, t0 + 0.5, t0 + 1.4))
    return { n: levels[k + 1], parent: levels[k], split, morph, shown: morph >= 1 ? k + 1 : k }
  }
  const nAt = (t: number) => levels[state(t).shown]

  const ns = Array.from({ length: CAP }, (_, i) => i + 1)
  const charts: Chart[] = [
    {
      title: 'Riemann sum Sₙ vs log₂ n',
      xLabel: 'log₂ n',
      x: (t) => Math.log2(nAt(t)),
      series: [
        { label: `Sₙ (${ruleName.toLowerCase()})`, color: tone.pos, points: ns.map((n) => [Math.log2(n), riemannSum(fn.f, A, B, n, rule)]) },
        { label: '∫ exact', color: tone.exact, points: [[0, exact], [8, exact]] },
      ],
    },
    {
      title: 'log₁₀ |error| vs log₂ n',
      xLabel: 'log₂ n',
      x: (t) => Math.log2(nAt(t)),
      series: ruleNames.map((name, r) => ({
        label: name.split(' ')[0],
        color: [tone.pos, palette.blue, tone.value, palette.violet][r],
        points: ns.filter((n) => n === 1 || n % 2 === 0 || n < 16).map((n) => [Math.log2(n), Math.log10(Math.max(1e-15, Math.abs(riemannSum(fn.f, A, B, n, r) - exact)))] as [number, number]),
      })),
    },
  ]

  return {
    duration: S.limit.end,
    stages,
    charts,
    at(t: number) {
      const st = state(t)
      const mode: 0 | 1 | 2 = t < S.build.start ? 0 : t < S.build.end ? 1 : 2
      const tb = t - S.build.start
      const dd = { mode, tb, spacing, riseDur }
      const dx = width / st.n
      let column = 0
      let current = -1
      let done = 0
      let partial = 0
      if (mode === 1) {
        for (let i = 0; i < n0; i++) {
          const r = riseOf(dd, i)
          const area = g.areas[i]
          column += pourOf(dd, i) * area
          if (r > 0) current = i
          if (r >= 1) {
            done++
            partial += area
          }
        }
      } else if (mode === 2) {
        const { hl, hr } = stripHeights(g, st.n, st.parent, st.morph)
        for (let i = 0; i < st.n; i++) column += ((hl[i] + hr[i]) / 2) * dx
      }
      const shownN = levels[st.shown]
      const shownS = g.sums[st.shown]
      const err = Math.abs(shownS - exact)
      // Highlight n for a moment right after each refinement step settles.
      const sinceSettle = st.parent ? t - (S.refine.start + LEAD + (st.shown - 1) * STEP + 1.4) : -1
      const values: Readout[] = [
        { label: 'f(x)', value: fn.name, kind: 'model' },
        { label: 'Interval [a, b]', value: `[${fmt(A, 2)}, ${fmt(B, 2)}]`, kind: 'model' },
        { label: 'Rule', value: ruleName, kind: 'model' },
        { label: 'n (strips)', value: shownN, kind: 'model', emphasis: st.morph >= 1 && sinceSettle >= 0 && sinceSettle < 0.6 && t < S.limit.start },
        { label: 'Width Δx', value: width / shownN, kind: 'model', digits: 5 },
      ]
      if (mode === 1 && current >= 0) {
        const h = trap ? (first.hl[current] + first.hr[current]) / 2 : first.hl[current]
        values.push(
          { label: trap ? 'Current strip mean height' : 'Current strip height f(xᵢ*)', value: h, kind: 'exact', digits: 4 },
          { label: 'Strips added', value: `${done} / ${n0}`, kind: 'model' },
          { label: 'Running sum Σ', value: partial, kind: 'numerical', digits: 5, emphasis: true },
        )
      } else if (mode === 2) values.push({ label: 'Approximate sum Sₙ', value: shownS, kind: 'numerical', digits: 6, emphasis: t >= S.limit.start })
      if (t >= S.region.start) values.push({ label: 'Exact integral F(b) − F(a)', value: exact, kind: 'exact', digits: 6 })
      if (t >= S.region.start && g.below < 0) values.push({ label: 'Area above / below axis', value: `${fmt(g.above, 4)} / ${fmt(g.below, 4)}`, kind: 'exact' })
      if (mode === 2) values.push({ label: 'Absolute error |Sₙ − ∫|', value: err, kind: 'numerical', digits: 6, emphasis: t >= S.error.start && t < S.refine.start })

      let tex = `f(x) = ${fn.tex},\\quad x \\in [${a2},\\ ${b2}]`
      let note = t < S.interval.start ? `Drawing y = ${fn.name} across the plotted window.` : `The interval [a, b] = [${fmt(A, 2)}, ${fmt(B, 2)}] has width ${fmt(width, 3)}.`
      if (t >= S.region.start) {
        tex = `\\int_{${a2}}^{${b2}} ${fn.tex}\\,dx = \\left[${fn.Ftex}\\right]_{${a2}}^{${b2}} = ${tn(fn.F(B), 4)} - (${tn(fn.F(A), 4)}) = ${tn(exact, 4)}`
        note = g.below < 0 ? `Net signed area ${fmt(exact, 4)} = ${fmt(g.above, 4)} above the axis + (${fmt(g.below, 4)}) below it.` : `Exact area under the curve: ${fmt(exact, 5)} (from the antiderivative F(x) = ${fn.Fplain}).`
      }
      if (t >= S.strips.start && mode === 0) {
        tex = `\\Delta x = \\frac{b-a}{n} = \\frac{${tn(width, 3)}}{${n0}} = ${tn(width / n0, 4)}`
        note = `Cutting [a, b] into n = ${n0} strips of width Δx = ${fmt(width / n0, 4)}.`
      }
      if (mode === 1) {
        if (current < 0) {
          tex = `S_{${n0}} = \\sum_{i=1}^{${n0}} ${termTex}\\,\\Delta x`
          note = `Sample points: ${trap ? 'both strip edges (trapezoid rule)' : ruleName.toLowerCase()}.`
        } else {
          const k = current + 1
          const hs = Array.from({ length: k }, (_, i) => (trap ? (first.hl[i] + first.hr[i]) / 2 : first.hl[i]))
          const sumH = hs.reduce((s, x) => s + x, 0)
          tex =
            k <= 5
              ? `\\Sigma = \\left(${hs.map((h) => tn(h, 3)).join(' + ').replace(/\+ -/g, '- ')}\\right)(${tn(width / n0, 4)}) = ${tn(sumH * (width / n0), 4)}`
              : `\\Sigma = \\Delta x\\sum_{i=1}^{${k}} ${termTex} = ${tn(width / n0, 4)} \\times ${tn(sumH, 4)} = ${tn(sumH * (width / n0), 4)}`
          const x = trap ? null : samplePoint(A, B, n0, current, rule)
          const landed = riseOf(dd, current) >= 1
          const what = x === null ? `edges f = ${fmt(first.hl[current], 3)}, ${fmt(first.hr[current], 3)}` : `x* = ${fmt(x, 3)}, height f(x*) = ${fmt(first.hl[current], 4)}`
          const sign = g.areas[current] < 0 ? ' (below the axis: it subtracts)' : ''
          note = landed
            ? `Strip ${k} of ${n0} added: ${what}, area ${fmt(g.areas[current], 4)}${sign}. Running sum Σ = ${fmt(partial, 4)}.`
            : `Strip ${k} of ${n0} rising: ${what}, area ${fmt(g.areas[current], 4)}${sign}. Σ so far ${fmt(partial, 4)}.`
          if (!landed) {
            const hsDone = hs.slice(0, k - 1)
            const sumDone = hsDone.reduce((s, x) => s + x, 0)
            tex = hsDone.length === 0 ? `\\Sigma = 0` : hsDone.length <= 5 ? `\\Sigma = \\left(${hsDone.map((h) => tn(h, 3)).join(' + ').replace(/\+ -/g, '- ')}\\right)(${tn(width / n0, 4)}) = ${tn(sumDone * (width / n0), 4)}` : `\\Sigma = ${tn(width / n0, 4)} \\times ${tn(sumDone, 4)} = ${tn(sumDone * (width / n0), 4)}`
          }
        }
      }
      if (mode === 2) {
        tex = `|S_{${shownN}} - I| = |${tn(shownS, 5)} - ${tn(exact, 5)}| = ${tn(err, 6)}`
        if (t < S.refine.start) note = `S_${n0} = ${fmt(g.sums[0], 5)} versus ${fmt(exact, 5)}: error ${fmt(err, 5)}. Amber = area missed, violet = area over-counted.`
        else if (t < S.limit.start)
          note =
            st.parent && st.morph < 1
              ? `Splitting every strip: n = ${st.parent} → ${st.n}. Each child takes the height at its own sample point.`
              : `n = ${shownN}: Sₙ = ${fmt(shownS, 5)}, error ${fmt(err, 5)}${st.shown > 0 ? ` (${fmt(Math.abs(g.sums[st.shown - 1] - exact) / Math.max(err, 1e-300), 3)}× smaller than for n = ${levels[st.shown - 1]})` : ''}.`
        else note = `lim Sₙ = ∫ = ${fmt(exact, 5)}. At n = ${finalN}: Sₙ = ${fmt(finalS, 5)}, error ${fmt(Math.abs(finalS - exact), 5)}.`
      }
      const data: RiemannData = {
        g,
        draw: ease.out(phase(t, 0, 2.6)),
        interval: ease.out(phase(t, S.interval.start, S.interval.start + 0.8)),
        region: ease.inOut(phase(t, S.region.start, S.region.start + 1.2)),
        strips: t < S.strips.start ? 0 : ease.inOut(phase(t, S.strips.start + 0.2, S.strips.end - 0.5)),
        planes: t >= S.strips.start && t < S.build.end,
        n: st.n,
        parent: st.parent,
        split: st.split,
        morph: st.morph,
        mode,
        tb,
        spacing,
        riseDur,
        current: mode === 1 ? current : -1,
        sliver: ease.inOut(phase(t, S.error.start + 0.3, S.error.start + 1.3)),
        column,
        columnShow: ease.out(phase(t, S.region.start + 0.6, S.region.start + 1.6)),
        exactShow: ease.out(phase(t, S.region.start + 1, S.region.start + 2)),
        converge: ease.inOut(phase(t, S.limit.start, S.limit.start + 1)),
      }
      return { values, tex, note, data }
    },
  }
}

export const riemann: Concept<RiemannData> = {
  id: 'riemann',
  title: 'Integration as accumulation: Riemann sums',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Accumulation',
  objective: 'See a definite integral as the limit of accumulated strip areas: build Riemann sums block by block, watch the error, and refine until the sum meets the exact area.',
  summary: 'Signed 3D blocks rise under a curve one at a time and pour their areas into a measuring column; the partition then doubles repeatedly and the sum converges to F(b) − F(a).',
  formula: '\\int_a^b f(x)\\,dx = \\lim_{n\\to\\infty}\\sum_{i=1}^{n} f(x_i^*)\\,\\Delta x',
  expected: [
    'Every block spans exactly one strip [xᵢ₋₁, xᵢ] and its top touches the curve at the sample point (both edges for the trapezoid rule).',
    'Blocks below the axis are drawn downward in rose and subtract from the running sum.',
    'The column height equals the running sum; after refinement it approaches the exact integral F(b) − F(a).',
    'Left/right errors shrink about 2× per doubling of n, midpoint/trapezoid errors about 4×.',
  ],
  related: ['derivative', 'solid-of-revolution', 'limits', 'motion-derivatives'],
  keywords: [
    'integral',
    'integration',
    'definite integral',
    'riemann',
    'riemann sum',
    'area under curve',
    'area under a curve',
    'accumulation',
    'rectangles',
    'left sum',
    'right sum',
    'midpoint rule',
    'trapezoid',
    'trapezoidal rule',
    'quadrature',
    'antiderivative',
    'fundamental theorem of calculus',
    'signed area',
    'numerical integration',
    'partition',
    'strips',
  ],
  params: [
    { key: 'fn', label: 'Function', min: 0, max: 3, step: 1, value: 0, options: riemannFunctions.map((f) => f.name), group: 'Function' },
    { key: 'a', label: 'Lower limit a', min: -2, max: 6.4, step: 0.05, value: 0, group: 'Interval' },
    { key: 'b', label: 'Upper limit b', min: -2, max: 6.4, step: 0.05, value: 2, group: 'Interval' },
    { key: 'n', label: 'Starting strips n', min: 1, max: 64, step: 1, value: 4, group: 'Sum' },
    { key: 'rule', label: 'Sample rule', min: 0, max: 3, step: 1, value: 0, options: [...ruleNames], group: 'Sum' },
  ],
  views: {
    default: { position: [0.9, 3.1, 12.6], target: [0.15, 1.45, 0] },
    oblique: { position: [6.6, 5.4, 9.4], target: [-0.3, 1.2, -0.2] },
    front: { position: [0.15, 1.9, 12.2], target: [0.15, 1.55, 0] },
    column: { position: [5.8, 3.0, 7.6], target: [1.6, 1.4, 0] },
  },
  environment: { ground: -1.55, radius: 7 },
  rebuild: ['fn'],
  model: riemannModel,
  scene(kit, values) {
    const g0 = riemannSetup(values)
    const fn = g0.fn
    const { X, Y, lo, hi } = g0
    const D = DEPTH,
      zf = D / 2
    const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    const yMin = Math.min(0, fn.range[0]),
      yMax = fn.range[1]
    const zb = -zf - 0.32

    // Board, grid and axes.
    backboard(kit, X(lo) - 0.85, X(hi) + 0.35, Y(yMin) - 0.45, Y(yMax) + 0.55, zb)
    const xt = niceTicks(lo, hi, 8),
      yt = niceTicks(yMin, yMax, 5)
    const grid: number[] = []
    for (const x of xt) grid.push(X(x), Y(yMin) - 0.3, zb + 0.005, X(x), Y(yMax) + 0.4, zb + 0.005)
    for (const y of yt) grid.push(X(lo) - 0.2, Y(y), zb + 0.005, X(hi) + 0.25, Y(y), zb + 0.005)
    segments(kit, grid, '#283240', 0.95)
    const axisMat = kit.mat.matte('#9aa4b4', 0.5)
    kit.arrow(axisMat, { radius: 0.016, head: 0.2 }).set(V(X(lo) - 0.3, 0, zf + 0.04), V(X(hi) + 0.45, 0, zf + 0.04))
    kit.label('x', { kind: 'axis' }).at(V(X(hi) + 0.62, 0, zf + 0.04))
    if (lo <= 0 && hi >= 0) {
      kit.arrow(axisMat, { radius: 0.014, head: 0.18 }).set(V(X(0), Y(yMin) - 0.25, zb + 0.02), V(X(0), Y(yMax) + 0.45, zb + 0.02))
      kit.label('y', { kind: 'axis' }).at(V(X(0), Y(yMax) + 0.65, zb + 0.02))
    }
    for (const x of xt) kit.label(fmt(x, 2), { kind: 'axis' }).at(V(X(x), Y(yMin) - 0.28, zf + 0.06))
    for (const y of yt) if (Math.abs(y) > 1e-9) kit.label(fmt(y, 2), { kind: 'axis' }).at(V(X(lo) - 0.5, Y(y), zb + 0.02))
    const tickPts: number[] = []
    for (const x of xt) tickPts.push(X(x), -0.06, zf + 0.05, X(x), 0.06, zf + 0.05)
    segments(kit, tickPts, '#9aa4b4', 1)

    // The curve: a tube along the front face of the slab, plus a faint back edge.
    const pts = Array.from({ length: 241 }, (_, i) => {
      const x = lo + ((hi - lo) * i) / 240
      return V(X(x), Y(fn.f(x)), zf)
    })
    const curve = kit.tube(pts, 0.045, kit.mat.plastic(tone.curve, 0.25))
    curve.mesh.name = 'curve'
    kit.inspect(curve.mesh, () => ({ name: `f(x) = ${fn.name}`, lines: [`Antiderivative F(x) = ${fn.Fplain}`, `Plotted on [${fmt(lo, 2)}, ${fmt(hi, 2)}]`] }))
    const back = kit.line(tone.curve, 1.4, { opacity: 0.45 })
    back.set(pts.map((p) => V(p.x, p.y, -zf)))
    const fLabel = kit.label(`y = ${fn.name}`, { kind: 'note' }).at(V(X(hi) - 0.2, Y(fn.f(hi)) + 0.4, zf))

    // Interval markers (draggable) and guides.
    const puckGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 28)
    puckGeo.rotateX(Math.PI / 2)
    const puckA = kit.mesh(puckGeo, kit.mat.plastic(tone.value, 0.3))
    const puckB = kit.mesh(puckGeo.clone(), kit.mat.plastic(tone.value, 0.3))
    puckA.name = 'markerA'
    puckB.name = 'markerB'
    const labelA = kit.label('a', { kind: 'value' })
    const labelB = kit.label('b', { kind: 'value' })
    const guideA = kit.line(tone.value, 1.3, { dashed: true, opacity: 0.85 })
    const guideB = kit.line(tone.value, 1.3, { dashed: true, opacity: 0.85 })
    const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(zf + 0.06))
    const toX = (p: THREE.Vector3) => Math.round((lo + (p.x - X0) / g0.kx) * 20) / 20
    kit.draggable(puckA, { plane: front, move: (p) => kit.setParam('a', toX(p)) })
    kit.draggable(puckB, { plane: front, move: (p) => kit.setParam('b', toX(p)) })

    // Signed region slabs (rebuilt only when a, b change).
    const posRegion = new Tris(1600),
      negRegion = new Tris(1600)
    const posMat = glassMat(kit, tone.curve, 0.3),
      negMat = glassMat(kit, tone.neg, 0.3)
    posMat.vertexColors = negMat.vertexColors = true
    posMat.color.set('#ffffff')
    negMat.color.set('#ffffff')
    const posMesh = kit.mesh(posRegion.geometry, posMat)
    const negMesh = kit.mesh(negRegion.geometry, negMat)
    posMesh.name = 'regionAbove'
    negMesh.name = 'regionBelow'
    for (const m of [posMesh, negMesh]) {
      m.castShadow = false
      m.frustumCulled = false
      m.renderOrder = 2
    }
    const cPos = new THREE.Color(tone.curve),
      cNeg = new THREE.Color(tone.neg)
    let regionKey = ''
    const buildRegion = (g: RSetup) => {
      const key = `${g.A}|${g.B}`
      if (key === regionKey) return
      regionKey = key
      const xs: number[] = []
      for (let i = 0; i <= 180; i++) xs.push(g.A + ((g.B - g.A) * i) / 180)
      for (const r of fn.roots) if (r > g.A && r < g.B) xs.push(r)
      xs.sort((a, b) => a - b)
      const z0 = -zf - 0.012,
        z1 = zf + 0.012
      for (const [buf, sgn, col] of [
        [posRegion, 1, cPos],
        [negRegion, -1, cNeg],
      ] as const) {
        buf.begin()
        const top = (x: number) => (sgn > 0 ? Math.max(0, Y(fn.f(x))) : 0)
        const bot = (x: number) => (sgn > 0 ? 0 : Math.min(0, Y(fn.f(x))))
        for (let i = 0; i + 1 < xs.length; i++) {
          const xa = X(xs[i]),
            xb = X(xs[i + 1])
          const ta = top(xs[i]),
            tb = top(xs[i + 1]),
            ba = bot(xs[i]),
            bb = bot(xs[i + 1])
          if (ta - ba < 1e-6 && tb - bb < 1e-6) continue
          buf.quad([xa, ba, z1], [xb, bb, z1], [xb, tb, z1], [xa, ta, z1], col)
          buf.quad([xb, bb, z0], [xa, ba, z0], [xa, ta, z0], [xb, tb, z0], col)
          buf.quad([xa, ta, z1], [xb, tb, z1], [xb, tb, z0], [xa, ta, z0], col)
          buf.quad([xa, ba, z0], [xb, bb, z0], [xb, bb, z1], [xa, ba, z1], col)
        }
        for (const [x, s] of [
          [g.A, -1],
          [g.B, 1],
        ] as const) {
          const t = top(x),
            b = bot(x)
          if (t - b < 1e-6) continue
          const xw = X(x)
          if (s < 0) buf.quad([xw, b, z0], [xw, b, z1], [xw, t, z1], [xw, t, z0], col)
          else buf.quad([xw, b, z1], [xw, b, z0], [xw, t, z0], [xw, t, z1], col)
        }
        buf.end()
      }
    }

    // Partition planes, blocks, trapezoid prisms, sample markers.
    const planeMat = glowMat(kit, '#e8f1ff', 0.55)
    const planes = kit.instanced('box', planeMat, CAP + 1)
    planes.name = 'partition'
    planes.castShadow = false
    const boxMat = kit.mat.fresh('#ffffff', { roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2 })
    const boxes = kit.instanced('box', boxMat, CAP)
    boxes.name = 'riemannBoxes'
    boxes.receiveShadow = true
    const white = new THREE.Color('#ffffff')
    for (let i = 0; i < CAP; i++) boxes.setColorAt(i, white)
    const trapBuf = new Tris(CAP * 16)
    const trapMat = kit.mat.fresh('#ffffff', { roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2, vertexColors: true })
    const traps = kit.mesh(trapBuf.geometry, trapMat)
    traps.name = 'riemannTrapezoids'
    traps.frustumCulled = false
    const markerGeo = new THREE.SphereGeometry(1, kit.high ? 16 : 10, kit.high ? 12 : 8)
    const markers = kit.instanced(markerGeo, kit.mat.plastic(palette.white, 0.2), CAP + 1)
    markers.name = 'samplePoints'
    const cBox = new THREE.Color(tone.pos),
      cBoxNeg = new THREE.Color(tone.neg),
      tmp = new THREE.Color(),
      ca = new THREE.Color(),
      cb = new THREE.Color()
    kit.inspect(boxes, () => ({ name: `${ruleNames[last.g.rule]} blocks`, lines: [`n = ${last.n}, Δx = ${fmt((last.g.B - last.g.A) / last.n, 5)}`, `Displayed area Σ = ${fmt(last.column, 5)}`, `Exact ∫ = ${fmt(last.g.exact, 5)}`] }))
    kit.inspect(traps, () => ({ name: 'Trapezoid prisms', lines: [`n = ${last.n}`, `Displayed area Σ = ${fmt(last.column, 5)}`, `Exact ∫ = ${fmt(last.g.exact, 5)}`] }))

    const highlight = kit.box(1, 1, 1, glassMat(kit, tone.value, 0.22))
    highlight.castShadow = false
    highlight.name = 'currentStrip'
    const hGuide = kit.line(tone.value, 1.4, { dashed: true })
    const hLabel = kit.label('', { kind: 'value' })
    const nLabel = kit.label('', { kind: 'value' })

    // Error slivers between block tops and the curve (front film).
    const sliverBuf = new Tris(1400)
    const sliverMat = glowMat(kit, '#ffffff', 0.8, { vertexColors: true })
    const slivers = kit.mesh(sliverBuf.geometry, sliverMat)
    slivers.name = 'errorSlivers'
    slivers.castShadow = slivers.receiveShadow = false
    slivers.frustumCulled = false
    slivers.renderOrder = 3
    const cUnder = new THREE.Color(tone.under),
      cOver = new THREE.Color(tone.over)

    // Accumulation column: graduated glass cylinder filled to the running sum.
    const colX = g0.colX
    const container = kit.mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), glassMat(kit, '#b9d4ff', 0.16))
    container.castShadow = false
    container.renderOrder = 2
    const base = kit.mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.08, 40), kit.mat.metal('#59626f', 0.35))
    const fillMat = kit.mat.fresh(tone.pos, { roughness: 0.25, clearcoat: 0.8, transparent: true, opacity: 0.92 })
    const fill = kit.mesh(new THREE.CylinderGeometry(1, 1, 1, 40), fillMat)
    fill.name = 'columnFill'
    const zeroRing = kit.mesh(new THREE.TorusGeometry(0.38, 0.012, 8, 48), kit.mat.glow('#c9d3e2', 0.8))
    zeroRing.rotation.x = Math.PI / 2
    const exactMat = glowMat(kit, tone.exact, 0.9)
    const exactDisc = kit.mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.022, 48), exactMat)
    exactDisc.name = 'exactMarker'
    exactDisc.castShadow = false
    const errRod = kit.rod(kit.mat.glow(tone.neg, 0.9), 0.022)
    const sumLabel = kit.label('', { kind: 'value' })
    const exactLabel = kit.label('', { kind: 'note' })
    const colTitle = kit.label('accumulated area', { kind: 'label' })

    let last = { g: g0, n: g0.n0, column: 0 }
    return {
      update({ data: d }, _values, opts) {
        const g = d.g
        last = { g, n: d.n, column: d.column }
        const { A, B, rule, kc } = g
        curve.reveal(d.draw)
        back.line.visible = d.draw > 0.98
        fLabel.show(d.draw > 0.95)

        // Interval.
        const showI = d.interval > 0
        puckA.visible = puckB.visible = showI
        puckA.scale.setScalar(Math.max(0.001, d.interval))
        puckB.scale.setScalar(Math.max(0.001, d.interval))
        puckA.position.set(X(A), 0, zf + 0.06)
        puckB.position.set(X(B), 0, zf + 0.06)
        labelA.show(d.interval > 0.5).set(`a = ${fmt(A, 2)}`).at(V(X(A), Y(yMin) - 0.68, zf + 0.06))
        labelB.show(d.interval > 0.5).set(`b = ${fmt(B, 2)}`).at(V(X(B), Y(yMin) - 0.68, zf + 0.06))
        const guides = showI && opts.helpers && d.mode === 0
        guideA.set(guides ? [V(X(A), 0, zf + 0.03), V(X(A), Y(fn.f(A)), zf + 0.03)] : [])
        guideB.set(guides ? [V(X(B), 0, zf + 0.03), V(X(B), Y(fn.f(B)), zf + 0.03)] : [])

        // Region.
        buildRegion(g)
        posMesh.visible = negMesh.visible = d.region > 0
        const regionOpacity = 0.32 * d.region * (d.mode > 0 ? 0.42 : 1)
        posMat.opacity = negMat.opacity = regionOpacity

        // Partition planes (first partition only).
        const n0 = g.n0
        const dxw0 = (X(B) - X(A)) / n0
        planes.count = 0
        if (d.planes && d.strips > 0) {
          let c = 0
          for (let i = 0; i <= n0; i++) {
            const grow = ease.out(Math.max(0, Math.min(1, d.strips * (n0 + 1.5) - i)))
            if (grow <= 0) continue
            const x = A + ((B - A) * i) / n0
            const h = Y(fn.f(x)) * grow
            setInstance(planes, c++, X(A) + i * dxw0, h / 2, 0, 0.014, Math.max(1e-4, Math.abs(h)), D + 0.05)
          }
          planes.count = c
        }
        planes.instanceMatrix.needsUpdate = true

        // Blocks.
        const n = d.n
        const { hl, hr } = stripHeights(g, n, d.parent, d.morph)
        const dxw = (X(B) - X(A)) / n
        const gap0 = Math.min(0.05, 0.14 * dxw)
        let count = 0
        trapBuf.begin()
        markers.count = 0
        let mc = 0
        const rm = clamp(0.3 * dxw, 0.012, 0.07)
        const showMarkers = !d.parent || d.morph >= 1
        for (let i = 0; i < n; i++) {
          const r = d.mode === 1 ? riseOf(d, i) : d.mode === 2 ? 1 : 0
          if (r <= 0) continue
          const xl = X(A) + i * dxw,
            xr = xl + dxw
          let gl = gap0,
            gr = gap0
          if (d.parent && d.split < 1) {
            if (i % 2) gl = gap0 * d.split
            else gr = gap0 * d.split
          }
          const x0 = xl + gl / 2,
            x1 = xr - gr / 2
          const current = i === d.current
          if (rule !== 3) {
            const h = Y(hl[i]) * r
            setInstance(boxes, count, (x0 + x1) / 2, h / 2, 0, x1 - x0, Math.max(1e-4, Math.abs(h)), D)
            tmp.copy(hl[i] < 0 ? cBoxNeg : cBox)
            if (current) tmp.lerp(white, 0.35)
            boxes.setColorAt(count, tmp)
            count++
          } else {
            const yl = Y(hl[i]) * r,
              yr = Y(hr[i]) * r
            const at = (x: number) => lerp(yl, yr, (x - xl) / dxw)
            const y0 = at(x0),
              y1 = at(x1)
            const c0 = (yl + yr) / 2 >= 0 ? cBox : cBoxNeg
            tmp.copy(c0)
            if (current) tmp.lerp(white, 0.35)
            if (yl * yr >= 0) trapBuf.prism([[x0, 0], [x1, 0], [x1, y1], [x0, y0]], -zf, zf, tmp)
            else {
              const xc = xl + (dxw * yl) / (yl - yr)
              ca.copy(yl >= 0 ? cBox : cBoxNeg)
              cb.copy(yr >= 0 ? cBox : cBoxNeg)
              if (current) {
                ca.lerp(white, 0.35)
                cb.lerp(white, 0.35)
              }
              if (xc > x0) trapBuf.prism([[x0, 0], [Math.min(xc, x1), 0], [x0, y0]], -zf, zf, ca)
              if (xc < x1) trapBuf.prism([[Math.max(xc, x0), 0], [x1, 0], [x1, y1]], -zf, zf, cb)
            }
          }
          // Sample points sit on the curve at the front edge of the block.
          if (showMarkers && r >= 0.98) {
            if (rule !== 3) {
              const xs = samplePoint(A, B, n, i, rule)
              setInstance(markers, mc++, X(xs), Y(fn.f(xs)), zf, rm, rm, rm)
            } else {
              if (i === 0) setInstance(markers, mc++, X(A), Y(fn.f(A)), zf, rm, rm, rm)
              const xe = A + ((B - A) * (i + 1)) / n
              setInstance(markers, mc++, X(xe), Y(fn.f(xe)), zf, rm, rm, rm)
            }
          }
        }
        boxes.count = count
        boxes.visible = rule !== 3
        boxes.instanceMatrix.needsUpdate = true
        if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true
        trapBuf.end()
        traps.visible = rule === 3 && trapBuf.triangles > 0
        markers.count = mc
        markers.instanceMatrix.needsUpdate = true

        // Current strip highlight while building.
        const cur = d.current
        highlight.visible = cur >= 0
        hLabel.show(cur >= 0)
        hGuide.set([])
        if (cur >= 0) {
          const r = riseOf(d, cur)
          const top = Y(Math.abs(hl[cur]) >= Math.abs(hr[cur]) ? hl[cur] : hr[cur]) * r
          const lowY = Math.min(0, top, Y(hr[cur]) * r),
            highY = Math.max(0, top, Y(hl[cur]) * r)
          highlight.scale.set(dxw + 0.05, Math.max(0.05, highY - lowY + 0.08), D + 0.08)
          highlight.position.set(X(A) + (cur + 0.5) * dxw, (lowY + highY) / 2, 0)
          const xs = rule === 3 ? null : samplePoint(A, B, n, cur, rule)
          const hv = rule === 3 ? (hl[cur] + hr[cur]) / 2 : hl[cur]
          hLabel.set(rule === 3 ? `mean height ${fmt(hv, 3)}` : `f(x*) = ${fmt(hv, 3)}`).at(V(X(A) + (cur + 0.5) * dxw, hv >= 0 ? highY + 0.32 : lowY - 0.32, zf))
          if (xs !== null && opts.helpers) hGuide.set([V(X(xs), 0, zf + 0.03), V(X(xs), Y(fn.f(xs)) * r, zf + 0.03)])
        }
        nLabel
          .show(d.mode === 2 || d.strips > 0.5)
          .set(`n = ${d.parent && d.morph < 1 ? `${d.parent} → ${n}` : n}   Δx = ${fmt((B - A) / n, 4)}`)
          .at(V(X(lo) + 0.95, Y(yMax) + 0.25, zb + 0.05))

        // Error slivers.
        sliverBuf.begin()
        slivers.visible = d.sliver > 0 && d.mode === 2
        if (slivers.visible) {
          const m = Math.max(2, Math.ceil(180 / n))
          const z = zf + 0.014
          for (let i = 0; i < n; i++) {
            const xa0 = A + ((B - A) * i) / n,
              xb0 = A + ((B - A) * (i + 1)) / n
            const chord = (x: number) => lerp(hl[i], hr[i], (x - xa0) / (xb0 - xa0))
            for (let j = 0; j < m; j++) {
              const xa = xa0 + ((xb0 - xa0) * j) / m,
                xb = xa0 + ((xb0 - xa0) * (j + 1)) / m
              const fa = fn.f(xa),
                fb = fn.f(xb),
                ha = chord(xa),
                hb = chord(xb)
              const da = fa - ha,
                db = fb - hb
              const Xa = X(xa),
                Xb = X(xb)
              if (da * db < 0) {
                const u = da / (da - db)
                const Xc = Xa + (Xb - Xa) * u,
                  Yc = Y(ha + (hb - ha) * u)
                sliverBuf.tri(Xa, Y(ha), z, Xc, Yc, z, Xa, Y(fa), z, da > 0 ? cUnder : cOver)
                sliverBuf.tri(Xc, Yc, z, Xb, Y(hb), z, Xb, Y(fb), z, db > 0 ? cUnder : cOver)
              } else if (Math.abs(da) + Math.abs(db) > 1e-12) sliverBuf.quad([Xa, Y(ha), z], [Xb, Y(hb), z], [Xb, Y(fb), z], [Xa, Y(fa), z], da + db > 0 ? cUnder : cOver)
            }
          }
        }
        sliverBuf.end()
        sliverMat.opacity = 0.82 * d.sliver

        // Column.
        const showCol = d.columnShow > 0
        const y0 = -kc * g.maxNeg - 0.15,
          y1 = kc * g.maxPos + 0.35
        for (const o of [container, base, zeroRing, colTitle.object]) o.visible = showCol
        container.scale.set(0.38 * d.columnShow, y1 - y0, 0.38 * d.columnShow)
        container.position.set(colX, (y0 + y1) / 2, 0)
        base.position.set(colX, y0 - 0.04, 0)
        zeroRing.position.set(colX, 0, 0)
        colTitle.at(V(colX, y0 - 0.42, 0.3))
        const hc = kc * d.column
        fill.visible = showCol && Math.abs(hc) > 1e-4
        fill.scale.set(0.3, Math.max(1e-4, Math.abs(hc)), 0.3)
        fill.position.set(colX, hc / 2, 0)
        fillMat.color.set(d.column >= 0 ? tone.pos : tone.neg)
        sumLabel.show(showCol && d.mode > 0).set(`Σ = ${fmt(d.column, 4)}`).at(V(colX - 0.95, hc + (hc >= 0 ? 0.05 : -0.05), 0.2))
        exactDisc.visible = d.exactShow > 0
        exactDisc.position.set(colX, kc * g.exact, 0)
        exactDisc.scale.set(Math.max(0.001, d.exactShow), 1, Math.max(0.001, d.exactShow))
        exactMat.opacity = 0.55 + 0.4 * d.converge
        exactLabel.show(d.exactShow > 0.5).set(`∫ = ${fmt(g.exact, 4)}`).at(V(colX + 0.98, kc * g.exact, 0.2))
        const showErr = opts.helpers && d.mode === 2 && d.sliver > 0 && Math.abs(hc - kc * g.exact) > 0.03
        errRod.mesh.visible = showErr
        if (showErr) errRod.set(V(colX, hc, 0.47), V(colX, kc * g.exact, 0.47))
      },
    }
  },
}

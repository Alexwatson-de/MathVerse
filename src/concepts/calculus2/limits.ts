import * as THREE from 'three'
import { ease, geometric, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { backboard, clamp, glassMat, segments, tone } from './shared'

export const A_POINT = 2
export const H_MIN = 1e-3
const KX = 1.5
const WORLD_H = 4.4
const Y_BASE = -1.4

export type LimitCase = {
  name: string
  short: string
  tex: string
  /** f for x < a and x > a (formulas as written, evaluated directly). */
  left: (x: number) => number
  right: (x: number) => number
  /** Defined value f(a), or null when a is not in the domain. */
  fa: number | null
  /** One-sided limits (±Infinity allowed). */
  Lm: number
  Lp: number
  window: [number, number]
  kind: 'removable' | 'jump' | 'infinite' | 'continuous'
  /** Largest δ that keeps |f − L| < ε (or f beyond ±M for infinite limits) on both sides; null when none exists. */
  delta: (eps: number) => number | null
  /** Threshold M for infinite limits. */
  M?: number
  why: string
}

const removable = (x: number) => (x * x - 4) / (x - 2)
export const limitCases: LimitCase[] = [
  {
    name: 'Removable hole: (x² − 4)/(x − 2)',
    short: 'hole',
    tex: 'f(x) = \\frac{x^2-4}{x-2}',
    left: removable,
    right: removable,
    fa: null,
    Lm: 4,
    Lp: 4,
    window: [0, 7],
    kind: 'removable',
    delta: (e) => e,
    why: 'For x ≠ 2, (x² − 4)/(x − 2) = (x − 2)(x + 2)/(x − 2) = x + 2, so values near 2 are near 4; at x = 2 the formula gives 0/0 and f is undefined.',
  },
  {
    name: 'Removable, with f(2) = 1 defined',
    short: 'misplaced point',
    tex: 'f(x) = \\begin{cases} \\frac{x^2-4}{x-2} & x \\ne 2 \\\\ 1 & x = 2 \\end{cases}',
    left: removable,
    right: removable,
    fa: 1,
    Lm: 4,
    Lp: 4,
    window: [0, 7],
    kind: 'removable',
    delta: (e) => e,
    why: 'Near 2 the values are x + 2 → 4, but the function was separately assigned f(2) = 1. The limit ignores the value at the point itself.',
  },
  {
    name: 'Jump: piecewise',
    short: 'jump',
    tex: 'f(x) = \\begin{cases} \\tfrac12 x + 1 & x < 2 \\\\ 5 - \\tfrac14 (x-2)^2 & x \\ge 2 \\end{cases}',
    left: (x) => 0.5 * x + 1,
    right: (x) => 5 - 0.25 * (x - 2) ** 2,
    fa: 5,
    Lm: 2,
    Lp: 5,
    window: [0, 7],
    kind: 'jump',
    delta: () => null,
    why: 'From the left the formula ½x + 1 tends to 2; from the right 5 − ¼(x − 2)² tends to 5. Two different targets: no single limit.',
  },
  {
    name: 'Infinite: 1/(x − 2)²',
    short: 'even pole',
    tex: 'f(x) = \\frac{1}{(x-2)^2}',
    left: (x) => 1 / (x - 2) ** 2,
    right: (x) => 1 / (x - 2) ** 2,
    fa: null,
    Lm: Infinity,
    Lp: Infinity,
    window: [0, 7],
    kind: 'infinite',
    M: 4,
    delta: () => 1 / Math.sqrt(4),
    why: 'Squaring makes both sides positive, and dividing 1 by an ever smaller positive number gives ever larger values: f → +∞ from both sides.',
  },
  {
    name: 'Infinite: 1/(x − 2)',
    short: 'odd pole',
    tex: 'f(x) = \\frac{1}{x-2}',
    left: (x) => 1 / (x - 2),
    right: (x) => 1 / (x - 2),
    fa: null,
    Lm: -Infinity,
    Lp: Infinity,
    window: [-4.5, 4.5],
    kind: 'infinite',
    M: 3,
    delta: () => 1 / 3,
    why: 'Left of 2 the denominator is a tiny negative number (f → −∞); right of 2 it is a tiny positive number (f → +∞). The sides disagree in sign.',
  },
  {
    name: 'Continuous: 3 + sin(1.2(x − 2))',
    short: 'continuous',
    tex: 'f(x) = 3 + \\sin\\big(1.2(x-2)\\big)',
    left: (x) => 3 + Math.sin(1.2 * (x - 2)),
    right: (x) => 3 + Math.sin(1.2 * (x - 2)),
    fa: 3,
    Lm: 3,
    Lp: 3,
    window: [0, 7],
    kind: 'continuous',
    delta: (e) => (e >= 1 ? 2.5 : Math.asin(e) / 1.2),
    why: 'sin is continuous, so the values near 2 approach 3 + sin 0 = 3, which is exactly f(2).',
  },
]

const limText = (L: number) => (L === Infinity ? '+∞' : L === -Infinity ? '−∞' : fmt(L, 4))
const limTex = (L: number) => (L === Infinity ? '+\\infty' : L === -Infinity ? '-\\infty' : tn(L, 3))

export function limitSetup(v: Values) {
  const ci = clamp(Math.round(v.case ?? 0), 0, limitCases.length - 1)
  const c = limitCases[ci]
  const a = A_POINT
  const [ylo, yhi] = c.window
  const ky = WORLD_H / (yhi - ylo)
  const X = (x: number) => (x - a) * KX
  const Y = (y: number) => (y - ylo) * ky + Y_BASE
  const f = (x: number) => (x < a ? c.left(x) : x > a ? c.right(x) : c.fa === null ? NaN : c.fa)
  const exists = Number.isFinite(c.Lm) && c.Lm === c.Lp
  const L = exists ? c.Lm : NaN
  const verdict =
    c.kind === 'continuous'
      ? `Limit ${fmt(L, 3)} = f(2): continuous at x = 2`
      : c.kind === 'removable'
        ? c.fa === null
          ? `Limit exists (${fmt(L, 3)}) but f(2) is undefined: removable discontinuity`
          : `Limit exists (${fmt(L, 3)}) but f(2) = ${fmt(c.fa, 3)} ≠ ${fmt(L, 3)}: removable discontinuity`
        : c.kind === 'jump'
          ? `One-sided limits differ (${limText(c.Lm)} ≠ ${limText(c.Lp)}): the limit does not exist (jump)`
          : c.Lm === c.Lp
            ? 'Both sides grow without bound: limit = +∞ (diverges), vertical asymptote'
            : 'Sides go to −∞ and +∞: no limit (not even infinite), vertical asymptote'
  /** Compact verdict for the readout table (the full sentence goes in the caption). */
  const verdictShort =
    c.kind === 'continuous'
      ? 'continuous at x = 2'
      : c.kind === 'removable'
        ? c.fa === null
          ? 'removable (f(2) undefined)'
          : `removable: f(2) = ${fmt(c.fa, 3)} ≠ ${fmt(L, 3)}`
        : c.kind === 'jump'
          ? 'jump: no limit'
          : c.Lm === c.Lp
            ? 'infinite: → +∞'
            : 'infinite: −∞ / +∞, no limit'
  const limitValue = exists ? L : c.Lm === c.Lp ? c.Lm : NaN
  return { ci, c, a, X, Y, f, ky, ylo, yhi, exists, L, verdict, verdictShort, limitValue, h0: clamp(v.h0 ?? 1.6, 0.3, 2.4), eps: clamp(v.eps ?? 0.6, 0.05, 1.5) }
}
export type LSetup = ReturnType<typeof limitSetup>

export type LimitData = {
  g: LSetup
  draw: number
  target: number
  h: number
  beads: number
  sides: number
  band: number
  verdict: number
}

export function limitModel(v: Values) {
  const g = limitSetup(v)
  const { c, a, f, h0, eps } = g
  const inf = c.kind === 'infinite'
  const delta = c.delta(eps)
  const faText = c.fa === null ? 'undefined' : fmt(c.fa, 4)
  const stages = sequence([
    {
      id: 'graph',
      label: 'The function',
      duration: 3,
      simple: `Here is the graph of the function. Pay attention to what happens near x = 2 — the interesting behaviour is hidden there.`,
      math: `${c.name.split(':')[0]}. The tube is the set of points (x, f(x)) for x near 2 (the window shows 2 − 2.5 ≤ x ≤ 2 + 2.5).`,
      advanced: 'A limit describes the trend of f(x) as x approaches a, using only values at x ≠ a. It needs f to be defined on a punctured neighbourhood of a, not at a itself.',
      tex: `\\textcolor{${tone.curve}}{${c.tex}}`,
    },
    {
      id: 'target',
      label: 'What happens at x = 2?',
      duration: 3,
      simple:
        c.fa === null
          ? `At exactly x = 2 there is ${inf ? 'no point at all — the graph shoots off' : 'a hole: the hollow ring marks the missing point'}. The function has no value there.`
          : c.kind === 'continuous'
            ? 'At exactly x = 2 the function has a value, shown by the filled amber dot on the curve.'
            : `At exactly x = 2 the function does have a value, the filled amber dot (f(2) = ${fmt(c.fa, 2)}). ${c.kind === 'removable' ? 'Notice it is not on the curve the rest of the graph is heading for.' : 'It sits on the right-hand piece.'}`,
      math: `f(2) = ${faText}. ${c.fa === null ? (inf ? 'The formula divides by zero at x = 2.' : 'The formula gives 0/0 at x = 2, which is undefined.') : 'This is the function value, a single number assigned at the point.'}`,
      advanced: 'The value f(a) and the limit lim f(x) are independent pieces of information: one can exist without the other, and they can differ. Continuity at a is exactly the statement that both exist and are equal.',
      tex: `f(\\textcolor{${tone.value}}{2}) = ${c.fa === null ? '\\text{undefined}' : tn(c.fa, 3)}`,
    },
    {
      id: 'approach',
      label: 'Approach from both sides',
      duration: 8,
      simple: 'Two beads slide along the curve toward x = 2, one from the left (blue) and one from the right (violet). Each step halves the remaining distance many times over — but they never land on x = 2 itself.',
      math: `x = 2 − h and x = 2 + h with h shrinking geometrically from ${fmt(h0, 2)} to ${H_MIN}. The dashed guides carry each bead's height f(x) to the y-axis markers.`,
      advanced: `The beads sample a sequence xₙ → 2 with xₙ ≠ 2. By the sequential criterion, lim f(x) = L exactly when f(xₙ) → L for every such sequence; one sequence can disprove a limit but never prove one. ${c.why}`,
      tex: `\\lim_{x\\to \\textcolor{${palette.blue}}{2^-}} f(x)\\qquad \\lim_{x\\to \\textcolor{${palette.violet}}{2^+}} f(x)`,
    },
    {
      id: 'sides',
      label: 'One-sided limits',
      duration: 4.5,
      view: 'close',
      simple:
        c.kind === 'jump'
          ? 'The two beads head for different heights. Each side has its own target, shown as teal rings on the y-axis.'
          : inf
            ? 'The beads do not settle on any height: they rise (or fall) past every mark. Their values escape the window.'
            : 'Both beads head for the same height. That common target, the teal ring, is the limit.',
      math: `lim(x→2⁻) f(x) = ${limText(c.Lm)}, lim(x→2⁺) f(x) = ${limText(c.Lp)}.`,
      advanced: inf
        ? 'Writing lim f(x) = +∞ is shorthand: the limit does not exist as a real number, but f exceeds every bound M once x is close enough to a. For 1/(x − 2) the sides diverge to opposite infinities, so even that shorthand fails for the two-sided limit.'
        : 'The two-sided limit exists if and only if both one-sided limits exist and are equal. One-sided limits are the right tool for piecewise definitions, absolute values and roots at domain endpoints.',
      tex: `\\lim_{x\\to2^-} f(x) = \\textcolor{${tone.exact}}{${limTex(c.Lm)}},\\quad \\lim_{x\\to2^+} f(x) = \\textcolor{${tone.exact}}{${limTex(c.Lp)}}`,
    },
    {
      id: 'window',
      label: inf ? 'Beyond every bound' : 'The ε–δ window',
      duration: 5.5,
      view: 'close',
      simple: inf
        ? `Draw a high bar (y = ${c.M}${c.Lm !== c.Lp ? ` and y = −${c.M}` : ''}). Once the beads are close enough to x = 2 (inside the white strip), the curve stays beyond the bar.`
        : c.kind === 'jump'
          ? `Draw a thin amber band of half-height ε = ${fmt(eps, 2)} around the left target. The beads retreat and approach again: the right bead never enters the band, however close it gets.`
          : `Draw a thin amber band of half-height ε = ${fmt(eps, 2)} around the limit. The beads retreat and approach again: once they are inside the white strip (|x − 2| < δ), their heights stay inside the band.`,
      math: inf
        ? `For M = ${c.M}: |x − 2| < δ = ${fmt(delta ?? 0, 4)} ⇒ ${c.Lm === c.Lp ? `f(x) > ${c.M}` : `|f(x)| > ${c.M}`}.`
        : delta === null
          ? `No δ works: right of 2, |f(x) − ${fmt(c.Lm, 2)}| → ${fmt(Math.abs(c.Lp - c.Lm), 2)} > ε.`
          : `For ε = ${fmt(eps, 2)}: δ = ${fmt(delta, 4)} works, because 0 < |x − 2| < δ ⇒ |f(x) − ${fmt(g.L, 2)}| < ε.`,
      advanced: inf
        ? 'Definition: lim f(x) = +∞ means for every M there is δ > 0 with 0 < |x − a| < δ ⇒ f(x) > M. Here δ = 1/√M (even pole) or 1/M (odd pole, sign depending on the side).'
        : 'Definition: lim f(x) = L means for every ε > 0 there is δ > 0 with 0 < |x − a| < δ ⇒ |f(x) − L| < ε. Note the 0 < |x − a|: the point x = a itself is excluded, which is why the value f(a) plays no role.',
      tex: inf ? `0<|x-2|<\\textcolor{${palette.white}}{\\delta} \\Rightarrow f(x) > \\textcolor{${tone.value}}{M}` : `0<|x-2|<\\textcolor{${palette.white}}{\\delta} \\Rightarrow |f(x)-L|<\\textcolor{${tone.value}}{\\varepsilon}`,
    },
    {
      id: 'verdict',
      label: 'Limit versus value',
      duration: 4.5,
      simple: `Verdict: ${g.verdict}. The limit (teal ring) is where the values are heading; the function value (amber dot) is what happens exactly at the point.`,
      math: `lim(x→2) f(x) = ${g.exists ? fmt(g.L, 4) : Number.isFinite(g.limitValue) ? fmt(g.limitValue, 4) : c.Lm === c.Lp ? '+∞' : 'does not exist'}; f(2) = ${faText}. Continuous at 2 ⇔ both exist and are equal.`,
      advanced:
        c.kind === 'removable'
          ? 'A removable discontinuity can be repaired by (re)defining f(2) = 4: the extended function x + 2 is continuous. Jump and infinite discontinuities cannot be repaired by changing one value.'
          : c.kind === 'continuous'
            ? 'For continuous functions, limits can be evaluated by substitution: lim f(x) = f(2). Sums, products, quotients (with non-zero denominators) and compositions of continuous functions are continuous.'
            : 'Classification of discontinuities: removable (limit exists, ≠ f(a) or f(a) undefined), jump (finite one-sided limits differ), infinite (a one-sided limit is ±∞), and essential/oscillating (e.g. sin(1/x) near 0).',
      tex: `\\textcolor{${tone.exact}}{\\lim_{x\\to 2} f(x)}\\ \\text{ vs }\\ \\textcolor{${tone.value}}{f(2)}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const hAt = (t: number) => {
    if (t < S.window.start) return geometric(h0, H_MIN, ease.inOut(phase(t, S.approach.start + 0.3, S.approach.end - 0.4)))
    if (t < S.window.start + 0.9) return geometric(H_MIN, h0, ease.inOut(phase(t, S.window.start, S.window.start + 0.9)))
    return geometric(h0, H_MIN, ease.inOut(phase(t, S.window.start + 1.2, S.window.end - 0.3)))
  }
  return {
    duration: S.verdict.end,
    stages,
    charts: [
      {
        title: 'Bead heights f(2 ∓ h) vs log₁₀ h',
        xLabel: 'log₁₀ h',
        x: (t: number) => Math.log10(hAt(t)),
        series: [
          { label: 'left f(2 − h)', color: palette.blue, points: Array.from({ length: 81 }, (_, i) => -3 + (i / 80) * 3.4).map((lh) => [lh, clamp(f(a - 10 ** lh), g.ylo - 1, g.yhi + 1)] as [number, number]) },
          { label: 'right f(2 + h)', color: palette.violet, points: Array.from({ length: 81 }, (_, i) => -3 + (i / 80) * 3.4).map((lh) => [lh, clamp(f(a + 10 ** lh), g.ylo - 1, g.yhi + 1)] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const h = hAt(t)
      const xl = a - h,
        xr = a + h
      const fl = f(xl),
        fr = f(xr)
      const values: Readout[] = [
        { label: 'x (left bead)', value: xl, kind: 'model', digits: 6 },
        { label: 'f(x) left', value: fl, kind: 'exact', digits: 6 },
        { label: 'x (right bead)', value: xr, kind: 'model', digits: 6 },
        { label: 'f(x) right', value: fr, kind: 'exact', digits: 6 },
        { label: 'Distance |x − 2|', value: h, kind: 'model', digits: 6 },
      ]
      if (t >= S.target.start) values.push({ label: 'f(2) (value at the point)', value: c.fa === null ? 'undefined' : c.fa, kind: 'exact', digits: 4, emphasis: t < S.approach.start })
      if (t >= S.sides.start)
        values.push(
          { label: 'Left limit', value: Number.isFinite(c.Lm) ? c.Lm : limText(c.Lm), kind: 'exact', digits: 4, emphasis: t < S.window.start },
          { label: 'Right limit', value: Number.isFinite(c.Lp) ? c.Lp : limText(c.Lp), kind: 'exact', digits: 4, emphasis: t < S.window.start },
        )
      if (t >= S.window.start) {
        if (inf) values.push({ label: 'Bound M', value: c.M ?? 0, kind: 'model' }, { label: 'δ that works', value: delta ?? 0, kind: 'exact', digits: 4 })
        else values.push({ label: 'ε (value window)', value: eps, kind: 'model', digits: 3 }, { label: 'δ that works', value: delta === null ? 'none exists' : delta, kind: 'exact', digits: 4 })
      }
      if (t >= S.verdict.start)
        values.push(
          { label: 'Limit as x → 2', value: g.exists ? g.L : c.Lm === c.Lp ? '+∞ (diverges)' : 'does not exist', kind: 'exact', digits: 4, emphasis: true },
          { label: 'Verdict', value: g.verdictShort, kind: 'exact' },
        )
      const fx = (x: number, y: number) => `f(${tn(x, 4)}) = ${Number.isFinite(y) && Math.abs(y) < 1e5 ? tn(y, 4) : fmt(y, 3)}`
      let tex = c.tex
      let note = 'Graph of f near x = 2.'
      if (t >= S.target.start) note = c.fa === null ? (inf ? 'x = 2 is not in the domain: the graph has a vertical asymptote there.' : 'x = 2 is not in the domain: the hollow ring marks the missing point.') : `f(2) = ${fmt(c.fa, 3)} — the filled amber dot is the function's actual value at x = 2.`
      if (t >= S.approach.start) {
        tex = `${fx(xl, fl)},\\qquad ${fx(xr, fr)}`
        const lt = Number.isFinite(fl) ? fmt(fl, 5) : '—',
          rt = Number.isFinite(fr) ? fmt(fr, 5) : '—'
        note = `|x − 2| = ${fmt(h, 5)}: left f = ${lt}, right f = ${rt}.${c.kind === 'removable' && h < 0.01 ? ' Close to 4, but x = 2 itself is never used.' : ''}`
      }
      if (t >= S.sides.start && t < S.window.start) {
        tex = `\\lim_{x\\to2^-} f(x) = ${limTex(c.Lm)},\\qquad \\lim_{x\\to2^+} f(x) = ${limTex(c.Lp)}`
        note = c.kind === 'jump' ? 'Left target 2, right target 5: the sides disagree.' : inf ? `Left side → ${limText(c.Lm)}, right side → ${limText(c.Lp)}.` : `Both sides → ${fmt(g.L, 3)}. That common target is the limit${c.fa === null ? ', even though f(2) does not exist' : c.fa !== g.L ? `, even though f(2) = ${fmt(c.fa, 2)}` : ''}.`
      }
      if (t >= S.window.start && t < S.verdict.start) {
        if (inf) {
          const inside = h < (delta ?? 0)
          tex = `|x-2| = ${tn(h, 4)} ${inside ? '<' : '\\ge'} \\delta = ${tn(delta ?? 0, 3)}`
          note = inside ? `Inside the strip: |f(x)| = ${fmt(Math.min(Math.abs(fl), Math.abs(fr)), 4)} > M = ${c.M}.` : `Outside the strip (|x − 2| = ${fmt(h, 3)}): the curve may still be below the bar.`
        } else if (delta === null) {
          tex = `|f(2+h) - ${tn(c.Lm, 2)}| = ${tn(Math.abs(fr - c.Lm), 4)} > \\varepsilon = ${tn(eps, 2)}`
          note = `Right bead stays ${fmt(Math.abs(fr - c.Lm), 3)} away from the left target, more than ε = ${fmt(eps, 2)}: no δ can work.`
        } else {
          const inside = h < delta
          tex = `|f(x) - ${tn(g.L, 2)}| \\le ${tn(Math.max(Math.abs(fl - g.L), Math.abs(fr - g.L)), 4)} ${inside ? '<' : '\\;?\\;'} \\varepsilon = ${tn(eps, 2)}`
          note = inside ? `|x − 2| = ${fmt(h, 4)} < δ = ${fmt(delta, 4)}: both heights are within ε of ${fmt(g.L, 2)}.` : `|x − 2| = ${fmt(h, 3)} ≥ δ = ${fmt(delta, 3)}: not yet guaranteed inside the band.`
        }
      }
      if (t >= S.verdict.start) {
        tex = `\\lim_{x\\to 2} f(x) = ${g.exists ? tn(g.L, 3) : c.Lm === c.Lp ? '+\\infty' : '\\text{DNE}'},\\qquad f(2) = ${c.fa === null ? '\\text{undefined}' : tn(c.fa, 3)}`
        note = g.verdict + '.'
      }
      return {
        values,
        tex,
        note,
        data: {
          g,
          draw: ease.out(phase(t, 0, 2.5)),
          target: ease.out(phase(t, S.target.start, S.target.start + 0.8)),
          h,
          beads: ease.out(phase(t, S.approach.start, S.approach.start + 0.5)),
          sides: ease.out(phase(t, S.sides.start, S.sides.start + 0.8)),
          band: t < S.window.start ? 0 : t < S.verdict.start ? ease.out(phase(t, S.window.start, S.window.start + 0.6)) : 1 - ease.inOut(phase(t, S.verdict.start, S.verdict.start + 0.8)),
          verdict: ease.out(phase(t, S.verdict.start, S.verdict.start + 0.8)),
        },
      }
    },
  }
}

export const limits: Concept<LimitData> = {
  id: 'limits',
  title: 'Limits and continuity',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Experiment',
  objective: 'Approach a point from both sides and separate the limit (where values are heading) from the function value (what happens at the point), across removable, jump, infinite and continuous cases.',
  summary: 'Two beads slide toward x = 2 along a 3D curve while their heights are carried to the y-axis; hollow rings, filled dots, ε–δ windows and a verdict tell limit and value apart.',
  formula: '\\lim_{x\\to a} f(x) = L \\iff \\forall\\varepsilon>0\\ \\exists\\delta>0:\\ 0<|x-a|<\\delta \\Rightarrow |f(x)-L|<\\varepsilon',
  expected: [
    'A removable hole is drawn as a hollow ring; no filled point is ever shown there.',
    'A defined value f(a) is a separate filled amber dot, distinct from the teal limit marker.',
    'The beads sit exactly on the curve at x = 2 ∓ h, and h shrinks geometrically without reaching 0.',
    'Infinite cases report ±∞ with the correct sign on each side.',
  ],
  related: ['derivative', 'riemann', 'motion-derivatives'],
  keywords: [
    'limit',
    'limits',
    'continuity',
    'continuous',
    'discontinuity',
    'removable discontinuity',
    'hole',
    'jump',
    'jump discontinuity',
    'vertical asymptote',
    'asymptote',
    'infinite limit',
    'one-sided limit',
    'left limit',
    'right limit',
    'epsilon delta',
    'epsilon',
    'delta',
    'approach',
    'undefined',
    'piecewise',
  ],
  params: [
    { key: 'case', label: 'Case', min: 0, max: limitCases.length - 1, step: 1, value: 0, options: limitCases.map((c) => c.name), group: 'Function' },
    { key: 'h0', label: 'Starting distance h₀', min: 0.3, max: 2.4, step: 0.05, value: 1.6, group: 'Approach' },
    { key: 'eps', label: 'Value window ε', min: 0.05, max: 1.5, step: 0.05, value: 0.6, group: 'Approach' },
  ],
  views: {
    default: { position: [1.0, 1.6, 11.6], target: [-0.1, 0.75, 0] },
    close: { position: [1.6, 1.5, 7.4], target: [0.2, 0.75, 0] },
    oblique: { position: [-6.5, 3.6, 8.6], target: [0, 0.7, 0] },
  },
  environment: { ground: -2.1, radius: 6.5 },
  rebuild: ['case'],
  model: limitModel,
  scene(kit, values) {
    const g0 = limitSetup(values)
    const { c, X, Y, a, ylo, yhi } = g0
    const v3 = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    const xlo = a - 2.5,
      xhi = a + 2.5
    const yTop = Y(yhi),
      yBot = Y(ylo)
    const zb = -0.55
    const inWin = (y: number) => Number.isFinite(y) && y >= ylo && y <= yhi

    // Board, grid and axes.
    backboard(kit, X(xlo) - 0.75, X(xhi) + 0.35, yBot - 0.45, yTop + 0.45, zb)
    const grid: number[] = []
    for (let x = Math.ceil(xlo); x <= xhi; x++) grid.push(X(x), yBot - 0.2, zb + 0.005, X(x), yTop + 0.25, zb + 0.005)
    for (let y = Math.ceil(ylo); y <= yhi; y++) grid.push(X(xlo) - 0.1, Y(y), zb + 0.005, X(xhi) + 0.2, Y(y), zb + 0.005)
    segments(kit, grid, '#283240', 0.95)
    const axisMat = kit.mat.matte('#9aa4b4', 0.5)
    const y0 = Y(0)
    kit.arrow(axisMat, { radius: 0.016, head: 0.2 }).set(v3(X(xlo) - 0.2, y0), v3(X(xhi) + 0.4, y0))
    kit.label('x', { kind: 'axis' }).at(v3(X(xhi) + 0.6, y0))
    kit.arrow(axisMat, { radius: 0.016, head: 0.2 }).set(v3(X(0), yBot - 0.15), v3(X(0), yTop + 0.35))
    kit.label('y', { kind: 'axis' }).at(v3(X(0), yTop + 0.55))
    const ticks: number[] = []
    for (let x = Math.ceil(xlo); x <= xhi; x++) {
      ticks.push(X(x), y0 - 0.06, 0, X(x), y0 + 0.06, 0)
      if (x !== a && x !== 0) kit.label(String(x).replace('-', '−'), { kind: 'axis' }).at(v3(X(x), y0 - 0.3))
    }
    for (let y = Math.ceil(ylo); y <= yhi; y++) {
      ticks.push(X(0) - 0.06, Y(y), 0, X(0) + 0.06, Y(y), 0)
      if (y !== 0 && y % (yhi - ylo > 8 ? 2 : 1) === 0) kit.label(String(y).replace('-', '−'), { kind: 'axis' }).at(v3(X(0) - 0.32, Y(y)))
    }
    segments(kit, ticks, '#9aa4b4', 1)
    kit.label('a = 2', { kind: 'value' }).at(v3(X(a), y0 - 0.36))

    // Curve pieces, leaving a gap at a hole and clipping at the window for asymptotes.
    const ringR = 0.12
    const tubeMat = kit.mat.plastic(tone.curve, 0.24)
    const piece = (side: -1 | 1) => {
      const fn = side < 0 ? c.left : c.right
      let near = 0
      if (c.kind === 'infinite') {
        near = 1e-3
        while (!inWin(fn(a + side * near))) near *= 1.02
      } else if (c.kind === 'removable' || (c.kind === 'jump' && side < 0)) {
        near = ringR / Math.hypot(KX, g0.ky)
      }
      const far = 2.5
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 160; i++) {
        // Dense sampling near the point of interest.
        const d = near + (far - near) * (i / 160) ** (c.kind === 'infinite' ? 2.2 : 1)
        const x = a + side * d
        pts.push(v3(X(x), Y(fn(x))))
      }
      if (side < 0) pts.reverse()
      const t = kit.tube(pts, 0.05, tubeMat)
      t.mesh.name = side < 0 ? 'curveLeft' : 'curveRight'
      return t
    }
    const leftTube = piece(-1),
      rightTube = piece(1)
    kit.inspect(leftTube.mesh, () => ({ name: 'f(x) for x < 2', lines: [c.name, `Left limit: ${limText(c.Lm)}`] }))
    kit.inspect(rightTube.mesh, () => ({ name: 'f(x) for x > 2', lines: [c.name, `Right limit: ${limText(c.Lp)}`] }))

    // x = a guide (asymptote for infinite cases).
    const aLine = kit.line(palette.steel, 1.4, { dashed: true, opacity: 0.85 })
    aLine.set([v3(X(a), yBot - 0.1, 0.01), v3(X(a), yTop + 0.1, 0.01)])
    const aLabel = kit.label(c.kind === 'infinite' ? 'x = 2  vertical asymptote' : 'x = 2', { kind: 'label' }).at(v3(X(a) + (c.kind === 'infinite' ? 1.5 : 0.45), yTop + 0.18))

    // Limit marker (hollow) versus value marker (filled).
    const ringGeo = new THREE.TorusGeometry(ringR, 0.026, 12, 40)
    const holeMat = kit.mat.plastic(palette.white, 0.25)
    const hole = kit.mesh(ringGeo, holeMat)
    hole.name = 'hole'
    const holeY = c.kind === 'jump' ? c.Lm : g0.L
    const hasHole = c.kind === 'removable' || c.kind === 'jump'
    hole.position.set(X(a), Y(holeY), 0)
    const valueDot = kit.sphere(0.115, kit.mat.plastic(tone.value, 0.2))
    valueDot.name = 'valueDot'
    if (c.fa !== null) valueDot.position.set(X(a), Y(c.fa), 0)
    kit.inspect(valueDot, () => ({ name: 'Function value f(2)', lines: [`f(2) = ${c.fa === null ? 'undefined' : fmt(c.fa, 4)}`, 'The value at the point — not used by the limit.'] }))
    kit.inspect(hole, () => ({ name: c.kind === 'jump' ? 'Open end of the left piece' : 'Missing point', lines: [`(2, ${fmt(holeY, 3)}) is not on the graph`, c.kind === 'jump' ? 'The left piece approaches it but f(2) = 5.' : 'The curve approaches this point; f(2) is not this height.'] }))
    const valueLabel = kit.label('', { kind: 'note' })
    const holeLabel = kit.label('', { kind: 'label' })
    const targets = [c.Lm, c.Lp].filter((L, i, arr) => Number.isFinite(L) && arr.indexOf(L) === i)
    const targetRings = targets.map((L) => {
      const r = kit.mesh(new THREE.TorusGeometry(0.1, 0.022, 10, 36), kit.mat.glow(tone.exact, 0.95))
      r.position.set(X(0), Y(L), 0)
      r.name = 'limitTarget'
      return r
    })
    const targetLines = targets.map(() => kit.line(tone.exact, 1.6, { dashed: true, opacity: 0.9 }))
    const targetLabels = targets.map(() => kit.label('', { kind: 'note' }))
    const faTick = kit.sphere(0.07, kit.mat.plastic(tone.value, 0.2))
    if (c.fa !== null) faTick.position.set(X(0), Y(c.fa), 0)

    // Beads (left blue, right violet), their trails, guides and y-axis markers.
    type Side = { bead: THREE.Mesh; trail: ReturnType<typeof kit.line>; vGuide: ReturnType<typeof kit.line>; hGuide: ReturnType<typeof kit.line>; marker: THREE.Mesh; puck: THREE.Mesh; label: ReturnType<typeof kit.label>; escape: ReturnType<typeof kit.arrow>; escLabel: ReturnType<typeof kit.label> }
    const coneGeo = new THREE.ConeGeometry(0.07, 0.18, 20)
    const side = (color: string, s: -1 | 1, name: string): Side => {
      const mat = kit.mat.plastic(color, 0.18)
      const bead = kit.sphere(1, mat)
      bead.name = name
      const marker = kit.mesh(coneGeo, mat)
      marker.rotation.z = s < 0 ? -Math.PI / 2 : Math.PI / 2
      const puck = kit.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 20), mat)
      puck.rotation.x = Math.PI / 2
      return {
        bead,
        marker,
        puck,
        trail: kit.line(color, 3.2, { opacity: 0.95 }),
        vGuide: kit.line(color, 1.2, { dashed: true, opacity: 0.8 }),
        hGuide: kit.line(color, 1.2, { dashed: true, opacity: 0.8 }),
        label: kit.label('', { kind: 'value' }),
        escape: kit.arrow(mat, { radius: 0.03, head: 0.2 }),
        escLabel: kit.label('', { kind: 'value' }),
      }
    }
    const L = side(palette.blue, -1, 'beadLeft'),
      R = side(palette.violet, 1, 'beadRight')
    const gap = kit.rod(kit.mat.glow(palette.white, 0.7), 0.012)
    const gapLabel = kit.label('', { kind: 'value' })

    // ε band / M bars and the δ strip.
    const bandA = kit.box(1, 1, 1, glassMat(kit, tone.value, 0.18))
    const bandB = kit.box(1, 1, 1, glassMat(kit, tone.value, 0.18))
    const strip = kit.box(1, 1, 1, glassMat(kit, '#dfe8ff', 0.1))
    for (const b of [bandA, bandB, strip]) {
      b.castShadow = false
      b.renderOrder = 2
    }
    bandA.name = 'epsBand'
    strip.name = 'deltaStrip'
    const bandMatA = bandA.material as THREE.MeshPhysicalMaterial,
      bandMatB = bandB.material as THREE.MeshPhysicalMaterial,
      stripMat = strip.material as THREE.MeshPhysicalMaterial
    const bandLabel = kit.label('', { kind: 'value' })
    const W = X(xhi) - X(xlo)
    const trailPts = (s: -1 | 1, h0: number, h: number) => {
      const out: THREE.Vector3[] = []
      const fn = s < 0 ? c.left : c.right
      for (let i = 0; i <= 48; i++) {
        const d = geometric(h0, h, i / 48)
        const y = fn(a + s * d)
        if (inWin(y)) out.push(v3(X(a + s * d), Y(y), 0.06))
      }
      return out
    }

    return {
      update({ data: d }, _values, opts) {
        const g = d.g
        const h = d.h
        leftTube.reveal(d.draw)
        rightTube.reveal(d.draw)
        aLine.line.visible = d.target > 0 && (opts.helpers || c.kind === 'infinite')
        aLabel.show(d.target > 0.5)

        // Hole and value.
        hole.visible = hasHole && d.target > 0
        hole.scale.setScalar(Math.max(0.001, d.target))
        valueDot.visible = c.fa !== null && d.target > 0
        valueDot.scale.setScalar(0.115 * Math.max(0.001, d.target))
        valueLabel.show(d.target > 0.5 && (c.fa !== null || c.kind !== 'continuous'))
        if (c.fa !== null) valueLabel.set(`f(2) = ${fmt(c.fa, 3)}${d.verdict > 0.5 ? ' (value)' : ''}`).at(v3(X(a) + 0.95, Y(c.fa) + (c.kind === 'jump' ? 0.32 : -0.05), 0.1))
        // Undefined value: label the x = 2 guide just above the x-axis, away from the beads' labels.
        else valueLabel.set('f(2) undefined').at(v3(X(a) + 0.9, c.kind === 'infinite' ? yBot + 0.3 : y0 + 0.32, 0.1))
        holeLabel.show(hasHole && d.verdict > 0.5).set(c.kind === 'jump' ? 'open end: (2, 2) not on graph' : `limit ${fmt(g.L, 3)} (approached, not reached)`).at(v3(X(a) - 1.75, Y(holeY) + 0.45, 0.1))
        faTick.visible = c.fa !== null && d.sides > 0 && opts.helpers

        // Targets on the y-axis.
        targets.forEach((Lv, i) => {
          targetRings[i].visible = d.sides > 0
          targetRings[i].scale.setScalar(Math.max(0.001, d.sides))
          const show = d.sides > 0.3 && opts.helpers
          targetLines[i].set(show ? [v3(X(0), Y(Lv), 0.02), v3(X(a), Y(Lv), 0.02)] : [])
          const which = c.Lm === c.Lp ? 'limit' : Lv === c.Lm ? 'left limit' : 'right limit'
          targetLabels[i].show(d.sides > 0.5).set(`${which} ${fmt(Lv, 3)}`).at(v3(X(0) - 0.95, Y(Lv) + (targets.length > 1 && Lv === c.Lm ? -0.25 : 0.25), 0.05))
        })

        // Beads.
        for (const [S, s] of [
          [L, -1],
          [R, 1],
        ] as const) {
          const x = a + s * h
          const y = s < 0 ? c.left(x) : c.right(x)
          const visible = d.beads > 0
          const inside = inWin(y)
          const P = v3(X(x), Y(y), 0)
          S.bead.visible = visible && inside
          // Bead size shrinks with the remaining distance so it can never cover x = 2 itself.
          S.bead.scale.setScalar(Math.max(1e-4, Math.min(0.11, 0.42 * KX * h)) * d.beads)
          S.bead.position.copy(inside ? P : v3(X(x), Y(clamp(y, ylo, yhi)), 0))
          S.trail.set(visible ? trailPts(s, g.h0, h) : [])
          S.puck.visible = visible
          S.puck.position.set(X(x), y0, 0.05)
          const yc = clamp(y, ylo, yhi)
          S.vGuide.set(visible && opts.helpers ? [v3(X(x), y0, 0.04), v3(X(x), Y(yc), 0.04)] : [])
          S.hGuide.set(visible && opts.helpers && inside ? [v3(X(x), Y(y), 0.04), v3(X(0), Y(y), 0.04)] : [])
          S.marker.visible = visible && inside
          // Left marker sits left of the y-axis pointing right, the right marker mirrors it.
          S.marker.position.set(X(0) + s * 0.14, Y(yc), 0.05)
          S.label.show(visible && inside && d.band < 0.5 && d.verdict < 0.5).set(`f(${fmt(x, 4)}) = ${fmt(y, 4)}`).at(P.clone().add(v3(s * 1.05, s * -0.32 + 0.05, 0.1)))
          const escaping = visible && !inside && Number.isFinite(y)
          S.escape.group.visible = escaping
          S.escLabel.show(escaping)
          if (escaping) {
            const up = y > yhi
            const base = up ? yTop - 0.5 : yBot + 0.5
            S.escape.set(v3(X(x) + s * 0.12, base, 0.06), v3(X(x) + s * 0.12, base + (up ? 0.55 : -0.55), 0.06))
            S.escLabel.set(`f → ${up ? '+∞' : '−∞'} (${fmt(y, 3)})`).at(v3(X(x) + s * 1.15, base + (up ? 0.25 : -0.25), 0.1))
          }
        }
        gap.mesh.visible = d.beads > 0 && h > 0.02
        gap.set(v3(X(a - h), y0 - 0.16, 0.05), v3(X(a + h), y0 - 0.16, 0.05))
        gapLabel.show(d.beads > 0 && d.band < 0.5).set(`|x − 2| = ${fmt(h, 4)}`).at(v3(X(a), y0 - 0.66, 0.05))

        // ε band (or M bars) and δ strip.
        const showBand = d.band > 0
        bandA.visible = bandB.visible = strip.visible = false
        bandLabel.show(false)
        if (showBand) {
          const delta = c.delta(g.eps)
          const xl = a - h,
            xr = a + h
          const fl = c.left(xl),
            fr = c.right(xr)
          if (c.kind === 'infinite') {
            const M = c.M ?? 3
            const lit = h < (delta ?? 0)
            bandA.visible = true
            bandA.scale.set(W, yTop - Y(M), 0.5)
            bandA.position.set((X(xlo) + X(xhi)) / 2, (yTop + Y(M)) / 2, 0)
            bandMatA.opacity = (lit ? 0.3 : 0.14) * d.band
            if (c.Lm !== c.Lp) {
              bandB.visible = true
              bandB.scale.set(W, Y(-M) - yBot, 0.5)
              bandB.position.set((X(xlo) + X(xhi)) / 2, (Y(-M) + yBot) / 2, 0)
              bandMatB.opacity = (lit ? 0.3 : 0.14) * d.band
            }
            bandLabel.show(d.band > 0.5).set(c.Lm === c.Lp ? `f > M = ${M}` : `|f| > M = ${M}`).at(v3(X(xhi) - 0.8, Y(M) + 0.25, 0.3))
            if (delta !== null) {
              strip.visible = true
              strip.scale.set(2 * delta * KX, yTop - yBot, 0.46)
              strip.position.set(X(a), (yTop + yBot) / 2, 0)
              stripMat.opacity = 0.1 * d.band
            }
          } else {
            const Lc = c.kind === 'jump' ? c.Lm : g.L
            const inBand = Math.abs(fl - Lc) < g.eps && Math.abs(fr - Lc) < g.eps
            bandA.visible = true
            bandA.scale.set(W, 2 * g.eps * g.ky, 0.5)
            bandA.position.set((X(xlo) + X(xhi)) / 2, Y(Lc), 0)
            bandMatA.opacity = (inBand ? 0.32 : 0.14) * d.band
            bandLabel.show(d.band > 0.5).set(`${fmt(Lc, 2)} ± ε (ε = ${fmt(g.eps, 2)})`).at(v3(X(xhi) - 0.9, Y(Lc) + g.eps * g.ky + 0.2, 0.3))
            if (delta !== null) {
              strip.visible = true
              strip.scale.set(2 * Math.min(delta, 2.5) * KX, yTop - yBot, 0.46)
              strip.position.set(X(a), (yTop + yBot) / 2, 0)
              stripMat.opacity = 0.1 * d.band
            }
          }
        }
      },
    }
  },
}

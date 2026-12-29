import * as THREE from 'three'
import { ease, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { central } from './shared'

type R = (x: number) => number
export type Curve = {
  name: string
  plain: string
  tex: string
  d1Tex: string
  d2Tex: string
  d1Plain: string
  d2Plain: string
  f: R
  d1: R
  d2: R
  domain: [number, number]
  /** Exact zeros of f′ in the domain (sorted) and how they were solved. */
  crit: number[]
  critTex: string[]
  critSolve: string
  /** Exact zeros of f″ where f″ changes sign (inflection points). */
  infl: number[]
  inflTex: string[]
  inflSolve: string
}
const A = Math.acos(-0.3)
const TAU = 2 * Math.PI
export const curves: Curve[] = [
  {
    name: 'x³ − 3x',
    plain: 'x³ − 3x',
    tex: 'x^3-3x',
    d1Tex: '3x^2-3',
    d2Tex: '6x',
    d1Plain: '3x² − 3',
    d2Plain: '6x',
    f: (x) => x ** 3 - 3 * x,
    d1: (x) => 3 * x * x - 3,
    d2: (x) => 6 * x,
    domain: [-2.05, 2.05],
    crit: [-1, 1],
    critTex: ['-1', '1'],
    critSolve: '3x² − 3 = 0 ⇒ x = ±1',
    infl: [0],
    inflTex: ['0'],
    inflSolve: '6x = 0 ⇒ x = 0',
  },
  {
    name: 'x⁴ − 2x²',
    plain: 'x⁴ − 2x²',
    tex: 'x^4-2x^2',
    d1Tex: '4x^3-4x',
    d2Tex: '12x^2-4',
    d1Plain: '4x³ − 4x',
    d2Plain: '12x² − 4',
    f: (x) => x ** 4 - 2 * x * x,
    d1: (x) => 4 * x ** 3 - 4 * x,
    d2: (x) => 12 * x * x - 4,
    domain: [-1.55, 1.55],
    crit: [-1, 0, 1],
    critTex: ['-1', '0', '1'],
    critSolve: '4x(x² − 1) = 0 ⇒ x = 0, ±1',
    infl: [-1 / Math.sqrt(3), 1 / Math.sqrt(3)],
    inflTex: ['-1/\\sqrt3', '1/\\sqrt3'],
    inflSolve: '12x² − 4 = 0 ⇒ x = ±1/√3',
  },
  {
    name: 'sin x + 0.3x',
    plain: 'sin x + 0.3x',
    tex: '\\sin x + 0.3x',
    d1Tex: '\\cos x + 0.3',
    d2Tex: '-\\sin x',
    d1Plain: 'cos x + 0.3',
    d2Plain: '−sin x',
    f: (x) => Math.sin(x) + 0.3 * x,
    d1: (x) => Math.cos(x) + 0.3,
    d2: (x) => -Math.sin(x),
    domain: [-5, 5],
    crit: [-(TAU - A), -A, A, TAU - A],
    critTex: ['-(2\\pi-\\alpha)', '-\\alpha', '\\alpha', '2\\pi-\\alpha'],
    critSolve: 'cos x = −0.3 ⇒ x = ±α + 2πk with α = arccos(−0.3) ≈ 1.8755',
    infl: [-Math.PI, 0, Math.PI],
    inflTex: ['-\\pi', '0', '\\pi'],
    inflSolve: '−sin x = 0 ⇒ x = kπ',
  },
  {
    name: 'x³ (stationary inflection)',
    plain: 'x³',
    tex: 'x^3',
    d1Tex: '3x^2',
    d2Tex: '6x',
    d1Plain: '3x²',
    d2Plain: '6x',
    f: (x) => x ** 3,
    d1: (x) => 3 * x * x,
    d2: (x) => 6 * x,
    domain: [-1.45, 1.45],
    crit: [0],
    critTex: ['0'],
    critSolve: '3x² = 0 ⇒ x = 0 (a double root: f′ does not change sign)',
    infl: [0],
    inflTex: ['0'],
    inflSolve: '6x = 0 ⇒ x = 0',
  },
]
export const curveIndex = (v: number) => Math.max(0, Math.min(curves.length - 1, Math.round(v) || 0))

export type FirstTest = 'maximum' | 'minimum' | 'no extremum'
/** First-derivative test: sign of f′ just left and right of c. */
export function firstTest(c: Curve, x: number, h = 1e-4): FirstTest {
  const l = Math.sign(c.d1(x - h)),
    r = Math.sign(c.d1(x + h))
  return l > 0 && r < 0 ? 'maximum' : l < 0 && r > 0 ? 'minimum' : 'no extremum'
}
export function secondTest(c: Curve, x: number) {
  const s = c.d2(x)
  return Math.abs(s) < 1e-9 ? 'inconclusive' : s < 0 ? 'maximum' : 'minimum'
}

/** Panel layout: shared x scale, own vertical scale per panel (labelled with ticks). */
export function layout(c: Curve) {
  const [a, b] = c.domain
  const sx = 7 / (b - a)
  const fit = (g: R) => 2.2 / Math.max(...sample(g, a, b, 400).map((p) => Math.abs(p[1])))
  return { sx, mid: (a + b) / 2, s: [fit(c.f), fit(c.d1), fit(c.d2)] as const, z: [0, -1.9, -3.8] as const }
}

export type ExtremaData = {
  fn: number
  x: number
  draw: number
  panels: number
  /** Points passed so far light up (index = count lit). */
  litC: number
  litI: number
  P: number
  focus: { kind: 'crit' | 'infl'; i: number; test: 1 | 2 } | null
}

export function extremaModel(values: Values) {
  const fi = curveIndex(values.fn)
  const c = curves[fi]
  const [a, b] = c.domain
  const ea = a + 0.03,
    eb = b - 0.03
  const nC = c.crit.length,
    nI = c.infl.length
  const visit = 1.6
  const stages = sequence([
    {
      id: 'curve',
      label: 'A curve with hills and valleys',
      duration: 3.5,
      simple: 'The tube is the graph of f. Blue stretches bend upward like a cup, rose stretches bend downward like a cap.',
      math: `f(x) = ${c.plain}. Colour shows concavity: blue where f″(x) > 0, rose where f″(x) < 0.`,
      advanced: 'Concavity is the sign of f″: where f″ > 0 the graph lies above its tangent lines (convex), where f″ < 0 below them. Colour switches exactly at the analytic zeros of f″ with a sign change.',
      tex: `\\textcolor{${palette.blue}}{f'' > 0}\\quad \\textcolor{${palette.rose}}{f'' < 0}`,
    },
    {
      id: 'panels',
      label: "f′ and f″ behind glass",
      duration: 3.5,
      view: 'oblique',
      simple: 'Two glass panels stand behind the curve. The first shows its slope f′, the second shows how the slope changes, f″.',
      math: `f′(x) = ${c.d1Plain} (amber), f″(x) = ${c.d2Plain} (blue/rose by sign). All three share the same x positions.`,
      advanced: 'Each panel has its own vertical scale, chosen so the curve fits; the tick labels give the values. Zeros and signs, which are what matter for extrema and concavity, are unaffected by the scale.',
      tex: `f'(x) = ${c.d1Tex},\\qquad f''(x) = ${c.d2Tex}`,
    },
    {
      id: 'sweep',
      label: 'Sweep a point along the curve',
      duration: 9,
      view: 'oblique',
      simple: 'A point slides along the curve carrying its tangent line. Each time the slope reaches zero a gold marker lights up; each time the bending flips a violet marker lights up.',
      math: `Gold: f′(x) = 0, solved exactly: ${c.critSolve}. Violet: f″ changes sign: ${c.inflSolve}.`,
      advanced: 'Markers sit at the exact analytic roots, not at values found by scanning frames. A marker lights once the moving point has passed it, so scrubbing backwards turns it off again.',
      tex: `\\textcolor{${palette.amber}}{f'(x) = 0}\\qquad \\textcolor{${palette.violet}}{f''(x)\\ \\text{changes sign}}`,
    },
    {
      id: 'first',
      label: 'First-derivative test',
      duration: 1.2 + nC * visit,
      view: 'oblique',
      simple: 'Visit each flat spot. If the curve rises then falls (f′ goes from + to −) it is a peak; if it falls then rises it is a valley; if the sign does not change it is neither.',
      math: 'f′ changes + → −: local maximum. − → +: local minimum. No sign change: not an extremum.',
      advanced: 'This test needs only continuity of f and the sign of f′ on each side; it works even where f″(c) = 0. Here the signs are evaluated exactly at c ± 10⁻⁴.',
      tex: `f'(c) = 0:\\quad \\textcolor{${palette.lime}}{+}\\to\\textcolor{${palette.rose}}{-}\\ \\text{max},\\quad \\textcolor{${palette.rose}}{-}\\to\\textcolor{${palette.lime}}{+}\\ \\text{min}`,
    },
    {
      id: 'second',
      label: 'Second-derivative test',
      duration: 1.2 + nC * visit,
      view: 'oblique',
      simple: 'Now ask how the curve bends at each flat spot: bending down means a peak, bending up a valley. If f″ is exactly zero, this test cannot decide.',
      math: 'f′(c) = 0 and f″(c) < 0: local maximum. f″(c) > 0: local minimum. f″(c) = 0: inconclusive.',
      advanced: "Taylor: f(c + h) = f(c) + ½f″(c)h² + o(h²) when f′(c) = 0, so the sign of f″(c) decides if it is non-zero. For x³ at 0 both f′ and f″ vanish; the first-derivative test (no sign change) shows it is not an extremum.",
      tex: `f'(c)=0,\\ \\textcolor{${palette.rose}}{f''(c)<0}\\Rightarrow\\max,\\quad \\textcolor{${palette.blue}}{f''(c)>0}\\Rightarrow\\min`,
    },
    {
      id: 'inflection',
      label: 'Inflection points',
      duration: 1.2 + nI * visit,
      view: 'oblique',
      simple: 'At an inflection point the bending switches from cup to cap or back. The tangent line there cuts through the curve instead of staying on one side.',
      math: `f″ changes sign at ${c.infl.map((x) => fmt(x, 4)).join(', ')} (${c.inflSolve}); there the colour switches and f′ has a local extremum.`,
      advanced: 'f″(x) = 0 alone is not enough (x⁴ has f″(0) = 0 but no inflection); a sign change of f″ is required. Inflection points are the extrema of f′, which the amber panel shows directly.',
      tex: `\\textcolor{${palette.violet}}{f''(x) = ${c.d2Tex} = 0}\\ \\text{with a sign change}`,
    },
    {
      id: 'summary',
      label: 'Summary',
      duration: 3,
      view: 'default',
      simple: 'Peaks and valleys come from zeros of f′, bending flips come from sign changes of f″.',
      math: `${c.plain}: ${c.crit.map((x) => `x = ${fmt(x, 4)} ${firstTest(c, x)}`).join('; ')}; inflection at ${c.infl.map((x) => fmt(x, 4)).join(', ')}.`,
      advanced: 'These are local statements on the drawn interval. Global extrema on a closed interval must also be compared with the endpoint values.',
      tex: `f'(x) = ${c.d1Tex},\\quad f''(x) = ${c.d2Tex}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const tour = (start: number, from: number, pts: number[]) => {
    const keys: [number, number][] = [[start, from]]
    let t = start + 0.2
    pts.forEach((p) => {
      keys.push([t + 0.8, p], [t + visit, p])
      t += visit
    })
    return keys
  }
  const firstKeys = tour(S.first.start, eb, c.crit)
  const secondKeys = tour(S.second.start, c.crit[nC - 1], c.crit)
  const inflKeys = tour(S.inflection.start, c.crit[nC - 1], c.infl)
  const focusAt = (t: number, s: { start: number }, n: number) => Math.max(0, Math.min(n - 1, Math.floor((t - s.start - 0.2) / visit)))
  const xAt = (t: number) => {
    if (t < S.sweep.start) return ea + (eb - ea) * 0.18
    if (t < S.first.start) return keyframes([[S.sweep.start, ea + (eb - ea) * 0.18], [S.sweep.start + 0.8, ea], [S.sweep.end - 0.2, eb]], t)
    if (t < S.second.start) return keyframes(firstKeys, t)
    if (t < S.inflection.start) return keyframes(secondKeys, t)
    if (t < S.summary.start) return keyframes(inflKeys, t)
    return keyframes([[S.summary.start, c.infl[nI - 1]], [S.summary.start + 1.5, ea + (eb - ea) * 0.18]], t)
  }
  return {
    duration: S.summary.end,
    stages,
    charts: [
      {
        title: 'f, f′ and f″',
        xLabel: 'x',
        x: xAt,
        series: [
          { label: 'f', color: palette.teal, points: sample(c.f, a, b, 160) },
          { label: "f′", color: palette.amber, points: sample(c.d1, a, b, 160) },
          { label: "f″", color: palette.violet, points: sample(c.d2, a, b, 160) },
        ],
      },
    ],
    at(t: number) {
      const x = xAt(t)
      const y = c.f(x),
        d1 = c.d1(x),
        d2 = c.d2(x)
      const sweeping = t >= S.sweep.start && t < S.first.start
      const litC = t < S.sweep.start ? 0 : sweeping ? c.crit.filter((p) => p <= x + 1e-12).length : nC
      const litI = t < S.sweep.start ? 0 : sweeping ? c.infl.filter((p) => p <= x + 1e-12).length : nI
      let focus: ExtremaData['focus'] = null
      if (t >= S.first.start && t < S.second.start) focus = { kind: 'crit', i: focusAt(t, S.first, nC), test: 1 }
      else if (t >= S.second.start && t < S.inflection.start) focus = { kind: 'crit', i: focusAt(t, S.second, nC), test: 2 }
      else if (t >= S.inflection.start && t < S.summary.start) focus = { kind: 'infl', i: focusAt(t, S.inflection, nI), test: 1 }
      const at = focus && Math.abs(x - (focus.kind === 'crit' ? c.crit : c.infl)[focus.i]) < 1e-9
      const values: Readout[] = [
        { label: 'x', value: x, kind: 'model', digits: 4 },
        { label: 'f(x)', value: y, kind: 'exact', digits: 4 },
        { label: "f′(x)", value: d1, kind: 'exact', digits: 4, emphasis: !!at && focus?.kind === 'crit' },
        { label: "f′(x), central difference h = 10⁻⁴", value: central(c.f, x, 1e-4), kind: 'numerical', digits: 6 },
        { label: "f″(x)", value: d2, kind: 'exact', digits: 4, emphasis: !!at && (focus?.kind === 'infl' || focus?.test === 2) },
        { label: 'Concavity', value: Math.abs(d2) < 1e-9 ? 'f″ = 0' : d2 > 0 ? 'up (f″ > 0)' : 'down (f″ < 0)', kind: 'exact' },
      ]
      if (t >= S.sweep.start) values.push({ label: 'Critical points lit', value: `${litC} of ${nC}`, kind: 'exact' }, { label: 'Inflection points lit', value: `${litI} of ${nI}`, kind: 'exact' })
      let tex = `f(x) = ${c.tex}`
      let note = 'Blue bends up (cup), rose bends down (cap).'
      if (t >= S.panels.start && t < S.sweep.start) {
        tex = `f'(x) = ${c.d1Tex},\\quad f''(x) = ${c.d2Tex}`
        note = 'Amber panel: slope f′. Back panel: f″, coloured by its sign like the concavity of f.'
      } else if (sweeping) {
        tex = `f'(${tn(x, 2)}) = ${tn(d1, 3)},\\quad f''(${tn(x, 2)}) = ${tn(d2, 3)}`
        note = `x = ${fmt(x, 2)}: ${d1 > 0 ? 'rising' : d1 < 0 ? 'falling' : 'flat'}, ${d2 > 0 ? 'concave up' : d2 < 0 ? 'concave down' : 'f″ = 0'}. ${litC} critical and ${litI} inflection point${litI === 1 ? '' : 's'} passed.`
      } else if (focus) {
        const p = (focus.kind === 'crit' ? c.crit : c.infl)[focus.i]
        const ptex = (focus.kind === 'crit' ? c.critTex : c.inflTex)[focus.i]
        if (focus.kind === 'crit' && focus.test === 1) {
          const l = c.d1(p - 1e-4),
            r = c.d1(p + 1e-4)
          const res = firstTest(c, p)
          values.push({ label: 'Critical point c', value: p, kind: 'exact', digits: 6 }, { label: 'Sign of f′ left → right', value: `${l > 0 ? '+' : '−'} → ${r > 0 ? '+' : '−'}`, kind: 'exact' }, { label: 'First-derivative test', value: res, kind: 'exact', emphasis: true })
          tex = `f'(${ptex}) = 0,\\quad f'(c^-) ${l > 0 ? '> 0' : '< 0'},\\ f'(c^+) ${r > 0 ? '> 0' : '< 0'}\\ \\Rightarrow\\ \\text{${res}}`
          note = `x = ${fmt(p, 4)}: f′ goes ${l > 0 ? '+' : '−'} → ${r > 0 ? '+' : '−'}, so this is ${res === 'no extremum' ? 'not an extremum (the curve keeps rising through a flat spot)' : `a local ${res}`}.`
        } else if (focus.kind === 'crit') {
          const s2 = c.d2(p)
          const res = secondTest(c, p)
          values.push({ label: 'Critical point c', value: p, kind: 'exact', digits: 6 }, { label: "f″(c)", value: s2, kind: 'exact', digits: 5, emphasis: true }, { label: 'Second-derivative test', value: res, kind: 'exact', emphasis: true })
          tex = `f''(${ptex}) = ${tn(s2, 4)}\\ \\Rightarrow\\ \\text{${res}}`
          note = res === 'inconclusive' ? `f″(${fmt(p, 3)}) = 0: the second-derivative test is silent; the first-derivative test said: ${firstTest(c, p)}.` : `f″(${fmt(p, 3)}) = ${fmt(s2, 4)} ${s2 < 0 ? '< 0: bending down, a local maximum' : '> 0: bending up, a local minimum'}.`
        } else {
          const l = c.d2(p - 1e-4),
            r = c.d2(p + 1e-4)
          values.push({ label: 'Inflection point', value: p, kind: 'exact', digits: 6 }, { label: 'Sign of f″ left → right', value: `${l > 0 ? '+' : '−'} → ${r > 0 ? '+' : '−'}`, kind: 'exact', emphasis: true })
          tex = `f''(${ptex}) = 0,\\quad f''\\ ${l > 0 ? '+' : '-'}\\to${r > 0 ? '+' : '-'}`
          note = `At x = ${fmt(p, 4)} the bending flips from ${l > 0 ? 'cup to cap' : 'cap to cup'}; the tangent line crosses the curve. f′ = ${fmt(c.d1(p), 4)} is ${l > 0 ? 'a local maximum' : 'a local minimum'} of the slope.`
        }
      } else if (t >= S.summary.start) {
        tex = c.crit.map((p, i) => `${c.critTex[i]}:\\ \\text{${firstTest(c, p)}}`).join(',\\ ')
        note = `Zeros of f′: ${c.crit.map((p) => `${fmt(p, 3)} (${firstTest(c, p)})`).join(', ')}. Inflection: ${c.infl.map((p) => fmt(p, 3)).join(', ')}.`
      }
      const data: ExtremaData = {
        fn: fi,
        x,
        draw: ease.out(phase(t, 0, 2.6)),
        panels: ease.out(phase(t, S.panels.start, S.panels.start + 1.6)),
        litC,
        litI,
        P: ease.out(phase(t, S.sweep.start - 0.6, S.sweep.start)),
        focus,
      }
      return { values, tex, note, data }
    },
  }
}

export const extrema: Concept<ExtremaData> = {
  id: 'extrema',
  title: 'Extrema, concavity and inflection points',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Construction',
  objective: 'Locate local maxima, minima and inflection points from the exact zeros and sign changes of f′ and f″, and see concavity on the curve itself.',
  summary: 'A point slides along a concavity-coloured tube with its tangent line; f′ and f″ glow on glass panels behind. Exact critical and inflection points light up as they are passed, then both derivative tests are applied.',
  formula: "f'(c) = 0,\\quad f''(c) \\lessgtr 0",
  expected: [
    'Gold markers sit at the exact zeros of f′; violet markers at sign changes of f″.',
    'The tangent line is horizontal exactly at the gold markers.',
    'Curve colour switches exactly at inflection points.',
    'x³ has f′(0) = f″(0) = 0 but no extremum.',
  ],
  related: ['derivative', 'critical-points', 'product-rule'],
  keywords: [
    'extrema',
    'local maximum',
    'local minimum',
    'maximum',
    'minimum',
    'critical point',
    'stationary point',
    'inflection point',
    'inflection',
    'concavity',
    'concave up',
    'concave down',
    'first derivative test',
    'second derivative test',
    'turning point',
    'peak',
    'valley',
    'optimization',
    'curve sketching',
  ],
  params: [{ key: 'fn', label: 'Function', min: 0, max: curves.length - 1, step: 1, value: 0, options: curves.map((c) => c.name), group: 'Function' }],
  views: {
    default: { position: [0.6, 1.4, 10.8], target: [0, 0, -1.2] },
    oblique: { position: [6.8, 4.2, 7.6], target: [0, 0, -1.9] },
    side: { position: [-7.4, 3.2, 6.4], target: [0, 0, -1.9] },
  },
  environment: { ground: -2.7, radius: 6.5 },
  rebuild: ['fn'],
  model: extremaModel,
  scene(kit, values) {
    const c = curves[curveIndex(values.fn)]
    const [a, b] = c.domain
    const L = layout(c)
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
    const X = (x: number) => (x - L.mid) * L.sx
    const P3 = (panel: 0 | 1 | 2, x: number, y: number) => V(X(x), L.s[panel] * y, L.z[panel])
    const fns = [c.f, c.d1, c.d2]

    // Axes and glass panels.
    const axisMat = kit.mat.matte('#6d7788', 0.6)
    const panelMats = [kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.07, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }), kit.mat.fresh(palette.violet, { transparent: true, opacity: 0.07, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide })]
    const panels = [1, 2].map((p, i) => {
      const m = kit.mesh(new THREE.PlaneGeometry(8.2, 5.2), panelMats[i])
      m.position.set(0, 0, L.z[p as 1 | 2] - 0.03)
      m.castShadow = false
      m.renderOrder = 1
      return m
    })
    const xAxes = [0, 1, 2].map((p) => {
      const r = kit.rod(axisMat, 0.012)
      r.set(V(X(a) - 0.3, 0, L.z[p as 0 | 1 | 2]), V(X(b) + 0.3, 0, L.z[p as 0 | 1 | 2]))
      return r
    })
    kit.arrow(kit.mat.matte('#8c96a8', 0.6), { radius: 0.014, head: 0.16 }).set(V(X(a) - 0.3, 0, 0), V(X(b) + 0.55, 0, 0))
    kit.label('x', { kind: 'axis' }).at(V(X(b) + 0.8, 0, 0))
    // Vertical tick scales at the left edge of each panel.
    const tickLabels: { label: ReturnType<typeof kit.label>; panel: number }[] = []
    const tickRods: { rod: THREE.Mesh; panel: number }[] = []
    ;[0, 1, 2].forEach((p) => {
      const s = L.s[p as 0 | 1 | 2]
      const max = 2.4 / s
      const raw = max / 2
      const pw = 10 ** Math.floor(Math.log10(raw))
      const step = [1, 2, 5, 10].find((k) => k * pw >= raw)! * pw
      const x0 = X(a) - 0.3
      const z = L.z[p as 0 | 1 | 2]
      const rod = kit.rod(axisMat, 0.01)
      rod.set(V(x0, -2.45, z), V(x0, 2.45, z))
      tickRods.push({ rod: rod.mesh, panel: p })
      for (let v = -Math.floor(max / step) * step; v <= max + 1e-9; v += step) {
        if (Math.abs(s * v) > 2.45) continue
        const tick = kit.box(0.12, 0.012, 0.012, axisMat)
        tick.position.set(x0, s * v, z)
        tickRods.push({ rod: tick, panel: p })
        tickLabels.push({ label: kit.label(fmt(v, 2), { kind: 'axis' }).at(V(x0 - 0.32, s * v, z)), panel: p })
      }
    })
    const names = [kit.label(`f(x) = ${c.plain}`, { kind: 'note' }), kit.label(`f′(x) = ${c.d1Plain}`, { kind: 'note' }), kit.label(`f″(x) = ${c.d2Plain}`, { kind: 'note' })]
    // Panel titles above the top-left corner of each panel, clear of the curves and the moving labels.
    names.forEach((n, p) => n.at(V(X(a) + 0.9, 2.95, L.z[p as 0 | 1 | 2])))

    // Main curve split at inflection points, coloured by concavity; f″ split at its sign changes.
    const cuts = [a, ...c.infl.filter((p) => p > a && p < b), b]
    const pieces = (panel: 0 | 2) =>
      cuts.slice(0, -1).map((x0, i) => {
        const x1 = cuts[i + 1]
        const n = Math.max(12, Math.round((140 * (x1 - x0)) / (b - a)))
        const pts = sample(fns[panel], x0, x1, n).map(([x, y]) => P3(panel, x, y))
        const up = c.d2((x0 + x1) / 2) > 0
        const tube = kit.tube(pts, panel === 0 ? 0.055 : 0.042, kit.mat.plastic(up ? palette.blue : palette.rose, 0.25))
        tube.mesh.name = panel === 0 ? `curve${i}` : `d2curve${i}`
        return { tube, x0, x1 }
      })
    const main = pieces(0)
    const d2 = pieces(2)
    const d1 = kit.tube(
      sample(c.d1, a, b, 160).map(([x, y]) => P3(1, x, y)),
      0.045,
      kit.mat.plastic(palette.amber, 0.3),
    )
    d1.mesh.name = 'd1curve'
    kit.inspect(main[0].tube.mesh, () => ({ name: `f(x) = ${c.plain}`, lines: ['Blue: concave up (f″ > 0)', 'Rose: concave down (f″ < 0)'] }))

    // Exact critical and inflection markers on the curve and on the derivative panels.
    const gold = '#ffd166'
    const mk = (color: string) => kit.mat.fresh(color, { emissive: new THREE.Color(color), emissiveIntensity: 0, roughness: 0.25 })
    const critM = c.crit.map((p, i) => {
      const mat = mk(gold)
      const s = kit.sphere(0.12, mat)
      s.position.copy(P3(0, p, c.f(p)))
      s.name = `crit${i}`
      const ring = kit.mesh(new THREE.TorusGeometry(0.15, 0.025, 10, 40), mat)
      ring.position.copy(P3(1, p, 0))
      ring.castShadow = false
      const label = kit.label(firstTest(c, p) === 'no extremum' ? 'f′ = 0, no extremum' : `local ${firstTest(c, p) === 'maximum' ? 'max' : 'min'}`, { kind: 'value' })
      label.at(P3(0, p, c.f(p)).add(V(0, firstTest(c, p) === 'minimum' ? -0.45 : 0.45, 0)))
      kit.inspect(s, () => ({ name: `Critical point x = ${fmt(p, 5)}`, lines: [`f′(x) = 0 exactly (${c.critSolve})`, `f(x) = ${fmt(c.f(p), 5)}`, `f″(x) = ${fmt(c.d2(p), 5)}`, `First-derivative test: ${firstTest(c, p)}`] }))
      return { s, ring, mat, label }
    })
    const inflM = c.infl.map((p, i) => {
      const mat = mk(palette.violet)
      const s = kit.sphere(0.1, mat)
      s.position.copy(P3(0, p, c.f(p)))
      s.name = `infl${i}`
      const ring = kit.mesh(new THREE.TorusGeometry(0.14, 0.024, 10, 40), mat)
      ring.position.copy(P3(2, p, 0))
      ring.castShadow = false
      kit.inspect(s, () => ({ name: `Inflection point x = ${fmt(p, 5)}`, lines: [`f″(x) = 0 with a sign change (${c.inflSolve})`, `slope there f′ = ${fmt(c.d1(p), 5)}`] }))
      return { s, ring, mat }
    })

    // Moving point, tangent line, panel markers and depth link.
    const P = kit.sphere(0.13, kit.mat.plastic(palette.white, 0.18))
    P.name = 'P'
    const tangentMat = kit.mat.fresh(gold, { emissive: new THREE.Color(gold), emissiveIntensity: 0.3 })
    const tangent = kit.rod(tangentMat, 0.026)
    tangent.mesh.name = 'tangent'
    const m1 = kit.sphere(0.085, kit.mat.plastic(palette.amber, 0.2))
    m1.name = 'd1Marker'
    const upMat = kit.mat.plastic(palette.blue, 0.2),
      downMat = kit.mat.plastic(palette.rose, 0.2),
      zeroMat = kit.mat.plastic(palette.white, 0.2)
    const m2 = kit.sphere(0.085, zeroMat)
    m2.name = 'd2Marker'
    const bar1 = kit.rod(kit.mat.glow(palette.amber, 0.7), 0.016),
      bar2 = kit.rod(kit.mat.glow(palette.violet, 0.7), 0.016)
    const link = kit.line(palette.steel, 1.4, { dashed: true, opacity: 0.7 })
    const pLabel = kit.label('', { kind: 'value' })
    const signL = kit.label('', { kind: 'value' }),
      signR = kit.label('', { kind: 'value' })
    const focusRing = kit.mesh(new THREE.TorusGeometry(0.24, 0.02, 8, 48), kit.mat.glow(palette.white, 0.9))
    focusRing.castShadow = false

    return {
      update({ data: d }, _v, o) {
        const { x } = d
        const y = c.f(x),
          s1 = c.d1(x),
          s2 = c.d2(x)
        // Progressive drawing of the main curve (pieces in x order).
        const xd = a + (b - a) * d.draw
        main.forEach(({ tube, x0, x1 }) => tube.reveal((xd - x0) / (x1 - x0)))
        const pv = d.panels
        panels.forEach((p) => (p.visible = pv > 0))
        panelMats.forEach((m) => (m.opacity = 0.07 * pv))
        xAxes.forEach((r, i) => (r.mesh.visible = i === 0 || pv > 0))
        const xp = a + (b - a) * pv
        d2.forEach(({ tube, x0, x1 }) => tube.reveal((xp - x0) / (x1 - x0)))
        d1.reveal(pv)
        tickRods.forEach(({ rod, panel }) => (rod.visible = o.helpers && (panel === 0 || pv > 0.5)))
        tickLabels.forEach(({ label, panel }) => label.show(panel === 0 || pv > 0.5))
        names[0].show(d.draw > 0.95)
        names[1].show(pv > 0.95)
        names[2].show(pv > 0.95)

        // Markers: shown once the sweep reaches them (or always after), lit when passed.
        critM.forEach((m, i) => {
          const on = i < d.litC
          m.s.visible = m.ring.visible = on
          m.mat.emissiveIntensity = on ? 0.6 : 0
          const focused = d.focus?.kind === 'crit' && d.focus.i === i
          m.s.scale.setScalar(0.12 * (focused ? 1.3 : 1))
          m.label.show(on)
        })
        inflM.forEach((m, i) => {
          const on = i < d.litI
          m.s.visible = m.ring.visible = on
          m.mat.emissiveIntensity = on ? 0.6 : 0
          m.s.scale.setScalar(0.1 * (d.focus?.kind === 'infl' && d.focus.i === i ? 1.3 : 1))
        })

        const showP = d.P > 0
        const pp = P3(0, x, y)
        P.visible = tangent.mesh.visible = showP
        P.scale.setScalar(0.13 * Math.max(0.001, d.P))
        P.position.copy(pp)
        const dir = V(L.sx, L.s[0] * s1, 0).normalize()
        tangent.set(pp.clone().addScaledVector(dir, -1.4 * d.P), pp.clone().addScaledVector(dir, 1.4 * d.P))
        pLabel.show(showP).set(`slope ${fmt(s1, 3)}`).at(pp.clone().addScaledVector(dir, 1.6).add(V(0, 0.25, 0)))
        const onPanels = showP && pv > 0.5
        const q1 = P3(1, x, s1),
          q2 = P3(2, x, s2)
        m1.visible = m2.visible = bar1.mesh.visible = bar2.mesh.visible = onPanels
        m1.position.copy(q1)
        m2.position.copy(q2)
        m2.material = Math.abs(s2) < 1e-9 ? zeroMat : s2 > 0 ? upMat : downMat
        bar1.set(P3(1, x, 0), q1)
        bar2.set(P3(2, x, 0), q2)
        link.set(onPanels && o.helpers ? [pp, q1, q2] : [])
        // Sign labels for the first-derivative test.
        const f1 = d.focus && d.focus.kind === 'crit' && d.focus.test === 1
        signL.show(!!f1)
        signR.show(!!f1)
        focusRing.visible = !!d.focus
        if (d.focus) {
          const p = (d.focus.kind === 'crit' ? c.crit : c.infl)[d.focus.i]
          focusRing.position.copy(d.focus.kind === 'crit' ? (d.focus.test === 1 ? P3(1, p, 0) : P3(2, p, c.d2(p))) : P3(2, p, 0))
          if (f1) {
            const l = c.d1(p - 1e-4),
              r = c.d1(p + 1e-4)
            signL.set(`f′ ${l > 0 ? '> 0' : '< 0'}`).at(P3(1, p - 0.16 * (b - a), 0).add(V(0, l > 0 ? 0.4 : -0.4, 0)))
            signR.set(`f′ ${r > 0 ? '> 0' : '< 0'}`).at(P3(1, p + 0.16 * (b - a), 0).add(V(0, r > 0 ? 0.4 : -0.4, 0)))
          }
        }
      },
    }
  },
}

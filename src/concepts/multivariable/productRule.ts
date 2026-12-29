import * as THREE from 'three'
import { ease, geometric, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { plate } from './shared'

type R = (x: number) => number
export type ProductPair = {
  name: string
  uPlain: string
  vPlain: string
  uTex: string
  vTex: string
  duPlain: string
  dvPlain: string
  u: R
  du: R
  v: R
  dv: R
  x: [number, number]
}
export const productPairs: ProductPair[] = [
  { name: 'u = x², v = x + 1', uPlain: 'x²', vPlain: 'x + 1', uTex: 'x^2', vTex: 'x+1', duPlain: '2x', dvPlain: '1', u: (x) => x * x, du: (x) => 2 * x, v: (x) => x + 1, dv: () => 1, x: [0.4, 2] },
  {
    name: 'u = e^(0.6x), v = 1 + 0.3x',
    uPlain: 'e^(0.6x)',
    vPlain: '1 + 0.3x',
    uTex: 'e^{0.6x}',
    vTex: '1+0.3x',
    duPlain: '0.6e^(0.6x)',
    dvPlain: '0.3',
    u: (x) => Math.exp(0.6 * x),
    du: (x) => 0.6 * Math.exp(0.6 * x),
    v: (x) => 1 + 0.3 * x,
    dv: () => 0.3,
    x: [0, 2],
  },
  { name: 'u = 1 + x, v = 2 + sin x', uPlain: '1 + x', vPlain: '2 + sin x', uTex: '1+x', vTex: '2+\\sin x', duPlain: '1', dvPlain: 'cos x', u: (x) => 1 + x, du: () => 1, v: (x) => 2 + Math.sin(x), dv: Math.cos, x: [0, 1.5] },
]
export const productIndex = (v: number) => Math.max(0, Math.min(productPairs.length - 1, Math.round(v) || 0))
export const H_MIN = 0.002

/**
 * Sides of the rectangle in each mode. Product: sides (a, b) = (u, v), area u·v.
 * Quotient: sides (a, b) = (v, q) with q = u/v, so the area is u.
 */
export function sides(P: ProductPair, quotient: boolean, x: number) {
  const u = P.u(x),
    v = P.v(x)
  return quotient ? { a: v, b: u / v, u, v } : { a: u, b: v, u, v }
}

/** Exact decomposition of the change in area between x and x + h (h > 0). */
export function decompose(P: ProductPair, quotient: boolean, x: number, h: number) {
  const s0 = sides(P, quotient, x),
    s1 = sides(P, quotient, x + h)
  const da = s1.a - s0.a,
    db = s1.b - s0.b
  const stripA = s0.b * da,
    stripB = s0.a * db,
    corner = da * db
  const dA = s1.a * s1.b - s0.a * s0.b
  return { ...s0, da, db, stripA, stripB, corner, dA, residual: dA - (stripA + stripB + corner) }
}

export type ProductData = {
  pair: number
  quotient: boolean
  x: number
  /** Step from the base rectangle (always > 0) or null; base is at xb = min(x, x + Δx). */
  h: number | null
  xb: number
  build: number
  pieces: [number, number, number]
  explode: number
  bars: number
  scale: number
}

export function productModel(values: Values) {
  const pi = productIndex(values.pair)
  const P = productPairs[pi]
  const quotient = values.mode === 1
  const [xa, xz] = P.x
  const x0 = Math.min(xz - 0.02, Math.max(xa + 0.1, values.x0))
  const dx0 = values.dx0
  const side = x0 + dx0 <= xz ? 1 : -1
  const end = sides(P, quotient, xz)
  const scale = 4.2 / Math.max(end.a, end.b)
  const U = quotient ? 'v' : 'u',
    Vn = quotient ? 'q' : 'v'
  const texts = quotient
    ? {
        area: [
          'A rectangle whose area is u',
          'Let q = u/v. A rectangle with sides v and q has area v·q = u. If we know how u and v change, the rectangle tells us how q must change.',
          `u(x) = ${P.uPlain}, v(x) = ${P.vPlain}, q = u/v. Width v along the front, depth q along the side, area u.`,
          'We need v ≠ 0 (true here). Then q is differentiable wherever u and v are, so we may speak of q′.',
        ],
        grow: [
          'Area u, width v',
          'As x increases the area u grows and the width v grows; the depth q has to adjust so that v·q stays equal to u.',
          'The slab always satisfies v(x)·q(x) = u(x): its top face has exactly area u.',
          'For these functions q also increases, so every piece below is added area; if q decreased the rose strip would be removed instead.',
        ],
        split: [
          'Change in area: three pieces',
          'Step x by Δx. The extra area Δu splits into an amber strip from the wider side, a rose strip from the deeper side (the unknown) and a violet corner.',
          'Δu = (v + Δv)(q + Δq) − vq = q·Δv + v·Δq + Δv·Δq.',
          'This expansion is exact for every Δx. Only the rose strip contains the unknown change Δq.',
        ],
        identity: [
          'Solve for the unknown strip',
          'Everything except the rose strip is known, so the rose strip is what is left over: v·Δq = Δu − q·Δv − Δv·Δq.',
          'Δq = (Δu − q·Δv − Δv·Δq)/v, an exact identity for finite steps.',
          'The residual readout is floating-point rounding (about 10⁻¹⁶), not an approximation.',
        ],
        limit: [
          'Let Δx → 0',
          'Shrink the step and divide every piece by Δx. The corner disappears; the strips settle down to q·v′ and v·q′.',
          'Δu/Δx = q·Δv/Δx + v·Δq/Δx + Δv·(Δq/Δx) → u′ = q·v′ + v·q′.',
          'The corner is second order: ΔvΔq ≈ v′q′Δx², so divided by Δx it still tends to 0. Continuity of v (from differentiability) gives Δv → 0.',
        ],
        rule: [
          'The quotient rule',
          'Solve the limit for q′: subtract q·v′ and divide by v.',
          'q′ = (u′ − q·v′)/v = (u′v − u·v′)/v².',
          'Valid where v ≠ 0. The same rectangle with the roles swapped is the product rule; choose the Product option to see it.',
        ],
      }
    : {
        area: [
          'Area as a product',
          'A rectangle with sides u and v has area A = u·v. Here both sides depend on x, so the area does too.',
          `u(x) = ${P.uPlain} along the front, v(x) = ${P.vPlain} along the side; A(x) = u(x)·v(x).`,
          "The slab has constant thickness, so its volume is proportional to its area; each piece is measured by its top face. Both rulers use the same scale, so the slab is a true picture of u·v.",
        ],
        grow: [
          'Both sides grow',
          'As x increases both sides lengthen, so the area grows in two directions at once.',
          'A(x) = u(x)·v(x) increases because u′ > 0 and v′ > 0 on this interval.',
          'If one side shrank (negative derivative) the corresponding strip would be removed instead; the identity below is unchanged.',
        ],
        split: [
          'Change in area: three pieces',
          'Step x forward by Δx. The new rectangle is the old one plus an amber strip on the right, a rose strip at the back and a small violet corner.',
          'ΔA = (u + Δu)(v + Δv) − uv = v·Δu + u·Δv + Δu·Δv.',
          'This expansion is exact for any Δx — no approximation has been made yet.',
        ],
        identity: [
          'Checking the identity',
          'Put the three pieces back together: they fill the change in area exactly.',
          'ΔA = v·Δu + u·Δv + Δu·Δv, with live values in the equation panel.',
          'The residual readout shows floating-point rounding (about 10⁻¹⁶), not an approximation error.',
        ],
        limit: [
          'Let Δx → 0',
          'Shrink the step and divide each piece by Δx. The two strips settle on steady values; the corner, small in both directions, fades away.',
          'ΔA/Δx = v·(Δu/Δx) + u·(Δv/Δx) + Δu·(Δv/Δx). As Δx → 0: Δu/Δx → u′, Δv/Δx → v′, and Δu → 0, so the last term vanishes.',
          'The corner is second order: ΔuΔv ≈ u′v′Δx², so ΔuΔv/Δx ≈ u′v′Δx → 0. Differentiability of u implies continuity, which is what makes Δu → 0.',
        ],
        rule: [
          'The product rule',
          "The area's rate of change is: (rate of u) times v plus u times (rate of v).",
          `(uv)′ = u′v + uv′. Here u′ = ${P.duPlain} and v′ = ${P.dvPlain}, so (uv)′ = (${P.duPlain})(${P.vPlain}) + (${P.uPlain})(${P.dvPlain}).`,
          'The same rectangle gives the quotient rule: choose the Quotient option to see sides v and q = u/v with area u.',
        ],
      }
  const tx = (k: keyof typeof texts) => ({ id: k, label: texts[k][0], simple: texts[k][1], math: texts[k][2], advanced: texts[k][3] })
  const cA = palette.amber,
    cB = palette.rose,
    cC = palette.violet
  const stages = sequence([
    { ...tx('area'), duration: 3.5, tex: quotient ? `\\textcolor{${palette.teal}}{v\\cdot q = u}` : `\\textcolor{${palette.teal}}{A = u\\cdot v}` },
    { ...tx('grow'), duration: 5, tex: quotient ? `q(x) = \\frac{u(x)}{v(x)} = \\frac{${P.uTex}}{${P.vTex}}` : `A(x) = (${P.uTex})(${P.vTex})` },
    {
      ...tx('split'),
      duration: 5.5,
      view: 'top',
      tex: quotient
        ? `\\Delta u = \\textcolor{${cA}}{q\\,\\Delta v} + \\textcolor{${cB}}{v\\,\\Delta q} + \\textcolor{${cC}}{\\Delta v\\,\\Delta q}`
        : `\\Delta A = \\textcolor{${cA}}{v\\,\\Delta u} + \\textcolor{${cB}}{u\\,\\Delta v} + \\textcolor{${cC}}{\\Delta u\\,\\Delta v}`,
    },
    {
      ...tx('identity'),
      duration: 4.5,
      tex: quotient ? `\\textcolor{${cB}}{v\\,\\Delta q} = \\Delta u - \\textcolor{${cA}}{q\\,\\Delta v} - \\textcolor{${cC}}{\\Delta v\\,\\Delta q}` : `(u+\\Delta u)(v+\\Delta v) - uv = \\textcolor{${cA}}{v\\Delta u} + \\textcolor{${cB}}{u\\Delta v} + \\textcolor{${cC}}{\\Delta u\\Delta v}`,
    },
    {
      ...tx('limit'),
      duration: 8,
      view: 'bars',
      tex: quotient
        ? `\\frac{\\Delta u}{\\Delta x} = \\textcolor{${cA}}{q\\frac{\\Delta v}{\\Delta x}} + \\textcolor{${cB}}{v\\frac{\\Delta q}{\\Delta x}} + \\textcolor{${cC}}{\\Delta v\\frac{\\Delta q}{\\Delta x}}`
        : `\\frac{\\Delta A}{\\Delta x} = \\textcolor{${cA}}{v\\frac{\\Delta u}{\\Delta x}} + \\textcolor{${cB}}{u\\frac{\\Delta v}{\\Delta x}} + \\textcolor{${cC}}{\\Delta u\\frac{\\Delta v}{\\Delta x}}`,
    },
    {
      ...tx('rule'),
      duration: 4,
      tex: quotient ? `\\left(\\frac{u}{v}\\right)' = \\frac{\\textcolor{${cA}}{u'v} - \\textcolor{${cB}}{uv'}}{v^2}` : `(uv)' = \\textcolor{${cA}}{u'v} + \\textcolor{${cB}}{uv'}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const xAt = (t: number) => keyframes([[S.grow.start, xa + 0.02], [S.grow.end - 0.4, x0]], t)
  const hAt = (t: number) => {
    if (t < S.split.start) return null
    if (t < S.limit.start) return dx0
    return geometric(dx0, H_MIN, ease.inOut(phase(t, S.limit.start + 0.5, S.limit.end - 0.6)))
  }
  const A = (x: number) => sides(P, quotient, x).a * sides(P, quotient, x).b
  const dAexact = (x: number) => (quotient ? P.du(x) : P.du(x) * P.v(x) + P.u(x) * P.dv(x))
  const dq = (x: number) => (P.du(x) * P.v(x) - P.u(x) * P.dv(x)) / P.v(x) ** 2
  return {
    duration: S.rule.end,
    stages,
    charts: [
      {
        title: quotient ? 'q = u/v and its derivative' : 'Area A = uv and its derivative',
        xLabel: 'x',
        x: xAt,
        series: quotient
          ? [
              { label: 'q(x)', color: palette.teal, points: sample((x) => P.u(x) / P.v(x), xa, xz, 120) },
              { label: "q′(x)", color: palette.rose, points: sample(dq, xa, xz, 120) },
            ]
          : [
              { label: 'A(x)', color: palette.teal, points: sample(A, xa, xz, 120) },
              { label: "A′(x)", color: palette.amber, points: sample(dAexact, xa, xz, 120) },
            ],
      },
    ],
    at(t: number) {
      const x = t < S.split.start ? xAt(t) : x0
      const step = hAt(t)
      const s = sides(P, quotient, x)
      const values: Readout[] = [
        { label: 'x', value: x, kind: 'model', digits: 3 },
        { label: 'u(x)', value: s.u, kind: 'exact', digits: 4 },
        { label: 'v(x)', value: s.v, kind: 'exact', digits: 4 },
      ]
      if (quotient) values.push({ label: 'q = u/v', value: s.b, kind: 'exact', digits: 4 })
      else values.push({ label: 'A = u·v', value: s.a * s.b, kind: 'exact', digits: 4 })
      let tex = quotient ? `${tn(s.a, 3)}\\cdot ${tn(s.b, 3)} = ${tn(s.u, 3)} = u` : `A = ${tn(s.a, 3)}\\cdot ${tn(s.b, 3)} = ${tn(s.a * s.b, 4)}`
      let note = t < S.grow.start ? `The slab's top face is ${quotient ? 'v by q, so its area is u' : 'u by v, so its area is A = uv'}.` : `x = ${fmt(x, 2)}: ${U} = ${fmt(s.a, 3)}, ${Vn} = ${fmt(s.b, 3)}, area ${fmt(s.a * s.b, 4)}.`
      let xb = x
      if (step !== null) {
        const dx = side * step
        xb = Math.min(x, x + dx)
        const d = decompose(P, quotient, xb, step)
        const lim = quotient ? { A: s.v * dq(x), B: s.b * P.dv(x) } : { A: s.b * P.du(x), B: s.a * P.dv(x) }
        values.push({ label: 'Δx', value: dx, kind: 'model', digits: 4 })
        if (quotient)
          values.push(
            { label: 'Δv', value: d.da, kind: 'exact', digits: 6 },
            { label: 'Δq', value: d.db, kind: 'exact', digits: 6 },
            { label: 'Δu (total change of area)', value: d.dA, kind: 'exact', digits: 6 },
            { label: 'q·Δv (amber)', value: d.stripA, kind: 'exact', digits: 6 },
            { label: 'v·Δq (rose, unknown)', value: d.stripB, kind: 'exact', digits: 6 },
            { label: 'Δv·Δq (violet corner)', value: d.corner, kind: 'exact', digits: 7 },
          )
        else
          values.push(
            { label: 'Δu', value: d.da, kind: 'exact', digits: 6 },
            { label: 'Δv', value: d.db, kind: 'exact', digits: 6 },
            { label: 'ΔA', value: d.dA, kind: 'exact', digits: 6 },
            { label: 'v·Δu (amber)', value: d.stripA, kind: 'exact', digits: 6 },
            { label: 'u·Δv (rose)', value: d.stripB, kind: 'exact', digits: 6 },
            { label: 'Δu·Δv (violet corner)', value: d.corner, kind: 'exact', digits: 7 },
          )
        values.push({ label: 'Identity residual', value: Math.abs(d.residual), kind: 'numerical', digits: 3, emphasis: t >= S.identity.start && t < S.limit.start })
        if (t >= S.limit.start) {
          values.push(
            { label: quotient ? 'Δq/Δx' : 'ΔA/Δx', value: quotient ? d.db / step : d.dA / step, kind: 'numerical', digits: 6, emphasis: true },
            { label: 'Corner ÷ Δx', value: d.corner / step, kind: 'numerical', digits: 6 },
            { label: 'Corner share of the change', value: d.corner / d.dA, kind: 'numerical', digits: 5 },
          )
          if (quotient) values.push({ label: "q′ = (u′v − uv′)/v²", value: dq(x), kind: 'exact', digits: 6, emphasis: t >= S.rule.start })
          else values.push({ label: "A′ = u′v + uv′", value: dAexact(x), kind: 'exact', digits: 6, emphasis: t >= S.rule.start })
        }
        if (t < S.identity.start) {
          tex = quotient
            ? `${tn(d.dA, 4)} = ${tn(d.stripA, 4)} + ${tn(d.stripB, 4)} + ${tn(d.corner, 4)}`
            : `${tn(d.dA, 4)} = ${tn(d.stripA, 4)} + ${tn(d.stripB, 4)} + ${tn(d.corner, 4)}`
          note = `Δx = ${fmt(dx, 3)}${side < 0 ? ' (taken to the left so the step stays on the interval)' : ''}: amber ${fmt(d.stripA, 4)}, rose ${fmt(d.stripB, 4)}, violet corner ${fmt(d.corner, 4)}.`
        } else if (t < S.limit.start) {
          tex = quotient
            ? `v\\,\\Delta q = ${tn(d.dA, 4)} - ${tn(d.stripA, 4)} - ${tn(d.corner, 4)} = ${tn(d.stripB, 4)}`
            : `\\Delta A = ${tn(d.stripA, 4)} + ${tn(d.stripB, 4)} + ${tn(d.corner, 4)} = ${tn(d.dA, 4)}`
          note = `The three pieces add up to ${quotient ? 'Δu' : 'ΔA'} = ${fmt(d.dA, 5)} exactly (rounding residual ${fmt(Math.abs(d.residual), 2)}).`
        } else if (t < S.rule.start) {
          tex = quotient
            ? `\\frac{\\Delta q}{\\Delta x} = ${tn(d.db / step, 5)} \\to q' = ${tn(dq(x), 5)}`
            : `\\frac{\\Delta A}{\\Delta x} = ${tn(d.stripA / step, 4)} + ${tn(d.stripB / step, 4)} + ${tn(d.corner / step, 5)} = ${tn(d.dA / step, 5)}`
          note = `Δx = ${fmt(dx, 4)}: the corner is only ${fmt((100 * d.corner) / d.dA, 3)}% of the change; per unit Δx the strips approach ${fmt(lim.A, 4)} and ${fmt(lim.B, 4)}.`
        } else {
          tex = quotient
            ? `q' = \\frac{(${tn(P.du(x), 3)})(${tn(s.v, 3)}) - (${tn(s.u, 3)})(${tn(P.dv(x), 3)})}{(${tn(s.v, 3)})^2} = ${tn(dq(x), 5)}`
            : `A' = (${tn(P.du(x), 3)})(${tn(s.v, 3)}) + (${tn(s.u, 3)})(${tn(P.dv(x), 3)}) = ${tn(dAexact(x), 5)}`
          note = quotient ? `q′(${fmt(x, 2)}) = (u′v − uv′)/v² = ${fmt(dq(x), 5)}.` : `A′(${fmt(x, 2)}) = u′v + uv′ = ${fmt(dAexact(x), 5)}: the two strip rates; the corner contributes nothing in the limit.`
        }
      }
      // Rate-bar scale: fits the initial stacked bar (pieces ÷ Δx).
      const d0 = decompose(P, quotient, Math.min(x0, x0 + side * dx0), dx0)
      const barScale = 2.6 / Math.max(1e-9, (Math.abs(d0.stripA) + Math.abs(d0.stripB) + Math.abs(d0.corner)) / dx0)
      const p = (k: number) => ease.out(phase(t, S.split.start + 0.3 + k * 0.7, S.split.start + 0.9 + k * 0.7))
      const data: ProductData = {
        pair: pi,
        quotient,
        x,
        h: step,
        xb,
        build: ease.out(phase(t, 0, 1.4)),
        pieces: [p(0), p(1), p(2)],
        explode: t < S.split.start ? 0 : t < S.identity.start ? ease.inOut(phase(t, S.split.start + 2.4, S.split.start + 3.4)) : 1 - ease.inOut(phase(t, S.identity.start + 1.5, S.identity.start + 2.7)),
        bars: ease.out(phase(t, S.limit.start, S.limit.start + 0.8)),
        scale: barScale,
      }
      return { values, tex, note, data }
    },
  }
}

export const productRule: Concept<ProductData> = {
  id: 'product-rule',
  title: 'Product and quotient rules as growing area',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Proof',
  objective: 'Derive (uv)′ = u′v + uv′ from the change in area of a growing rectangle, see why the corner ΔuΔv vanishes faster, and obtain the quotient rule from v·q = u.',
  summary: 'A slab with sides u(x) and v(x) grows; the change in area splits exactly into two strips and a corner. Dividing by Δx and shrinking it, a stacked rate bar converges to u′v + uv′.',
  formula: "(uv)' = u'v + uv'",
  expected: [
    'ΔA = vΔu + uΔv + ΔuΔv holds exactly (to floating-point rounding) for every Δx.',
    'The pieces are drawn with exactly the computed side lengths.',
    'ΔA/Δx converges to u′v + uv′ and the corner share tends to 0.',
    'In quotient mode the rectangle v × q has area u and q′ = (u′v − uv′)/v².',
  ],
  related: ['chain-rule', 'derivative', 'extrema'],
  keywords: [
    'product rule',
    'quotient rule',
    'leibniz rule',
    'derivative of a product',
    'derivative of a quotient',
    'rectangle area',
    'growing rectangle',
    'area decomposition',
    'differentiation rules',
    'u v',
    'uv',
    'u over v',
  ],
  params: [
    { key: 'mode', label: 'Rule', min: 0, max: 1, step: 1, value: 0, options: ['Product u·v', 'Quotient q = u/v'], group: 'Rule' },
    { key: 'pair', label: 'Functions', min: 0, max: productPairs.length - 1, step: 1, value: 0, options: productPairs.map((p) => p.name), group: 'Rule' },
    { key: 'x0', label: 'Point x (clamped to the interval)', min: 0, max: 2, step: 0.01, value: 1.1, group: 'Step' },
    { key: 'dx0', label: 'Initial step Δx', min: 0.1, max: 0.8, step: 0.01, value: 0.45, group: 'Step' },
  ],
  views: {
    default: { position: [3.2, 7.4, 8.4], target: [0.3, 0, -0.3] },
    top: { position: [0.1, 10.5, 2.6], target: [0, 0, -0.4] },
    bars: { position: [6.6, 5.4, 7], target: [1.3, 1, -0.4] },
  },
  environment: { ground: -0.04, radius: 6 },
  model: productModel,
  scene(kit) {
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
    const O = V(-2.3, 0, 2.0) // corner of the rectangle
    const T = 0.3 // slab thickness
    const base = kit.mat.plastic(palette.teal, 0.3)
    const mats = [kit.mat.plastic(palette.amber, 0.3), kit.mat.plastic(palette.rose, 0.3), kit.mat.plastic(palette.violet, 0.3)]
    const table = kit.box(7.4, 0.08, 6.4, plate(kit))
    table.position.set(0.2, -0.04, -0.2)
    table.castShadow = false
    const slab = kit.box(1, T, 1, base)
    slab.name = 'base'
    const pieces = mats.map((m, i) => {
      const b = kit.box(1, T, 1, m)
      b.name = ['stripA', 'stripB', 'corner'][i]
      return b
    })
    // Rulers along the front (a) and left (b) edges.
    const rulerMat = kit.mat.metal('#aab4c3', 0.3)
    const rA = kit.rod(kit.mat.plastic(palette.blue, 0.3), 0.03),
      rB = kit.rod(kit.mat.plastic(palette.teal, 0.3), 0.03)
    const rdA = kit.rod(kit.mat.glow(palette.amber), 0.035),
      rdB = kit.rod(kit.mat.glow(palette.rose), 0.035)
    kit.rod(rulerMat, 0.012).set(O.clone().add(V(0, 0.02, 0.42)), O.clone().add(V(5.3, 0.02, 0.42)))
    kit.rod(rulerMat, 0.012).set(O.clone().add(V(-0.42, 0.02, 0)), O.clone().add(V(-0.42, 0.02, -5.3)))
    const ticks: ReturnType<typeof kit.label>[] = []
    const tickMarks: THREE.Mesh[] = []
    for (let i = 0; i < 16; i++) {
      ticks.push(kit.label('', { kind: 'axis' }))
      tickMarks.push(kit.box(0.02, 0.02, 0.14, rulerMat))
    }
    const la = kit.label('', { kind: 'value' }),
      lb = kit.label('', { kind: 'value' }),
      lda = kit.label('', { kind: 'value' }),
      ldb = kit.label('', { kind: 'value' })
    const pl = [kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' })]
    const areaLabel = kit.label('', { kind: 'note' })
    // Outline of the new rectangle (helper).
    const outline = [0, 1, 2, 3].map(() => kit.rod(kit.mat.glow('#e8edf5', 0.8), 0.01))
    // Stacked rate bar (pieces ÷ Δx) with the exact limit marker.
    const B0 = V(3.1, 0, -0.6)
    const barSeg = mats.map((m, i) => {
      const b = kit.box(0.6, 1, 0.6, m)
      b.name = ['barA', 'barB', 'barC'][i]
      return b
    })
    const pedestal = kit.box(0.9, 0.06, 0.9, kit.mat.metal('#5b6574', 0.35))
    pedestal.position.copy(B0).add(V(0, 0.03, 0))
    const target = kit.mesh(new THREE.TorusGeometry(0.52, 0.025, 10, 48), kit.mat.glow(palette.white, 0.95))
    target.rotation.x = Math.PI / 2
    target.name = 'limitMarker'
    const barLabels = [kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' })]
    const targetLabel = kit.label('', { kind: 'value' })
    const barTitle = kit.label('', { kind: 'note' })

    const place = (m: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, lift = 0) => {
      // x along +X from O, z along −Z (depth) from O; both in scene units.
      m.scale.set(Math.max(1e-4, x1 - x0), T, Math.max(1e-4, z1 - z0))
      m.position.set(O.x + (x0 + x1) / 2, T / 2 + lift, O.z - (z0 + z1) / 2)
    }

    return {
      update({ data: d }, _v, o) {
        const P = productPairs[d.pair]
        const q = d.quotient
        const end = sides(P, q, P.x[1])
        const sc = 4.2 / Math.max(end.a, end.b)
        const s = sides(P, q, d.xb)
        const a = s.a * sc,
          b = s.b * sc
        const grow = Math.max(0.001, d.build)
        place(slab, 0, a, 0, b)
        slab.scale.y = T * grow
        slab.position.y = (T * grow) / 2
        const nm = q ? ['v', 'q'] : ['u', 'v']
        la.set(`${nm[0]} = ${fmt(s.a, 3)}`).at(O.clone().add(V(a / 2, 0.05, 0.85)))
        lb.set(`${nm[1]} = ${fmt(s.b, 3)}`).at(O.clone().add(V(-1.05, 0.05, -b / 2)))
        rA.set(O.clone().add(V(0, 0.05, 0.42)), O.clone().add(V(a, 0.05, 0.42)))
        rB.set(O.clone().add(V(-0.42, 0.05, 0)), O.clone().add(V(-0.42, 0.05, -b)))
        // Ruler ticks at nice values of the side lengths.
        const stepv = [0.25, 0.5, 1, 2].find((v) => (Math.max(end.a, end.b) / v) <= 8) ?? 2
        let ti = 0
        for (let v = 0; v <= end.a + 1e-9 && ti < 8; v += stepv, ti++) {
          tickMarks[ti].position.copy(O).add(V(v * sc, 0.03, 0.42))
          tickMarks[ti].rotation.y = 0
          ticks[ti].set(fmt(v, 2)).at(O.clone().add(V(v * sc, 0.03, 0.62)))
          tickMarks[ti].visible = true
          ticks[ti].show(true)
        }
        for (let v = 0; v <= end.b + 1e-9 && ti < 16; v += stepv, ti++) {
          tickMarks[ti].position.copy(O).add(V(-0.42, 0.03, -v * sc))
          tickMarks[ti].rotation.y = Math.PI / 2
          ticks[ti].set(fmt(v, 2)).at(O.clone().add(V(-0.66, 0.03, -v * sc)))
          tickMarks[ti].visible = true
          ticks[ti].show(true)
        }
        for (; ti < 16; ti++) {
          tickMarks[ti].visible = false
          ticks[ti].show(false)
        }
        areaLabel.show(d.h === null).set(q ? `area v·q = u = ${fmt(s.u, 3)}` : `area A = u·v = ${fmt(s.a * s.b, 3)}`).at(O.clone().add(V(a / 2, T + 0.25, -b / 2)))

        const has = d.h !== null
        const dd = has ? decompose(P, q, d.xb, d.h!) : null
        const da = dd ? dd.da * sc : 0,
          db = dd ? dd.db * sc : 0
        const e = 0.32 * d.explode
        const show = (i: number) => has && d.pieces[i] > 0
        place(pieces[0], a + e, a + e + da * d.pieces[0], 0, b)
        place(pieces[1], 0, a, b + e, b + e + db * d.pieces[1])
        place(pieces[2], a + e, a + e + da * d.pieces[2], b + e, b + e + db * d.pieces[2])
        pieces.forEach((p, i) => (p.visible = show(i)))
        rdA.set(O.clone().add(V(a, 0.06, 0.42)), O.clone().add(V(a + da, 0.06, 0.42)))
        rdB.set(O.clone().add(V(-0.42, 0.06, -b)), O.clone().add(V(-0.42, 0.06, -b - db)))
        rdA.mesh.visible = rdB.mesh.visible = has && da > 1e-4
        const dn = q ? ['Δv', 'Δq'] : ['Δu', 'Δv']
        lda.show(has && da > 0.06).set(`${dn[0]} = ${fmt(dd?.da ?? 0, 3)}`).at(O.clone().add(V(a + da / 2 + 0.25, 0.05, 1.15)))
        ldb.show(has && db > 0.06).set(`${dn[1]} = ${fmt(dd?.db ?? 0, 3)}`).at(O.clone().add(V(-1.15, 0.05, -b - db / 2 - 0.2)))
        const names = q ? ['q·Δv', 'v·Δq', 'Δv·Δq'] : ['v·Δu', 'u·Δv', 'Δu·Δv']
        if (dd) {
          const vals = [dd.stripA, dd.stripB, dd.corner]
          const centers = [V(a + e + da / 2, T + 0.3, -b / 2), V(a / 2, T + 0.3, -b - e - db / 2), V(a + e + da / 2 + 0.35, T + 0.55, -b - e - db / 2 - 0.35)]
          pl.forEach((l, i) => l.show(show(i) && d.pieces[i] > 0.9 && d.bars < 0.5 && (i < 2 ? (i === 0 ? da : db) > 0.08 : da > 0.12)).set(`${names[i]} = ${fmt(vals[i], 4)}`).at(O.clone().add(centers[i])))
        } else pl.forEach((l) => l.show(false))
        // New-rectangle outline (helper).
        const c = [V(0, T + 0.01, 0), V(a + da, T + 0.01, 0), V(a + da, T + 0.01, -(b + db)), V(0, T + 0.01, -(b + db))].map((p) => p.add(O))
        outline.forEach((r, i) => {
          r.set(c[i], c[(i + 1) % 4])
          r.mesh.visible = has && o.helpers && d.explode > 0.05
        })
        // Stacked rate bar.
        const showBars = has && d.bars > 0
        let y = 0.06
        const per = dd ? [dd.stripA / d.h!, dd.stripB / d.h!, dd.corner / d.h!] : [0, 0, 0]
        barSeg.forEach((m, i) => {
          const hgt = Math.max(1e-4, per[i] * d.scale * d.bars)
          m.scale.set(0.6, hgt, 0.6)
          m.position.copy(B0).add(V(0, y + hgt / 2, 0))
          m.visible = showBars
          barLabels[i]
            .show(showBars && d.bars > 0.9 && (i < 2 || per[2] * d.scale > 0.05))
            .set(`${names[i]} ÷ Δx = ${fmt(per[i], 4)}`)
            .at(B0.clone().add(V(0.95, y + hgt / 2, 0)))
          y += hgt
        })
        pedestal.visible = showBars
        const x0 = d.x
        const lim = q ? P.du(x0) : P.du(x0) * P.v(x0) + P.u(x0) * P.dv(x0)
        target.position.copy(B0).add(V(0, 0.06 + lim * d.scale, 0))
        target.visible = showBars && o.helpers
        targetLabel.show(showBars && d.bars > 0.9).set(q ? `u′ = ${fmt(lim, 4)}` : `A′ = ${fmt(lim, 4)}`).at(target.position.clone().add(V(-1.05, 0.05, 0)))
        barTitle.show(showBars && d.bars > 0.9).set(q ? 'pieces ÷ Δx → u′' : 'pieces ÷ Δx → A′').at(B0.clone().add(V(0, -0.05, 0.75)))
      },
    }
  },
}

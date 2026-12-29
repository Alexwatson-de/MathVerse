import * as THREE from 'three'
import { ease, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { contour, glass, memo, plate, ramp, Segments, simplify, type Box, type P2 } from './shared'

type F3 = (x: number, y: number, a: number, b: number) => number
export type ImplicitCurve = {
  name: string
  plain: (a: number, b: number) => string
  tex: string
  slopeTex: string
  slopePlain: string
  steps: string
  stepsPlain: string
  /** The slope formula with numbers substituted (KaTeX). */
  slopeAt: (x: number, y: number, a: number, b: number) => string
  F: F3
  Fx: F3
  Fy: F3
  /** Point on the curve for parameter s. */
  at: (s: number, a: number, b: number) => P2
  /** Parameter range P travels. */
  range: [number, number]
  closed: boolean
  /** Parameter of a vertical-tangent point (F_y = 0) and of a horizontal one (F_x = 0). */
  vertical: number[]
  horizontal: number[]
  box: Box
}

const c13 = 2 ** (1 / 3)
const folium = (s: number, a: number): P2 => {
  const t = Math.tan(s)
  return [(3 * a * t) / (1 + t ** 3), (3 * a * t * t) / (1 + t ** 3)]
}
export const implicitCurves: ImplicitCurve[] = [
  {
    name: 'Circle x² + y² = r²',
    plain: (a) => `x² + y² = ${fmt(a * a, 3)}`,
    tex: 'x^2 + y^2 = r^2',
    slopeTex: '-\\frac{x}{y}',
    slopePlain: '−x/y',
    steps: '\\frac{d}{dx}\\left(x^2 + y^2\\right) = 2x + 2y\\,y\' = 0 \\;\\Rightarrow\\; y\' = -\\frac{x}{y}',
    stepsPlain: 'd/dx (x² + y²) = 2x + 2y·y′ = 0, so y′ = −x/y',
    slopeAt: (x, y) => `-\\frac{${tn(x, 3)}}{${tn(y, 3)}}`,
    F: (x, y, a) => x * x + y * y - a * a,
    Fx: (x) => 2 * x,
    Fy: (_x, y) => 2 * y,
    at: (s, a) => [a * Math.cos(s), a * Math.sin(s)],
    range: [0, 2 * Math.PI],
    closed: true,
    vertical: [0, Math.PI],
    horizontal: [Math.PI / 2, (3 * Math.PI) / 2],
    box: { x: [-2.7, 2.7], y: [-2.7, 2.7] },
  },
  {
    name: 'Ellipse x²/a² + y²/b² = 1',
    plain: (a, b) => `x²/${fmt(a * a, 3)} + y²/${fmt(b * b, 3)} = 1`,
    tex: '\\frac{x^2}{a^2} + \\frac{y^2}{b^2} = 1',
    slopeTex: '-\\frac{b^2 x}{a^2 y}',
    slopePlain: '−b²x/(a²y)',
    steps: '\\frac{2x}{a^2} + \\frac{2y\\,y\'}{b^2} = 0 \\;\\Rightarrow\\; y\' = -\\frac{b^2x}{a^2y}',
    stepsPlain: '2x/a² + 2y·y′/b² = 0, so y′ = −b²x/(a²y)',
    slopeAt: (x, y, a, b) => `-\\frac{(${tn(b, 2)})^2(${tn(x, 3)})}{(${tn(a, 2)})^2(${tn(y, 3)})}`,
    F: (x, y, a, b) => (x * x) / (a * a) + (y * y) / (b * b) - 1,
    Fx: (x, _y, a) => (2 * x) / (a * a),
    Fy: (_x, y, _a, b) => (2 * y) / (b * b),
    at: (s, a, b) => [a * Math.cos(s), b * Math.sin(s)],
    range: [0, 2 * Math.PI],
    closed: true,
    vertical: [0, Math.PI],
    horizontal: [Math.PI / 2, (3 * Math.PI) / 2],
    box: { x: [-2.7, 2.7], y: [-2.7, 2.7] },
  },
  {
    name: 'Folium of Descartes x³ + y³ = 3axy',
    plain: (a) => `x³ + y³ = ${fmt(3 * a, 3)}xy`,
    tex: 'x^3 + y^3 = 3axy',
    slopeTex: '\\frac{ay - x^2}{y^2 - ax}',
    slopePlain: '(ay − x²)/(y² − ax)',
    steps: '3x^2 + 3y^2y\' = 3a(y + xy\') \\;\\Rightarrow\\; y\' = \\frac{ay - x^2}{y^2 - ax}',
    stepsPlain: '3x² + 3y²·y′ = 3a(y + x·y′), so y′ = (ay − x²)/(y² − ax)',
    slopeAt: (x, y, a) => `\\frac{(${tn(a, 2)})(${tn(y, 3)}) - (${tn(x, 3)})^2}{(${tn(y, 3)})^2 - (${tn(a, 2)})(${tn(x, 3)})}`,
    F: (x, y, a) => x ** 3 + y ** 3 - 3 * a * x * y,
    Fx: (x, y, a) => 3 * x * x - 3 * a * y,
    Fy: (x, y, a) => 3 * y * y - 3 * a * x,
    at: (s, a) => folium(s, a),
    range: [0.07, Math.PI / 2 - 0.07],
    closed: false,
    vertical: [Math.atan(1 / c13)],
    horizontal: [Math.atan(c13)],
    box: { x: [-2.4, 3.6], y: [-2.4, 3.6] },
  },
]
export const implicitIndex = (v: number) => Math.max(0, Math.min(implicitCurves.length - 1, Math.round(v) || 0))

/** Parameter s from the slider position p ∈ [0, 360). */
export function paramOf(c: ImplicitCurve, p: number) {
  if (c.closed) return (p * Math.PI) / 180
  return c.range[0] + ((c.range[1] - c.range[0]) * (((p % 360) + 360) % 360)) / 360
}

/** dy/dx = −F_x/F_y, or null where the tangent is vertical (F_y = 0). */
export function implicitSlope(c: ImplicitCurve, x: number, y: number, a: number, b: number) {
  const fx = c.Fx(x, y, a, b),
    fy = c.Fy(x, y, a, b)
  const scale = Math.max(1e-12, Math.hypot(fx, fy))
  return Math.abs(fy) < 1e-9 * scale ? null : -fx / fy
}

export type ImplicitData = {
  curve: number
  a: number
  b: number
  s: number
  reveal: number
  rise: number
  opacity: number
  P: number
  tangent: number
  grad: number
}

export function implicitModel(values: Values) {
  const ci = implicitIndex(values.curve)
  const c = implicitCurves[ci]
  const a = values.a,
    b = values.b
  const s0 = paramOf(c, values.p)
  const sv = c.vertical[0]
  const stages = sequence([
    {
      id: 'curve',
      label: 'A curve given by an equation',
      duration: 4,
      simple: 'This curve is not written as y = something. It is every point (x, y) that makes an equation true.',
      math: `${c.plain(a, b)}. Writing F(x, y) for (left side − right side), the curve is F(x, y) = 0.`,
      advanced: `Such a curve need not be the graph of a function: a vertical line can cross it more than once, so y is a function of x only locally (implicit function theorem, where F_y ≠ 0).`,
      tex: `\\textcolor{${palette.teal}}{${c.tex}}`,
    },
    {
      id: 'surface',
      label: 'The curve as a level set',
      duration: 4.5,
      view: 'side',
      simple: 'Lift the picture: the surface z = F(x, y) crosses the glass floor exactly along the curve. Inside it dips below, outside it rises above.',
      math: 'The curve is the zero level set {F = 0}: the intersection of the surface z = F(x, y) (drawn at a positive vertical scale) with the plane z = 0.',
      advanced: 'Any positive multiple of F has the same zero set and the same ratio F_x/F_y, so the vertical scale of the surface does not change anything that follows.',
      tex: `\\{(x,y) : \\textcolor{${palette.teal}}{F(x,y) = 0}\\}`,
    },
    {
      id: 'differentiate',
      label: 'Differentiate both sides',
      duration: 5,
      simple: 'Treat y as an unknown function of x and differentiate the whole equation. Every y term picks up a factor y′ by the chain rule; then solve for y′.',
      math: `Differentiating both sides with respect to x: ${c.stepsPlain}.`,
      advanced: 'In general d/dx F(x, y(x)) = F_x + F_y·y′ = 0, hence y′ = −F_x/F_y wherever F_y ≠ 0. This is the chain rule applied to F along the curve.',
      tex: c.steps,
    },
    {
      id: 'travel',
      label: 'Travel along the curve',
      duration: 9,
      simple: 'The point travels along the curve with its tangent line. The slope readout follows the formula; it grows without bound where the tangent turns vertical.',
      math: `dy/dx = ${c.slopePlain}, checked against a numerical slope from two nearby points on the curve.`,
      advanced: 'The tangent is drawn along (−F_y, F_x)/|∇F|, which is defined even where the slope is not; the numerical slope uses a central difference of the parametrisation with step 10⁻⁵.',
      tex: `\\frac{dy}{dx} = \\textcolor{${palette.amber}}{${c.slopeTex}}`,
    },
    {
      id: 'vertical',
      label: 'Vertical tangent',
      duration: 5,
      view: 'top',
      simple: 'Here the tangent stands straight up. The formula would divide by zero, so dy/dx is undefined — but the curve is perfectly smooth; it is x that stops changing, not the curve that breaks.',
      math: 'F_y = 0 here, so −F_x/F_y is undefined. Swapping roles, dx/dy = −F_y/F_x = 0: locally x is a function of y.',
      advanced: 'At a vertical tangent the implicit function theorem fails for y(x) but holds for x(y) because F_x ≠ 0. Only at a singular point (F_x = F_y = 0, like the folium node) does the curve fail to be locally a graph either way.',
      tex: `\\frac{dy}{dx} = -\\frac{F_x}{\\textcolor{${palette.rose}}{F_y = 0}}\\ \\text{undefined},\\qquad \\frac{dx}{dy} = 0`,
    },
    {
      id: 'gradient',
      label: 'Why −F_x/F_y: the gradient',
      duration: 5,
      view: 'default',
      simple: 'The lime arrow is the gradient of F: it points straight across the curve. The tangent line is always at a right angle to it.',
      math: '∇F = (F_x, F_y) is perpendicular to the level curve, so the tangent direction is (−F_y, F_x) and its slope is −F_x/F_y.',
      advanced: 'This connects implicit differentiation to the gradient: along the curve F is constant, so ∇F · r′ = 0. The same argument gives tangent planes to implicit surfaces F(x, y, z) = 0.',
      tex: `\\textcolor{${palette.lime}}{\\nabla F = (F_x,\\ F_y)} \\perp \\text{tangent} \\;\\Rightarrow\\; \\frac{dy}{dx} = -\\frac{F_x}{F_y}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const [r0, r1] = c.range
  const travelKeys: [number, number][] = c.closed
    ? [
        [S.travel.start, s0],
        [S.travel.end - 0.3, s0 + 2 * Math.PI],
      ]
    : [
        [S.travel.start, s0],
        [S.travel.start + 3, r1],
        [S.travel.start + 7.4, r0],
        [S.travel.end - 0.2, s0],
      ]
  // Park at the vertical-tangent parameter nearest the current position (mod 2π for closed curves).
  const near = c.closed ? [sv, sv + 2 * Math.PI, c.vertical[1], c.vertical[1] + 2 * Math.PI].reduce((p, q) => (Math.abs(q - (s0 + 2 * Math.PI)) < Math.abs(p - (s0 + 2 * Math.PI)) ? q : p)) : sv
  const sAt = (t: number) => {
    if (t < S.travel.start) return s0
    if (t < S.vertical.start) return keyframes(travelKeys, t)
    if (t < S.gradient.start) return keyframes([[S.vertical.start, c.closed ? s0 + 2 * Math.PI : s0], [S.vertical.start + 1.6, near]], t)
    return keyframes([[S.gradient.start, near], [S.gradient.start + 1.8, c.closed ? s0 + 2 * Math.PI : s0]], t)
  }
  return {
    duration: S.gradient.end,
    stages,
    charts: [
      {
        title: 'Slope dy/dx along the curve (clipped to ±6)',
        xLabel: c.closed ? 'angle s' : 'loop parameter s',
        x: (t: number) => {
          const s = sAt(t)
          return c.closed ? ((s % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) : s
        },
        series: [
          {
            label: 'dy/dx',
            color: palette.amber,
            points: sample(
              (s) => {
                const [x, y] = c.at(s, a, b)
                const m = implicitSlope(c, x, y, a, b)
                return m === null || Math.abs(m) > 6 ? NaN : m
              },
              c.closed ? 0 : r0,
              c.closed ? 2 * Math.PI : r1,
              240,
            ),
          },
        ],
      },
    ],
    at(t: number) {
      const s = sAt(t)
      const [x, y] = c.at(s, a, b)
      const Fx = c.Fx(x, y, a, b),
        Fy = c.Fy(x, y, a, b)
      const m = implicitSlope(c, x, y, a, b)
      const showP = t >= S.differentiate.start
      const values: Readout[] = []
      if (showP) {
        const h = 1e-5
        const [x1, y1] = c.at(s - h, a, b),
          [x2, y2] = c.at(s + h, a, b)
        const numeric = (y2 - y1) / (x2 - x1)
        values.push(
          { label: 'P (x, y)', value: `${fmt(x, 4)}, ${fmt(y, 4)}`, kind: 'exact' },
          { label: 'F(x, y) at P', value: c.F(x, y, a, b), kind: 'exact', digits: 3 },
          { label: 'F_x', value: Fx, kind: 'exact', digits: 4 },
          { label: 'F_y', value: Fy, kind: 'exact', digits: 4, emphasis: m === null },
          { label: 'dy/dx = −F_x/F_y', value: m === null ? 'undefined (vertical tangent)' : m, kind: 'exact', digits: 4, emphasis: m === null || Math.abs(m) < 1e-9 },
          { label: 'dy/dx from nearby curve points', value: Number.isFinite(numeric) && Math.abs(numeric) < 1e7 ? numeric : 'undefined (Δx = 0)', kind: 'numerical', digits: 4 },
        )
        if (m === null) values.push({ label: 'dx/dy = −F_y/F_x', value: -Fy / Fx, kind: 'exact', digits: 4, emphasis: true })
      }
      let tex = c.tex
      let note = 'The curve is the set of points satisfying the equation.'
      if (t >= S.surface.start && t < S.differentiate.start) note = 'The surface z = F(x, y) meets the glass plane z = 0 exactly along the curve.'
      if (showP) {
        const at = `(${tn(x, 3)},\\ ${tn(y, 3)})`
        if (m === null) {
          tex = `\\frac{dy}{dx}\\Big|_{${at}} = -\\frac{${tn(Fx, 3)}}{0}\\ \\text{undefined},\\quad \\frac{dx}{dy} = 0`
          note = `Vertical tangent at (${fmt(x, 3)}, ${fmt(y, 3)}): F_y = 0, so dy/dx is undefined; dx/dy = 0.`
        } else {
          tex = `\\frac{dy}{dx}\\Big|_{${at}} = ${c.slopeAt(x, y, a, b)} = ${tn(m, 4)}`
          note =
            Math.abs(m) < 1e-9
              ? `Horizontal tangent at (${fmt(x, 3)}, ${fmt(y, 3)}): F_x = 0, so dy/dx = 0.`
              : Math.abs(m) > 8
                ? `Steep: dy/dx = ${fmt(m, 3)}. Close to a vertical tangent, F_y is nearly 0.`
                : `At (${fmt(x, 3)}, ${fmt(y, 3)}) the tangent has slope ${fmt(m, 4)} = ${c.slopePlain}.`
        }
        if (t >= S.gradient.start) note = `∇F = (${fmt(Fx, 3)}, ${fmt(Fy, 3)}) is perpendicular to the tangent direction (${fmt(-Fy, 3)}, ${fmt(Fx, 3)}).`
      }
      const data: ImplicitData = {
        curve: ci,
        a,
        b,
        s,
        reveal: ease.inOut(phase(t, 0.2, 3.2)),
        rise: ease.inOut(phase(t, S.surface.start, S.surface.start + 2.2)),
        opacity: keyframes(
          [
            [S.surface.start, 0.72],
            [S.differentiate.start, 0.72],
            [S.differentiate.start + 1, 0.2],
            [S.gradient.start, 0.2],
            [S.gradient.start + 1, 0.45],
          ],
          t,
        ),
        P: ease.out(phase(t, S.differentiate.start, S.differentiate.start + 0.6)),
        tangent: ease.out(phase(t, S.differentiate.start + 1.6, S.differentiate.start + 2.6)),
        grad: ease.out(phase(t, S.gradient.start, S.gradient.start + 1)),
      }
      return { values, tex, note, data }
    },
  }
}

export const implicitDifferentiation: Concept<ImplicitData> = {
  id: 'implicit-differentiation',
  title: 'Implicit differentiation and vertical tangents',
  category: 'Calculus',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Differentiate an equation F(x, y) = 0 without solving for y, interpret dy/dx = −F_x/F_y through the gradient, and see where the slope is undefined.',
  summary: 'A circle, ellipse or folium is shown as the zero level of the surface z = F(x, y). A point travels along it with its tangent and gradient; vertical tangents are marked where F_y = 0.',
  formula: '\\frac{dy}{dx} = -\\frac{F_x}{F_y}',
  expected: [
    'P always satisfies F(x, y) = 0.',
    'For the circle the tangent slope equals −x/y, and the tangent is vertical (slope undefined) at y = 0.',
    'The gradient arrow is perpendicular to the tangent line.',
  ],
  related: ['gradient', 'chain-rule', 'derivative'],
  keywords: [
    'implicit differentiation',
    'implicit function',
    'implicit curve',
    'circle',
    'ellipse',
    'folium',
    'folium of descartes',
    'vertical tangent',
    'horizontal tangent',
    'tangent to a circle',
    'dy/dx',
    'level curve',
    'implicit function theorem',
    'related rates',
  ],
  params: [
    { key: 'curve', label: 'Curve', min: 0, max: implicitCurves.length - 1, step: 1, value: 0, options: implicitCurves.map((c) => c.name), group: 'Curve' },
    { key: 'a', label: 'Size r (or a)', min: 0.8, max: 2, step: 0.05, value: 1.6, group: 'Curve' },
    { key: 'b', label: 'Ellipse semi-axis b', min: 0.6, max: 2, step: 0.05, value: 1, group: 'Curve' },
    { key: 'p', label: 'Point P position (°, or along the loop)', min: 0, max: 359, step: 1, value: 50, group: 'Point P' },
  ],
  views: {
    default: { position: [5.2, 7.2, 7.2], target: [0.2, 1, 0] },
    side: { position: [8.2, 3, 5.4], target: [0, 1.1, 0] },
    top: { position: [0.6, 10.5, 2.4], target: [0.4, 1.2, -0.2] },
  },
  environment: { ground: -0.3, radius: 6 },
  rebuild: ['curve'],
  model: implicitModel,
  scene(kit, values) {
    const c = implicitCurves[implicitIndex(values.curve)]
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
    const cx = (c.box.x[0] + c.box.x[1]) / 2,
      cy = (c.box.y[0] + c.box.y[1]) / 2
    const half = (c.box.x[1] - c.box.x[0]) / 2
    const S = 2.7 / half
    const Y0 = 1.3
    const W = (x: number, y: number, z = 0) => V(S * (x - cx), Y0 + S * z, -S * (y - cy))

    // Base plate, glass level plane z = 0, axes.
    const base = kit.box(2 * half * S + 0.6, 0.08, 2 * half * S + 0.6, plate(kit))
    base.position.y = -0.2
    base.castShadow = false
    const planeMat = glass(kit, '#d6e2ff', 0.16)
    const plane = kit.mesh(new THREE.PlaneGeometry(2 * half * S, 2 * half * S), planeMat)
    plane.rotation.x = -Math.PI / 2
    plane.position.y = Y0
    plane.renderOrder = 2
    plane.castShadow = false
    plane.name = 'levelPlane'
    const axisMat = kit.mat.matte('#8c96a8', 0.6)
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(W(c.box.x[0], 0, 0.004), W(c.box.x[1] + 0.3, 0, 0.004))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(W(0, c.box.y[0], 0.004), W(0, c.box.y[1] + 0.3, 0.004))
    kit.label('x', { kind: 'axis' }).at(W(c.box.x[1] + 0.55, 0, 0))
    kit.label('y', { kind: 'axis' }).at(W(0, c.box.y[1] + 0.55, 0))

    // Surface z = κF(x, y) (κ > 0 keeps the same zero set and the same −F_x/F_y).
    let cur = { a: values.a, b: values.b, k: 1, rise: 0 }
    const kappa = (a: number, b: number) => {
      let lo = 0,
        hi = 0
      for (let i = 0; i <= 30; i++)
        for (let j = 0; j <= 30; j++) {
          const v = c.F(c.box.x[0] + (2 * half * i) / 30, c.box.y[0] + (2 * half * j) / 30, a, b)
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
      return Math.min(2 / (S * Math.max(hi, 1e-9)), 1.15 / (S * Math.max(-lo, 1e-9)))
    }
    const surf = kit.surface(
      (x, y) => {
        const z = cur.k * cur.rise * c.F(x, y, cur.a, cur.b)
        const p = W(x, y, z)
        return [p.x, p.y, p.z]
      },
      { u: c.box.x, v: c.box.y, nu: kit.high ? 110 : 60, nv: kit.high ? 110 : 60, grid: 2, opacity: 0.7, color: (X, _Y, Z) => ramp(0.5 + 0.5 * Math.tanh(c.F(X / S + cx, -Z / S + cy, cur.a, cur.b) / (cur.a * cur.a))) },
    )
    surf.mesh.name = 'surface'
    surf.mesh.renderOrder = 1
    const setSurface = memo(
      (key: string) => {
        const [a, b, rise] = key.split(',').map(Number)
        cur = { a, b, k: kappa(a, b), rise }
        surf.set()
      },
    )

    // The curve: exact level set F = 0, traced by marching squares (refined onto F = 0).
    const curveSegs = new Segments(kit, kit.mat.plastic(palette.teal, 0.25), 3000, 0.04, 8)
    curveSegs.mesh.name = 'curve'
    let sorted: { seg: [THREE.Vector3, THREE.Vector3]; ang: number }[] = []
    const setCurve = memo((key: string) => {
      const [a, b] = key.split(',').map(Number)
      const segs = simplify(contour((x, y) => c.F(x, y, a, b), c.box, kit.high ? 200 : 140, 0), 0.012 * half)
      const ox = c.closed ? 0 : a * 0.6,
        oy = c.closed ? 0 : a * 0.6
      sorted = segs
        .map((g) => ({ seg: [W(g[0], g[1], 0.01), W(g[2], g[3], 0.01)] as [THREE.Vector3, THREE.Vector3], ang: (Math.atan2((g[1] + g[3]) / 2 - oy, (g[0] + g[2]) / 2 - ox) + 2 * Math.PI) % (2 * Math.PI) }))
        .sort((p, q) => p.ang - q.ang)
      curveSegs.set(sorted.map((s) => s.seg))
      curveSegs.mesh.userData.segments = segs
      return sorted.length
    })
    const eqLabel = kit.label('', { kind: 'note' })

    // Special points: vertical tangents (rose), horizontal tangents (blue), folium node.
    const vMarks = c.vertical.map(() => kit.mesh(new THREE.TorusGeometry(0.17, 0.028, 10, 40), kit.mat.glow(palette.rose, 0.95)))
    const hMarks = c.horizontal.map(() => kit.mesh(new THREE.TorusGeometry(0.17, 0.028, 10, 40), kit.mat.glow(palette.blue, 0.95)))
    ;[...vMarks, ...hMarks].forEach((m) => {
      m.rotation.x = Math.PI / 2
      m.castShadow = false
    })
    const vLabels = c.vertical.map(() => kit.label('vertical tangent', { kind: 'value' }))
    const node = !c.closed ? kit.sphere(0.07, kit.mat.plastic(palette.white, 0.3)) : null
    const nodeLabel = !c.closed ? kit.label('node: F_x = F_y = 0', { kind: 'value' }) : null

    // P, tangent, gradient.
    const P = kit.sphere(0.12, kit.mat.plastic(palette.white, 0.15))
    P.name = 'P'
    const tanMat = kit.mat.fresh(palette.amber, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.3 })
    const vertMat = kit.mat.fresh(palette.rose, { emissive: new THREE.Color(palette.rose), emissiveIntensity: 0.45 })
    const tangent = kit.rod(tanMat, 0.026)
    tangent.mesh.name = 'tangent'
    const grad = kit.arrow(palette.lime, { radius: 0.035, head: 0.2 })
    grad.group.name = 'gradArrow'
    const perp = [kit.rod(kit.mat.matte('#e8edf5', 0.5), 0.008), kit.rod(kit.mat.matte('#e8edf5', 0.5), 0.008)]
    const slopeLabel = kit.label('', { kind: 'value' })
    const gradLabel = kit.label('', { kind: 'value' })
    const drop = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.7 })

    kit.draggable(P, {
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y0),
      move: (p) => {
        const x = p.x / S + cx,
          y = -p.z / S + cy
        const a = cur.a,
          b = cur.b
        let best = 0,
          bd = Infinity
        for (let i = 0; i < 360; i++) {
          const [qx, qy] = c.at(paramOf(c, i), a, b)
          const dd = (qx - x) ** 2 + (qy - y) ** 2
          if (dd < bd) {
            bd = dd
            best = i
          }
        }
        kit.setParam('p', best)
      },
    })
    let last = { x: 0, y: 0, m: null as number | null }
    kit.inspect(P, () => ({ name: 'Point P on the curve', lines: [`(${fmt(last.x, 4)}, ${fmt(last.y, 4)})`, last.m === null ? 'dy/dx undefined (vertical tangent)' : `dy/dx = ${fmt(last.m, 4)}`, 'Drag along the curve (pause first).'] }))

    return {
      update({ data: d }, _v, o) {
        const { a, b } = d
        setSurface(`${a},${b},${Math.round(d.rise * 100) / 100}`)
        surf.mesh.visible = d.rise > 0
        surf.material.opacity = d.opacity
        surf.material.depthWrite = false
        const n = setCurve(`${a},${b}`)
        curveSegs.mesh.count = Math.round(n * d.reveal)
        curveSegs.mesh.visible = curveSegs.mesh.count > 0
        // Equation tag at the near-left corner of the glass plane, away from P's labels.
        eqLabel.show(d.reveal > 0.95).set(c.plain(a, b)).at(W(c.box.x[0] + 0.32 * half, c.box.y[0] + 0.08 * half, 0.05))

        const marksOn = d.reveal >= 1 && d.P > 0
        const [px, py] = c.at(d.s, a, b)
        c.vertical.forEach((s, i) => {
          const [x, y] = c.at(s, a, b)
          vMarks[i].position.copy(W(x, y, 0.02))
          vMarks[i].visible = marksOn
          // One tag is enough; it sits outside the curve, beside the first vertical-tangent point,
          // and steps aside while P (with its own "dy/dx undefined" label) is parked there.
          const away = Math.hypot(px - x, py - y) > 0.35 * a
          vLabels[i].show(marksOn && o.helpers && i === 0 && away).at(W(x, y, 0).add(V(0.75, 0.3, 0)))
        })
        c.horizontal.forEach((s, i) => {
          const [x, y] = c.at(s, a, b)
          hMarks[i].position.copy(W(x, y, 0.02))
          hMarks[i].visible = marksOn
        })
        if (node && nodeLabel) {
          node.position.copy(W(0, 0, 0.03))
          node.visible = d.reveal >= 1
          nodeLabel.show(d.reveal >= 1 && o.helpers).at(W(0, 0, 0).add(V(-0.4, 0.3, 0.3)))
        }

        const [x, y] = c.at(d.s, a, b)
        const Fx = c.Fx(x, y, a, b),
          Fy = c.Fy(x, y, a, b)
        const g = Math.hypot(Fx, Fy) || 1
        const m = implicitSlope(c, x, y, a, b)
        last = { x, y, m }
        const pp = W(x, y, 0.02)
        P.visible = d.P > 0
        P.scale.setScalar(0.12 * Math.max(0.001, d.P))
        P.position.copy(pp)
        // Tangent along (−F_y, F_x): defined even where the slope is not.
        const tdir = V(-Fy / g, 0, -Fx / g)
        const L = 1.3 * d.tangent
        tangent.set(pp.clone().addScaledVector(tdir, -L), pp.clone().addScaledVector(tdir, L))
        tangent.mesh.visible = d.tangent > 0
        tangent.mesh.material = m === null ? vertMat : tanMat
        slopeLabel
          .show(d.tangent > 0.6)
          .set(m === null ? 'dy/dx undefined' : `dy/dx = ${fmt(m, 3)}`)
          .at(pp.clone().addScaledVector(tdir, Math.sign(tdir.x || 1) * 1.55).add(V(0, 0.3, 0)))
        const gdir = V(Fx / g, 0, -Fy / g)
        grad.set(pp, pp.clone().addScaledVector(gdir, 0.95 * d.grad))
        grad.group.visible = d.grad > 0
        gradLabel.show(d.grad > 0.6).set(`∇F = (${fmt(Fx, 2)}, ${fmt(Fy, 2)})`).at(pp.clone().addScaledVector(gdir, 1.35).add(V(0, 0.2, 0)))
        const e1 = gdir.clone().multiplyScalar(0.17),
          e2 = tdir.clone().multiplyScalar(0.17)
        perp[0].set(pp.clone().add(e1), pp.clone().add(e1).add(e2))
        perp[1].set(pp.clone().add(e2), pp.clone().add(e1).add(e2))
        perp[0].mesh.visible = perp[1].mesh.visible = d.grad > 0 && o.helpers
        const zS = cur.k * cur.rise * c.F(x, y, a, b)
        drop.set(d.P > 0 && d.rise > 0 && o.helpers && Math.abs(zS) > 1e-6 ? [pp, W(x, y, zS)] : [])
      },
    }
  },
}

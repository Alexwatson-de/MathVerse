import * as THREE from 'three'
import { ease, geometric, lerp, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'

export type Fn = {
  name: string
  tex: string
  d1tex: string
  d2tex: string
  f: (x: number) => number
  d1: (x: number) => number
  d2: (x: number) => number
  domain: [number, number]
  derivation: string
  d1plain: string
}
export const functions: Fn[] = [
  {
    name: 'x²',
    tex: 'x^2',
    d1tex: '2x',
    d1plain: '2x',
    d2tex: '2',
    f: (x) => x * x,
    d1: (x) => 2 * x,
    d2: () => 2,
    domain: [-2.1, 2.1],
    derivation: '[(x+h)² − x²]/h = (2xh + h²)/h = 2x + h, which tends to 2x as h → 0.',
  },
  {
    name: 'x³ − 3x',
    tex: 'x^3-3x',
    d1tex: '3x^2-3',
    d1plain: '3x² − 3',
    d2tex: '6x',
    f: (x) => x ** 3 - 3 * x,
    d1: (x) => 3 * x * x - 3,
    d2: (x) => 6 * x,
    domain: [-1.85, 1.85],
    derivation: '[(x+h)³ − 3(x+h) − x³ + 3x]/h = 3x² − 3 + 3xh + h², which tends to 3x² − 3.',
  },
  {
    name: 'sin x',
    tex: '\\sin x',
    d1tex: '\\cos x',
    d1plain: 'cos x',
    d2tex: '-\\sin x',
    f: Math.sin,
    d1: Math.cos,
    d2: (x) => -Math.sin(x),
    domain: [-Math.PI, Math.PI],
    derivation: '[sin(x+h) − sin x]/h = sin x·(cos h − 1)/h + cos x·(sin h)/h, which tends to cos x because (sin h)/h → 1 and (cos h − 1)/h → 0.',
  },
  {
    name: '½eˣ',
    tex: '\\tfrac12 e^{x}',
    d1tex: '\\tfrac12 e^{x}',
    d1plain: '½eˣ',
    d2tex: '\\tfrac12 e^{x}',
    f: (x) => Math.exp(x) / 2,
    d1: (x) => Math.exp(x) / 2,
    d2: (x) => Math.exp(x) / 2,
    domain: [-2.6, 1.7],
    derivation: '½[e^(x+h) − eˣ]/h = ½eˣ·(eʰ − 1)/h, which tends to ½eˣ because (eʰ − 1)/h → 1.',
  },
]

export type DerivativeData = {
  fn: number
  draw: number
  x: number
  y: number
  P: number
  h: number | null
  secant: number
  tangent: number
  triangle: number
  plane: number
  trace: number
}

const DEPTH = -1.7 // derivative panel, behind the original curve
export const H_MIN = 0.001

export function derivativeModel(values: Values) {
  const fn = functions[values.fn] ?? functions[0]
  const [d0, d1] = fn.domain
  const x0 = Math.min(d1 - 0.05, Math.max(d0 + 0.05, values.x0))
  const h0 = values.h0
  // Approach from whichever side keeps Q on the drawn curve.
  const side = x0 + h0 <= d1 ? 1 : -1
  const xs = d0 + 0.08,
    xe = d1 - 0.08
  const stages = sequence([
    {
      id: 'curve',
      label: 'Original function',
      duration: 3,
      simple: 'The curve shows how one quantity (y) changes as another (x) changes. Some stretches climb steeply, others are almost flat.',
      math: `Every point of the tube is (x, f(x)) with f(x) = ${fn.name}. We want one number that says how steep the curve is at a single point.`,
      advanced: 'We assume f is differentiable on the interval shown, so a unique non-vertical tangent exists at every point.',
      tex: `\\textcolor{${palette.teal}}{f(x) = ${fn.tex}}`,
    },
    {
      id: 'point',
      label: 'Select a point P',
      duration: 2.5,
      simple: 'Pick one place to study: point P. Drag it along the curve whenever the animation is paused.',
      math: `P = (x, f(x)) = (${fmt(x0, 2)}, ${fmt(fn.f(x0), 3)}). The dashed guides drop to its input and output.`,
      advanced: 'A derivative is local: it depends only on how f behaves in an arbitrarily small neighbourhood of x.',
      tex: `P = \\textcolor{${palette.white}}{(x,\\ f(x))}`,
    },
    {
      id: 'secant',
      label: 'Introduce a second point',
      duration: 2.5,
      simple: 'A second point Q sits a short distance h away. The straight line through P and Q is a secant; its steepness is an average rate of change.',
      math: 'slope of PQ = Δy / Δx = (f(x + h) − f(x)) / h.',
      advanced: `The difference quotient is the average rate of change over the interval between x and x + h${side < 0 ? ' (here h is negative so Q stays on the drawn curve)' : ''}.`,
      tex: `m_{PQ} = \\frac{\\textcolor{${palette.violet}}{f(x+h)} - f(x)}{\\textcolor{${palette.violet}}{h}}`,
    },
    {
      id: 'limit',
      label: 'Let h shrink toward 0',
      duration: 7,
      simple: 'Slide Q toward P. The secant pivots less and less and settles onto one line. Watch the error column shrink.',
      math: 'As h → 0 the difference quotient approaches a single value: the slope at P.',
      advanced: `f′(x) = lim_{h→0} [f(x+h) − f(x)]/h. The animation stops at |h| = ${H_MIN}: substituting h = 0 would give 0/0, so the limit is a statement about the trend, not a substitution.`,
      tex: `f'(x)=\\lim_{\\textcolor{${palette.violet}}{h\\to 0}}\\frac{f(x+h)-f(x)}{h}`,
    },
    {
      id: 'tangent',
      label: 'The derivative',
      duration: 3.5,
      simple: 'The line the secants approach is the tangent. Its slope is the derivative: how fast the curve is changing exactly at P.',
      math: `f′(x) = ${fn.d1plain}. The amber triangle shows the slope: one unit to the right, f′(x) units up.`,
      advanced: `For this function the limit can be evaluated exactly: ${fn.derivation}`,
      tex: `\\textcolor{${palette.amber}}{f'(x) = ${fn.d1tex}}`,
    },
    {
      id: 'sweep',
      label: 'Move along the curve',
      duration: 9,
      view: 'sweep',
      simple: 'P now travels along the curve. The tangent tilts with it, and its slope is plotted on the glass panel behind, tracing a new curve.',
      math: 'Each point on the orange curve is (x, f′(x)). Where f rises f′ > 0, where it falls f′ < 0, and at a peak or valley f′ = 0.',
      advanced: 'f′ is itself a function. Its sign gives monotonicity; a zero of f′ with a sign change is a local extremum; the slope of f′ (that is f″) gives concavity, and a sign change of f″ is an inflection point.',
      tex: `(x,\\ \\textcolor{${palette.amber}}{f'(x)})`,
    },
    {
      id: 'summary',
      label: 'Two linked curves',
      duration: 3.5,
      view: 'oblique',
      simple: 'Every point of the original curve has a slope. Collecting all of them gives the derivative curve.',
      math: `f(x) = ${fn.name} has derivative f′(x) shown in orange. Pause and drag P to compare values.`,
      advanced: 'Differentiation maps a function to a new function. Repeating the process gives f″, the rate of change of the slope.',
      tex: `\\frac{d}{dx}\\left[${fn.tex}\\right] = \\textcolor{${palette.amber}}{${fn.d1tex}}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const xAt = (t: number) => {
    if (t < S.sweep.start) return x0
    if (t < S.summary.start) return lerp(xs, xe, ease.inOut(phase(t, S.sweep.start, S.sweep.end)))
    return lerp(xe, x0, ease.inOut(phase(t, S.summary.start, S.summary.start + 1.8)))
  }
  const hAt = (t: number) => {
    if (t < S.secant.start || t >= S.tangent.start + 1) return null
    return side * geometric(h0, H_MIN, ease.inOut(phase(t, S.limit.start, S.limit.end)))
  }
  return {
    duration: S.summary.end,
    stages,
    charts: [
      {
        title: 'Slope along the curve',
        xLabel: 'x',
        x: xAt,
        series: [
          { label: 'f(x)', color: palette.teal, points: sample(fn.f, d0, d1, 120) },
          { label: "f′(x)", color: palette.amber, points: sample(fn.d1, d0, d1, 120) },
        ],
      },
    ],
    at(t: number) {
      const x = xAt(t)
      const y = fn.f(x)
      const m = fn.d1(x)
      const h = hAt(t)
      const out: Readout[] = [
        { label: 'x', value: x, kind: 'model', digits: 3 },
        { label: 'f(x)', value: y, kind: 'exact', digits: 4 },
      ]
      let tex = `f(x) = ${fn.tex}`
      let note = ''
      if (h !== null) {
        const q = fn.f(x + h)
        const secant = (q - y) / h
        out.push(
          { label: 'h', value: h, kind: 'model', digits: 4 },
          { label: 'Secant slope Δy/Δx', value: secant, kind: 'numerical', digits: 5, emphasis: t >= S.limit.start && t < S.limit.end },
          { label: '|secant − f′(x)|', value: Math.abs(secant - m), kind: 'numerical', digits: 5 },
        )
        tex = `\\frac{f(${tn(x + h, 3)}) - f(${tn(x, 3)})}{${tn(h, 4)}} = \\frac{${tn(q, 4)} - ${tn(y, 4)}}{${tn(h, 4)}} = ${tn(secant, 4)}`
        note = t < S.limit.start ? 'Q is placed at x + h; the violet secant joins P and Q.' : `h = ${fmt(h, 4)}: the secant slope differs from the tangent slope by ${fmt(Math.abs(secant - m), 5)}.`
      }
      if (t >= S.tangent.start) {
        out.push(
          { label: "Tangent slope f′(x)", value: m, kind: 'exact', digits: 4, emphasis: t < S.sweep.start },
          { label: "f″(x)", value: fn.d2(x), kind: 'exact', digits: 4 },
        )
        tex = `f'(x) = ${fn.d1tex} \\;\\Rightarrow\\; f'(${tn(x, 2)}) = ${tn(m, 3)}`
        const flat = Math.abs(m) < 0.03
        note = flat
          ? `Horizontal tangent at x ≈ ${fmt(x, 2)}: f′(x) = 0, so this is a ${fn.d2(x) > 0.02 ? 'local minimum' : fn.d2(x) < -0.02 ? 'local maximum' : 'stationary point (check f″)'}.`
          : `At x = ${fmt(x, 2)} the curve is ${m > 0 ? 'rising' : 'falling'} at ${fmt(Math.abs(m), 3)} units of y per unit of x, and is ${fn.d2(x) > 0.02 ? 'concave up (f″ > 0)' : fn.d2(x) < -0.02 ? 'concave down (f″ < 0)' : 'near an inflection point (f″ ≈ 0)'}.`
      } else if (t < S.secant.start) note = t < S.point.start ? 'Drawing the function from left to right.' : `P is the point (${fmt(x, 2)}, ${fmt(y, 3)}).`
      const data: DerivativeData = {
        fn: functions.indexOf(fn),
        draw: ease.out(phase(t, 0, 2.6)),
        x,
        y,
        P: ease.out(phase(t, S.point.start, S.point.start + 0.6)),
        h,
        secant: h === null ? 0 : 1 - phase(t, S.tangent.start, S.tangent.start + 1),
        tangent: ease.out(phase(t, S.tangent.start, S.tangent.start + 1.2)),
        triangle: ease.out(phase(t, S.tangent.start + 1, S.tangent.start + 2.4)),
        plane: ease.out(phase(t, S.sweep.start, S.sweep.start + 1)),
        trace: t < S.sweep.start ? 0 : t < S.summary.start ? (x - d0) / (d1 - d0) : 1,
      }
      return { values: out, tex, note, data }
    },
  }
}

export const derivative: Concept<DerivativeData> = {
  id: 'derivative',
  title: 'The derivative: from secant to tangent',
  category: 'Calculus',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Construction',
  objective: 'See the derivative as the limiting slope of secant lines, then as a new function traced point by point.',
  summary: 'A point travels on a 3D curve while a secant collapses onto the tangent and the slope is plotted on a second panel.',
  formula: "f'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}",
  expected: [
    'The tangent passes through P with slope f′(x) at every position.',
    'The secant slope approaches f′(x) as h shrinks; the error decreases monotonically for these smooth functions.',
    'The orange derivative curve is crossed by the moving marker at height f′(x).',
  ],
  related: ['limits', 'chain-rule', 'product-rule', 'extrema', 'gradient'],
  keywords: ['derivative', 'differentiation', 'slope', 'tangent', 'tangent line', 'secant', 'secant line', 'rate of change', 'difference quotient', 'instantaneous rate'],
  params: [
    { key: 'fn', label: 'Function', min: 0, max: 3, step: 1, value: 0, options: functions.map((f) => f.name), group: 'Function' },
    { key: 'x0', label: 'Point P (x)', min: -2, max: 2, step: 0.01, value: 1, group: 'Function' },
    { key: 'h0', label: 'Initial separation h', min: 0.2, max: 1.6, step: 0.01, value: 1.3, group: 'Function' },
  ],
  views: {
    default: { position: [0.6, 1.4, 9.6], target: [0, 0.9, 0] },
    sweep: { position: [5.6, 3.4, 7.6], target: [0, 0.8, -0.8] },
    oblique: { position: [-5.4, 3.8, 7.4], target: [0, 0.9, -0.8] },
    side: { position: [10, 1.2, -0.85], target: [0, 1, -0.85] },
  },
  environment: { ground: -2.7, radius: 7 },
  rebuild: ['fn'],
  model: derivativeModel,
  scene(kit, values) {
    const fn = functions[values.fn] ?? functions[0]
    const [d0, d1] = fn.domain
    const V = (x: number, y: number, z = 0) => kit.v(x, y, z)
    const yTop = 4.6
    kit.axes({ x: [d0 - 0.35, d1 + 0.45], y: [-2.5, yTop] })

    const pts = sample(fn.f, d0, d1, 220).map(([x, y]) => V(x, y))
    const curve = kit.tube(pts, 0.052, kit.mat.plastic(palette.teal, 0.25))
    kit.inspect(curve.mesh, () => ({ name: `f(x) = ${fn.name}`, lines: ['Original function', `Domain shown: [${fmt(d0, 2)}, ${fmt(d1, 2)}]`] }))
    const fLabel = kit.label(`f(x) = ${fn.name}`, { kind: 'note' }).at(V(d1 + 0.1, fn.f(d1) + 0.35))

    // Derivative panel: a glass sheet one unit-depth behind, with its own axes.
    const panel = kit.mesh(new THREE.PlaneGeometry(d1 - d0 + 1.2, 9), kit.mat.fresh(palette.blue, { transparent: true, opacity: 0.08, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }))
    panel.position.set((d0 + d1) / 2, 1.6, DEPTH - 0.02)
    panel.castShadow = false
    const panelMat = panel.material as THREE.MeshPhysicalMaterial
    const panelAxis = kit.rod(kit.mat.matte('#6d7788'), 0.012)
    panelAxis.set(V(d0 - 0.3, 0, DEPTH), V(d1 + 0.3, 0, DEPTH))
    const dPts = sample(fn.d1, d0, d1, 220).map(([x, y]) => V(x, y, DEPTH))
    const dCurve = kit.tube(dPts, 0.045, kit.mat.plastic(palette.amber, 0.3))
    kit.inspect(dCurve.mesh, () => ({ name: `f′(x) = ${fn.d1plain}`, lines: ['Derivative function: the slope of f at each x'] }))
    const dLabel = kit.label("f′(x)", { kind: 'note' }).at(V(d1 + 0.1, fn.d1(d1) + 0.3, DEPTH))
    const marker = kit.sphere(0.085, kit.mat.plastic(palette.amber, 0.2))
    const bar = kit.rod(kit.mat.glow(palette.amber, 0.65), 0.018)
    const link = kit.line(palette.steel, 1.4, { dashed: true, opacity: 0.7 })

    const P = kit.sphere(0.13, kit.mat.plastic(palette.white, 0.18))
    const Q = kit.sphere(0.11, kit.mat.plastic(palette.violet, 0.2))
    const secantMat = kit.mat.fresh(palette.violet, { transparent: true, emissive: new THREE.Color(palette.violet), emissiveIntensity: 0.25 })
    const tangentMat = kit.mat.fresh(palette.amber, { transparent: true, emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.3 })
    const secant = kit.rod(secantMat, 0.024)
    const tangent = kit.rod(tangentMat, 0.03)
    P.name = 'P'
    Q.name = 'Q'
    secant.mesh.name = 'secant'
    tangent.mesh.name = 'tangent'
    marker.name = 'derivativeMarker'
    const run = kit.rod(kit.mat.plastic(palette.blue), 0.02)
    const rise = kit.rod(kit.mat.plastic(palette.rose), 0.02)
    const triGeom = kit.track(new THREE.BufferGeometry())
    triGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
    const tri = kit.mesh(triGeom, kit.mat.glass(palette.amber, 0.28))
    tri.castShadow = false
    const dropX = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.8 })
    const dropY = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.8 })
    const pLabel = kit.label('P', { kind: 'value' })
    const qLabel = kit.label('Q', { kind: 'value' })
    const mLabel = kit.label('', { kind: 'value' })
    const hLabel = kit.label('', { kind: 'value' })

    let current = { x: values.x0, y: fn.f(values.x0), m: fn.d1(values.x0) }
    kit.draggable(P, {
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      move: (p) => kit.setParam('x0', Math.round(Math.min(d1 - 0.05, Math.max(d0 + 0.05, p.x)) * 100) / 100),
    })
    kit.inspect(P, () => ({
      name: 'Point P',
      lines: [`x = ${fmt(current.x, 3)}`, `f(x) = ${fmt(current.y, 4)}`, `slope f′(x) = ${fmt(current.m, 4)}`, 'Drag to move P (pause first).'],
    }))
    kit.inspect(tangent.mesh, () => ({ name: 'Tangent line', lines: [`y = ${fmt(current.m, 3)}(x − ${fmt(current.x, 3)}) + ${fmt(current.y, 3)}`] }))
    const along = (x: number, y: number, m: number, length: number) => {
      const d = new THREE.Vector3(1, m, 0).normalize().multiplyScalar(length)
      return [V(x, y).sub(d), V(x, y).add(d)] as const
    }

    return {
      update({ data }, _values, opts) {
        const { x, y, h } = data
        const m = fn.d1(x)
        current = { x, y, m }
        curve.reveal(data.draw)
        fLabel.show(data.draw > 0.95)
        P.visible = data.P > 0
        P.scale.setScalar(0.13 * Math.max(0.001, data.P))
        P.position.copy(V(x, y))
        pLabel.show(data.P > 0.5).set(`P (${fmt(x, 2)}, ${fmt(y, 2)})`).at(V(x - 0.15, y + 0.42))
        dropX.set(data.P > 0.5 && opts.helpers ? [V(x, y), V(x, 0)] : [])
        dropY.set(data.P > 0.5 && opts.helpers ? [V(x, y), V(0, y)] : [])

        const showQ = h !== null && data.secant > 0
        Q.visible = showQ
        secant.mesh.visible = showQ
        qLabel.show(showQ && Math.abs(h ?? 0) > 0.08)
        hLabel.show(showQ)
        if (showQ && h !== null) {
          const q = fn.f(x + h)
          Q.position.copy(V(x + h, q))
          qLabel.at(V(x + h + 0.12, q - 0.32))
          const slope = (q - y) / h
          const [a, b] = along(x, y, slope, 2.2)
          secant.set(a, b)
          secantMat.opacity = data.secant
          hLabel.set(`h = ${fmt(h, 3)}`).at(V(x + h / 2, Math.min(y, q) - 0.38))
        }
        tangent.mesh.visible = data.tangent > 0
        if (data.tangent > 0) {
          const [a, b] = along(x, y, m, 2.2 * data.tangent)
          tangent.set(a, b)
          tangentMat.opacity = Math.min(1, data.tangent * 1.4)
        }
        mLabel.show(data.tangent > 0.6).set(`slope ${fmt(m, 3)}`).at(along(x, y, m, 2.35)[1])

        const tri3 = data.triangle > 0 && opts.helpers
        run.mesh.visible = rise.mesh.visible = tri.visible = tri3
        if (tri3) {
          const k = data.triangle
          const A = V(x, y),
            B = V(x + k, y),
            C = V(x + k, y + m * k)
          run.set(A, B)
          rise.set(B, C)
          const arr = triGeom.attributes.position.array as Float32Array
          arr.set([A.x, A.y, A.z + 0.001, B.x, B.y, B.z + 0.001, C.x, C.y, C.z + 0.001])
          triGeom.attributes.position.needsUpdate = true
          triGeom.computeBoundingSphere()
          triGeom.computeVertexNormals()
        }

        panel.visible = data.plane > 0
        panelMat.opacity = 0.08 * data.plane
        panelAxis.mesh.visible = data.plane > 0 && opts.helpers
        dCurve.reveal(data.trace)
        dLabel.show(data.trace > 0.98)
        const onPanel = data.plane > 0.2 && data.trace > 0
        marker.visible = bar.mesh.visible = onPanel
        marker.position.copy(V(x, m, DEPTH))
        bar.set(V(x, 0, DEPTH), V(x, m, DEPTH))
        link.set(onPanel && opts.helpers ? [V(x, y), V(x, m, DEPTH)] : [])
      },
    }
  },
}

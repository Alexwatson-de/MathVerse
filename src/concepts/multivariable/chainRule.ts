import * as THREE from 'three'
import { ease, geometric, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { glass, plate, Segments } from './shared'

type R = (x: number) => number
export type ChainPair = {
  name: string
  gPlain: string
  fPlain: string
  hPlain: string
  gTex: string
  fTex: string
  hTex: string
  dgTex: string
  dfTex: (u: string) => string
  dgPlain: string
  dfPlain: string
  g: R
  dg: R
  f: R
  df: R
  x: [number, number]
}

export const chainPairs: ChainPair[] = [
  {
    name: 'g(x) = x², f(u) = sin u',
    gPlain: 'x²',
    fPlain: 'sin u',
    hPlain: 'sin(x²)',
    gTex: 'x^2',
    fTex: '\\sin u',
    hTex: '\\sin(x^2)',
    dgTex: '2x',
    dfTex: (u) => `\\cos(${u})`,
    dgPlain: '2x',
    dfPlain: 'cos u',
    g: (x) => x * x,
    dg: (x) => 2 * x,
    f: Math.sin,
    df: Math.cos,
    x: [-1.8, 1.8],
  },
  {
    name: 'g(x) = 2x + 1, f(u) = u³',
    gPlain: '2x + 1',
    fPlain: 'u³',
    hPlain: '(2x + 1)³',
    gTex: '2x+1',
    fTex: 'u^3',
    hTex: '(2x+1)^3',
    dgTex: '2',
    dfTex: (u) => `3(${u})^2`,
    dgPlain: '2',
    dfPlain: '3u²',
    g: (x) => 2 * x + 1,
    dg: () => 2,
    f: (u) => u ** 3,
    df: (u) => 3 * u * u,
    x: [-1, 0.4],
  },
  {
    name: 'g(x) = sin x, f(u) = eᵘ',
    gPlain: 'sin x',
    fPlain: 'eᵘ',
    hPlain: 'e^(sin x)',
    gTex: '\\sin x',
    fTex: 'e^{u}',
    hTex: 'e^{\\sin x}',
    dgTex: '\\cos x',
    dfTex: (u) => `e^{${u}}`,
    dgPlain: 'cos x',
    dfPlain: 'eᵘ',
    g: Math.sin,
    dg: Math.cos,
    f: Math.exp,
    df: Math.exp,
    x: [-3, 3],
  },
]
export const pairIndex = (v: number) => Math.max(0, Math.min(chainPairs.length - 1, Math.round(v) || 0))
export const DX_MIN = 0.001

/** Value ranges of x, u and y used to scale the three panels. */
export function chainRanges(P: ChainPair) {
  const xs = sample(P.g, P.x[0], P.x[1], 400)
  const u0 = Math.min(...xs.map((p) => p[1])),
    u1 = Math.max(...xs.map((p) => p[1]))
  const ys = sample(P.f, u0, u1, 400)
  const y0 = Math.min(...ys.map((p) => p[1])),
    y1 = Math.max(...ys.map((p) => p[1]))
  return { x: P.x, u: [u0, u1] as [number, number], y: [y0, y1] as [number, number] }
}

export type ChainData = {
  pair: number
  x: number
  dx: number | null
  /** Ghost linkage travel 0..1 and staged bracket highlights 0..3. */
  ghost: number
  prop: number
  ramps: number
  trace: number
  build: number
  comp: number
}

/** Scene layout: x along +X (front rail), u along −Z (floor depth), y along +Y; each panel linearly scaled. */
export function chainLayout(P: ChainPair) {
  const rg = chainRanges(P)
  const Lx = 5,
    Lu = 3.6,
    Ly = 3,
    m = 0.35
  const kx = Lx / (rg.x[1] - rg.x[0]),
    ku = Lu / (rg.u[1] - rg.u[0]),
    ky = Ly / (rg.y[1] - rg.y[0])
  const Dp = Lu + 2 * m
  return {
    rg,
    m,
    kx,
    ku,
    ky,
    Wd: Lx + 2 * m,
    Dp,
    Ht: Ly + 2 * m,
    X: (x: number) => m + (x - rg.x[0]) * kx,
    Z: (u: number) => -(m + (u - rg.u[0]) * ku),
    Y: (y: number) => m + (y - rg.y[0]) * ky,
    Zb: -Dp,
    RAIL: 0.07,
    XR: 0.12,
    ZY: -Dp + 0.12,
    ZX: 0.34,
  }
}

export function chainModel(values: Values) {
  const pi = pairIndex(values.pair)
  const P = chainPairs[pi]
  const [a, b] = P.x
  const x0 = Math.min(b - 0.05, Math.max(a + 0.05, values.x0))
  const dx0 = values.dx0
  const side = x0 + dx0 <= b ? 1 : -1
  const h = (x: number) => P.f(P.g(x))
  const dh = (x: number) => P.df(P.g(x)) * P.dg(x)
  const stages = sequence([
    {
      id: 'machines',
      label: 'Two machines in a row',
      duration: 4,
      simple: 'The input x drives a first machine g, whose output u drives a second machine f. Follow the rods: front rail x → floor curve g → corner rail u → wall curve f → back rail y.',
      math: `u = g(x) = ${P.gPlain} and y = f(u) = ${P.fPlain}, so y = f(g(x)) = ${P.hPlain}. Each machine is its graph on a panel: g on the floor (x across, u in depth), f on the left wall (u in depth, y up).`,
      advanced: 'Composition only needs the outputs of g to lie in the domain of f. Each panel has its own linear scale (see the tick labels), so the drawing keeps the direction of every change but not equal unit lengths.',
      tex: `y = \\textcolor{${palette.rose}}{f}(\\textcolor{${palette.amber}}{g}(\\textcolor{${palette.blue}}{x}))`,
    },
    {
      id: 'drive',
      label: 'Drive the input',
      duration: 6,
      simple: 'Slide x along its rail. The rods push the u slider and then the y slider; the back wall records y against x — the composite function.',
      math: `For every x the linkage computes u = ${P.gPlain}, then y = ${P.fPlain}; the violet curve on the back wall is y = ${P.hPlain}.`,
      advanced: 'The back-wall curve is the projection of the space curve (x, g(x), f(g(x))) onto the x–y plane; its projections onto the floor and side wall are exactly the graphs of g and f.',
      tex: `\\textcolor{${palette.violet}}{y = f(g(x)) = ${P.hTex}}`,
    },
    {
      id: 'nudge',
      label: 'Nudge x by Δx',
      duration: 4,
      simple: 'Move x a little, by Δx. The ghost copy shows the new position: u changes by Δu, and that change moves y by Δy.',
      math: 'Δu = g(x + Δx) − g(x) and Δy = f(u + Δu) − f(u). The coloured bars beside the rails are Δx (blue), Δu (amber) and Δy (rose).',
      advanced: 'The linkage is rigid, so every slider moves at the same moment; the bars light up in order only to follow the chain of cause and effect.',
      tex: `\\textcolor{${palette.blue}}{\\Delta x} \\;\\to\\; \\textcolor{${palette.amber}}{\\Delta u} \\;\\to\\; \\textcolor{${palette.rose}}{\\Delta y}`,
    },
    {
      id: 'rates',
      label: 'Local rates',
      duration: 5,
      simple: 'Each machine stretches small changes by its local steepness, shown by the tangent ramps: g multiplies Δx by g′(x), and f multiplies Δu by f′(u).',
      math: 'Δu ≈ g′(x) Δx and Δy ≈ f′(u) Δu. White beads mark these tangent-line predictions; the ghost pins on the curves show the true values.',
      advanced: 'Differentiability of g at x means g(x + Δx) = g(x) + g′(x)Δx + o(Δx), and likewise for f at u = g(x). The gap between bead and ghost pin is that o(·) remainder.',
      tex: `\\textcolor{${palette.amber}}{\\Delta u \\approx g'(x)\\,\\Delta x},\\qquad \\textcolor{${palette.rose}}{\\Delta y \\approx f'(u)\\,\\Delta u}`,
    },
    {
      id: 'shrink',
      label: 'Shrink Δx',
      duration: 7,
      simple: 'Make the nudge smaller and smaller. The measured ratio Δy/Δx settles on one number: the product of the two local rates.',
      math: 'Δy/Δx = (Δy/Δu)·(Δu/Δx) → f′(u)·g′(x) as Δx → 0. The error readout falls roughly in proportion to Δx.',
      advanced: `Factorising needs Δu ≠ 0; the rigorous proof avoids dividing by Δu by writing f(u + k) − f(u) = (f′(u) + ε(k))k with ε(k) → 0. The animation stops at |Δx| = ${DX_MIN}: the limit is a statement about the trend, not a substitution of 0.`,
      tex: `\\frac{\\Delta y}{\\Delta x} = \\frac{\\Delta y}{\\Delta u}\\cdot\\frac{\\Delta u}{\\Delta x} \\;\\to\\; \\textcolor{${palette.rose}}{f'(u)}\\,\\textcolor{${palette.amber}}{g'(x)}`,
    },
    {
      id: 'composite',
      label: 'Slope of the composite',
      duration: 4,
      view: 'back',
      simple: 'The composite curve on the back wall has a tangent too, and its steepness is exactly the product of the two machine rates.',
      math: `(f∘g)′(x) = f′(g(x))·g′(x), here ${P.dfPlain.replace('u', `(${P.gPlain})`)} · ${P.dgPlain}.`,
      advanced: "This is the chain rule. In Leibniz notation dy/dx = (dy/du)(du/dx); the apparent cancellation is a mnemonic justified by the limit argument, not by algebra of fractions.",
      tex: `(f\\circ g)'(x) = \\textcolor{${palette.rose}}{f'(g(x))}\\cdot\\textcolor{${palette.amber}}{g'(x)}`,
    },
    {
      id: 'sweep',
      label: 'Rates along the way',
      duration: 6,
      simple: 'Drive x across again. Wherever either machine is flat, the whole chain is flat: a zero rate anywhere stops change from passing through.',
      math: '(f∘g)′(x) = 0 wherever g′(x) = 0 or f′(g(x)) = 0. The three ramps tilt with the local rates and the readouts update live.',
      advanced: 'The rule extends to longer chains (multiply all the rates) and to several variables, where rates become Jacobian matrices and the product becomes matrix multiplication.',
      tex: `\\frac{dy}{dx} = \\textcolor{${palette.rose}}{\\frac{dy}{du}}\\,\\textcolor{${palette.amber}}{\\frac{du}{dx}}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const ea = a + 0.02,
    eb = b - 0.02
  const driveKeys: [number, number][] = [
    [S.drive.start, x0],
    [S.drive.start + 1.2, ea],
    [S.drive.start + 4.8, eb],
    [S.drive.end, x0],
  ]
  const sweepKeys: [number, number][] = [
    [S.sweep.start, x0],
    [S.sweep.start + 1.4, ea],
    [S.sweep.start + 4.6, eb],
    [S.sweep.end, x0],
  ]
  const xAt = (t: number) => (t >= S.drive.start && t < S.drive.end ? keyframes(driveKeys, t) : t >= S.sweep.start ? keyframes(sweepKeys, t) : x0)
  const dxAt = (t: number) => {
    if (t < S.nudge.start || t >= S.sweep.start) return null
    if (t < S.shrink.start) return side * dx0
    return side * geometric(dx0, DX_MIN, ease.inOut(phase(t, S.shrink.start + 0.3, S.shrink.end - 0.5)))
  }
  return {
    duration: S.sweep.end,
    stages,
    charts: [
      {
        title: 'Composite and its derivative',
        xLabel: 'x',
        x: xAt,
        series: [
          { label: 'f(g(x))', color: palette.violet, points: sample(h, a, b, 160) },
          { label: "(f∘g)′(x)", color: palette.lime, points: sample(dh, a, b, 160) },
        ],
      },
    ],
    at(t: number) {
      const x = xAt(t)
      const u = P.g(x),
        y = P.f(u)
      const gp = P.dg(x),
        fp = P.df(u),
        prod = fp * gp
      const dx = dxAt(t)
      const values: Readout[] = [
        { label: 'x', value: x, kind: 'model', digits: 4 },
        { label: 'u = g(x)', value: u, kind: 'exact', digits: 4 },
        { label: 'y = f(u)', value: y, kind: 'exact', digits: 4 },
      ]
      if (t >= S.rates.start) {
        const flat = t >= S.sweep.start && Math.abs(prod) < 0.02
        values.push(
          { label: "g′(x)", value: gp, kind: 'exact', digits: 4 },
          { label: "f′(u)", value: fp, kind: 'exact', digits: 4 },
          { label: "f′(g(x))·g′(x)", value: prod, kind: 'exact', digits: 5, emphasis: t >= S.composite.start || flat },
        )
      }
      let tex = `y = f(g(x)) = ${P.hTex}`
      let note = 'Two linked machines: the front slider is x, the corner slider is u = g(x), the back slider is y = f(u).'
      if (dx !== null) {
        const du = P.g(x + dx) - u
        const dy = P.f(u + du) - y
        const ratio = dy / dx
        values.push(
          { label: 'Δx', value: dx, kind: 'model', digits: 4 },
          { label: 'Δu = g(x+Δx) − g(x)', value: du, kind: 'exact', digits: 6 },
          { label: 'Δy = f(u+Δu) − f(u)', value: dy, kind: 'exact', digits: 6 },
          { label: 'Δu/Δx', value: du / dx, kind: 'numerical', digits: 5 },
          { label: 'Δy/Δu', value: du !== 0 ? dy / du : NaN, kind: 'numerical', digits: 5 },
          { label: 'Δy/Δx (measured ratio)', value: ratio, kind: 'numerical', digits: 5, emphasis: t >= S.shrink.start },
        )
        if (t >= S.rates.start) values.push({ label: '|Δy/Δx − f′g′|', value: Math.abs(ratio - prod), kind: 'numerical', digits: 6 })
        if (t < S.rates.start) {
          tex = `\\Delta u = g(${tn(x + dx, 3)}) - g(${tn(x, 3)}) = ${tn(du, 4)},\\quad \\Delta y = ${tn(dy, 4)}`
          note = `Nudging x by ${fmt(dx, 3)} moves u by ${fmt(du, 4)} and y by ${fmt(dy, 4)}.`
        } else if (t < S.shrink.start) {
          tex = `\\Delta u \\approx ${tn(gp, 3)}\\cdot ${tn(dx, 3)} = ${tn(gp * dx, 4)}\\ (\\text{actual } ${tn(du, 4)}),\\quad \\Delta y \\approx ${tn(fp, 3)}\\cdot ${tn(du, 4)} = ${tn(fp * du, 4)}`
          note = `g stretches changes by g′(x) = ${fmt(gp, 3)}; f stretches them by f′(u) = ${fmt(fp, 3)}. Beads show the tangent predictions, ghost pins the true values.`
        } else {
          tex = `\\frac{\\Delta y}{\\Delta x} = ${tn(du !== 0 ? dy / du : NaN, 4)}\\cdot ${tn(du / dx, 4)} = ${tn(ratio, 5)} \\;\\to\\; ${tn(prod, 5)}`
          note = `Δx = ${fmt(dx, 4)}: Δy/Δx = ${fmt(ratio, 5)}, off from f′(u)g′(x) = ${fmt(prod, 5)} by ${fmt(Math.abs(ratio - prod), 6)}.`
        }
      } else if (t >= S.drive.start && t < S.drive.end) {
        tex = `x = ${tn(x, 3)} \\to u = ${tn(u, 3)} \\to y = ${tn(y, 3)}`
        note = `x = ${fmt(x, 2)} → u = g(x) = ${fmt(u, 3)} → y = f(u) = ${fmt(y, 3)}. The back wall records (x, y).`
      } else if (t >= S.sweep.start) {
        tex = `(f\\circ g)'(${tn(x, 2)}) = ${tn(fp, 3)}\\cdot ${tn(gp, 3)} = ${tn(prod, 4)}`
        note =
          Math.abs(gp) < 0.02
            ? `g′(x) ≈ 0 here: the first machine is flat, so nothing passes through — the chain's rate is ${fmt(prod, 3)}.`
            : Math.abs(fp) < 0.02
              ? `f′(u) ≈ 0 here: the second machine is flat at u = ${fmt(u, 3)}, so the composite is flat too.`
              : `Rates multiply: ${fmt(fp, 3)} × ${fmt(gp, 3)} = ${fmt(prod, 4)}.`
      }
      if (t >= S.composite.start && t < S.sweep.start) {
        tex = `(f\\circ g)'(${tn(x, 2)}) = ${P.dfTex(tn(u, 3))}\\cdot ${tn(gp, 3)} = ${tn(fp, 4)}\\cdot ${tn(gp, 4)} = ${tn(prod, 5)}`
        note = `The tangent to the composite on the back wall has slope ${fmt(prod, 5)} = f′(g(x))·g′(x).`
      }
      const data: ChainData = {
        pair: pi,
        x,
        dx,
        ghost: ease.inOut(phase(t, S.nudge.start, S.nudge.start + 1.2)),
        prop: t < S.nudge.start ? 0 : Math.min(3, (t - S.nudge.start - 1.2) / 0.6),
        ramps: ease.out(phase(t, S.rates.start, S.rates.start + 1)),
        trace: t < S.drive.start + 1.2 ? 0 : t < S.drive.start + 4.8 ? (x - a) / (b - a) : 1,
        build: ease.out(phase(t, 0, 2.4)),
        comp: ease.out(phase(t, S.composite.start, S.composite.start + 1)),
      }
      return { values, tex, note, data }
    },
  }
}

export const chainRule: Concept<ChainData> = {
  id: 'chain-rule',
  title: 'The chain rule as linked machines',
  category: 'Calculus',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'See why rates multiply in a composition: a small change Δx passes through g and then f, and Δy/Δx converges to f′(g(x))·g′(x).',
  summary: 'A 3D linkage: a slider on a rail drives a cam follower on the graph of g, whose output slider drives a follower on the graph of f; the back wall traces y = f(g(x)).',
  formula: "(f\\circ g)'(x) = f'(g(x))\\,g'(x)",
  expected: [
    'Every slider and pin sits exactly on its curve: u = g(x), y = f(u), and the back pin at (x, f(g(x))).',
    'The measured ratio Δy/Δx converges to f′(g(x))·g′(x) as Δx shrinks.',
    'Tangent ramps have slopes g′(x), f′(u) and f′(g(x))g′(x) in their panel scales.',
  ],
  related: ['derivative', 'product-rule', 'gradient', 'implicit-differentiation'],
  keywords: [
    'chain rule',
    'composition',
    'composite function',
    'function of a function',
    'nested function',
    'inner function',
    'outer function',
    'linkage',
    'machine',
    'gears',
    'rates multiply',
    'leibniz',
    'dy/dx = dy/du du/dx',
    'differentiation rules',
    'sin x squared',
  ],
  params: [
    { key: 'pair', label: 'Machines', min: 0, max: chainPairs.length - 1, step: 1, value: 0, options: chainPairs.map((p) => p.name), group: 'Functions' },
    { key: 'x0', label: 'Input x (clamped to the rail)', min: -3, max: 3, step: 0.01, value: 1.1, group: 'Input' },
    { key: 'dx0', label: 'Initial nudge Δx', min: 0.05, max: 1, step: 0.01, value: 0.45, group: 'Input' },
  ],
  views: {
    default: { position: [10.4, 6, 6.4], target: [2.3, 1.3, -2.2] },
    floor: { position: [3, 8.8, 3.4], target: [2.9, 0, -2.1] },
    wall: { position: [8, 2.6, -1.9], target: [0, 1.8, -2.2] },
    back: { position: [3.4, 2.4, 6], target: [2.9, 1.8, -4.3] },
  },
  environment: { ground: -0.06, radius: 6.5 },
  rebuild: ['pair'],
  model: chainModel,
  scene(kit, values) {
    const pi = pairIndex(values.pair)
    const P = chainPairs[pi]
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
    const { rg, m, kx, ku, ky, Wd, Dp, Ht, X, Z, Y, Zb, RAIL, XR, ZY, ZX } = chainLayout(P)

    // Panels: dark floor, glass side and back walls with metal frames.
    const floor = kit.box(Wd, 0.06, Dp, plate(kit))
    floor.position.set(Wd / 2, -0.03, -Dp / 2)
    floor.castShadow = false
    const wallMat = glass(kit, '#ffd3e0', 0.07)
    const backMat = glass(kit, '#ddd2ff', 0.07)
    const left = kit.mesh(new THREE.PlaneGeometry(Dp, Ht), wallMat)
    left.rotation.y = Math.PI / 2
    left.position.set(0, Ht / 2, -Dp / 2)
    const back = kit.mesh(new THREE.PlaneGeometry(Wd, Ht), backMat)
    back.position.set(Wd / 2, Ht / 2, Zb)
    left.castShadow = back.castShadow = false
    left.renderOrder = back.renderOrder = 1
    const frame = kit.mat.metal('#6a7484', 0.35)
    const edges: [THREE.Vector3, THREE.Vector3][] = [
      [V(0, 0, 0), V(0, Ht, 0)],
      [V(0, Ht, 0), V(0, Ht, Zb)],
      [V(0, Ht, Zb), V(Wd, Ht, Zb)],
      [V(Wd, Ht, Zb), V(Wd, 0, Zb)],
      [V(0, 0, Zb), V(0, Ht, Zb)],
      [V(Wd, 0, 0), V(Wd, 0, Zb)],
      [V(0, 0, 0), V(Wd, 0, 0)],
    ]
    for (const [p, q] of edges) kit.rod(frame, 0.022).set(p, q)

    // Grid lines at "nice" tick values on each panel (one instanced draw).
    const nice = (lo: number, hi: number) => {
      const raw = (hi - lo) / 5
      const p = 10 ** Math.floor(Math.log10(raw))
      const s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw)! * p
      const out: number[] = []
      for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(+v.toFixed(10))
      return out
    }
    const tx = nice(rg.x[0], rg.x[1]),
      tu = nice(rg.u[0], rg.u[1]),
      ty = nice(rg.y[0], rg.y[1])
    const gridSegs: [THREE.Vector3, THREE.Vector3][] = []
    for (const x of tx) gridSegs.push([V(X(x), 0.004, 0), V(X(x), 0.004, Zb)], [V(X(x), 0, Zb + 0.004), V(X(x), Ht, Zb + 0.004)])
    for (const u of tu) gridSegs.push([V(0, 0.004, Z(u)), V(Wd, 0.004, Z(u))], [V(0.004, 0, Z(u)), V(0.004, Ht, Z(u))])
    for (const y of ty) gridSegs.push([V(0.004, Y(y), 0), V(0.004, Y(y), Zb)], [V(0, Y(y), Zb + 0.004), V(Wd, Y(y), Zb + 0.004)])
    new Segments(kit, kit.mat.matte('#3a4556', 0.8), gridSegs.length, 0.006).set(gridSegs)
    for (const x of tx) kit.label(fmt(x, 2), { kind: 'axis' }).at(V(X(x), 0.02, ZX + 0.45))
    for (const u of tu) kit.label(fmt(u, 2), { kind: 'axis' }).at(V(-0.35, 0.02, Z(u)))
    for (const y of ty) kit.label(fmt(y, 2), { kind: 'axis' }).at(V(-0.2, Y(y), Zb - 0.3))
    kit.label('x', { kind: 'axis' }).at(V(Wd + 0.45, 0.05, ZX))
    kit.label('u', { kind: 'axis' }).at(V(XR, 0.1, Zb - 0.45))
    kit.label('y', { kind: 'axis' }).at(V(XR, Ht + 0.35, ZY))

    // Curves (cams): g on the floor, f on the left wall, composite on the back wall.
    const gPts = sample(P.g, rg.x[0], rg.x[1], 200).map(([x, u]) => V(X(x), RAIL, Z(u)))
    const fPts = sample(P.f, rg.u[0], rg.u[1], 200).map(([u, y]) => V(XR, Y(y), Z(u)))
    const hPts = sample((x) => P.f(P.g(x)), rg.x[0], rg.x[1], 240).map(([x, y]) => V(X(x), Y(y), ZY))
    const gCurve = kit.tube(gPts, 0.04, kit.mat.metal(palette.amber, 0.3))
    const fCurve = kit.tube(fPts, 0.04, kit.mat.metal(palette.rose, 0.3))
    const hCurve = kit.tube(hPts, 0.036, kit.mat.plastic(palette.violet, 0.3))
    gCurve.mesh.name = 'gCurve'
    fCurve.mesh.name = 'fCurve'
    hCurve.mesh.name = 'composite'
    kit.inspect(gCurve.mesh, () => ({ name: `Machine g: u = ${P.gPlain}`, lines: [`g′(x) = ${P.dgPlain}`] }))
    kit.inspect(fCurve.mesh, () => ({ name: `Machine f: y = ${P.fPlain}`, lines: [`f′(u) = ${P.dfPlain}`] }))
    const gName = kit.label(`g: u = ${P.gPlain}`, { kind: 'note' }).at(gPts[gPts.length - 1].clone().add(V(0.35, 0.25, 0)))
    const fName = kit.label(`f: y = ${P.fPlain}`, { kind: 'note' }).at(fPts[fPts.length - 1].clone().add(V(0, 0.35, -0.2)))
    const hName = kit.label(`y = ${P.hPlain}`, { kind: 'note' }).at(V(Wd - 0.6, Ht + 0.25, Zb))

    // Rails and carriages.
    const steel = kit.mat.metal('#aab4c3', 0.25)
    kit.rod(steel, 0.03).set(V(0, RAIL, ZX), V(Wd, RAIL, ZX))
    kit.rod(steel, 0.03).set(V(XR, RAIL, 0.2), V(XR, RAIL, Zb))
    kit.rod(steel, 0.03).set(V(XR, 0, ZY), V(XR, Ht, ZY))
    const body = kit.mat.metal('#3b4350', 0.35)
    const carriage = (cap: string, name: string) => {
      const g = kit.add(new THREE.Group())
      const b = kit.box(0.3, 0.16, 0.3, body, g)
      b.name = name
      const c = kit.box(0.2, 0.05, 0.2, kit.mat.plastic(cap, 0.3), g)
      c.position.y = 0.1
      g.name = name
      return g
    }
    const xC = carriage(palette.blue, 'xCarriage'),
      uC = carriage(palette.amber, 'uCarriage'),
      yC = carriage(palette.rose, 'yCarriage')
    yC.rotation.z = -Math.PI / 2 // cap faces +x, away from the wall
    const pin = (c: string, name: string) => {
      const s = kit.sphere(0.075, kit.mat.plastic(c, 0.2))
      s.name = name
      return s
    }
    const gPin = pin(palette.amber, 'gPin'),
      fPin = pin(palette.rose, 'fPin'),
      hPin = pin(palette.violet, 'hPin')
    const link = kit.mat.metal('#c9d2df', 0.25)
    const rods = [0, 1, 2, 3, 4].map(() => kit.rod(link, 0.017))

    // Ghost linkage at x + Δx.
    const ghostMat = kit.mat.fresh('#e8edf5', { transparent: true, opacity: 0.38, roughness: 0.3, depthWrite: false })
    const gx = kit.box(0.3, 0.16, 0.3, ghostMat),
      gu = kit.box(0.3, 0.16, 0.3, ghostMat),
      gy = kit.box(0.16, 0.3, 0.3, ghostMat)
    const gp = [kit.sphere(0.07, ghostMat), kit.sphere(0.07, ghostMat), kit.sphere(0.07, ghostMat)]
    gp[0].name = 'ghostG'
    const ghostRods = [0, 1, 2, 3, 4].map(() => kit.rod(ghostMat, 0.012))
    // Δ bars beside the rails.
    const barX = kit.rod(kit.mat.glow(palette.blue), 0.04),
      barU = kit.rod(kit.mat.glow(palette.amber), 0.04),
      barY = kit.rod(kit.mat.glow(palette.rose), 0.04)
    barX.mesh.name = 'barX'
    barU.mesh.name = 'barU'
    barY.mesh.name = 'barY'
    const lx = kit.label('', { kind: 'value' }),
      lu = kit.label('', { kind: 'value' }),
      ly = kit.label('', { kind: 'value' })
    const ldx = kit.label('', { kind: 'value' }),
      ldu = kit.label('', { kind: 'value' }),
      ldy = kit.label('', { kind: 'value' })

    // Tangent ramps and tangent-line prediction beads.
    const rampMat = (c: string) => kit.mat.fresh(c, { emissive: new THREE.Color(c), emissiveIntensity: 0.35, transparent: true, opacity: 0.95 })
    const gRamp = kit.rod(rampMat(palette.amber), 0.022),
      fRamp = kit.rod(rampMat(palette.rose), 0.022),
      hRamp = kit.rod(rampMat(palette.violet), 0.022)
    gRamp.mesh.name = 'gRamp'
    fRamp.mesh.name = 'fRamp'
    hRamp.mesh.name = 'hRamp'
    const beadMat = kit.mat.plastic('#ffffff', 0.2)
    const beads = [kit.sphere(0.05, beadMat), kit.sphere(0.05, beadMat), kit.sphere(0.05, beadMat)]
    const lg = kit.label('', { kind: 'value' }),
      lf = kit.label('', { kind: 'value' }),
      lh = kit.label('', { kind: 'value' })

    kit.draggable(xC, {
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -RAIL),
      move: (p) => kit.setParam('x0', Math.round((rg.x[0] + (p.x - m) / kx) * 100) / 100),
    })
    let cur = { x: 0, u: 0, y: 0 }
    kit.inspect(xC, () => ({ name: 'Input slider x', lines: [`x = ${fmt(cur.x, 4)}`, 'Drag along the rail (pause first).'] }))
    kit.inspect(uC, () => ({ name: 'Middle slider u = g(x)', lines: [`u = ${fmt(cur.u, 4)}`] }))
    kit.inspect(yC, () => ({ name: 'Output slider y = f(u)', lines: [`y = ${fmt(cur.y, 4)}`] }))

    const dirG = (x: number) => V(kx, 0, -ku * P.dg(x)).normalize()
    const dirF = (u: number) => V(0, ky * P.df(u), -ku).normalize()
    const dirH = (x: number) => V(kx, ky * P.df(P.g(x)) * P.dg(x), 0).normalize()

    return {
      update({ data: d }, _v, o) {
        const { x } = d
        const u = P.g(x),
          y = P.f(u)
        cur = { x, u, y }
        gCurve.reveal(d.build)
        fCurve.reveal(Math.min(1, d.build * 1.4 - 0.2))
        hCurve.reveal(d.trace)
        hName.show(d.trace > 0.98)
        gName.show(d.build > 0.9)
        fName.show(d.build > 0.9)

        const pX = V(X(x), RAIL, ZX),
          pG = V(X(x), RAIL, Z(u)),
          pU = V(XR, RAIL, Z(u)),
          pF = V(XR, Y(y), Z(u)),
          pY = V(XR, Y(y), ZY),
          pH = V(X(x), Y(y), ZY)
        xC.position.copy(pX)
        uC.position.copy(pU)
        yC.position.copy(pY)
        gPin.position.copy(pG)
        fPin.position.copy(pF)
        hPin.position.copy(pH)
        hPin.visible = d.trace > 0 || d.comp > 0 || d.dx !== null
        const chain = [pX, pG, pU, pF, pY, pH]
        rods.forEach((r, i) => {
          r.set(chain[i], chain[i + 1])
          if (i === 4) r.mesh.visible = hPin.visible
        })
        lx.set(`x = ${fmt(x, 3)}`).at(pX.clone().add(V(0, 0.32, 0.25)))
        lu.set(`u = ${fmt(u, 3)}`).at(pU.clone().add(V(-0.55, 0.28, 0)))
        ly.set(`y = ${fmt(y, 3)}`).at(pY.clone().add(V(-0.5, 0.15, 0)))

        // Ghost linkage and Δ bars.
        const showDx = d.dx !== null
        const dx = (d.dx ?? 0) * d.ghost
        const x2 = x + dx,
          u2 = P.g(x2),
          y2 = P.f(u2)
        const qX = V(X(x2), RAIL, ZX),
          qG = V(X(x2), RAIL, Z(u2)),
          qU = V(XR, RAIL, Z(u2)),
          qF = V(XR, Y(y2), Z(u2)),
          qY = V(XR, Y(y2), ZY),
          qH = V(X(x2), Y(y2), ZY)
        gx.position.copy(qX)
        gu.position.copy(qU)
        gy.position.copy(qY)
        gp[0].position.copy(qG)
        gp[1].position.copy(qF)
        gp[2].position.copy(qH)
        const ghosts = [gx, gu, gy, ...gp]
        ghosts.forEach((g) => (g.visible = showDx && d.ghost > 0))
        const qchain = [qX, qG, qU, qF, qY, qH]
        ghostRods.forEach((r, i) => {
          r.set(qchain[i], qchain[i + 1])
          r.mesh.visible = showDx && d.ghost > 0
        })
        const grow = (k: number) => Math.max(0, Math.min(1, k))
        const kx1 = grow(d.prop),
          ku1 = grow(d.prop - 1),
          ky1 = grow(d.prop - 2)
        barX.set(V(X(x), 0.26, ZX), V(X(x + dx * kx1), 0.26, ZX), 0.04)
        barU.set(V(XR, 0.3, Z(u)), V(XR, 0.3, Z(u + (u2 - u) * ku1)), 0.04)
        barY.set(V(XR + 0.28, Y(y), ZY), V(XR + 0.28, Y(y + (y2 - y) * ky1), ZY), 0.04)
        barX.mesh.visible = showDx && kx1 > 0 && Math.abs(dx) > 1e-9
        barU.mesh.visible = showDx && ku1 > 0 && Math.abs(u2 - u) > 1e-9
        barY.mesh.visible = showDx && ky1 > 0 && Math.abs(y2 - y) > 1e-9
        ldx.show(barX.mesh.visible).set(`Δx = ${fmt(dx, 4)}`).at(V(X(x + dx / 2), 0.62, ZX + 0.1))
        ldu.show(barU.mesh.visible).set(`Δu = ${fmt(u2 - u, 4)}`).at(V(XR + 0.1, 0.62, Z((u + u2) / 2)))
        ldy.show(barY.mesh.visible).set(`Δy = ${fmt(y2 - y, 4)}`).at(V(XR + 0.95, Y((y + y2) / 2), ZY))

        // Tangent ramps (in each panel's own scale) and prediction beads.
        const showR = d.ramps > 0
        const len = 0.85 * d.ramps
        gRamp.set(pG.clone().addScaledVector(dirG(x), -len), pG.clone().addScaledVector(dirG(x), len))
        fRamp.set(pF.clone().addScaledVector(dirF(u), -len), pF.clone().addScaledVector(dirF(u), len))
        gRamp.mesh.visible = fRamp.mesh.visible = showR
        const showH = d.comp > 0
        hRamp.set(pH.clone().addScaledVector(dirH(x), -0.85 * d.comp), pH.clone().addScaledVector(dirH(x), 0.85 * d.comp))
        hRamp.mesh.visible = showH
        lg.show(showR).set(`g′ = ${fmt(P.dg(x), 3)}`).at(pG.clone().addScaledVector(dirG(x), 1.05).add(V(0, 0.22, 0)))
        lf.show(showR).set(`f′ = ${fmt(P.df(u), 3)}`).at(pF.clone().addScaledVector(dirF(u), -1.0).add(V(0.2, 0.1, 0)))
        lh.show(showH).set(`(f∘g)′ = ${fmt(P.df(u) * P.dg(x), 3)}`).at(pH.clone().addScaledVector(dirH(x), 1.0).add(V(0, 0.25, 0.1)))
        const beadOn = showR && showDx && o.helpers
        const du = u2 - u
        beads[0].position.set(X(x2), RAIL, Z(u + P.dg(x) * dx))
        beads[1].position.set(XR, Y(y + P.df(u) * du), Z(u2))
        beads[2].position.set(X(x2), Y(y + P.df(u) * P.dg(x) * dx), ZY)
        beads[0].visible = beads[1].visible = beadOn
        beads[2].visible = beadOn && showH
      },
    }
  },
}

import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { contour, glass, memo, plate as plateMaterial, ramp, rk4, Segments, simplify, type Box, type F2, type P2 } from './shared'
import { GAP, squareToDisk } from './surfaces'

export type CritType = 'minimum' | 'maximum' | 'saddle' | 'inconclusive'
export type CritPoint = { x: number; y: number; label: string; tex: string; ring?: boolean }
export type CritSurface = {
  name: string
  plain: string
  tex: string
  fxPlain: string
  fyPlain: string
  fxTex: string
  fyTex: string
  dTex: string
  dPlain: string
  f: F2
  fx: F2
  fy: F2
  fxx: F2
  fxy: F2
  fyy: F2
  /** Box domain [−hx, hx] × [−hy, hy], or a disk of radius hx when `disk`. */
  hx: number
  hy: number
  disk: boolean
  z: [number, number]
  /** Exact critical points (for a circle of critical points, one representative with ring = true). */
  crit: CritPoint[]
  ring?: number
  /** What is actually true at the degenerate points (the test cannot say). */
  truth?: string
  flowT: number
}

const PI2 = Math.PI / 2
export const critSurfaces: CritSurface[] = [
  {
    name: 'x³ − 3x + y² (minimum + saddle)',
    plain: 'x³ − 3x + y²',
    tex: 'x^3-3x+y^2',
    fxPlain: '3x² − 3',
    fyPlain: '2y',
    fxTex: '3x^2-3',
    fyTex: '2y',
    dTex: '(6x)(2) - 0^2 = 12x',
    dPlain: '(6x)(2) − 0² = 12x',
    f: (x, y) => x ** 3 - 3 * x + y * y,
    fx: (x) => 3 * x * x - 3,
    fy: (_x, y) => 2 * y,
    fxx: (x) => 6 * x,
    fxy: () => 0,
    fyy: () => 2,
    hx: 2,
    hy: 1.3,
    disk: false,
    z: [-2, 2 + 1.69],
    crit: [
      { x: 1, y: 0, label: '(1, 0)', tex: '(1,0)' },
      { x: -1, y: 0, label: '(−1, 0)', tex: '(-1,0)' },
    ],
    flowT: 2.5,
  },
  {
    name: '(x² + y² − 1)² (peak in a ring of minima)',
    plain: '(x² + y² − 1)²',
    tex: '(x^2+y^2-1)^2',
    fxPlain: '4x(x² + y² − 1)',
    fyPlain: '4y(x² + y² − 1)',
    fxTex: '4x(x^2+y^2-1)',
    fyTex: '4y(x^2+y^2-1)',
    dTex: '16(r^2-1)(3r^2-1)',
    dPlain: '16(r² − 1)(3r² − 1) with r² = x² + y²',
    f: (x, y) => (x * x + y * y - 1) ** 2,
    fx: (x, y) => 4 * x * (x * x + y * y - 1),
    fy: (x, y) => 4 * y * (x * x + y * y - 1),
    fxx: (x, y) => 4 * (x * x + y * y - 1) + 8 * x * x,
    fxy: (x, y) => 8 * x * y,
    fyy: (x, y) => 4 * (x * x + y * y - 1) + 8 * y * y,
    hx: 1.6,
    hy: 1.6,
    disk: true,
    z: [0, (1.6 * 1.6 - 1) ** 2],
    crit: [
      { x: 0, y: 0, label: '(0, 0)', tex: '(0,0)' },
      { x: 1, y: 0, label: 'ring r = 1', tex: '(1,0)', ring: true },
    ],
    ring: 1,
    truth: 'Every point of the circle r = 1 is a (non-strict) minimum, because f = (r² − 1)² ≥ 0 = f there.',
    flowT: 1.2,
  },
  {
    name: 'sin x · sin y (two peaks, two pits, a saddle)',
    plain: 'sin x · sin y',
    tex: '\\sin x\\sin y',
    fxPlain: 'cos x · sin y',
    fyPlain: 'sin x · cos y',
    fxTex: '\\cos x\\sin y',
    fyTex: '\\sin x\\cos y',
    dTex: '\\sin^2x\\sin^2y-\\cos^2x\\cos^2y',
    dPlain: 'sin²x sin²y − cos²x cos²y',
    f: (x, y) => Math.sin(x) * Math.sin(y),
    fx: (x, y) => Math.cos(x) * Math.sin(y),
    fy: (x, y) => Math.sin(x) * Math.cos(y),
    fxx: (x, y) => -Math.sin(x) * Math.sin(y),
    fxy: (x, y) => Math.cos(x) * Math.cos(y),
    fyy: (x, y) => -Math.sin(x) * Math.sin(y),
    hx: 2.7,
    hy: 2.7,
    disk: false,
    z: [-1, 1],
    crit: [
      { x: 0, y: 0, label: '(0, 0)', tex: '(0,0)' },
      { x: PI2, y: PI2, label: '(π/2, π/2)', tex: '(\\tfrac{\\pi}{2},\\tfrac{\\pi}{2})' },
      { x: -PI2, y: -PI2, label: '(−π/2, −π/2)', tex: '(-\\tfrac{\\pi}{2},-\\tfrac{\\pi}{2})' },
      { x: PI2, y: -PI2, label: '(π/2, −π/2)', tex: '(\\tfrac{\\pi}{2},-\\tfrac{\\pi}{2})' },
      { x: -PI2, y: PI2, label: '(−π/2, π/2)', tex: '(-\\tfrac{\\pi}{2},\\tfrac{\\pi}{2})' },
    ],
    flowT: 5,
  },
  {
    name: 'Monkey saddle x³ − 3xy² (degenerate)',
    plain: 'x³ − 3xy²',
    tex: 'x^3-3xy^2',
    fxPlain: '3x² − 3y²',
    fyPlain: '−6xy',
    fxTex: '3x^2-3y^2',
    fyTex: '-6xy',
    dTex: '(6x)(-6x)-(-6y)^2 = -36(x^2+y^2)',
    dPlain: '(6x)(−6x) − (−6y)² = −36(x² + y²)',
    f: (x, y) => x ** 3 - 3 * x * y * y,
    fx: (x, y) => 3 * x * x - 3 * y * y,
    fy: (x, y) => -6 * x * y,
    fxx: (x) => 6 * x,
    fxy: (_x, y) => -6 * y,
    fyy: (x) => -6 * x,
    hx: 1.25,
    hy: 1.25,
    disk: true,
    z: [-(1.25 ** 3), 1.25 ** 3],
    crit: [{ x: 0, y: 0, label: '(0, 0)', tex: '(0,0)' }],
    truth: 'The origin is neither a maximum nor a minimum: f = r³ cos 3φ takes both signs arbitrarily close to it (three valleys, three ridges).',
    flowT: 1.6,
  },
]

export const critIndex = (v: number) => Math.max(0, Math.min(critSurfaces.length - 1, Math.round(v) || 0))

/** Second-derivative test. */
export function classify(fxx: number, fyy: number, fxy: number, tol = 1e-9): CritType {
  const D = fxx * fyy - fxy * fxy
  if (D > tol) return fxx > 0 ? 'minimum' : 'maximum'
  if (D < -tol) return 'saddle'
  return 'inconclusive'
}
export const typeColor: Record<CritType, string> = { minimum: palette.blue, maximum: palette.rose, saddle: palette.amber, inconclusive: palette.violet }
const regionColor = { bowl: new THREE.Color('#3f7fd0'), dome: new THREE.Color('#cf5a80'), saddle: new THREE.Color('#d39246') }

export function analyse(s: CritSurface) {
  return s.crit.map((p) => {
    const fxx = s.fxx(p.x, p.y),
      fyy = s.fyy(p.x, p.y),
      fxy = s.fxy(p.x, p.y)
    // Hessian eigen-decomposition (symmetric 2×2).
    const m = (fxx + fyy) / 2,
      r = Math.hypot((fxx - fyy) / 2, fxy)
    const l1 = m + r,
      l2 = m - r
    const e1: P2 = Math.abs(fxy) > 1e-12 ? norm([fxy, l1 - fxx]) : fxx >= fyy ? [1, 0] : [0, 1]
    const e2: P2 = [-e1[1], e1[0]]
    return { ...p, f: s.f(p.x, p.y), fx: s.fx(p.x, p.y), fy: s.fy(p.x, p.y), fxx, fyy, fxy, D: fxx * fyy - fxy * fxy, type: classify(fxx, fyy, fxy), eig: [l1, l2] as P2, vec: [e1, e2] as [P2, P2] }
  })
}
const norm = (v: P2): P2 => {
  const n = Math.hypot(v[0], v[1])
  return [v[0] / n, v[1] / n]
}

export function critMapping(s: CritSurface) {
  const S = 3 / Math.max(s.hx, s.hy)
  const zs = Math.min(1, 4.6 / (S * (s.z[1] - s.z[0])))
  const zmin = s.z[0]
  return {
    S,
    zs,
    W: (x: number, y: number, z: number) => new THREE.Vector3(S * x, S * zs * (z - zmin) + GAP, -S * y),
    F: (x: number, y: number, lift = 0) => new THREE.Vector3(S * x, lift, -S * y),
  }
}
export const inside = (s: CritSurface, x: number, y: number) => (s.disk ? x * x + y * y <= s.hx * s.hx * 1.000001 : Math.abs(x) <= s.hx + 1e-9 && Math.abs(y) <= s.hy + 1e-9)
const boxOf = (s: CritSurface): Box => ({ x: [-s.hx, s.hx], y: [-s.hy, s.hy] })

export type Walker = { pts: P2[]; up: boolean }
export const FLOW_STEPS = 400

/** Gradient-flow paths r′ = ∓∇f from fixed seeds, precomputed with RK4 on a fixed step. */
export function walkers(s: CritSurface): Walker[] {
  const dt = s.flowT / FLOW_STEPS
  const out: Walker[] = []
  const seeds = (n: number, k: number, offset: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n + offset
      return [k * s.hx * Math.cos(a), k * (s.disk ? s.hx : s.hy) * Math.sin(a)] as P2
    })
  const keep = (x: number, y: number) => inside(s, x, y)
  for (const [seedSet, up] of [
    [seeds(10, 0.8, 0.31), false],
    [seeds(6, 0.42, 0.12), true],
  ] as const)
    for (const p of seedSet) {
      const sign = up ? 1 : -1
      out.push({ pts: rk4((x, y) => [sign * s.fx(x, y), sign * s.fy(x, y)], p, dt, FLOW_STEPS, keep), up })
    }
  return out
}
export function walkerAt(w: Walker, tau: number): P2 {
  const u = Math.max(0, Math.min(1, tau)) * FLOW_STEPS
  const i = Math.min(w.pts.length - 1, Math.floor(u))
  if (i >= w.pts.length - 1) return w.pts[w.pts.length - 1]
  const k = u - i
  return [w.pts[i][0] + (w.pts[i + 1][0] - w.pts[i][0]) * k, w.pts[i][1] + (w.pts[i + 1][1] - w.pts[i][1]) * k]
}

export type CritData = {
  fn: number
  field: number
  markers: number
  planes: number
  slices: number
  focus: number
  map: number
  tau: number | null
  paths: Walker[]
}

const article = (t: CritType) => (t === 'inconclusive' ? 'D = 0: inconclusive' : t)
const plural: Record<CritType, [string, string]> = {
  minimum: ['minimum', 'minima'],
  maximum: ['maximum', 'maxima'],
  saddle: ['saddle', 'saddles'],
  inconclusive: ['degenerate point', 'degenerate points'],
}
/** "1 minimum · 1 saddle" for the isolated critical points (a ring of points is reported separately). */
export function countTypes(pts: { type: CritType; ring?: boolean }[]) {
  return (['minimum', 'maximum', 'saddle', 'inconclusive'] as CritType[])
    .map((t) => [t, pts.filter((p) => p.type === t && !p.ring).length] as const)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${n} ${plural[t][n > 1 ? 1 : 0]}`)
    .join(' · ')
}

export function critModel(values: Values) {
  const fi = critIndex(values.fn)
  const s = critSurfaces[fi]
  const pts = analyse(s)
  const { zs } = critMapping(s)
  const paths = walkers(s)
  const dt = s.flowT / FLOW_STEPS
  const counts = countTypes(pts)
  const list = pts.map((p) => `${p.ring ? 'the circle x² + y² = 1' : p.label}`).join(', ')
  const stages = sequence([
    {
      id: 'landscape',
      label: 'A landscape with flat spots',
      duration: 3,
      simple: 'Peaks, pits and mountain passes are all places where the ground is momentarily flat. We will find them and then tell them apart.',
      math: `z = f(x, y) = ${s.plain}. A critical point is where both partial derivatives vanish: f_x = f_y = 0.`,
      advanced: `${zs < 1 ? `Heights are drawn at ×${fmt(zs, 2)} vertical scale so the whole surface fits; this keeps horizontal planes horizontal and does not move critical points. ` : 'Heights are drawn at true scale. '}Interior extrema of a differentiable function can only occur at critical points (Fermat's theorem in two variables).`,
      tex: `\\textcolor{${palette.teal}}{z = f(x,y) = ${s.tex}}`,
    },
    {
      id: 'field',
      label: 'Where the gradient vanishes',
      duration: 5,
      view: 'high',
      simple: 'The lime arrows on the floor point uphill, longer where the ground is steeper. Where they shrink to nothing the ground is flat: those are the critical points, marked in colour.',
      math: `∇f = (${s.fxPlain}, ${s.fyPlain}). Solving f_x = 0 and f_y = 0 exactly gives ${list}.`,
      advanced: 'The arrows are drawn on a regular grid at a fixed scale proportional to |∇f|. The critical points are solved analytically, not read off the picture; the arrow field only corroborates them (and a Newton search over the domain finds no others).',
      tex: `\\textcolor{${palette.lime}}{\\nabla f} = (f_x,\\ f_y) = (0,\\ 0)`,
    },
    {
      id: 'planes',
      label: 'Horizontal tangent planes',
      duration: 4,
      simple: 'At every critical point the tangent plane is perfectly level, whether it is a peak, a pit or a pass. So flatness alone cannot tell them apart.',
      math: 'Tangent plane at (a, b): z = f(a, b) + f_x(a, b)(x − a) + f_y(a, b)(y − b) = f(a, b), because both partial derivatives are 0.',
      advanced: 'The first-order Taylor term vanishes at a critical point, so the type is decided by the second-order term ½[f_xx Δx² + 2 f_xy Δx Δy + f_yy Δy²] — a quadratic form whose matrix is the Hessian.',
      tex: `z = f(a,b) + \\textcolor{${palette.lime}}{0}\\,(x-a) + \\textcolor{${palette.lime}}{0}\\,(y-b)`,
    },
    {
      id: 'hessian',
      label: 'Second-derivative test',
      duration: 7,
      view: 'close',
      simple: 'Look at how the surface bends through each flat point. Blue slices bend up, rose slices bend down. Both up: a pit (minimum). Both down: a peak (maximum). One of each: a pass (saddle).',
      math: 'Hessian H = [f_xx f_xy; f_xy f_yy], D = det H = f_xx f_yy − f_xy². D > 0 and f_xx > 0: minimum. D > 0 and f_xx < 0: maximum. D < 0: saddle. D = 0: inconclusive.',
      advanced: 'The two slices follow the eigenvectors of H; their curvatures at the point are the eigenvalues λ₁, λ₂, with λ₁λ₂ = D. D > 0 means equal signs (definite form), D < 0 opposite signs (indefinite). When D = 0 the quadratic term vanishes along a direction (violet slice) and higher-order terms decide.',
      tex: `D = \\textcolor{${palette.blue}}{f_{xx}}\\,\\textcolor{${palette.blue}}{f_{yy}} - \\textcolor{${palette.rose}}{f_{xy}^2}`,
    },
    {
      id: 'map',
      label: 'Curvature map',
      duration: 4.5,
      simple: 'Paint the whole surface by how it bends: blue where it is bowl-shaped, rose where it is dome-shaped, amber where it is saddle-shaped. Each critical point takes the colour of its region.',
      math: `Colour = type of the Hessian at every point. Here D(x, y) = ${s.dPlain}; the white curve is D = 0.`,
      advanced: 'The Hessian type is defined at every point, but it classifies a point as an extremum only where ∇f = 0. Along the white parabolic curve D = 0 the surface is locally cylindrical; a critical point lying on it (as the ring here, if present) needs a higher-order or direct argument.',
      tex: `\\textcolor{${palette.blue}}{D>0,\\,f_{xx}>0}\\quad \\textcolor{${palette.rose}}{D>0,\\,f_{xx}<0}\\quad \\textcolor{${palette.amber}}{D<0}`,
    },
    {
      id: 'flow',
      label: 'Gradient flow',
      duration: 9,
      view: 'high',
      simple: 'Release balls on the surface. Blue balls always move straight downhill, rose balls straight uphill. They slow down as the ground flattens: blue balls settle in pits, rose balls on peaks, and passes only deflect them.',
      math: 'Descent: r′(τ) = −∇f(r). Ascent: r′(τ) = +∇f(r). Along a descent path df/dτ = ∇f · r′ = −|∇f|² ≤ 0, so the height always decreases (chart).',
      advanced: `Paths are computed once with fixed-step RK4 (Δτ = ${fmt(dt, 4)}, ${FLOW_STEPS} steps) and interpolated, so scrubbing is exact and reproducible. Minima attract descent, maxima repel it, and saddles have one attracting and one repelling direction: a ball exactly on the attracting direction would stop at the saddle. Balls stop at the domain boundary.`,
      tex: `\\frac{d\\vec r}{d\\tau} = \\textcolor{${palette.blue}}{-\\nabla f},\\qquad \\frac{df}{d\\tau} = -|\\nabla f|^2 \\le 0`,
    },
    {
      id: 'summary',
      label: 'Summary',
      duration: 3.5,
      view: 'default',
      simple: 'Flat spots are found with first derivatives and told apart with second derivatives — or by watching which way balls roll.',
      math: `${s.plain}: ${pts.map((p) => `${p.label} ${p.type === 'inconclusive' ? 'degenerate (D = 0)' : p.type}`).join('; ')}.`,
      advanced: `The test is local: it says nothing about the boundary of the domain or about global extrema. ${s.truth ?? 'All critical points here are non-degenerate (D ≠ 0), so the test decides every one of them.'}`,
      tex: `\\nabla f = 0,\\quad D = f_{xx}f_{yy}-f_{xy}^2`,
    },
  ])
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const descending = paths.filter((w) => !w.up)
  const minima = pts.filter((p) => p.type === 'minimum')
  return {
    duration: S.summary.end,
    stages,
    charts: [
      {
        title: 'Height along descending balls',
        xLabel: 'flow time τ',
        x: (t: number) => s.flowT * phase(t, S.flow.start + 0.4, S.flow.end - 0.6),
        series: descending.slice(0, 3).map((w, i) => ({
          label: `ball ${i + 1}`,
          color: ['#9fd2ff', '#63b4ff', '#3c7fd6'][i],
          points: w.pts.filter((_, k) => k % 8 === 0).map((p, k) => [k * 8 * dt, s.f(p[0], p[1])] as [number, number]),
        })),
      },
    ],
    at(t: number) {
      const values: Readout[] = []
      const field = ease.out(phase(t, S.field.start, S.field.start + 2))
      const markers = ease.out(phase(t, S.field.start + 2.4, S.field.start + 3.4))
      const focus = t >= S.hessian.start && t < S.hessian.end ? Math.min(pts.length - 1, Math.floor(phase(t, S.hessian.start + 0.4, S.hessian.end - 0.2) * pts.length)) : -1
      const map = t < S.map.start ? 0 : t < S.flow.start ? ease.inOut(phase(t, S.map.start, S.map.start + 1.5)) : 1 - ease.inOut(phase(t, S.flow.start, S.flow.start + 1))
      const tau = t >= S.flow.start ? phase(t, S.flow.start + 0.4, S.flow.end - 0.6) : null
      if (zs < 1) values.push({ label: 'Vertical drawing scale', value: `×${fmt(zs, 2)}`, kind: 'model' })
      if (t >= S.field.start + 2.4) values.push({ label: 'Critical points', value: counts + (s.ring ? ' + a circle of degenerate points' : ''), kind: 'exact' })
      let tex = `f(x,y) = ${s.tex}`
      let note = 'A smooth landscape: find the places where it is flat.'
      if (t >= S.field.start && t < S.planes.start) {
        tex = `\\nabla f = (${s.fxTex},\\ ${s.fyTex}) = (0,\\ 0)`
        note = markers > 0 ? `∇f = 0 exactly at ${list}. The arrows shrink to nothing there.` : 'Lime arrows: the gradient, pointing uphill. Look for where they vanish.'
      } else if (t >= S.planes.start && t < S.hessian.start) {
        tex = pts.map((p) => `f${p.tex} = ${tn(p.f, 3)}`).join(',\\ ')
        note = 'Each glass plane is horizontal: z = f(a, b). Peak, pit and pass all look the same to first order.'
      } else if (focus >= 0) {
        const p = pts[focus]
        tex = `D${p.tex} = (${tn(p.fxx, 3)})(${tn(p.fyy, 3)}) - (${tn(p.fxy, 3)})^2 = ${tn(p.D, 3)}`
        values.push(
          { label: 'Point (a, b)', value: p.label, kind: 'exact' },
          { label: 'f_xx', value: p.fxx, kind: 'exact', digits: 4 },
          { label: 'f_yy', value: p.fyy, kind: 'exact', digits: 4 },
          { label: 'f_xy', value: p.fxy, kind: 'exact', digits: 4 },
          { label: 'D = f_xx f_yy − f_xy²', value: p.D, kind: 'exact', digits: 4, emphasis: true },
          { label: 'Hessian eigenvalues', value: `${fmt(p.eig[0], 3)}, ${fmt(p.eig[1], 3)}`, kind: 'exact' },
          { label: 'Classification', value: article(p.type), kind: 'exact', emphasis: true },
        )
        note =
          p.type === 'inconclusive'
            ? `${p.label}: D = 0, the test is silent. ${s.truth ?? ''}`
            : `${p.label}: D = ${fmt(p.D, 3)} ${p.D > 0 ? `> 0 and f_xx = ${fmt(p.fxx, 3)} ${p.fxx > 0 ? '> 0' : '< 0'}` : '< 0'} → ${p.type}. ${p.type === 'saddle' ? 'One slice bends up, the other down.' : p.type === 'minimum' ? 'Both slices bend up.' : 'Both slices bend down.'}`
      } else if (t >= S.map.start && t < S.flow.start) {
        tex = `D(x,y) = ${s.dTex}`
        note = 'Blue: bowl-shaped (D > 0, f_xx > 0). Rose: dome-shaped (D > 0, f_xx < 0). Amber: saddle-shaped (D < 0). White: D = 0.'
      } else if (tau !== null && t < S.summary.start) {
        const w = descending[0]
        const [x, y] = walkerAt(w, tau)
        const arrived = descending.filter((d) => {
          const [a, b] = walkerAt(d, tau)
          return minima.some((m) => Math.hypot(a - m.x, b - m.y) < 0.05) || (s.ring !== undefined && Math.abs(Math.hypot(a, b) - s.ring) < 0.02)
        }).length
        values.push(
          { label: 'Flow time τ', value: tau * s.flowT, kind: 'simulation', digits: 3 },
          { label: 'Ball 1: f', value: s.f(x, y), kind: 'simulation', digits: 4 },
          { label: 'Ball 1: |∇f|', value: Math.hypot(s.fx(x, y), s.fy(x, y)), kind: 'simulation', digits: 4 },
          { label: 'Blue balls settled in a minimum', value: `${arrived} of ${descending.length}`, kind: 'simulation' },
        )
        tex = `\\tau = ${tn(tau * s.flowT, 3)}:\\ f(\\text{ball 1}) = ${tn(s.f(x, y), 4)}`
        note = `Blue balls roll downhill along −∇f, rose balls climb along +∇f. ${arrived} of ${descending.length} blue balls have settled in a minimum; the others leave the drawn domain or are still moving.`
      } else if (t >= S.summary.start) {
        tex = pts.map((p) => `${p.tex}\\ \\textcolor{${typeColor[p.type]}}{\\text{${p.type === 'inconclusive' ? 'degenerate' : p.type}}}`).join(',\\ ')
        note = `${counts}${s.ring ? ', plus a circle of degenerate minima' : ''}. ${s.truth ?? 'The second-derivative test decides every point here.'}`
      }
      const data: CritData = {
        fn: fi,
        field,
        markers,
        planes: ease.out(phase(t, S.planes.start, S.planes.start + 1.2)) * (1 - phase(t, S.map.start, S.map.start + 0.8)),
        slices: ease.inOut(phase(t, S.hessian.start, S.hessian.start + 1.4)),
        focus,
        map,
        tau,
        paths,
      }
      return { values, tex, note, data }
    },
  }
}

export const criticalPoints: Concept<CritData> = {
  id: 'critical-points',
  title: 'Critical points and the second-derivative test',
  category: 'Multivariable Mathematics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'Find where ∇f = 0 on a surface, classify each point with the Hessian determinant D = f_xx f_yy − f_xy², and confirm the classification with gradient-flow balls.',
  summary: 'Gradient arrows vanish at analytic critical points; horizontal tangent planes, curvature slices along Hessian eigenvectors, a curvature-type map and balls rolling along ±∇f show minima, maxima and saddles.',
  formula: 'D = f_{xx}f_{yy} - f_{xy}^2',
  expected: [
    'Markers sit exactly at the analytic solutions of f_x = f_y = 0.',
    'Tangent planes at critical points are horizontal.',
    'x³ − 3x + y²: minimum at (1, 0) with D = 12, saddle at (−1, 0) with D = −12.',
    'f decreases monotonically along every descent path.',
  ],
  related: ['gradient', 'extrema', 'derivative'],
  keywords: [
    'critical point',
    'critical points',
    'stationary point',
    'second derivative test',
    'second-derivative test',
    'hessian',
    'hessian determinant',
    'saddle point',
    'saddle',
    'local maximum',
    'local minimum',
    'extrema',
    'optimization',
    'gradient descent',
    'gradient flow',
    'steepest descent',
    'monkey saddle',
    'mexican hat',
    'multivariable',
    'two variables',
  ],
  params: [{ key: 'fn', label: 'Surface', min: 0, max: critSurfaces.length - 1, step: 1, value: 0, options: critSurfaces.map((s) => s.name), group: 'Surface' }],
  views: {
    default: { position: [7.6, 6.6, 8.4], target: [0, 1.5, 0] },
    high: { position: [3.2, 11.2, 7], target: [0, 0.6, 0] },
    close: { position: [3.4, 6, 9.6], target: [0, 1.9, 0] },
  },
  environment: { ground: -0.09, radius: 6 },
  rebuild: ['fn'],
  model: critModel,
  scene(kit, values) {
    const fi = critIndex(values.fn)
    const s = critSurfaces[fi]
    const pts = analyse(s)
    const { S, zs, W, F } = critMapping(s)
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
    const zr = s.z
    const height = (z: number) => ramp((z - zr[0]) / (zr[1] - zr[0]))
    const topY = W(0, 0, zr[1]).y
    const hy = s.disk ? s.hx : s.hy

    // Floor plate.
    const plateMat = plateMaterial(kit)
    const rimMat = kit.mat.metal('#6a7484', 0.32)
    if (s.disk) {
      const r = S * s.hx + 0.45
      const plate = kit.mesh(new THREE.CylinderGeometry(r, r * 1.01, 0.08, kit.high ? 128 : 64), plateMat)
      plate.position.y = -0.04
      plate.castShadow = false
      const rim = kit.mesh(new THREE.TorusGeometry(r, 0.03, 12, kit.high ? 160 : 80), rimMat)
      rim.rotation.x = Math.PI / 2
    } else {
      const w = 2 * S * s.hx + 0.9,
        d = 2 * S * s.hy + 0.9
      const plate = kit.box(w, 0.08, d, plateMat)
      plate.position.y = -0.04
      plate.castShadow = false
      const c = [V(-w / 2, 0, -d / 2), V(w / 2, 0, -d / 2), V(w / 2, 0, d / 2), V(-w / 2, 0, d / 2)]
      c.forEach((p, i) => kit.rod(rimMat, 0.03).set(p, c[(i + 1) % 4]))
    }
    const axisMat = kit.mat.matte('#8c96a8', 0.6)
    const ex = S * s.hx + 0.45,
      ey = S * hy + 0.45
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(-ex - 0.1, 0.012, 0), V(ex + 0.55, 0.012, 0))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(0, 0.012, ey + 0.1), V(0, 0.012, -ey - 0.55))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(0, 0, 0), V(0, topY + 0.6, 0))
    kit.label('x', { kind: 'axis' }).at(V(ex + 0.85, 0.02, 0))
    kit.label('y', { kind: 'axis' }).at(V(0, 0.02, -ey - 0.85))
    kit.label(zs < 1 ? `z (×${fmt(zs, 2)})` : 'z', { kind: 'axis' }).at(V(0, topY + 0.85, 0))

    // Surface, coloured by height or (blended) by Hessian type.
    let blend = 0
    const toMath = (u: number, v: number): [number, number] => {
      if (!s.disk) return [u, v]
      const [a, b] = squareToDisk(u / s.hx, v / s.hx)
      return [a * s.hx, b * s.hx]
    }
    const tmp = new THREE.Color()
    const colour = (X: number, _Y: number, Z: number) => {
      const x = X / S,
        y = -Z / S
      const c = height(s.f(x, y))
      if (blend <= 0) return c
      const fxx = s.fxx(x, y),
        D = fxx * s.fyy(x, y) - s.fxy(x, y) ** 2
      tmp.copy(D < 0 ? regionColor.saddle : fxx > 0 ? regionColor.bowl : regionColor.dome)
      return c.lerp(tmp, blend)
    }
    const surf = kit.surface(
      (u, v) => {
        const [x, y] = toMath(u, v)
        const p = W(x, y, s.f(x, y))
        return [p.x, p.y, p.z]
      },
      { u: [-s.hx, s.hx], v: [-hy, hy], nu: kit.high ? 120 : 64, nv: kit.high ? 120 : 64, grid: s.hx <= 1.6 ? 4 : 2, gridCoord: toMath, color: colour },
    )
    surf.mesh.name = 'surface'
    const setBlend = memo((k: number) => {
      blend = k
      surf.set()
    })
    kit.inspect(surf.mesh, () => ({ name: `z = ${s.plain}`, lines: [`∇f = (${s.fxPlain}, ${s.fyPlain})`, `D = f_xx f_yy − f_xy²`, zs < 1 ? `Vertical scale ×${fmt(zs, 2)}` : 'True vertical scale'] }))

    // Gradient field on the floor: instanced shafts and heads.
    const grid: P2[] = []
    const n = 15
    const step = (2 * Math.max(s.hx, hy)) / (n - 1)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = -s.hx + i * step,
          y = -hy + j * step
        if (Math.abs(x) <= s.hx + 1e-9 && Math.abs(y) <= hy + 1e-9 && inside(s, x, y)) grid.push([x, y])
      }
    let gmax = 1e-9
    for (const [x, y] of grid) gmax = Math.max(gmax, Math.hypot(s.fx(x, y), s.fy(x, y)))
    const fieldMat = kit.mat.plastic('#ffffff', 0.4)
    const shafts = kit.instanced('cylinder', fieldMat, grid.length)
    const heads = kit.instanced('cone', fieldMat, grid.length)
    shafts.name = 'gradientField'
    shafts.castShadow = heads.castShadow = false
    const dim = new THREE.Color('#3d4a2a'),
      bright = new THREE.Color(palette.lime)
    grid.forEach(([x, y], i) => {
      const c = dim.clone().lerp(bright, Math.sqrt(Math.hypot(s.fx(x, y), s.fy(x, y)) / gmax))
      shafts.setColorAt(i, c)
      heads.setColorAt(i, c)
    })
    const q = new THREE.Quaternion(),
      mtx = new THREE.Matrix4(),
      UP = V(0, 1, 0)
    const setField = memo((k: number) => {
      grid.forEach(([x, y], i) => {
        const gx = s.fx(x, y),
          gy = s.fy(x, y),
          g = Math.hypot(gx, gy)
        const len = S * step * 0.82 * (g / gmax) * k
        const a = F(x, y, 0.05)
        if (len < 1e-4) {
          mtx.makeScale(0, 0, 0)
          shafts.setMatrixAt(i, mtx)
          heads.setMatrixAt(i, mtx)
          return
        }
        const d = V(gx, 0, -gy).normalize()
        q.setFromUnitVectors(UP, d)
        const head = Math.min(0.13, len * 0.4)
        mtx.compose(a.clone().addScaledVector(d, (len - head) / 2), q, V(0.016, len - head, 0.016))
        shafts.setMatrixAt(i, mtx)
        mtx.compose(a.clone().addScaledVector(d, len - head / 2), q, V(head * 0.42, head, head * 0.42))
        heads.setMatrixAt(i, mtx)
      })
      shafts.count = heads.count = grid.length
      shafts.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true
    })
    if (shafts.instanceColor) shafts.instanceColor.needsUpdate = true
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true

    // Critical point markers (surface spheres that light up, floor rings), labels and planes.
    const markerMats = pts.map((p) => kit.mat.fresh(typeColor[p.type], { emissive: new THREE.Color(typeColor[p.type]), emissiveIntensity: 0, roughness: 0.25 }))
    const markers = pts.map((p, i) => {
      const m = kit.sphere(0.11, markerMats[i])
      m.position.copy(W(p.x, p.y, p.f)).add(V(0, 0.05, 0))
      m.name = `crit${i}`
      kit.inspect(m, () => ({
        name: `${p.type === 'inconclusive' ? 'Degenerate point' : p.type} at ${p.label}`,
        lines: [`f = ${fmt(p.f, 4)}`, `f_xx = ${fmt(p.fxx, 3)}, f_yy = ${fmt(p.fyy, 3)}, f_xy = ${fmt(p.fxy, 3)}`, `D = ${fmt(p.D, 4)}`, ...(p.type === 'inconclusive' && s.truth ? [s.truth] : [])],
      }))
      return m
    })
    const rings = pts.map((p) => {
      const r = kit.mesh(new THREE.TorusGeometry(0.17, 0.024, 10, 40), kit.mat.glow(typeColor[p.type], 0.95))
      r.rotation.x = Math.PI / 2
      r.position.copy(F(p.x, p.y, 0.035))
      r.castShadow = false
      return r
    })
    const labels = pts.map(() => kit.label('', { kind: 'value' }))
    let ringTube: { mesh: THREE.Mesh } | null = null
    let ringFloor: THREE.Mesh | null = null
    if (s.ring !== undefined) {
      const R0 = s.ring
      const loop = Array.from({ length: 129 }, (_, i) => {
        const a = (2 * Math.PI * i) / 128
        return W(R0 * Math.cos(a), R0 * Math.sin(a), s.f(R0 * Math.cos(a), R0 * Math.sin(a))).add(V(0, 0.03, 0))
      })
      ringTube = kit.tube(loop, 0.035, markerMats[pts.findIndex((p) => p.ring)])
      ringTube.mesh.name = 'criticalRing'
      ringFloor = kit.mesh(new THREE.TorusGeometry(S * R0, 0.02, 8, 128), kit.mat.glow(palette.violet, 0.8))
      ringFloor.rotation.x = Math.PI / 2
      ringFloor.position.y = 0.035
    }
    const planeMat = glass(kit, '#d6e2ff', 0.3)
    const planeRim = kit.mat.metal('#dfe6f2', 0.25)
    const a = 0.17 * Math.max(s.hx, hy)
    const planeSites: P2[] = pts.flatMap((p) => (p.ring && s.ring ? [0, 1, 2, 3].map((k) => [s.ring! * Math.cos((k * Math.PI) / 2 + 0.4), s.ring! * Math.sin((k * Math.PI) / 2 + 0.4)] as P2) : [[p.x, p.y] as P2]))
    const planes = planeSites.map(([x, y], i) => {
      const z = s.f(x, y)
      const g = kit.add(new THREE.Group())
      const c = [W(x - a, y - a, z), W(x + a, y - a, z), W(x + a, y + a, z), W(x - a, y + a, z)]
      const geo = new THREE.BufferGeometry().setFromPoints(c)
      geo.setIndex([0, 1, 2, 0, 2, 3])
      geo.computeVertexNormals()
      const m = kit.mesh(geo, planeMat, g)
      m.renderOrder = 2
      m.castShadow = false
      m.name = `critPlane${i}`
      c.forEach((p, k) => kit.rod(planeRim, 0.01, g).set(p, c[(k + 1) % 4]))
      return g
    })

    // Curvature slices along Hessian eigenvectors (two halves each, grown from the point).
    const sliceSets = pts.map((p) => {
      return p.vec.flatMap((e, k) => {
        const lam = p.eig[k]
        const col = Math.abs(lam) < 1e-9 ? palette.violet : lam > 0 ? palette.blue : palette.rose
        return [1, -1].map((sg) => {
          const path: THREE.Vector3[] = []
          for (let i = 0; i <= 40; i++) {
            const tt = (sg * 0.36 * Math.max(s.hx, hy) * i) / 40
            const x = p.x + tt * e[0],
              y = p.y + tt * e[1]
            if (!inside(s, x, y)) break
            path.push(W(x, y, s.f(x, y)).add(V(0, 0.02, 0)))
          }
          const tube = kit.tube(path.length > 1 ? path : [path[0], path[0].clone().add(V(0, 1e-3, 0))], 0.026, kit.mat.plastic(col, 0.3))
          tube.mesh.name = `curvature${k}`
          tube.mesh.userData.path = path
          return tube
        })
      })
    })
    const focusRing = kit.mesh(new THREE.TorusGeometry(0.3, 0.018, 8, 48), kit.mat.glow(palette.white, 0.9))
    focusRing.rotation.x = Math.PI / 2
    focusRing.castShadow = false

    // Parabolic curve D = 0 lifted onto the surface.
    const D: F2 = (x, y) => s.fxx(x, y) * s.fyy(x, y) - s.fxy(x, y) ** 2
    const dSegs = simplify(contour(D, boxOf(s), 110, 0, (x, y) => inside(s, x, y)), 0.03 * Math.max(s.hx, hy))
    const parabolic = new Segments(kit, kit.mat.plastic('#f2f5fa', 0.4), Math.max(1, dSegs.length), 0.018)
    parabolic.set(dSegs.map((g) => [W(g[0], g[1], s.f(g[0], g[1])).add(V(0, 0.02, 0)), W(g[2], g[3], s.f(g[2], g[3])).add(V(0, 0.02, 0))] as [THREE.Vector3, THREE.Vector3]))
    parabolic.mesh.name = 'parabolicCurve'

    // Walkers and their trails (instanced).
    const sample0 = walkers(s)
    const TRAIL = 4 // draw every 4th RK4 sample (all lie exactly on the computed path)
    const totalPts = sample0.reduce((n, w) => n + Math.ceil(w.pts.length / TRAIL) + 2, 0)
    const trails = new Segments(kit, kit.mat.plastic('#ffffff', 0.4), totalPts, 0.02)
    trails.mesh.name = 'trails'
    const balls = kit.instanced('sphere', kit.mat.plastic('#ffffff', 0.2), sample0.length)
    balls.name = 'walkers'
    const downC = new THREE.Color(palette.blue),
      upC = new THREE.Color(palette.rose)
    const downT = new THREE.Color('#9fd2ff'),
      upT = new THREE.Color('#ffb3c8')
    sample0.forEach((w, i) => balls.setColorAt(i, w.up ? upC : downC))
    if (balls.instanceColor) balls.instanceColor.needsUpdate = true
    const lift = (x: number, y: number, h: number) => W(x, y, s.f(x, y)).add(V(0, h, 0))

    return {
      update({ data: d }, _v, o) {
        setBlend(Math.round(d.map * 60) / 60)
        // Field.
        const showField = d.field > 0
        shafts.visible = heads.visible = showField
        if (showField) setField(d.field)
        // Markers.
        const on = d.markers > 0
        pts.forEach((p, i) => {
          markers[i].visible = on && !p.ring
          markers[i].scale.setScalar(0.11 * Math.max(0.001, d.markers) * (d.focus === i ? 1.25 : 1))
          markerMats[i].emissiveIntensity = 0.55 * d.markers
          rings[i].visible = on && !p.ring
          const lab = p.ring ? `ring r = 1: D = 0` : d.focus === i ? `${p.type === 'inconclusive' ? 'D = 0' : p.type} · D = ${fmt(p.D, 3)}` : p.type === 'inconclusive' ? 'D = 0' : p.type
          const at = p.ring ? W(-0.72, 0.72, 0).add(V(0, 0.42, 0)) : W(p.x, p.y, p.f).add(V(0, 0.42, 0))
          labels[i].show(d.markers > 0.6).set(lab).at(at)
        })
        if (ringTube) ringTube.mesh.visible = on
        if (ringFloor) ringFloor.visible = on
        // Horizontal tangent planes.
        planes.forEach((g) => (g.visible = d.planes > 0))
        planeMat.opacity = 0.32 * d.planes
        // Curvature slices.
        sliceSets.forEach((set, i) =>
          set.forEach((tube) => {
            tube.reveal(d.slices)
            tube.mesh.visible = d.slices > 0 && (d.tau === null || d.focus === i)
          }),
        )
        focusRing.visible = d.focus >= 0
        if (d.focus >= 0) {
          const p = pts[d.focus]
          focusRing.position.copy(W(p.x, p.y, p.f)).add(V(0, 0.04, 0))
        }
        parabolic.show(d.map > 0.5 && o.helpers)
        // Walkers.
        const flowing = d.tau !== null
        balls.visible = flowing
        trails.mesh.visible = flowing
        if (d.tau !== null) {
          const segs: [THREE.Vector3, THREE.Vector3][] = []
          const cols: THREE.Color[] = []
          const u = d.tau * FLOW_STEPS
          d.paths.forEach((w, i) => {
            const p = walkerAt(w, d.tau!)
            mtx.compose(lift(p[0], p[1], 0.075), q.identity(), V(0.075, 0.075, 0.075))
            balls.setMatrixAt(i, mtx)
            const last = Math.min(w.pts.length - 1, Math.floor(u))
            let prev = lift(w.pts[0][0], w.pts[0][1], 0.02)
            for (let k = TRAIL; k <= last; k += TRAIL) {
              const cur = lift(w.pts[k][0], w.pts[k][1], 0.02)
              segs.push([prev, cur])
              cols.push(w.up ? upT : downT)
              prev = cur
            }
            const end = lift(p[0], p[1], 0.02)
            if (end.distanceTo(prev) > 1e-6) {
              segs.push([prev, end])
              cols.push(w.up ? upT : downT)
            }
          })
          balls.count = d.paths.length
          balls.instanceMatrix.needsUpdate = true
          trails.set(segs, cols)
        }
      },
    }
  },
}

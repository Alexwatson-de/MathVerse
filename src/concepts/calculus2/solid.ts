import * as THREE from 'three'
import { ease, lerp, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Chart, Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { Tris, arc, clamp, glassMat, glowMat, segments, setInstance, tone, type Pt } from './shared'

type Prim = { tex: string; Ftex: string; F: (x: number) => number }
export type SFn = {
  name: string
  tex: string
  shape: string
  f: (x: number) => number
  /** ∫ f(x)² dx — disc method. */
  sq: Prim
  /** ∫ x·f(x) dx — shell method. */
  xf: Prim
  domain: [number, number]
  max: number
}

export const solidFunctions: SFn[] = [
  {
    name: 'x²',
    tex: 'x^2',
    shape: 'horn',
    f: (x) => x * x,
    sq: { tex: 'x^4', Ftex: '\\frac{x^5}{5}', F: (x) => x ** 5 / 5 },
    xf: { tex: 'x^3', Ftex: '\\frac{x^4}{4}', F: (x) => x ** 4 / 4 },
    domain: [0, 1.5],
    max: 2.25,
  },
  {
    name: '√x',
    tex: '\\sqrt{x}',
    shape: 'paraboloid',
    f: (x) => Math.sqrt(Math.max(0, x)),
    sq: { tex: 'x', Ftex: '\\frac{x^2}{2}', F: (x) => (x * x) / 2 },
    xf: { tex: 'x^{3/2}', Ftex: '\\frac{2}{5}x^{5/2}', F: (x) => 0.4 * Math.max(0, x) ** 2.5 },
    domain: [0, 4],
    max: 2,
  },
  {
    name: '0.5x + 1',
    tex: '\\tfrac12 x + 1',
    shape: 'cone frustum',
    f: (x) => 0.5 * x + 1,
    sq: { tex: '\\left(\\tfrac12 x+1\\right)^2', Ftex: '\\frac{x^3}{12} + \\frac{x^2}{2} + x', F: (x) => x ** 3 / 12 + (x * x) / 2 + x },
    xf: { tex: '\\tfrac12 x^2 + x', Ftex: '\\frac{x^3}{6} + \\frac{x^2}{2}', F: (x) => x ** 3 / 6 + (x * x) / 2 },
    domain: [0, 3],
    max: 2.5,
  },
  {
    name: 'sin x + 1.5',
    tex: '\\sin x + 1.5',
    shape: 'vase',
    f: (x) => Math.sin(x) + 1.5,
    sq: { tex: '(\\sin x + 1.5)^2', Ftex: '2.75x - \\tfrac14\\sin 2x - 3\\cos x', F: (x) => 2.75 * x - Math.sin(2 * x) / 4 - 3 * Math.cos(x) },
    xf: { tex: 'x\\sin x + 1.5x', Ftex: '\\sin x - x\\cos x + 0.75x^2', F: (x) => Math.sin(x) - x * Math.cos(x) + 0.75 * x * x },
    domain: [0, 2 * Math.PI],
    max: 2.5,
  },
]
export const MAX_SLICES = 48

/** Midpoint disc (axis 0) or shell (axis 1) sum with N slices. */
export function sliceSum(fn: SFn, axis: number, A: number, B: number, N: number) {
  const dx = (B - A) / N
  let s = 0
  for (let i = 0; i < N; i++) {
    const m = A + (i + 0.5) * dx
    s += axis === 0 ? Math.PI * fn.f(m) ** 2 : 2 * Math.PI * m * fn.f(m)
  }
  return s * dx
}

export function solidSetup(v: Values) {
  const fi = clamp(Math.round(v.fn ?? 1), 0, solidFunctions.length - 1)
  const fn = solidFunctions[fi]
  const axis = (v.axis ?? 0) >= 0.5 ? 1 : 0
  const [lo, hi] = fn.domain
  const A = clamp(Math.min(v.a, v.b), lo, hi - 0.1)
  const B = clamp(Math.max(v.a, v.b), A + 0.1, hi)
  const adjusted = Math.abs(A - Math.min(v.a, v.b)) > 1e-9 || Math.abs(B - Math.max(v.a, v.b)) > 1e-9
  const N = clamp(Math.round(v.N ?? 10), 1, MAX_SLICES)
  const xcUser = clamp(v.xc ?? (A + B) / 2, A, B)
  const k = axis === 0 ? Math.min(7.2 / (hi - lo), 2.35 / fn.max) : Math.min(3.5 / hi, 2.7 / fn.max)
  const mid = (lo + hi) / 2
  const Yb = -1.3
  const area = axis === 0 ? (x: number) => Math.PI * fn.f(x) ** 2 : (x: number) => 2 * Math.PI * x * fn.f(x)
  const prim = axis === 0 ? (x: number) => Math.PI * fn.sq.F(x) : (x: number) => 2 * Math.PI * fn.xf.F(x)
  const exact = prim(B) - prim(A)
  const dx = (B - A) / N
  const mids = Array.from({ length: N }, (_, i) => A + (i + 0.5) * dx)
  const terms = mids.map((m) => area(m) * dx)
  const VN = terms.reduce((s, x) => s + x, 0)
  /** Scene point of the math point (x, y) of the profile rotated by θ about the chosen axis. */
  const P = (x: number, y: number, th: number): Pt =>
    axis === 0 ? [(x - mid) * k, y * k * Math.cos(th), y * k * Math.sin(th)] : [x * k * Math.cos(th), Yb + y * k, x * k * Math.sin(th)]
  return { fi, fn, axis, lo, hi, A, B, adjusted, N, xcUser, k, mid, Yb, area, prim, exact, dx, mids, terms, VN, P }
}
export type SSetup = ReturnType<typeof solidSetup>

export type SolidData = {
  g: SSetup
  profile: number
  panel: number
  axisShow: number
  bead: number
  theta: number
  surface: number
  xc: number
  section: number
  slices: number
  sliceShow: number
  volume: number
}

export function solidModel(v: Values) {
  const g = solidSetup(v)
  const { fn, axis, A, B, N, xcUser, exact, VN } = g
  const disc = axis === 0
  const piV = exact / Math.PI
  const a2 = tn(A, 2),
    b2 = tn(B, 2)
  const sliceDur = clamp(3 + 0.22 * N, 5, 9)
  const integrandTex = disc ? `\\pi\\,(${fn.tex})^2` : `2\\pi x\\,(${fn.tex})`
  const primTex = disc ? fn.sq : fn.xf
  const factorTex = disc ? '\\pi' : '2\\pi'
  const exactTex = `${factorTex}\\int_{${a2}}^{${b2}} ${primTex.tex}\\,dx = ${factorTex}\\left[${primTex.Ftex}\\right]_{${a2}}^{${b2}} = ${tn(piV, 4)}\\pi \\approx ${tn(exact, 4)}`
  const exactMidpoint = Math.abs(VN - exact) < 1e-9 * Math.max(1, exact)
  const stages = sequence([
    {
      id: 'profile',
      label: 'A flat region',
      duration: 3.5,
      view: 'profile',
      simple: `Start in two dimensions: the glass sheet is the region under y = ${fn.name} between x = ${fmt(A, 2)} and x = ${fmt(B, 2)}. It is completely flat — it has area but no volume.`,
      math: `Region R = {(x, y) : ${fmt(A, 2)} ≤ x ≤ ${fmt(B, 2)}, 0 ≤ y ≤ f(x)} with f(x) = ${fn.name}. Its boundary curve is drawn as a tube.${g.adjusted ? ' (Your interval was reordered or clamped to this function’s domain.)' : ''}`,
      advanced: `We need f continuous and f ≥ 0 on [a, b] so that every vertical line through R is a single segment from the axis to the curve. ${disc ? 'Rotating about the x-axis, each such segment sweeps a full disc.' : 'Rotating about the y-axis (a ≥ 0 keeps the region on one side of the axis), each segment sweeps a cylindrical shell.'}`,
      tex: `\\textcolor{${tone.curve}}{y = f(x) = ${fn.tex}},\\quad ${a2} \\le x \\le ${b2}`,
    },
    {
      id: 'axis',
      label: 'Axis of rotation',
      duration: 2.5,
      view: 'profile',
      simple: `The metal rod is the axis we will spin the sheet around (${disc ? 'the x-axis' : 'the y-axis'}). Follow the white bead: when the sheet spins, it travels on a circle around the axis.`,
      math: disc
        ? `A point (x, f(x)) of the curve is at distance r = f(x) from the x-axis. At x = ${fmt(xcUser, 2)}: r = ${fmt(fn.f(xcUser), 4)}.`
        : `A point (x, f(x)) of the curve is at distance r = x from the y-axis (its height stays f(x)). At x = ${fmt(xcUser, 2)}: r = ${fmt(xcUser, 3)}, height ${fmt(fn.f(xcUser), 4)}.`,
      advanced: 'Rotation by θ about the x-axis maps (x, y, 0) to (x, y cos θ, y sin θ); about the y-axis it maps (x, y, 0) to (x cos θ, y, x sin θ). Distances to the axis are preserved, which is why every point traces a circle.',
      tex: disc ? `\\textcolor{${palette.white}}{r = f(x)}` : `\\textcolor{${palette.white}}{r = x},\\ h = f(x)`,
    },
    {
      id: 'sweep',
      label: 'Sweep 0 → 2π',
      duration: 6.5,
      view: 'oblique',
      simple: 'Now the sheet turns around the axis. The surface it leaves behind is the solid of revolution. After a full turn (360°) the solid is closed.',
      math: disc
        ? `The surface is S(x, θ) = (x, f(x) cos θ, f(x) sin θ) for ${fmt(A, 2)} ≤ x ≤ ${fmt(B, 2)}, 0 ≤ θ ≤ θ_now. Its distance from the axis is exactly f(x) at every angle.`
        : `The surface is S(r, θ) = (r cos θ, f(r), r sin θ): the curve keeps its height while its distance r from the y-axis sweeps around.`,
      advanced: 'The volume swept by angle θ is (θ/2π)·V because every point moves on a circle and the cross-sections are rotationally symmetric (Pappus: V = 2π·d·Area, with d the distance of the centroid of R from the axis).',
      tex: disc ? `S(x,\\theta) = \\big(x,\\ \\textcolor{${tone.curve}}{f(x)}\\cos\\theta,\\ \\textcolor{${tone.curve}}{f(x)}\\sin\\theta\\big)` : `S(r,\\theta) = \\big(\\textcolor{${tone.curve}}{r}\\cos\\theta,\\ f(r),\\ \\textcolor{${tone.curve}}{r}\\sin\\theta\\big)`,
    },
    {
      id: 'section',
      label: disc ? 'Cross-section: a disc' : 'Cross-section: a shell',
      duration: 5,
      simple: disc
        ? 'Cut the solid straight across at any x and you see a perfect disc. The amber disc slides along: big where the curve is high, small where it is low.'
        : 'Take all the points at the same distance x from the axis: they form a cylinder wall (a shell) of height f(x). The amber shell slides outward.',
      math: disc ? 'A(x) = π·r² = π·f(x)². The circle traced by the bead in the sweep is exactly the rim of this disc.' : 'Shell area A(x) = circumference × height = 2πx·f(x). The bead’s circle from the sweep is the top rim of this shell.',
      advanced: disc
        ? 'Cavalieri’s principle: solids whose cross-sections have equal areas at every x have equal volumes, so V = ∫ A(x) dx for any solid, not only solids of revolution.'
        : 'Unrolled, a shell of radius x, height f(x) and thickness dx is nearly a flat slab of size 2πx × f(x) × dx; the error is O(dx²) per shell and vanishes in the limit.',
      tex: disc ? `\\textcolor{${tone.value}}{A(x) = \\pi f(x)^2}` : `\\textcolor{${tone.value}}{A(x) = 2\\pi x\\, f(x)}`,
    },
    {
      id: 'slices',
      label: disc ? 'Stack N discs' : 'Nest N shells',
      duration: sliceDur,
      view: 'oblique',
      simple: disc
        ? `Approximate the solid by ${N} thin coins, each as wide as one strip and as tall as the curve at its middle. Each coin lights up as its volume is added.`
        : `Approximate the solid by ${N} nested tubes (cut open so you can see inside), each as tall as the curve at its middle radius. Each one lights up as its volume is added.`,
      math: disc
        ? `Coin i has radius f(mᵢ), thickness Δx = ${fmt(g.dx, 4)}, volume π f(mᵢ)² Δx; mᵢ is the strip midpoint. V_N = Σ π f(mᵢ)² Δx.`
        : `Shell i has radius mᵢ, height f(mᵢ), thickness Δx = ${fmt(g.dx, 4)}, volume ≈ 2π mᵢ f(mᵢ) Δx. V_N = Σ 2π mᵢ f(mᵢ) Δx.`,
      advanced: disc
        ? 'This is the midpoint Riemann sum of A(x) = πf(x)², so its error is O(1/N²) for smooth f. If the region were between two curves g ≤ f, each coin would have a hole: a washer of volume π(f² − g²)Δx.'
        : `This is the midpoint Riemann sum of 2πx f(x). The exact volume of a real shell is π(x_{i}² − x_{i−1}²)·f(mᵢ) = 2π mᵢ f(mᵢ) Δx — identical, because mᵢ is the midpoint.`,
      tex: disc ? `V_N = \\sum_{i=1}^{N} \\textcolor{${tone.pos}}{\\pi f(m_i)^2}\\,\\Delta x` : `V_N = \\sum_{i=1}^{N} \\textcolor{${tone.pos}}{2\\pi m_i f(m_i)}\\,\\Delta x`,
    },
    {
      id: 'integral',
      label: 'Exact volume',
      duration: 4.5,
      simple: `As the slices get thinner the sum approaches one exact number: the volume of the solid, ${fmt(exact, 4)} cubic units.`,
      math: `V = ${disc ? 'π∫ f(x)² dx' : '2π∫ x f(x) dx'} = ${fmt(piV, 5)}π ≈ ${fmt(exact, 5)}. With N = ${N}: V_N = ${fmt(VN, 5)} (error ${fmt(Math.abs(VN - exact), 5)}).${exactMidpoint ? ' The midpoint sum is exact here because the integrand is linear in x.' : ''}`,
      advanced: `${disc ? `For a y-axis rotation the same region would need the shell formula; both methods give the same volume when both apply.` : 'The disc/washer method about the y-axis would slice horizontally: washers with outer radius b and inner radius x(y) = f⁻¹(y); it gives the same number but needs the inverse function.'} Assumptions: f ≥ 0, continuous; for √x the integrand is still continuous at 0 even though f′ is not.`,
      tex: `V = ${disc ? '\\pi\\int_a^b f(x)^2\\,dx' : '2\\pi\\int_a^b x\\,f(x)\\,dx'}`,
    },
    {
      id: 'explore',
      label: 'Explore',
      duration: 3.5,
      simple: 'Pause and drag the amber cross-section along the solid, or change the function, interval, axis and number of slices in the controls.',
      math: disc ? 'The amber disc always has radius f(x) and area πf(x)²; the readouts update as you move it.' : 'The amber shell always has radius x, height f(x) and lateral area 2πx f(x).',
      advanced: 'The same idea computes surface area: S = 2π∫ f(x) √(1 + f′(x)²) dx about the x-axis. Note the extra √(1 + f′²) factor — using 2πf(x)dx alone (bands without slant) underestimates the area.',
      tex: `\\frac{dV}{dx} = \\textcolor{${tone.value}}{A(x)}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const xcAt = (t: number) => {
    if (t < S.section.start) return xcUser
    if (t < S.section.start + 0.8) return lerp(xcUser, A, ease.inOut(phase(t, S.section.start, S.section.start + 0.8)))
    if (t < S.slices.start) return lerp(A, B, ease.inOut(phase(t, S.section.start + 0.8, S.section.end - 0.5)))
    if (t < S.explore.start) return B
    return lerp(B, xcUser, ease.inOut(phase(t, S.explore.start, S.explore.start + 1.4)))
  }
  const thetaAt = (t: number) => 2 * Math.PI * ease.inOut(phase(t, S.sweep.start + 0.3, S.sweep.end - 0.5))
  const slicesAt = (t: number) => (t < S.slices.start ? 0 : N * phase(t, S.slices.start + 0.4, S.slices.end - 0.8))
  const runningAt = (s: number) => g.terms.slice(0, Math.floor(s + 1e-9)).reduce((a, b) => a + b, 0)
  const charts: Chart[] = [
    {
      title: disc ? 'Cross-section area A(x) = πf(x)²' : 'Shell area A(x) = 2πx·f(x)',
      xLabel: 'x',
      x: xcAt,
      series: [
        { label: 'A(x)', color: tone.value, points: sample(g.area, A, B, 120) },
        { label: 'slice heights', color: tone.pos, points: g.mids.flatMap((m, i) => [[A + i * g.dx, g.area(m)] as [number, number], [A + (i + 1) * g.dx, g.area(m)] as [number, number]]) },
      ],
    },
    {
      title: 'Accumulated volume V(x) = ∫ₐˣ A',
      xLabel: 'x',
      x: xcAt,
      series: [
        { label: 'exact', color: tone.exact, points: sample((x) => g.prim(x) - g.prim(A), A, B, 120) },
        { label: `${N} slices`, color: tone.pos, points: [[A, 0] as [number, number], ...g.terms.map((_, i) => [A + (i + 1) * g.dx, runningAt(i + 1)] as [number, number])] },
      ],
    },
  ]

  return {
    duration: S.explore.end,
    stages,
    charts,
    at(t: number) {
      const theta = thetaAt(t)
      const xc = xcAt(t)
      const fx = fn.f(xc)
      const s = slicesAt(t)
      const done = Math.min(N, Math.floor(s + 1e-9))
      const running = runningAt(s)
      const values: Readout[] = [
        { label: 'f(x)', value: `${fn.name} (${fn.shape})`, kind: 'model' },
        { label: 'Axis', value: disc ? 'x-axis (discs)' : 'y-axis (shells)', kind: 'model' },
        { label: 'Interval [a, b]', value: `[${fmt(A, 2)}, ${fmt(B, 2)}]`, kind: 'model' },
      ]
      if (t >= S.sweep.start) {
        values.push({ label: 'Rotation angle θ', value: (theta * 180) / Math.PI, unit: '°', kind: 'model', digits: 1 })
        if (t < S.section.start) values.push({ label: 'Swept volume (θ/2π)·V', value: (theta / (2 * Math.PI)) * exact, kind: 'exact', digits: 4 })
      }
      values.push(
        { label: 'Cross-section x', value: xc, kind: 'model', digits: 3 },
        { label: disc ? 'Radius f(x)' : 'Height f(x)', value: fx, kind: 'exact', digits: 4 },
        { label: disc ? 'Disc area A(x) = πf(x)²' : 'Shell area 2πx·f(x)', value: g.area(xc), kind: 'exact', digits: 4, emphasis: t >= S.section.start && t < S.slices.start },
      )
      if (t >= S.slices.start) {
        values.push(
          { label: 'Slices N', value: N, kind: 'model' },
          { label: 'Width Δx', value: g.dx, kind: 'model', digits: 4 },
          { label: disc ? 'Disc sum V_N' : 'Shell sum V_N', value: running, kind: 'numerical', digits: 5, emphasis: t < S.integral.start },
        )
      }
      if (t >= S.integral.start) {
        values.push(
          { label: 'Volume V (exact)', value: exact, kind: 'exact', digits: 5, emphasis: t < S.explore.start },
          { label: 'V / π', value: piV, kind: 'exact', digits: 5 },
          { label: '|V_N − V|', value: Math.abs(VN - exact), kind: 'numerical', digits: 6 },
        )
      }
      let tex = `y = ${fn.tex},\\quad x \\in [${a2},\\ ${b2}]`
      let note = `The region under y = ${fn.name} on [${fmt(A, 2)}, ${fmt(B, 2)}] — flat, in the xy-plane.`
      if (t >= S.axis.start) {
        tex = disc ? `r = f(${tn(xc, 2)}) = ${tn(fx, 4)}` : `r = x = ${tn(xc, 3)},\\quad h = f(x) = ${tn(fx, 4)}`
        note = `Axis of rotation: the ${disc ? 'x' : 'y'}-axis. The bead is ${fmt(disc ? fx : xc, 3)} from it.`
      }
      if (t >= S.sweep.start) {
        const frac = theta / (2 * Math.PI)
        tex = `\\theta = ${tn((theta * 180) / Math.PI, 1)}^\\circ:\\quad \\tfrac{\\theta}{2\\pi}V = ${tn(frac, 3)} \\times ${tn(exact, 3)} = ${tn(frac * exact, 3)}`
        note = theta >= 2 * Math.PI - 1e-9 ? `Full turn: the bead's circle has radius ${fmt(disc ? fx : xc, 3)}, and the solid is closed.` : `θ = ${fmt((theta * 180) / Math.PI, 0)}°: the sheet has swept ${fmt(frac * 100, 1)}% of the solid; the bead's circle has radius ${fmt(disc ? fx : xc, 3)}.`
      }
      if (t >= S.section.start) {
        tex = disc ? `A(${tn(xc, 2)}) = \\pi\\,(${tn(fx, 3)})^2 = ${tn(g.area(xc), 4)}` : `A(${tn(xc, 2)}) = 2\\pi(${tn(xc, 3)})(${tn(fx, 3)}) = ${tn(g.area(xc), 4)}`
        note = disc ? `At x = ${fmt(xc, 2)} the slice is a disc of radius f(x) = ${fmt(fx, 3)} and area ${fmt(g.area(xc), 4)}.` : `At radius x = ${fmt(xc, 2)} the shell has height f(x) = ${fmt(fx, 3)} and area 2πx·f(x) = ${fmt(g.area(xc), 4)}.`
      }
      if (t >= S.slices.start && t < S.integral.start) {
        const i = Math.min(N - 1, Math.floor(s))
        tex = `V_{${done}} = \\sum_{i=1}^{${done}} ${disc ? '\\pi f(m_i)^2' : '2\\pi m_i f(m_i)'}\\,(${tn(g.dx, 4)}) = ${tn(running, 4)}`
        note = s <= 0 ? `${N} ${disc ? 'discs' : 'shells'} of width Δx = ${fmt(g.dx, 4)}.` : `${disc ? 'Disc' : 'Shell'} ${i + 1} of ${N} at m = ${fmt(g.mids[i], 3)}: volume ${fmt(g.terms[i], 4)}. Running total ${fmt(running, 4)}.`
      }
      if (t >= S.integral.start) {
        tex = exactTex
        note = `Exact V = ${fmt(piV, 4)}π ≈ ${fmt(exact, 5)}; the ${N}-slice sum is ${fmt(VN, 5)} (error ${fmt(Math.abs(VN - exact), 5)})${exactMidpoint ? ' — exact, since the integrand is linear' : ''}.`
      }
      if (t >= S.explore.start + 1.4) note = `Pause and drag the amber ${disc ? 'disc' : 'shell'}: x = ${fmt(xc, 2)}, A(x) = ${fmt(g.area(xc), 4)}.`
      const data: SolidData = {
        g,
        profile: ease.out(phase(t, 0, 2.6)),
        panel: 1 - ease.inOut(phase(t, S.sweep.start, S.sweep.start + 1.6)),
        axisShow: ease.out(phase(t, S.axis.start, S.axis.start + 0.9)),
        bead: t < S.axis.start + 0.5 ? 0 : t < S.section.start ? 1 : 1 - phase(t, S.section.start, S.section.start + 0.4),
        theta,
        surface:
          t < S.section.start
            ? 1
            : t < S.slices.start
              ? lerp(1, 0.8, phase(t, S.section.start, S.section.start + 1))
              : t < S.integral.start
                ? lerp(0.8, 0.3, phase(t, S.slices.start, S.slices.start + 1))
                : t < S.explore.start
                  ? lerp(0.3, 0.55, phase(t, S.integral.start, S.integral.start + 1.2))
                  : lerp(0.55, 1, phase(t, S.explore.start, S.explore.start + 1.2)),
        xc,
        section: t < S.section.start ? 0 : t < S.slices.start ? Math.min(phase(t, S.section.start, S.section.start + 0.5), 1 - phase(t, S.slices.start - 0.1, S.slices.start + 0.3)) : t < S.explore.start ? 0 : phase(t, S.explore.start + 0.3, S.explore.start + 0.8),
        slices: s,
        sliceShow: t < S.explore.start ? 1 : 1 - ease.inOut(phase(t, S.explore.start, S.explore.start + 1)),
        volume: ease.out(phase(t, S.integral.start, S.integral.start + 0.8)),
      }
      return { values, tex, note, data }
    },
  }
}

export const solidOfRevolution: Concept<SolidData> = {
  id: 'solid-of-revolution',
  title: 'Solids of revolution: discs and shells',
  category: 'Calculus',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Connect a flat region under y = f(x) to the 3D solid it sweeps when rotated, and compute its volume with discs (x-axis) or shells (y-axis).',
  summary: 'A glass sheet spins about an axis and generates the solid surface angle by angle; a cross-section slides along, then lit discs or nested shells accumulate to the exact volume.',
  formula: 'V = \\pi\\int_a^b f(x)^2\\,dx \\quad\\text{or}\\quad V = 2\\pi\\int_a^b x\\,f(x)\\,dx',
  expected: [
    'At every sweep angle the surface lies at distance f(x) from the x-axis (x-axis rotation) or r = x from the y-axis at height f(x).',
    'The cross-section at x is a disc of radius f(x) (area πf²) or a shell of radius x and height f(x) (area 2πx f).',
    'Disc/shell slices use the strip midpoints; their sum converges to the exact volume as N grows.',
  ],
  related: ['riemann', 'derivative', 'limits'],
  keywords: [
    'solid of revolution',
    'volume of revolution',
    'revolve',
    'rotate a curve',
    'rotation',
    'disc method',
    'disk method',
    'washer',
    'washer method',
    'shell method',
    'cylindrical shells',
    'cross-section',
    'volume',
    'integral',
    'paraboloid',
    'cone',
    'vase',
    'cavalieri',
    'pappus',
  ],
  params: [
    { key: 'fn', label: 'Function', min: 0, max: 3, step: 1, value: 1, options: solidFunctions.map((f) => f.name), group: 'Region' },
    { key: 'a', label: 'From x = a', min: 0, max: 6.2, step: 0.05, value: 0, group: 'Region' },
    { key: 'b', label: 'To x = b', min: 0.1, max: 6.3, step: 0.05, value: 4, group: 'Region' },
    { key: 'axis', label: 'Rotate about', min: 0, max: 1, step: 1, value: 0, options: ['x-axis (discs)', 'y-axis (shells)'], group: 'Rotation' },
    { key: 'N', label: 'Slices N', min: 1, max: MAX_SLICES, step: 1, value: 10, group: 'Slices' },
    { key: 'xc', label: 'Cross-section at x', min: 0, max: 6.3, step: 0.01, value: 2, group: 'Slices' },
  ],
  views: {
    default: { position: [3.6, 3.3, 11.2], target: [0, 0.15, 0] },
    profile: { position: [0.4, 1.2, 11.4], target: [0, 0.75, 0] },
    oblique: { position: [7.6, 5.4, 7.4], target: [0, 0, 0] },
    end: { position: [11.5, 1.4, 1.2], target: [0, 0, 0] },
    top: { position: [0.3, 11.5, 2.4], target: [0, -0.4, 0] },
  },
  environment: { ground: -2.7, radius: 7 },
  rebuild: ['fn', 'axis'],
  model: solidModel,
  scene(kit, values) {
    const g0 = solidSetup(values)
    const { fn, axis, k, Yb, mid, lo, hi, P } = g0
    const disc = axis === 0
    const V = (p: Pt) => new THREE.Vector3(p[0], p[1], p[2])
    const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const top = fn.max * k

    // Axes: the rotation axis is a metal rod; the other axis stays in the original plane.
    const metal = kit.mat.metal('#c4ccd8', 0.25)
    const matte = kit.mat.matte('#8c96a8', 0.6)
    const axisRod = kit.arrow(metal, { radius: 0.035, head: 0.3 })
    let axisEnd: THREE.Vector3
    if (disc) {
      axisEnd = v3((hi - mid) * k + 1.2, 0, 0)
      axisRod.set(v3((lo - mid) * k - 0.9, 0, 0), axisEnd)
      kit.arrow(matte, { radius: 0.014, head: 0.18 }).set(v3((0 - mid) * k, 0, 0), v3((0 - mid) * k, top + 0.55, 0))
      kit.label('y', { kind: 'axis' }).at(v3((0 - mid) * k, top + 0.75, 0))
    } else {
      axisEnd = v3(0, Yb + top + 1.0, 0)
      axisRod.set(v3(0, Yb - 0.6, 0), axisEnd)
      kit.arrow(matte, { radius: 0.014, head: 0.18 }).set(v3(0, Yb, 0), v3(hi * k + 0.6, Yb, 0))
      kit.label('x', { kind: 'axis' }).at(v3(hi * k + 0.8, Yb, 0))
    }
    axisRod.group.name = 'rotationAxis'
    const axisLabel = kit.label(disc ? 'x · axis of rotation' : 'y · axis of rotation', { kind: 'label' }).at(disc ? axisEnd.clone().add(v3(0.2, -0.35, 0)) : axisEnd.clone().add(v3(0, 0.3, 0)))
    // Rotation direction: arc with an arrowhead, matching θ increasing.
    const arcC = disc ? v3((hi - mid) * k + 0.6, 0, 0) : v3(0, Yb + top + 0.55, 0)
    const arcPts = arc(arcC, 0.32, disc ? 'x' : 'y', 0.25, 1.6 * Math.PI, 48)
    const arcMat = kit.mat.plastic(palette.white, 0.3)
    const turn = kit.tube(arcPts, 0.018, arcMat)
    const turnHead = kit.arrow(arcMat, { radius: 0.02, head: 0.14 })
    const tip = arc(arcC, 0.32, disc ? 'x' : 'y', 1.6 * Math.PI - 0.01, 1.6 * Math.PI + 0.5, 1)
    turnHead.set(tip[0], tip[1])

    // The original plane (xy-plane) as a faint panel with a grid: the 2D world we start in.
    const x0w = disc ? (lo - mid) * k - 0.3 : 0,
      x1w = disc ? (hi - mid) * k + 0.3 : hi * k + 0.35
    const y0w = disc ? 0 : Yb,
      y1w = disc ? top + 0.35 : Yb + top + 0.35
    const panelMat = glowMat(kit, '#6f8fbf', 0.07)
    const panel = kit.mesh(new THREE.PlaneGeometry(1, 1), panelMat)
    panel.scale.set(x1w - x0w, y1w - y0w, 1)
    panel.position.set((x0w + x1w) / 2, (y0w + y1w) / 2, -0.005)
    panel.castShadow = panel.receiveShadow = false
    const gridPts: number[] = []
    for (let x = Math.ceil(lo); x <= hi + 1e-9; x += fn.domain[1] > 4 ? 1 : 0.5) {
      const X = disc ? (x - mid) * k : x * k
      gridPts.push(X, y0w, -0.004, X, y1w, -0.004)
    }
    for (let y = 0.5; y * k <= top + 0.3; y += 0.5) gridPts.push(x0w, (disc ? 0 : Yb) + y * k, -0.004, x1w, (disc ? 0 : Yb) + y * k, -0.004)
    const grid = segments(kit, gridPts, '#5d7396', 0.5)
    const gridMat = grid.material as THREE.LineBasicMaterial

    // Profile curve: full domain (thin) and the chosen [a, b] (thick tube).
    const full = kit.tube(
      Array.from({ length: 121 }, (_, i) => V(P(lo + ((hi - lo) * i) / 120, fn.f(lo + ((hi - lo) * i) / 120), 0))),
      0.02,
      kit.mat.plastic('#7f8da3', 0.4),
    )
    full.mesh.castShadow = false
    const profPts = (A: number, B: number) => Array.from({ length: 97 }, (_, i) => V(P(A + ((B - A) * i) / 96, fn.f(A + ((B - A) * i) / 96), 0)))
    const prof = kit.tube(profPts(g0.A, g0.B), 0.05, kit.mat.plastic(tone.curve, 0.22))
    prof.mesh.name = 'profileCurve'
    kit.inspect(prof.mesh, () => ({ name: `y = ${fn.name}`, lines: [`Generating curve on [${fmt(last.A, 2)}, ${fmt(last.B, 2)}]`, disc ? 'Distance to the axis: r = f(x)' : 'Distance to the axis: r = x'] }))
    const fLabel = kit.label(`y = ${fn.name}`, { kind: 'note' })

    // Region sheet: rotates with θ; a ghost copy stays in the original plane.
    const sheetBuf = new Tris(400)
    const sheetMat = glassMat(kit, tone.curve, 0.32)
    sheetMat.vertexColors = true
    sheetMat.color.set('#ffffff')
    const sheet = kit.mesh(sheetBuf.geometry, sheetMat)
    sheet.name = 'regionSheet'
    sheet.castShadow = false
    sheet.frustumCulled = false
    const ghostMat = glassMat(kit, tone.curve, 0.1)
    ghostMat.vertexColors = true
    ghostMat.color.set('#ffffff')
    const ghost = kit.add(new THREE.Mesh(sheetBuf.geometry, ghostMat))
    ghost.frustumCulled = false
    const edge = kit.line(tone.curve, 2.2)
    const sheetCol = new THREE.Color(tone.curve)

    // Solid surface: lateral surface plus end caps / walls / base, parametrised by (u, v) ∈ [0, 1]².
    const cur = { A: g0.A, B: g0.B, th: 1e-4, N: g0.N }
    const surfColA = new THREE.Color(tone.curve),
      surfColB = new THREE.Color(palette.blue),
      sc = new THREE.Color()
    const colorFn = (x: number, y: number, z: number) => {
      const r = disc ? (x - ((cur.A - mid) * k)) / Math.max(1e-6, (cur.B - cur.A) * k) : Math.hypot(x, z) / Math.max(1e-6, cur.B * k)
      return sc.copy(surfColA).lerp(surfColB, clamp(r, 0, 1) * 0.7 + (disc ? 0 : 0.15 * clamp((y - Yb) / Math.max(1e-6, top), 0, 1)))
    }
    const hiQ = kit.high
    const lateral = kit.surface((u, v) => {
      const x = cur.A + (cur.B - cur.A) * u
      return P(x, fn.f(x), cur.th * v)
    }, { u: [0, 1], v: [0, 1], nu: hiQ ? 72 : 44, nv: hiQ ? 72 : 44, opacity: 0.5, grid: 1, gridCoord: (u, v) => [u * cur.N, (v * cur.th) / (Math.PI / 6)], color: colorFn })
    lateral.mesh.name = 'solidSurface'
    const endA = kit.surface((u, v) => P(cur.A, u * fn.f(cur.A), cur.th * v), { u: [0, 1], v: [0, 1], nu: 6, nv: hiQ ? 72 : 44, opacity: 0.5, grid: 0, color: colorFn })
    const endB = kit.surface((u, v) => P(cur.B, u * fn.f(cur.B), cur.th * v), { u: [0, 1], v: [0, 1], nu: 6, nv: hiQ ? 72 : 44, opacity: 0.5, grid: 0, color: colorFn })
    const baseS = disc ? null : kit.surface((u, v) => P(cur.A + (cur.B - cur.A) * u, 0, cur.th * v), { u: [0, 1], v: [0, 1], nu: 12, nv: hiQ ? 72 : 44, opacity: 0.5, grid: 0, color: colorFn })
    const surfaces = [lateral, endA, endB, ...(baseS ? [baseS] : [])]
    for (const s of surfaces) {
      s.material.roughness = 0.16
      s.material.metalness = 0.05
      s.mesh.renderOrder = 1
    }
    kit.inspect(lateral.mesh, () => ({ name: 'Solid of revolution', lines: [`V = ${fmt(last.exact / Math.PI, 4)}π ≈ ${fmt(last.exact, 5)}`, disc ? 'Surface: distance f(x) from the x-axis' : 'Surface: height f(r) at distance r from the y-axis', `Swept angle ${fmt((cur.th * 180) / Math.PI, 1)}°`] }))
    let surfKey = ''

    // Slices: instanced discs (x-axis) or open-sided nested shells (y-axis).
    const discGeo = new THREE.CylinderGeometry(1, 1, 1, hiQ ? 64 : 40, 1)
    discGeo.rotateZ(-Math.PI / 2)
    const discMat = kit.mat.fresh('#ffffff', { roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 })
    const discs = kit.instanced(discGeo, discMat, MAX_SLICES)
    discs.name = 'discs'
    discs.receiveShadow = true
    const white = new THREE.Color('#ffffff'),
      glowC = new THREE.Color(palette.amber),
      cA = new THREE.Color(tone.curve),
      cB = new THREE.Color(palette.blue),
      dc = new THREE.Color()
    for (let i = 0; i < MAX_SLICES; i++) discs.setColorAt(i, white)
    const SEG = hiQ ? 40 : 26
    const shellBuf = new Tris(MAX_SLICES * (SEG * 8 + 4))
    const shellMat = kit.mat.fresh('#ffffff', { roughness: 0.3, clearcoat: 0.7, vertexColors: true, side: THREE.DoubleSide })
    const shells = kit.mesh(shellBuf.geometry, shellMat)
    shells.name = 'shells'
    shells.frustumCulled = false
    const T0 = 0.75 * Math.PI,
      T1 = T0 + 1.5 * Math.PI // open wedge faces the camera (+z)
    const sliceLabel = kit.label('', { kind: 'value' })

    // Moving cross-section.
    const secMat = glowMat(kit, tone.value, 0.42)
    const secGeo = disc ? new THREE.CylinderGeometry(1, 1, 1, 72, 1) : new THREE.CylinderGeometry(1, 1, 1, 72, 1, true)
    if (disc) secGeo.rotateZ(-Math.PI / 2)
    const section = kit.mesh(secGeo, secMat)
    section.name = 'crossSection'
    section.castShadow = false
    section.renderOrder = 4
    const rim = kit.line(tone.value, 3)
    const rim2 = kit.line(tone.value, 2)
    const secLabel = kit.label('', { kind: 'value' })
    kit.draggable(section, {
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      move: (p) => kit.setParam('xc', Math.round((disc ? p.x / k + mid : Math.abs(p.x) / k) * 100) / 100),
    })
    kit.inspect(section, () => ({ name: disc ? 'Cross-section disc' : 'Cross-section shell', lines: [`x = ${fmt(last.xc, 3)}`, `${disc ? 'radius' : 'height'} f(x) = ${fmt(fn.f(last.xc), 4)}`, `area = ${fmt(last.area, 4)}`, 'Drag along the solid (pause first).'] }))

    // Bead that traces a circle during the sweep.
    const bead = kit.sphere(0.1, kit.mat.plastic(palette.white, 0.15))
    bead.name = 'bead'
    const radius = kit.rod(kit.mat.glow(palette.white, 0.8), 0.014)
    const trail = kit.line(palette.white, 2.2, { opacity: 0.9 })
    const rLabel = kit.label('', { kind: 'value' })
    const volLabel = kit.label('', { kind: 'note' })
    const trailPts: THREE.Vector3[] = []

    let last = { A: g0.A, B: g0.B, exact: g0.exact, xc: g0.xcUser, area: g0.area(g0.xcUser) }
    let profKey = ''
    return {
      update({ data: d }, _values, opts) {
        const g = d.g
        const { A, B, N } = g
        last = { A, B, exact: g.exact, xc: d.xc, area: g.area(d.xc) }

        // Plane, axis and profile.
        panel.visible = d.panel > 0.01
        panelMat.opacity = 0.07 * d.panel
        grid.visible = d.panel > 0.01 && opts.helpers
        gridMat.opacity = 0.5 * d.panel
        axisRod.group.visible = turn.mesh.visible = turnHead.group.visible = d.axisShow > 0
        axisLabel.show(d.axisShow > 0.5)
        turn.mesh.visible = turnHead.group.visible = d.axisShow > 0 && opts.helpers
        const pk = `${A}|${B}`
        if (pk !== profKey) {
          profKey = pk
          prof.set(profPts(A, B))
          sheetBuf.begin()
          const M = 96
          for (let i = 0; i < M; i++) {
            const xa = A + ((B - A) * i) / M,
              xb = A + ((B - A) * (i + 1)) / M
            const p0 = P(xa, 0, 0),
              p1 = P(xb, 0, 0),
              p2 = P(xb, fn.f(xb), 0),
              p3 = P(xa, fn.f(xa), 0)
            sheetBuf.quad(p0, p1, p2, p3, sheetCol)
          }
          sheetBuf.end()
        }
        full.reveal(d.profile)
        prof.reveal(d.profile)
        fLabel.show(d.profile > 0.9).set(`y = ${fn.name}`).at(V(P(B, fn.f(B), 0)).add(v3(disc ? 0.2 : 0.15, 0.38, 0)))
        sheet.visible = ghost.visible = d.profile > 0.05
        sheetMat.opacity = 0.34 * d.profile * (d.theta >= 2 * Math.PI - 1e-6 ? 0.5 : 1)
        ghostMat.opacity = 0.12 * d.profile * (d.theta > 0 ? 1 : 0)
        ghost.visible = sheet.visible && d.theta > 0
        if (disc) sheet.rotation.set(d.theta, 0, 0)
        else sheet.rotation.set(0, -d.theta, 0)
        const sweeping = d.theta > 0 && d.theta < 2 * Math.PI - 1e-6
        edge.set(sweeping ? Array.from({ length: 49 }, (_, i) => V(P(A + ((B - A) * i) / 48, fn.f(A + ((B - A) * i) / 48), d.theta))) : [])

        // Surface of revolution.
        const showSurf = d.theta > 1e-3
        const sk = `${A}|${B}|${N}|${d.theta}`
        if (showSurf && sk !== surfKey) {
          surfKey = sk
          cur.A = A
          cur.B = B
          cur.N = N
          cur.th = d.theta
          for (const s of surfaces) s.set()
        }
        const op = 0.5 * d.surface
        for (const s of surfaces) {
          s.mesh.visible = showSurf
          s.material.opacity = op
        }
        if (disc) {
          endA.mesh.visible = showSurf && fn.f(A) > 1e-6
          endB.mesh.visible = showSurf && fn.f(B) > 1e-6
        } else {
          endA.mesh.visible = showSurf && A > 1e-6 && fn.f(A) > 1e-6
          endB.mesh.visible = showSurf && fn.f(B) > 1e-6
        }

        // Bead and its circle.
        const showBead = d.bead > 0
        bead.visible = showBead
        const fx = fn.f(d.xc)
        const bp = V(P(d.xc, fx, d.theta))
        bead.position.copy(bp)
        bead.scale.setScalar(0.1 * Math.max(0.001, d.bead))
        const axisPt = disc ? v3((d.xc - mid) * k, 0, 0) : v3(0, Yb + fx * k, 0)
        radius.mesh.visible = showBead && opts.helpers
        radius.set(axisPt, bp)
        rLabel.show(showBead).set(disc ? `r = f(x) = ${fmt(fx, 3)}` : `r = x = ${fmt(d.xc, 3)}`).at(axisPt.clone().lerp(bp, 0.5).add(disc ? v3(0.25, 0, 0.25) : v3(0, 0.28, 0)))
        if (showBead && d.theta > 0.01) {
          trailPts.length = 0
          const n = Math.max(2, Math.ceil((64 * d.theta) / (2 * Math.PI)))
          for (let i = 0; i <= n; i++) trailPts.push(V(P(d.xc, fx, (d.theta * i) / n)))
          trail.set(trailPts)
        } else trail.set([])

        // Cross-section.
        const showSec = d.section > 0
        section.visible = showSec
        secMat.opacity = 0.42 * d.section
        secLabel.show(d.section > 0.5)
        rim.set([])
        rim2.set([])
        if (showSec) {
          if (disc) {
            section.scale.set(0.035, Math.max(1e-4, fx * k), Math.max(1e-4, fx * k))
            section.position.set((d.xc - mid) * k, 0, 0)
            rim.set(arc(v3((d.xc - mid) * k, 0, 0), fx * k, 'x', 0, 2 * Math.PI, 72))
            secLabel.set(`A(x) = πf(x)² = ${fmt(g.area(d.xc), 3)}`).at(v3((d.xc - mid) * k, fx * k + 0.45, 0))
          } else {
            section.scale.set(Math.max(1e-4, d.xc * k), Math.max(1e-4, fx * k), Math.max(1e-4, d.xc * k))
            section.position.set(0, Yb + (fx * k) / 2, 0)
            rim.set(arc(v3(0, Yb + fx * k, 0), d.xc * k, 'y', 0, 2 * Math.PI, 72))
            rim2.set(arc(v3(0, Yb, 0), d.xc * k, 'y', 0, 2 * Math.PI, 72))
            secLabel.set(`2πx·f(x) = ${fmt(g.area(d.xc), 3)}`).at(v3(d.xc * k, Yb + fx * k + 0.4, 0))
          }
        }

        // Slices.
        const s = d.slices
        const showSlices = s > 0 && d.sliceShow > 0
        let count = 0
        shellBuf.begin()
        if (showSlices) {
          for (let i = 0; i < N; i++) {
            const grow = ease.out(clamp((s - i) / 0.6, 0, 1))
            if (grow <= 0) break
            const glow = clamp(1 - (s - i - 0.6) / 1.4, 0, 1) * (s >= N ? 0 : 1)
            dc.copy(cA).lerp(cB, N > 1 ? i / (N - 1) : 0).lerp(glowC, glow * 0.75)
            const m = g.mids[i]
            const h = fn.f(m)
            const sz = d.sliceShow
            if (disc) {
              setInstance(discs, count, (m - mid) * k, 0, 0, g.dx * k * 0.9 * sz, Math.max(1e-4, h * k * grow), Math.max(1e-4, h * k * grow))
              discs.setColorAt(count, dc)
              count++
            } else {
              const r0 = A + i * g.dx,
                r1 = r0 + g.dx
              const ri = r0 + g.dx * 0.06,
                ro = r1 - g.dx * 0.06
              const hh = h * grow * sz
              for (let j = 0; j < SEG; j++) {
                const ta = T0 + ((T1 - T0) * j) / SEG,
                  tb = T0 + ((T1 - T0) * (j + 1)) / SEG
                const na: Pt = [Math.cos(ta), 0, Math.sin(ta)],
                  nb: Pt = [Math.cos(tb), 0, Math.sin(tb)]
                const ia: Pt = [-na[0], 0, -na[2]],
                  ib: Pt = [-nb[0], 0, -nb[2]]
                // outer wall (outward), inner wall (inward), top (up), bottom (down)
                shellBuf.quadN(P(ro, 0, ta), P(ro, hh, ta), P(ro, hh, tb), P(ro, 0, tb), na, na, nb, nb, dc)
                if (ri > 1e-6) shellBuf.quadN(P(ri, 0, ta), P(ri, 0, tb), P(ri, hh, tb), P(ri, hh, ta), ia, ib, ib, ia, dc)
                shellBuf.quadN(P(ri, hh, ta), P(ri, hh, tb), P(ro, hh, tb), P(ro, hh, ta), [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], dc)
                shellBuf.quadN(P(ri, 0, ta), P(ro, 0, ta), P(ro, 0, tb), P(ri, 0, tb), [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], dc)
              }
              shellBuf.quad(P(ri, 0, T0), P(ri, hh, T0), P(ro, hh, T0), P(ro, 0, T0), dc)
              shellBuf.quad(P(ri, 0, T1), P(ro, 0, T1), P(ro, hh, T1), P(ri, hh, T1), dc)
              count++
            }
          }
        }
        shellBuf.end()
        discs.count = disc ? count : 0
        discs.visible = disc && count > 0
        discs.instanceMatrix.needsUpdate = true
        if (discs.instanceColor) discs.instanceColor.needsUpdate = true
        shells.visible = !disc && count > 0
        const running = g.terms.slice(0, Math.min(N, Math.floor(s + 1e-9))).reduce((a, b) => a + b, 0)
        sliceLabel.show(showSlices && d.volume < 0.5).set(`V_${Math.min(N, Math.floor(s + 1e-9))} = ${fmt(running, 4)}`)
        sliceLabel.at(disc ? v3(0, top + 0.6, 0) : v3(-0.4, Yb + top + 0.55, 0.6))
        volLabel.show(d.volume > 0.3).set(`V = ${fmt(g.exact / Math.PI, 4)}π ≈ ${fmt(g.exact, 4)}`).at(disc ? v3(0, top + 0.6, 0) : v3(-0.4, Yb + top + 0.55, 0.6))
      },
    }
  },
}

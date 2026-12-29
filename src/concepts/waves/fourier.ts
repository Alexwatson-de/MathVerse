import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { coefficient, coefficientPlain, coefficientShort, coefficientTex, gibbsPeak, harmonics, meanSquare, partialSum, target, TAU, waveforms } from '../../simulations/waves'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { fade, fadeable, finish, harmonicColor, place, placeAlong } from './shared'

/** Layout (scene units): epicycle centre, trace head, window length and amplitude scale. */
// Comb lane j sits at depth −(j+1)·lane and height y0 + (j+1)·rise, a staircase that keeps the
// lanes (and their labels) apart on screen from the default, slightly elevated camera.
export const LAYOUT = { cx: -4.6, y0: 2.05, head: -1.8, length: 7.2, scale: 0.85, window: 4 * Math.PI, lane: 0.8, rise: 0.3, bars: 1.35 }
const laneY = (j: number) => LAYOUT.y0 + (j + 1) * LAYOUT.rise
const laneZ = (j: number) => -(j + 1) * LAYOUT.lane
export const GIBBS_LIMIT = (2 / Math.PI) * 1.851937051982466 // (2/π)·Si(π) ≈ 1.17898
const MAX_N = 31

export type FourierData = {
  kind: number
  N: number
  H: number[]
  /** Weight in [0, 1] of each harmonic in H (grows in as it is added). */
  w: number[]
  theta: number
  K: number
  show: { target: number; epicycles: number; comb: number; gibbs: number; bars: number }
  gibbs: { theta: number; value: number } | null
}

const smoothIntegral = (t: number, a: number, D: number) => {
  if (t <= a) return 0
  if (t >= a + D) return D / 2 + (t - a - D)
  const p = (t - a) / D
  return D * (p ** 3 - p ** 4 / 2)
}

export function fourierModel(v: Values) {
  const kind = Math.round(v.shape)
  const N = Math.round(v.N)
  const H = harmonics(kind, N)
  const name = waveforms[kind] ?? 'Square'
  const b = (n: number) => coefficient(kind, n)
  const buildCount = Math.max(0, H.length - 2)
  const gN = gibbsPeak(kind, N)
  // Numerical table: RMS error of S_n for every n ≤ N (midpoint rule, built incrementally).
  const M = 2048
  const grid = Array.from({ length: M }, (_, i) => -Math.PI + (TAU * (i + 0.5)) / M)
  const targetGrid = grid.map((x) => target(kind, x))
  const partial = new Float64Array(M)
  const rms: number[] = []
  const err = () => {
    let acc = 0
    for (let i = 0; i < M; i++) acc += (partial[i] - targetGrid[i]) ** 2
    return Math.sqrt(acc / M)
  }
  rms.push(err())
  for (let n = 1; n <= N; n++) {
    const bn = b(n)
    if (bn) for (let i = 0; i < M; i++) partial[i] += bn * Math.sin(n * grid[i])
    rms.push(err())
  }
  const finalRms = rms[N]
  const stages = sequence([
    {
      id: 'target',
      label: 'Target waveform',
      duration: 3,
      simple: `The ghost curve is a ${name.toLowerCase()} wave. The goal: build it only out of smooth sine waves.`,
      math: `Target f(θ) with period 2π: ${kind === 0 ? 'f = sign(sin θ)' : kind === 1 ? 'f = θ/π on (−π, π), repeated' : 'f = (2/π) arcsin(sin θ)'}. It is odd, so only sine terms appear: f(θ) = Σ bₙ sin(nθ).`,
      advanced: 'Any square-integrable 2π-periodic function has a Fourier series that converges to it in the mean-square sense. For odd functions every cosine coefficient aₙ vanishes.',
      tex: `f(\\theta) = \\sum_{n=1}^{\\infty} \\textcolor{${palette.amber}}{b_n}\\sin(n\\theta)`,
    },
    {
      id: 'first',
      label: 'The fundamental',
      duration: 4,
      view: 'epicycles',
      simple: 'One rotating arm. Its tip goes round a circle, and its height traces a plain sine wave along the time axis.',
      math: `b₁ = ${fmt(b(1), 4)}. The arm has length |b₁| and turns at angular speed 1 (one turn per period). Its height is b₁ sin θ.`,
      advanced: `The coefficient comes from projecting f onto sin θ: b₁ = (1/π)∫₋π^π f(θ) sin θ dθ. For this waveform ${coefficientPlain[kind]}.`,
      tex: `S_1(\\theta) = \\textcolor{${harmonicColor(0)}}{b_1\\sin\\theta}`,
    },
    {
      id: 'second',
      label: `Add harmonic ${H[1]}`,
      duration: 4,
      simple: `A second, smaller arm rides on the tip of the first and spins ${H[1]} times as fast. The traced curve starts to bend toward the target.`,
      math: `b_${H[1]} = ${fmt(b(H[1]), 4)}. S = b₁ sin θ + b_${H[1]} sin ${H[1]}θ. Each new arm adds one term of the series.${kind !== 1 ? ' Even harmonics have bₙ = 0 for this waveform, so they are skipped.' : ''}`,
      advanced: 'Adding vectors tip to tail is adding complex numbers bₙe^{inθ}; the height of the chain tip is the imaginary part, which is the partial sum of the sine series.',
      tex: `S_N(\\theta) = \\sum_{n\\le N} \\textcolor{${harmonicColor(1)}}{b_n\\sin(n\\theta)}`,
    },
    {
      id: 'build',
      label: 'Adding harmonics one by one',
      duration: 8,
      view: 'comb',
      simple: `More and more arms are added (up to n = ${N}). The amber partial sum hugs the ghost target closer and closer. Each harmonic also has its own lane in the comb behind.`,
      math: `${buildCount} more terms are added. The RMS error ‖S_N − f‖ shrinks: by Parseval, ‖S_N − f‖² = ⟨f²⟩ − ½Σ_{n≤N} bₙ².`,
      advanced: `${kind === 2 ? 'Triangle coefficients fall as 1/n², so convergence is fast and uniform: the function is continuous with a piecewise-smooth derivative.' : 'Coefficients fall only as 1/n because the waveform jumps, so convergence is slow and not uniform near the jumps.'}`,
      tex: `\\lVert S_N - f\\rVert^2 = \\langle f^2\\rangle - \\tfrac12\\sum_{n\\le N} \\textcolor{${palette.amber}}{b_n^2}`,
    },
    {
      id: 'gibbs',
      label: kind === 2 ? 'No Gibbs overshoot' : 'Gibbs phenomenon',
      duration: 6,
      view: 'gibbs',
      simple:
        kind === 2
          ? 'The machine pauses. The triangle has no jumps, so the partial sum settles onto it everywhere without overshooting.'
          : 'The machine pauses at a jump. Right next to it the partial sum overshoots by about 9% of the jump, and adding more terms does not remove that bump: it only squeezes it closer to the jump.',
      math:
        kind === 2
          ? `Max |S_N − f| → 0 uniformly; with N = ${N} it is already small because |bₙ| ≤ 8/(π²n²).`
          : `Peak of S_${N} next to the jump = ${fmt(gibbsPeak(kind, N).value, 4)} (target 1). As N → ∞ it tends to (2/π)Si(π) ≈ 1.1790: an overshoot of ≈ 8.95% of the jump size 2.`,
      advanced:
        kind === 2
          ? 'Uniform convergence holds for continuous, piecewise-smooth periodic functions (Dirichlet–Jordan). The Gibbs phenomenon is specific to jump discontinuities.'
          : 'Near the jump S_N(θ) ≈ (2/π)Si(Nθ), whose maximum Si(π) is independent of N. Convergence is pointwise (to the midpoint 0 at the jump) and in mean square, but not uniform. Smoothing factors (Fejér, Lanczos σ) remove the overshoot.',
      tex: kind === 2 ? `\\max|S_N - f| \\to 0` : `\\max S_N \\to \\textcolor{${palette.rose}}{\\tfrac{2}{\\pi}\\mathrm{Si}(\\pi) \\approx 1.179}`,
    },
    {
      id: 'spectrum',
      label: 'The coefficients (spectrum)',
      duration: 5,
      view: 'spectrum',
      simple: 'The bars on the floor show how much of each harmonic the wave contains. This list of sizes is the spectrum: what an ear or a synthesiser cares about.',
      math: `${coefficientPlain[kind]}. Bars show |bₙ| for n = 1…${N}${kind !== 1 ? '; even n have no bar because bₙ = 0' : ''}.`,
      advanced: 'bₙ = (1/π)∫₋π^π f(θ) sin(nθ) dθ follows from the orthogonality ∫ sin(mθ) sin(nθ) dθ = π δₘₙ. The decay rate of |bₙ| reflects smoothness: 1/n for jumps, 1/n² for kinks.',
      tex: `\\textcolor{${palette.amber}}{${coefficientTex[kind]}}`,
    },
    {
      id: 'summary',
      label: 'Waves from circles',
      duration: 3,
      view: 'default',
      simple: 'Rotating circles of the right sizes and speeds can draw any repeating shape. That is the Fourier series.',
      math: `S_${N} uses ${H.length} non-zero terms (harmonics ${H.slice(0, 4).join(', ')}${H.length > 4 ? ', …' : ''}) and leaves an RMS error of ${fmt(finalRms, 4)}.`,
      advanced: 'Musical timbre, JPEG and MP3 compression, and the solution of the heat and wave equations all rest on expanding signals in sinusoids.',
      tex: `f(\\theta) = \\sum_n b_n \\sin(n\\theta)`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  // Times at which each harmonic is added.
  const add = H.map((_, j) => {
    if (j === 0) return S.first.start + 0.3
    if (j === 1) return S.second.start + 0.3
    const span = S.build.end - S.build.start - 0.9
    return S.build.start + 0.3 + (span * (j - 2)) / Math.max(1, buildCount)
  })
  const grow = Math.min(0.6, buildCount > 0 ? (S.build.end - S.build.start - 0.9) / buildCount : 0.6)
  const weightsAt = (t: number) => H.map((_, j) => ease.out(phase(t, add[j], add[j] + grow)))
  // Speed profile: the machine slows to a stop during the Gibbs stage and restarts after it.
  const G0 = S.gibbs.start,
    D1 = 1.2,
    G1 = S.gibbs.end,
    D2 = 1.0
  const tau = (t: number) => t - smoothIntegral(t, G0, D1) + smoothIntegral(t, G1 - D2, D2)
  const tauFreeze = G0 + D1 / 2
  const nominal = v.omega
  // Choose ω₀ so that when the machine stops a jump sits at the centre of the trace window.
  const omega0 =
    kind === 1
      ? ((2 * Math.max(0, Math.round((nominal * tauFreeze) / Math.PI / 2 - 0.5)) + 1) * Math.PI) / tauFreeze
      : (Math.max(1, Math.round((nominal * tauFreeze) / Math.PI)) * Math.PI) / tauFreeze
  const thetaAt = (t: number) => omega0 * tau(t)
  const parseval = (n: number) => {
    let s = 0
    for (let m = 1; m <= n; m++) s += b(m) ** 2
    return Math.sqrt(Math.max(0, meanSquare[kind] - s / 2))
  }
  const peaks = Array.from({ length: N }, (_, i) => [i + 1, gibbsPeak(kind, i + 1).value] as [number, number])
  const thetaF = thetaAt(G0 + D1 + 0.01)
  // Overshoot location next to the jump at the window centre (numerical search).
  let gibbs: FourierData['gibbs'] = null
  if (kind !== 2) {
    const centre = thetaF - LAYOUT.window / 2
    const span = (6 * Math.PI) / (N + 1)
    let best = -Infinity,
      at = centre
    for (let i = 0; i <= 600; i++) {
      const th = centre - span + (2 * span * i) / 600
      const y = partialSum(kind, N, th)
      if (y > best) {
        best = y
        at = th
      }
    }
    gibbs = { theta: at, value: best }
  }
  const nAt = (t: number) => {
    const w = weightsAt(t)
    let n = 0
    w.forEach((x, j) => x > 0.5 && (n = H[j]))
    return n
  }
  const duration = S.summary.end
  return {
    duration,
    stages,
    charts: [
      {
        title: 'RMS error ‖S_N − f‖ (numerical quadrature)',
        xLabel: 'N',
        x: nAt,
        series: [
          { label: 'RMS error', color: palette.amber, points: rms.map((r, n) => [n, r] as [number, number]) },
          { label: 'Parseval', color: palette.steel, points: rms.map((_, n) => [n, parseval(n)] as [number, number]) },
        ],
      },
      {
        title: 'Largest value of S_N (Gibbs)',
        xLabel: 'N',
        x: nAt,
        series: [
          { label: 'max S_N', color: palette.rose, points: peaks },
          { label: kind === 2 ? 'target max 1' : '(2/π)Si(π)', color: palette.steel, points: [[1, kind === 2 ? 1 : GIBBS_LIMIT], [N, kind === 2 ? 1 : GIBBS_LIMIT]] as [number, number][] },
        ],
      },
    ],
    at(t: number) {
      const w = weightsAt(t)
      const theta = thetaAt(t)
      const n = nAt(t)
      const latest = H.filter((_, j) => w[j] > 0).at(-1)
      const sTip = H.reduce((acc, m, j) => acc + w[j] * b(m) * Math.sin(m * theta), 0)
      const fT = target(kind, theta)
      const inG = t >= S.gibbs.start && t < S.spectrum.start
      const values: Readout[] = [
        { label: 'Waveform', value: name, kind: 'model' },
        { label: 'Highest harmonic N', value: n, kind: 'model' },
        { label: 'Non-zero terms', value: H.filter((_, j) => w[j] > 0.5).length, kind: 'model' },
        { label: 'Fundamental speed ω₀', value: omega0, unit: 'rad/s', kind: 'model', digits: 3 },
        { label: 'Phase θ (mod 2π)', value: ((theta % TAU) + TAU) % TAU, unit: 'rad', kind: 'model', digits: 3 },
        { label: 'Chain tip S_N(θ)', value: sTip, kind: 'exact', digits: 4 },
        { label: 'Target f(θ)', value: fT, kind: 'exact', digits: 4 },
        { label: 'RMS error (quadrature)', value: rms[n], kind: 'numerical', digits: 5, emphasis: t >= S.build.start && t < S.build.end },
        { label: 'RMS error (Parseval)', value: parseval(n), kind: 'exact', digits: 5 },
      ]
      if (latest) values.splice(3, 0, { label: `Latest coefficient b${latest}`, value: b(latest), kind: 'exact', digits: 5 }, { label: 'Coefficient formula', value: coefficientShort[kind], kind: 'exact' })
      if (t >= S.gibbs.start && kind !== 2) {
        const g = gN
        values.push(
          { label: `Peak of S_${N} near the jump`, value: g.value, kind: 'numerical', digits: 5, emphasis: inG },
          { label: 'Overshoot / jump size', value: `${fmt((g.value - 1) * 50, 2)} %`, kind: 'numerical' },
          { label: 'Limit (2/π)Si(π)', value: GIBBS_LIMIT, kind: 'exact', digits: 5 },
        )
      }
      let tex = `S_{${n}}(${tn(((theta % TAU) + TAU) % TAU, 2)}) = ${tn(sTip, 4)},\\quad f = ${tn(fT, 3)}`
      if (latest && t < S.gibbs.start) tex = `b_{${latest}} = ${tn(b(latest), 4)},\\quad S_{${n}}(\\theta) = ${tn(sTip, 3)},\\quad \\text{RMS} = ${tn(rms[n], 4)}`
      if (inG && kind !== 2) tex = `\\max S_{${N}} = ${tn(gN.value, 4)} \\;\\to\\; \\tfrac{2}{\\pi}\\mathrm{Si}(\\pi) = ${tn(GIBBS_LIMIT, 4)}`
      let note: string
      if (t < S.first.start) note = `Target: ${name.toLowerCase()} wave of period 2π (ghost curve).`
      else if (t < S.build.start) note = latest ? `Arm for n = ${latest}: radius |b${latest}| = ${fmt(Math.abs(b(latest)), 4)}, spinning ${latest}× as fast as the first.` : 'Adding the fundamental.'
      else if (t < S.gibbs.start) note = `N = ${n}: RMS error ${fmt(rms[n], 4)} (was ${fmt(rms[H[0]], 4)} with one term).`
      else if (t < S.spectrum.start) note = kind === 2 ? `Triangle: the partial sum meets the corners without overshoot; max error ${fmt(Math.abs(gN.value - 1), 4)}.` : `Overshoot ${fmt((gN.value - 1) * 50, 2)}% of the jump at N = ${N}; it tends to 8.95% as N grows.`
      else if (t < S.summary.start) note = `|bₙ| decays like 1/n${kind === 2 ? '²' : ''}${kind !== 1 ? '; even harmonics are absent' : ''}.`
      else note = `${H.length} circles reproduce the ${name.toLowerCase()} wave with RMS error ${fmt(rms[N], 4)}.`
      const data: FourierData = {
        kind,
        N,
        H,
        w,
        theta,
        K: H.length,
        show: {
          target: ease.out(phase(t, 0, 0.8)),
          epicycles: ease.out(phase(t, S.first.start, S.first.start + 0.6)),
          comb: ease.out(phase(t, S.first.start + 0.5, S.first.start + 1.3)),
          gibbs: kind !== 2 ? ease.out(phase(t, S.gibbs.start + 1, S.gibbs.start + 1.8)) * (1 - phase(t, S.spectrum.start, S.spectrum.start + 0.5)) : 0,
          bars: ease.out(phase(t, S.spectrum.start, S.spectrum.start + 1.5)),
        },
        gibbs,
      }
      return { values, tex, note, data }
    },
  }
}

export const fourierSeries: Concept<FourierData> = {
  id: 'fourier-series',
  title: 'Fourier series: waves from rotating circles',
  category: 'Advanced Mathematical Concepts',
  difficulty: 'Advanced',
  dimension: '3D',
  kind: 'Accumulation',
  objective: 'Build a square, sawtooth or triangle wave by adding harmonics one at a time, as a chain of rotating circles (epicycles), and see convergence and the Gibbs overshoot.',
  summary: 'A chain of arms with radii |bₙ| and angular speeds n traces the partial sum S_N along a time axis. Each harmonic has its own lane; RMS error shrinks while a ~9% overshoot persists at jumps.',
  formula: 'f(\\theta) = \\sum_{n=1}^{\\infty} b_n \\sin(n\\theta),\\qquad b_n = \\frac{1}{\\pi}\\int_{-\\pi}^{\\pi} f(\\theta)\\sin(n\\theta)\\,d\\theta',
  expected: [
    'The chain tip height equals the partial sum S_N(θ) at every instant.',
    'Coefficients match 4/(nπ) (square, odd n), 2(−1)ⁿ⁺¹/(nπ) (sawtooth), 8(−1)^((n−1)/2)/(π²n²) (triangle, odd n).',
    'The RMS error decreases with N and agrees with Parseval’s identity.',
    'For jumps the peak of S_N tends to (2/π)Si(π) ≈ 1.179, i.e. ≈ 1.09 of the jump measured from the bottom.',
  ],
  related: ['superposition-beats', 'standing-waves'],
  keywords: ['fourier', 'fourier series', 'harmonics', 'epicycles', 'square wave', 'sawtooth', 'triangle wave', 'gibbs', 'gibbs phenomenon', 'partial sum', 'spectrum', 'coefficients', 'sine series', 'parseval', 'rotating circles'],
  params: [
    { key: 'shape', label: 'Target waveform', min: 0, max: 2, step: 1, value: 0, options: [...waveforms], group: 'Series' },
    { key: 'N', label: 'Highest harmonic N', min: 3, max: MAX_N, step: 1, value: 15, group: 'Series' },
    { key: 'omega', label: 'Rotation speed', min: 0.5, max: 1.5, step: 0.05, value: 0.85, unit: 'rad/s', group: 'Display' },
  ],
  views: {
    default: { position: [0.4, 6.2, 16.2], target: [0.4, 2.2, -1.2] },
    epicycles: { position: [-3.6, 3.4, 7.6], target: [-3.0, 2.0, -0.4] },
    comb: { position: [10.4, 7.4, 8.6], target: [1.4, 2.0, -2.0] },
    gibbs: { position: [1.8, 2.9, 4.6], target: [1.8, 2.5, -0.3] },
    spectrum: { position: [1.5, 3.8, 9.0], target: [1.5, 0.9, 0.6] },
  },
  environment: { ground: 0, radius: 7.5 },
  model: fourierModel,
  scene(kit) {
    const high = kit.high
    const { cx, y0, head, length, scale, window: W, bars: barZ } = LAYOUT
    const P = high ? 300 : 140
    const KMAX = high ? 6 : 4
    const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    const c = length / W
    const traceX = (theta: number, th: number) => head + c * (theta - th)

    // Time axis and zero line of the trace plane
    const axisMat = kit.mat.matte('#7c8696', 0.6)
    const zero = kit.rod(axisMat, 0.01)
    zero.set(V(head, y0), V(head + length + 0.25, y0))
    kit.label('θ (older →)', { kind: 'axis' }).at(V(head + length + 0.15, y0 - 0.3))
    const plusOne = kit.line(palette.steel, 1, { dashed: true, opacity: 0.55 })
    const minusOne = kit.line(palette.steel, 1, { dashed: true, opacity: 0.55 })

    const ghostMat = fadeable(kit, '#dfe6f2', { opacity: 0.35, depthWrite: false })
    const ghost = kit.tube([V(head, y0), V(head + length, y0)], 0.03, ghostMat)
    ghost.mesh.name = 'target'
    ghost.mesh.castShadow = false
    const sumMat = kit.mat.plastic(palette.amber, 0.25)
    const sum = kit.tube([V(head, y0), V(head + length, y0)], 0.034, sumMat)
    sum.mesh.name = 'partialSum'
    const pen = kit.sphere(0.07, kit.mat.plastic(palette.white, 0.2))
    pen.name = 'pen'
    const link = kit.line(palette.white, 1.4, { dashed: true, opacity: 0.85 })

    // Epicycle chain: instanced rings, arms and joints, coloured per harmonic.
    const rings = kit.instanced(new THREE.TorusGeometry(1, 0.022, 8, high ? 72 : 48), kit.mat.glow('#ffffff', 0.85), MAX_N)
    rings.name = 'rings'
    rings.castShadow = false
    const armGeo = new THREE.CylinderGeometry(1, 1, 1, 10)
    armGeo.translate(0, 0.5, 0)
    const arms = kit.instanced(armGeo, kit.mat.plastic('#e8edf5', 0.3), MAX_N)
    arms.name = 'arms'
    const joints = kit.instanced(new THREE.SphereGeometry(1, 14, 10), kit.mat.plastic('#ffffff', 0.25), MAX_N + 1)
    joints.name = 'joints'
    const hub = kit.mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.3, 24), kit.mat.metal('#59616e', 0.3))
    hub.rotation.x = Math.PI / 2
    hub.position.set(cx, y0, -0.12)
    const tip = kit.sphere(0.06, kit.mat.plastic(palette.amber, 0.2))
    tip.name = 'tip'

    // Comb lanes: each harmonic as its own sine tube behind the trace.
    const combs = Array.from({ length: KMAX }, (_, j) => {
      const mat = fadeable(kit, harmonicColor(j), { roughness: 0.3 })
      const tube = kit.tube([V(head, laneY(j), laneZ(j)), V(head + length, laneY(j), laneZ(j))], 0.02, mat)
      tube.mesh.name = 'comb' + j
      const base = kit.rod(axisMat, 0.006)
      base.set(V(head, laneY(j), laneZ(j)), V(head + length, laneY(j), laneZ(j)))
      const lab = kit.label('', { kind: 'value' }).at(V(head + length + 0.75, laneY(j), laneZ(j)))
      return { mat, tube, base, lab }
    })
    const combMore = kit.label('', { kind: 'label' })

    // Gibbs marker
    const gRing = kit.mesh(new THREE.TorusGeometry(0.16, 0.014, 10, 40), kit.mat.glow(palette.rose))
    gRing.name = 'gibbsMarker'
    gRing.castShadow = false
    const gLabel = kit.label('', { kind: 'value' })
    const gLine = kit.line(palette.rose, 1.6, { dashed: true })

    // Spectrum bars on the floor in front
    const bars = kit.instanced(new THREE.BoxGeometry(1, 1, 1), kit.mat.plastic('#ffffff', 0.3), MAX_N)
    bars.name = 'spectrum'
    const barBase = kit.rod(axisMat, 0.012)
    const barLabels = [kit.label('n', { kind: 'axis' }), kit.label('|bₙ|', { kind: 'axis' })]
    const barTicks = Array.from({ length: 4 }, () => kit.label('', { kind: 'axis' }))
    const col = new THREE.Color()

    let last: FourierData | null = null
    kit.inspect(sum.mesh, () => ({ name: 'Partial sum S_N', lines: last ? [`N = ${last.N}`, `${last.H.length} non-zero terms`] : [] }))

    return {
      update({ data }, _values, opts) {
        last = data
        const { kind, H, w, theta, show } = data
        const S = (th: number) => H.reduce((acc, n, j) => acc + w[j] * coefficient(kind, n) * Math.sin(n * th), 0)
        const ths = Array.from({ length: P + 1 }, (_, i) => theta - (W * i) / P)

        fade(ghost.mesh, ghostMat, show.target, 0.4)
        if (ghost.mesh.visible) ghost.set(ths.map((th) => V(traceX(theta, th), y0 + scale * target(kind, th), -0.02)))
        plusOne.set(opts.helpers ? [V(head, y0 + scale), V(head + length, y0 + scale)] : [])
        minusOne.set(opts.helpers ? [V(head, y0 - scale), V(head + length, y0 - scale)] : [])

        // Chain
        const on = show.epicycles > 0
        let x = cx,
          y = y0
        let count = 0
        if (on) {
          place(joints, 0, [cx, y0, 0], 0.045)
          H.forEach((n, j) => {
            const r = scale * w[j] * Math.abs(coefficient(kind, n))
            if (w[j] <= 0) return
            const bx = scale * w[j] * coefficient(kind, n) * Math.cos(n * theta),
              by = scale * w[j] * coefficient(kind, n) * Math.sin(n * theta)
            place(rings, count, [x, y, 0], [r, r, r])
            rings.setColorAt(count, col.set(harmonicColor(j)))
            placeAlong(arms, count, V(x, y, 0.01), V(bx, by, 0), Math.hypot(bx, by), Math.max(0.006, Math.min(0.02, r * 0.06)))
            x += bx
            y += by
            count++
            place(joints, count, [x, y, 0.01], Math.max(0.012, Math.min(0.04, r * 0.2)))
          })
        }
        finish(rings, count)
        finish(arms, count)
        finish(joints, on ? count + 1 : 0)
        hub.visible = on
        tip.visible = on && count > 0
        tip.position.set(x, y, 0.02)
        const ySum = y0 + scale * S(theta)
        pen.visible = on && count > 0
        pen.position.set(head, ySum, 0)
        link.set(on && count > 0 ? [V(x, y, 0.02), V(head, ySum, 0)] : [])
        sum.mesh.visible = on && count > 0
        if (sum.mesh.visible) sum.set(ths.map((th) => V(traceX(theta, th), y0 + scale * S(th))))

        // Comb lanes
        combs.forEach((cmb, j) => {
          const n = H[j]
          const k = n !== undefined ? Math.min(show.comb, w[j] ?? 0) : 0
          fade(cmb.tube.mesh, cmb.mat, k)
          cmb.base.mesh.visible = k > 0 && opts.helpers
          cmb.lab.show(k > 0.5)
          if (k > 0) {
            const bn = coefficient(kind, n)
            cmb.tube.set(ths.filter((_, i) => i % 2 === 0).map((th) => V(traceX(theta, th), laneY(j) + scale * w[j] * bn * Math.sin(n * th), laneZ(j))))
            cmb.lab.set(`b${n} = ${fmt(bn, 3)}`)
          }
        })
        const extra = H.filter((_, j) => j >= KMAX && w[j] > 0.5).length
        combMore.show(extra > 0 && show.comb > 0).set(`+ ${extra} more harmonics`).at(V(head + length + 0.75, laneY(KMAX), laneZ(KMAX)))

        // Gibbs overshoot marker
        const g = data.gibbs
        const gOn = !!g && show.gibbs > 0
        gRing.visible = gOn
        gLabel.show(gOn)
        if (gOn && g) {
          const gx = traceX(theta, g.theta)
          const gy = y0 + scale * S(g.theta)
          gRing.position.set(gx, gy, 0.04)
          gRing.scale.setScalar(Math.max(0.001, show.gibbs))
          gLabel.set(`overshoot ${fmt((g.value - 1) * 50, 1)}% of jump`).at(V(gx, gy + 0.42, 0))
          gLine.set([V(gx - 0.9, y0 + scale * g.value, 0.02), V(gx + 0.9, y0 + scale * g.value, 0.02)])
        } else gLine.set([])

        // Spectrum bars
        const bOn = show.bars > 0
        const spacing = Math.min(0.42, length / data.N)
        let nb = 0
        for (let n = 1; bOn && n <= data.N; n++) {
          const bn = coefficient(kind, n)
          const h = Math.max(0.012, scale * 1.1 * Math.abs(bn) * show.bars)
          const xb = head + (n - 0.5) * spacing
          place(bars, nb, [xb, h / 2, barZ], [spacing * 0.62, h, spacing * 0.62])
          const j = H.indexOf(n)
          bars.setColorAt(nb, col.set(bn === 0 ? '#3a414d' : harmonicColor(Math.max(0, j))))
          nb++
        }
        finish(bars, nb)
        // Rod.set() updates visibility from the length, so assign visibility after it.
        barBase.set(V(head - 0.1, 0.004, barZ), V(head + data.N * spacing + 0.1, 0.004, barZ))
        barBase.mesh.visible = bOn
        barLabels[0].show(bOn).at(V(head + data.N * spacing + 0.35, 0.05, barZ))
        barLabels[1].show(bOn).at(V(head - 0.35, scale * 1.1 * Math.abs(coefficient(kind, 1)) + 0.15, barZ))
        barTicks.forEach((lab, i) => {
          const n = [1, 3, 5, 9][i]
          const show = bOn && n <= data.N
          lab.show(show)
          if (show) lab.set(String(n)).at(V(head + (n - 0.5) * spacing, -0.18, barZ + 0.25))
        })
      },
    }
  },
}

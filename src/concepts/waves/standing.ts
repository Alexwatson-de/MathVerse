import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { drivenString, harmonicFrequency, peakGain, standingWave, TAU, waveSpeed } from '../../simulations/waves'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { fade, fadeable, post } from './shared'

/** Scene length of the string (units); the physical length L is scaled to it. */
export const SPAN = 8
export const Y0 = 1.7
/** Drive point is the left end; the sweep dwells near each harmonic (u − 0.8 sin 2πu / 2π). */
const DWELL = 0.8
export const sweepFrequency = (f1: number, u: number) => f1 * (u - (DWELL * Math.sin(TAU * u)) / TAU)

export type StandingData = {
  n: number
  A: number
  L: number
  v: number
  t: number
  scale: number
  /** z offsets of the right- and left-moving components (lanes merge into the string). */
  laneR: number
  laneL: number
  ghosts: number
  solid: number
  probe: number
  nodes: number
  bracket: number
  resonance: number
  /** Drive state (resonance stage). */
  drive: { f: number; phase: number; a: number; gamma: number } | null
  sweep: { lo: number; hi: number; curve: [number, number][]; peak: number } | null
}

export function standingModel(v: Values) {
  const n = Math.round(v.n)
  const L = v.L,
    A = v.A
  const c = waveSpeed(v.tension, v.mu)
  const sw = standingWave(A, L, n, c)
  const f1 = harmonicFrequency(1, c, L)
  const fn = harmonicFrequency(n, c, L)
  const gamma = v.gamma
  const scale = SPAN / L
  // Drive amplitude chosen so the steady-state antinode amplitude at f_n equals the standing amplitude 2A.
  const gainN = peakGain(c, L, gamma, TAU * fn)
  const a = (2 * A) / gainN
  const u0 = 0.35,
    u1 = n + 0.45
  const xp = (L / n) * (Math.floor(n / 2) + 0.3)
  const stages = sequence([
    {
      id: 'string',
      label: 'A string fixed at both ends',
      duration: 3,
      simple: `A string of length ${fmt(L, 2)} m is clamped between two metal posts. Waves on it travel at a speed set by how tight and how heavy it is.`,
      math: `Wave speed v = √(T/μ) = √(${fmt(v.tension, 2)} N / ${fmt(v.mu, 2)} kg/m) = ${fmt(c, 3)} m/s. Both ends are fixed: y(0, t) = y(L, t) = 0 for all t.`,
      advanced: 'Small transverse displacements of a uniform string under tension T obey the wave equation y_tt = (T/μ) y_xx. Fixed ends are boundary conditions that only certain wave shapes can satisfy.',
      tex: `v = \\sqrt{\\textcolor{${palette.amber}}{T}/\\textcolor{${palette.amber}}{\\mu}},\\qquad y(0,t)=y(L,t)=0`,
    },
    {
      id: 'components',
      label: 'Two counter-propagating waves',
      duration: 5,
      simple: 'Picture two identical waves on the string: one running to the right, one running to the left. Each is shown in its own lane so you can see it move.',
      math: `y_R = A sin(kx − ωt) moves right and y_L = A sin(kx + ωt) moves left, both at v = ω/k = ${fmt(c, 3)} m/s with A = ${fmt(A, 2)} m and k = nπ/L = ${fmt(sw.k, 3)} rad/m.`,
      advanced: 'At a fixed end a wave reflects inverted. On a string fixed at both ends the left-moving wave is exactly the inverted reflection of the right-moving one, which is what makes the sum vanish at x = 0 and x = L.',
      tex: `\\textcolor{${palette.violet}}{y_R = A\\sin(kx-\\omega t)}\\qquad \\textcolor{${palette.blue}}{y_L = A\\sin(kx+\\omega t)}`,
    },
    {
      id: 'superpose',
      label: 'Superposition',
      duration: 6,
      simple: 'Slide the two lanes together and add them point by point. The sum (solid tube) does not travel at all: it just swells and shrinks in place.',
      math: `y = y_R + y_L = A[sin(kx − ωt) + sin(kx + ωt)] = 2A sin(kx) cos(ωt). At the probe x = ${fmt(xp, 2)} m the two coloured arrows stack to give the white point.`,
      advanced: 'The identity sin(α − β) + sin(α + β) = 2 sin α cos β separates space and time: the shape sin(kx) is fixed and only its size cos(ωt) changes. That separation is the hallmark of a standing wave.',
      tex: `\\textcolor{${palette.violet}}{y_R}+\\textcolor{${palette.blue}}{y_L} = \\textcolor{${palette.teal}}{2A\\sin(kx)\\cos(\\omega t)}`,
    },
    {
      id: 'nodes',
      label: 'Nodes and antinodes',
      duration: 5,
      simple: `Some points never move: the nodes (white rings). Halfway between them the string swings the most: the antinodes. Harmonic n = ${n} has ${n + 1} nodes counting both ends.`,
      math: `Nodes where sin(kx) = 0: x = mL/n = ${sw.nodes.map((x) => fmt(x, 2)).join(', ')} m. Antinodes where |sin(kx)| = 1, with amplitude 2A = ${fmt(2 * A, 3)} m. The dashed envelope is ±2A|sin kx|.`,
      advanced: 'Energy does not flow past a node on average: the two travelling components carry equal and opposite energy flux. Kinetic and potential energy slosh between antinodes and the regions near nodes twice per period.',
      tex: `\\textcolor{${palette.white}}{\\sin(kx)=0} \\Rightarrow x = \\frac{mL}{n},\\qquad |y| \\le 2A|\\sin kx|`,
    },
    {
      id: 'harmonic',
      label: 'Allowed frequencies',
      duration: 4,
      simple: `Only whole numbers of half-wavelengths fit between the posts. This pattern has n = ${n} half-wavelengths, so its frequency is ${fmt(fn, 3)} Hz.`,
      math: `L = nλ/2 ⇒ λ_n = 2L/n = ${fmt(sw.lambda, 3)} m and f_n = v/λ_n = nv/2L = ${fmt(fn, 3)} Hz. The harmonic series is f₁, 2f₁, 3f₁… with f₁ = ${fmt(f1, 3)} Hz.`,
      advanced: 'These are the normal modes of the string. Any motion of the ideal string is a superposition of them (Fourier series in x). Real strings have slight stiffness, which raises upper harmonics a little (inharmonicity).',
      tex: `\\textcolor{${palette.amber}}{f_n = \\frac{n v}{2L}},\\qquad \\lambda_n = \\frac{2L}{n}`,
    },
    {
      id: 'resonance',
      label: 'Resonance (driven, damped model)',
      duration: 11,
      view: 'resonance',
      simple: `Now a vibrator shakes the left end by only ${fmt(a * 1000, 1)} mm while its frequency slowly rises. The string barely responds, except near f₁, f₂, … where it swings hugely: resonance.`,
      math: `Model: y_tt + γy_t = v²y_xx with y(0, t) = a cos ωt and y(L, t) = 0. Steady state y = Re[a sin(κ(L − x))/sin(κL) e^{iωt}], κ² = (ω² − iγω)/v². Peaks where Re κ·L ≈ nπ, i.e. f ≈ nv/2L. Quality factor Q = ω_n/γ = ${fmt((TAU * fn) / gamma, 1)}.`,
      advanced: 'Each frame shows the steady state at the current drive frequency (a quasi-static sweep); a real sweep would also show start-up transients that decay over ~1/γ seconds. Damping shifts the peaks only at second order in γ/ω and limits their height to roughly a·2v/(γL).',
      tex: `y = \\mathrm{Re}\\!\\left[a\\,\\frac{\\sin\\kappa(L-x)}{\\textcolor{${palette.rose}}{\\sin\\kappa L}}e^{i\\omega t}\\right],\\quad \\kappa^2 = \\frac{\\omega^2 - i\\gamma\\omega}{v^2}`,
    },
    {
      id: 'summary',
      label: 'Standing waves in instruments',
      duration: 3.5,
      view: 'default',
      simple: 'Guitar, violin and piano strings sing at these frequencies. Tightening the string raises v and every note; a longer string lowers them.',
      math: `f_n = (n/2L)√(T/μ): doubling the tension raises the pitch by a factor √2; halving the length doubles it (an octave).`,
      advanced: 'Plucking excites many modes at once; their relative amplitudes (set by where and how the string is plucked) give the timbre, while the fundamental sets the perceived pitch.',
      tex: `f_n = \\frac{n}{2L}\\sqrt{\\frac{T}{\\mu}}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const r0 = S.resonance.start + 0.8,
    r1 = S.resonance.end - 1
  const D = r1 - r0
  const uAt = (t: number) => u0 + (u1 - u0) * phase(t, r0, r1)
  // Instantaneous drive phase θ(t) = 2π∫ f_d dt (closed form for the dwell sweep).
  const prim = (u: number) => (u * u) / 2 + (DWELL * Math.cos(TAU * u)) / (TAU * TAU)
  const thetaAt = (t: number) => {
    if (t <= r0) return TAU * sweepFrequency(f1, u0) * (t - r0)
    if (t >= r1) return TAU * ((f1 * D) / (u1 - u0)) * (prim(u1) - prim(u0)) + TAU * sweepFrequency(f1, u1) * (t - r1)
    return TAU * ((f1 * D) / (u1 - u0)) * (prim(uAt(t)) - prim(u0))
  }
  const lo = sweepFrequency(f1, u0),
    hi = sweepFrequency(f1, u1)
  const curve: [number, number][] = Array.from({ length: 241 }, (_, i) => {
    const f = lo + ((hi - lo) * i) / 240
    return [f, a * peakGain(c, L, gamma, TAU * f, 120)]
  })
  const peak = Math.max(...curve.map((p) => p[1]))
  const duration = S.summary.end
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Steady-state peak amplitude vs drive frequency',
        unit: 'm',
        xLabel: 'f_d (Hz)',
        x: (t: number) => sweepFrequency(f1, uAt(t)),
        series: [{ label: 'max |y| along the string', color: palette.rose, points: curve }],
      },
      {
        title: `Displacement at the probe x = ${fmt(xp, 2)} m`,
        unit: 'm',
        xLabel: 't (s)',
        series: [
          { label: 'y_R', color: palette.violet, points: Array.from({ length: 321 }, (_, i) => [(S.harmonic.end * i) / 320, sw.right(xp, (S.harmonic.end * i) / 320)] as [number, number]) },
          { label: 'y_L', color: palette.blue, points: Array.from({ length: 321 }, (_, i) => [(S.harmonic.end * i) / 320, sw.left(xp, (S.harmonic.end * i) / 320)] as [number, number]) },
          { label: 'y = y_R + y_L', color: palette.teal, points: Array.from({ length: 321 }, (_, i) => [(S.harmonic.end * i) / 320, sw.y(xp, (S.harmonic.end * i) / 320)] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const inRes = t >= S.resonance.start && t < S.resonance.end
      const merge = ease.inOut(phase(t, S.superpose.start, S.superpose.start + 1.6))
      const lane = 0.95 * (1 - merge)
      const yR = sw.right(xp, t),
        yL = sw.left(xp, t),
        y = sw.y(xp, t)
      const values: Readout[] = [
        { label: 'Wave speed v = √(T/μ)', value: c, unit: 'm/s', kind: 'exact', digits: 3 },
        { label: 'Harmonic n', value: n, kind: 'model' },
        { label: 'f_n = nv/2L', value: fn, unit: 'Hz', kind: 'exact', digits: 4, emphasis: t >= S.harmonic.start && t < S.harmonic.end },
        { label: 'λ_n = 2L/n', value: sw.lambda, unit: 'm', kind: 'exact', digits: 4 },
        { label: 'Fundamental f₁ = v/2L', value: f1, unit: 'Hz', kind: 'exact', digits: 4 },
        { label: 'Nodes (incl. ends)', value: n + 1, kind: 'exact' },
        { label: 'Antinode amplitude 2A', value: 2 * A, unit: 'm', kind: 'exact', digits: 3 },
      ]
      let tex = `y(x,t) = 2(${tn(A, 2)})\\sin(${tn(sw.k, 3)}x)\\cos(${tn(sw.omega, 3)}\\cdot ${tn(t, 2)})`
      let note = ''
      let drive: StandingData['drive'] = null
      if (inRes) {
        const u = uAt(t)
        const fd = sweepFrequency(f1, u)
        const g = peakGain(c, L, gamma, TAU * fd, 120)
        drive = { f: fd, phase: thetaAt(t), a, gamma }
        const near = Math.abs(fd / f1 - Math.round(fd / f1)) < 0.03 && Math.round(fd / f1) >= 1
        values.push(
          { label: 'Drive frequency f_d', value: fd, unit: 'Hz', kind: 'model', digits: 4 },
          { label: 'f_d / f₁', value: fd / f1, kind: 'exact', digits: 3, emphasis: near },
          { label: 'Drive amplitude a', value: a * 1000, unit: 'mm', kind: 'model', digits: 2 },
          { label: 'Damping rate γ', value: gamma, unit: '1/s', kind: 'model', digits: 3 },
          { label: 'Steady-state peak |y|', value: a * g, unit: 'm', kind: 'numerical', digits: 4, emphasis: near },
          { label: 'Amplification |y|max / a', value: g, kind: 'numerical', digits: 1 },
          { label: 'Quality factor Q = ω_n/γ', value: (TAU * fn) / gamma, kind: 'exact', digits: 1 },
        )
        tex = `f_d = ${tn(fd, 3)}\\,\\text{Hz} = ${tn(fd / f1, 2)}f_1,\\quad |y|_{max} = ${tn(g, 1)}\\,a = ${tn(a * g, 3)}\\,\\text{m}`
        note = near
          ? `Resonance: f_d ≈ ${Math.round(fd / f1)}f₁ = ${fmt(Math.round(fd / f1) * f1, 3)} Hz. A ${fmt(a * 1000, 1)} mm shake drives a ${fmt(a * g, 3)} m swing.`
          : `Off resonance at ${fmt(fd, 3)} Hz: the string barely responds (${fmt(a * g * 1000, 1)} mm).`
      } else if (t >= S.superpose.start && t < S.nodes.start) {
        values.push(
          { label: 'Probe x', value: xp, unit: 'm', kind: 'model', digits: 3 },
          { label: 'y_R(x, t)', value: yR, unit: 'm', kind: 'exact', digits: 4 },
          { label: 'y_L(x, t)', value: yL, unit: 'm', kind: 'exact', digits: 4 },
          { label: 'y = y_R + y_L', value: y, unit: 'm', kind: 'exact', digits: 4, emphasis: true },
        )
        tex = `${tn(yR, 3)} + (${tn(yL, 3)}) = ${tn(y, 3)} = 2(${tn(A, 2)})\\sin(${tn(sw.k * xp, 3)})\\cos(${tn(sw.omega * t, 2)})`
        note = `At x = ${fmt(xp, 2)} m: y_R = ${fmt(yR, 3)} m and y_L = ${fmt(yL, 3)} m add to y = ${fmt(y, 3)} m.`
      } else if (t < S.components.start) note = `Tension ${fmt(v.tension, 2)} N, μ = ${fmt(v.mu, 2)} kg/m ⇒ v = ${fmt(c, 3)} m/s.`
      else if (t < S.superpose.start) note = 'Violet runs right, blue runs left. Each alone is an ordinary travelling wave.'
      else if (t < S.harmonic.start) note = `${n + 1} nodes stay fixed at x = ${sw.nodes.map((x) => fmt(x, 2)).join(', ')} m while the antinodes swing ±${fmt(2 * A, 2)} m.`
      else if (t < S.resonance.start) note = `n = ${n} half-wavelengths of ${fmt(sw.lambda / 2, 3)} m fill L = ${fmt(L, 2)} m: f_${n} = ${fmt(fn, 3)} Hz.`
      else note = `f_n = n·${fmt(f1, 3)} Hz. Change n, tension or length and replay.`
      const data: StandingData = {
        n,
        A,
        L,
        v: c,
        t,
        scale,
        laneR: lane,
        laneL: -lane,
        ghosts: inRes ? 0 : ease.out(phase(t, S.components.start, S.components.start + 0.8)) * (t >= S.nodes.start ? 0.45 : 1) * (1 - phase(t, S.resonance.start - 0.01, S.resonance.start)),
        solid: inRes ? 1 : ease.out(phase(t, S.superpose.start + 0.6, S.superpose.start + 1.8)),
        probe: t >= S.superpose.start + 1.6 && t < S.nodes.start ? 1 : 0,
        nodes: inRes ? 0 : ease.out(phase(t, S.nodes.start, S.nodes.start + 0.8)),
        bracket: t >= S.harmonic.start && t < S.resonance.start ? ease.out(phase(t, S.harmonic.start, S.harmonic.start + 1)) : 0,
        resonance: inRes ? ease.out(phase(t, S.resonance.start, S.resonance.start + 0.8)) : 0,
        drive,
        sweep: inRes ? { lo, hi, curve, peak } : null,
      }
      return { values, tex, note, data }
    },
  }
}

export const standingWaves: Concept<StandingData> = {
  id: 'standing-waves',
  title: 'Standing waves on a string',
  category: 'Waves and Oscillations',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Build a standing wave from two counter-propagating travelling waves, find its nodes and allowed frequencies, and see resonance when the string is driven.',
  summary: 'Two ghost waves slide together and add into 2A sin(kx) cos(ωt). Nodes stay fixed at x = mL/n, f_n = nv/2L, and a damped, driven model shows resonance peaks at those frequencies.',
  formula: 'y = 2A\\sin(kx)\\cos(\\omega t),\\qquad f_n = \\frac{n v}{2L}',
  expected: [
    'The solid string equals the sum of the two ghost waves at every point and time.',
    'Node markers sit where sin(kx) = 0 and the string never moves there.',
    'f_n = n v / 2L with v = √(T/μ); the string holds exactly n half-wavelengths.',
    'In the resonance model the steady-state amplitude peaks at f ≈ n v / 2L.',
  ],
  related: ['transverse-longitudinal', 'superposition-beats', 'fourier-series'],
  keywords: ['standing wave', 'standing waves', 'node', 'nodes', 'antinode', 'harmonic', 'harmonics', 'overtone', 'resonance', 'guitar string', 'string', 'fundamental frequency', 'superposition', 'melde', 'normal mode'],
  params: [
    { key: 'n', label: 'Harmonic n', min: 1, max: 6, step: 1, value: 3, group: 'Mode' },
    { key: 'A', label: 'Component amplitude A', min: 0.05, max: 0.3, step: 0.01, value: 0.18, unit: 'm', group: 'Mode' },
    { key: 'L', label: 'String length L', min: 3, max: 6, step: 0.1, value: 4, unit: 'm', group: 'String' },
    { key: 'tension', label: 'Tension T', min: 1, max: 20, step: 0.1, value: 4, unit: 'N', group: 'String' },
    { key: 'mu', label: 'Linear density μ', min: 0.1, max: 2, step: 0.01, value: 0.5, unit: 'kg/m', group: 'String' },
    { key: 'gamma', label: 'Damping rate γ (resonance model)', min: 0.05, max: 1, step: 0.01, value: 0.12, unit: '1/s', group: 'Resonance' },
  ],
  views: {
    default: { position: [1.4, 4.4, 10.8], target: [4, 1.6, 0] },
    resonance: { position: [4.6, 4.3, 12.6], target: [4.6, 2.85, -0.4] },
    end: { position: [-4.6, 2.6, 3.2], target: [3.6, 1.7, 0] },
  },
  environment: { ground: 0, radius: 7 },
  model: standingModel,
  scene(kit) {
    const high = kit.high
    const N = high ? 200 : 110
    const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    // Posts and clamps
    post(kit, -0.14, 0, 0, Y0 + 0.32, 0.08)
    post(kit, SPAN + 0.14, 0, 0, Y0 + 0.32, 0.08)
    const clampMat = kit.mat.metal('#5e6673', 0.35)
    const clampR = kit.box(0.2, 0.18, 0.22, clampMat)
    clampR.position.set(SPAN + 0.1, Y0, 0)
    const vib = kit.box(0.34, 0.3, 0.4, kit.mat.metal('#373e49', 0.4))
    vib.position.set(-0.36, Y0, 0)
    const vibArm = kit.box(0.24, 0.05, 0.12, kit.mat.metal('#c9d0da', 0.2))
    vibArm.name = 'driver'
    const vibLabel = kit.label('vibrator', { kind: 'label' }).at(V(-0.5, Y0 + 0.55))

    const solidMat = fadeable(kit, palette.teal, { roughness: 0.28, clearcoat: 0.6 })
    const solid = kit.tube([V(0, Y0), V(SPAN, Y0)], 0.042, solidMat)
    solid.mesh.name = 'standingTube'
    const restLine = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.5 })
    const ghostR = fadeable(kit, palette.violet, { opacity: 0.5, emissive: new THREE.Color(palette.violet), emissiveIntensity: 0.3, depthWrite: false })
    const ghostL = fadeable(kit, palette.blue, { opacity: 0.5, emissive: new THREE.Color(palette.blue), emissiveIntensity: 0.3, depthWrite: false })
    const tubeR = kit.tube([V(0, Y0), V(SPAN, Y0)], 0.026, ghostR)
    const tubeL = kit.tube([V(0, Y0), V(SPAN, Y0)], 0.026, ghostL)
    tubeR.mesh.name = 'ghostRight'
    tubeL.mesh.name = 'ghostLeft'
    tubeR.mesh.castShadow = tubeL.mesh.castShadow = false
    const dirR = kit.arrow(ghostR, { radius: 0.035, head: 0.24 })
    const dirL = kit.arrow(ghostL, { radius: 0.035, head: 0.24 })
    const labR = kit.label('y_R = A sin(kx − ωt) →', { kind: 'value' })
    const labL = kit.label('← y_L = A sin(kx + ωt)', { kind: 'value' })

    // Probe arrows for point-by-point addition
    const pR = kit.arrow(palette.violet, { radius: 0.022, head: 0.12 })
    const pL = kit.arrow(palette.blue, { radius: 0.022, head: 0.12 })
    const pDot = kit.sphere(0.06, kit.mat.plastic(palette.white, 0.2))
    pDot.name = 'probeSum'
    const pLabel = kit.label('', { kind: 'value' })

    // Nodes and antinodes
    const ringGeo = kit.track(new THREE.TorusGeometry(0.11, 0.018, 10, 32))
    const nodeMat = kit.mat.glow(palette.white, 0.95)
    const nodes = Array.from({ length: 7 }, (_, i) => {
      const g = kit.add(new THREE.Group())
      g.name = 'node' + i
      const ring = kit.mesh(ringGeo, nodeMat, g)
      ring.rotation.y = Math.PI / 2
      ring.castShadow = false
      kit.sphere(0.05, nodeMat, g)
      return g
    })
    const antiMat = kit.mat.glow(palette.amber, 0.5)
    const antis = Array.from({ length: 6 }, (_, i) => {
      const r = kit.rod(antiMat, 0.012)
      r.mesh.name = 'antinode' + i
      return r
    })
    const nodeLabel = kit.label('node', { kind: 'value' })
    const antiLabel = kit.label('antinode', { kind: 'value' })
    const envUp = kit.line(palette.amber, 1.4, { dashed: true, opacity: 0.8 })
    const envDn = kit.line(palette.amber, 1.4, { dashed: true, opacity: 0.8 })
    const brLine = kit.line(palette.white, 2)
    const brTicks = [kit.rod(kit.mat.glow(palette.white), 0.01), kit.rod(kit.mat.glow(palette.white), 0.01)]
    const brLabel = kit.label('', { kind: 'value' })

    // Resonance panel: response curve above the string
    const panelG = kit.add(new THREE.Group())
    panelG.name = 'resonancePanel'
    const PX0 = 0.5,
      PX1 = SPAN - 0.5,
      PY0 = 3.15,
      PH = 1.5,
      PZ = -0.9
    const panel = kit.mesh(new THREE.PlaneGeometry(PX1 - PX0 + 0.6, PH + 0.75), kit.mat.glass('#8fb8ff', 0.07), panelG)
    panel.position.set((PX0 + PX1) / 2, PY0 + PH / 2 + 0.1, PZ - 0.02)
    panel.castShadow = panel.receiveShadow = false
    const axisF = kit.rod(kit.mat.matte('#8c96a8', 0.6), 0.01, panelG)
    axisF.set(V(PX0, PY0, PZ), V(PX1 + 0.15, PY0, PZ))
    const respTube = kit.tube([V(PX0, PY0, PZ), V(PX1, PY0, PZ)], 0.022, kit.mat.plastic(palette.rose, 0.3), panelG)
    respTube.mesh.name = 'responseCurve'
    const respMarker = kit.sphere(0.075, kit.mat.plastic(palette.white, 0.2), panelG)
    respMarker.name = 'responseMarker'
    const respDrop = kit.rod(kit.mat.glow(palette.white, 0.5), 0.008, panelG)
    const fTicks = Array.from({ length: 6 }, () => kit.rod(kit.mat.glow(palette.amber, 0.7), 0.009, panelG))
    const fLabels = Array.from({ length: 6 }, (_, i) => kit.label(`f${'₁₂₃₄₅₆'[i]}`, { kind: 'axis', parent: panelG }))
    // Title sits at the lower right of the panel, clear of the equation overlay in the top-left corner.
    const panelTitle = kit.label('model: steady-state amplitude vs drive frequency', { kind: 'label', parent: panelG }).at(V(PX1 - 1.6, PY0 - 0.62, PZ))
    const fdLabel = kit.label('', { kind: 'value', parent: panelG })

    let key = ''
    let last = { t: 0, n: 1 }
    kit.inspect(solid.mesh, () => ({ name: 'Standing wave', lines: [`harmonic n = ${last.n}`, 'y = 2A sin(kx) cos(ωt)'] }))

    return {
      update({ data }, _values, opts) {
        const { n, A, L, v, t, scale } = data
        last = { t, n }
        const sw = standingWave(A, L, n, v)
        const X = (x: number) => x * scale
        const Yd = (y: number) => Y0 + y * scale
        const xs = Array.from({ length: N + 1 }, (_, i) => (L * i) / N)
        const driven = data.drive ? drivenString(v, L, data.drive.gamma, TAU * data.drive.f) : null
        const yAt = (x: number) => (driven && data.drive ? driven.y(x, data.drive.a, data.drive.phase) : sw.y(x, t))
        const y0 = driven && data.drive ? data.drive.a * Math.cos(data.drive.phase) : 0
        vibArm.position.set(-0.13, Yd(y0), 0)
        vibLabel.show(data.resonance > 0)

        fade(solid.mesh, solidMat, data.solid)
        if (solid.mesh.visible) solid.set(xs.map((x) => V(X(x), Yd(yAt(x)))))
        restLine.set(opts.helpers ? [V(0, Y0, 0), V(SPAN, Y0, 0)] : [])

        const showG = data.ghosts > 0
        fade(tubeR.mesh, ghostR, data.ghosts, 0.55)
        fade(tubeL.mesh, ghostL, data.ghosts, 0.55)
        if (showG) {
          tubeR.set(xs.map((x) => V(X(x), Yd(sw.right(x, t)), data.laneR)))
          tubeL.set(xs.map((x) => V(X(x), Yd(sw.left(x, t)), data.laneL)))
        }
        const lanesApart = showG && data.laneR > 0.3
        dirR.group.visible = dirL.group.visible = lanesApart
        labR.show(lanesApart)
        labL.show(lanesApart)
        if (lanesApart) {
          const h = Yd(2 * A) + 0.25
          // Front lane (right-moving) on the left half, back lane (left-moving) on the right half.
          dirR.set(V(SPAN * 0.12, h, data.laneR), V(SPAN * 0.36, h, data.laneR))
          dirL.set(V(SPAN * 0.88, h, data.laneL), V(SPAN * 0.64, h, data.laneL))
          labR.at(V(SPAN * 0.24, h + 0.3, data.laneR))
          labL.at(V(SPAN * 0.76, h + 0.3, data.laneL))
        }

        const probe = data.probe > 0
        pR.group.visible = pL.group.visible = probe
        pDot.visible = probe
        pLabel.show(probe)
        if (probe) {
          const xp = (L / n) * (Math.floor(n / 2) + 0.3)
          const a = sw.right(xp, t),
            b = sw.left(xp, t)
          const px = X(xp)
          pR.set(V(px, Y0, 0.06), V(px, Yd(a), 0.06))
          pL.set(V(px, Yd(a), 0.06), V(px, Yd(a + b), 0.06))
          pDot.position.set(px, Yd(a + b), 0.06)
          pLabel.set(`y_R + y_L = ${fmt(a + b, 3)} m`).at(V(px + 0.2, Yd(a + b) + 0.32, 0))
        }

        const nk = data.nodes
        nodes.forEach((g, i) => {
          g.visible = nk > 0 && i <= n
          if (!g.visible) return
          g.position.set(X(sw.nodes[i]), Y0, 0)
          g.scale.setScalar(Math.max(0.001, nk))
        })
        antis.forEach((r, i) => {
          const show = nk > 0 && i < n && opts.helpers
          r.mesh.visible = show
          if (show) r.set(V(X(sw.antinodes[i]), Yd(-2 * A), 0), V(X(sw.antinodes[i]), Yd(2 * A), 0))
        })
        const labOn = nk > 0.5
        nodeLabel.show(labOn && n >= 1).at(V(X(sw.nodes[Math.min(1, n)]) + (n === 1 ? -0.35 : 0), Y0 - 0.38))
        antiLabel.show(labOn).at(V(X(sw.antinodes[0]), Yd(2 * A) + 0.3))
        const env = nk > 0 && opts.helpers
        envUp.set(env ? xs.map((x) => V(X(x), Yd(2 * A * Math.abs(Math.sin(sw.k * x))), 0)) : [])
        envDn.set(env ? xs.map((x) => V(X(x), Yd(-2 * A * Math.abs(Math.sin(sw.k * x))), 0)) : [])

        const br = data.bracket > 0
        brTicks[0].mesh.visible = brTicks[1].mesh.visible = br
        brLabel.show(br)
        if (br) {
          const yb = Yd(-2 * A) - 0.32
          const b = X(sw.nodes[1]) * data.bracket
          brLine.set([V(0, yb), V(b, yb)])
          brTicks[0].set(V(0, yb - 0.09), V(0, yb + 0.09))
          brTicks[1].set(V(b, yb - 0.09), V(b, yb + 0.09))
          brLabel.set(`λ/2 = L/n = ${fmt(L / n, 2)} m`).at(V(X(sw.nodes[1]) / 2 + 0.15, yb - 0.3))
        } else brLine.set([])

        panelG.visible = data.resonance > 0 && !!data.sweep
        if (data.sweep && data.drive) {
          const { lo, hi, curve, peak } = data.sweep
          const FX = (f: number) => PX0 + ((f - lo) / (hi - lo)) * (PX1 - PX0)
          const FY = (amp: number) => PY0 + (Math.min(amp, peak * 1.05) / peak) * PH
          const k = `${lo}|${hi}|${peak}|${curve.length}|${curve[120][1]}`
          if (k !== key) {
            key = k
            respTube.set(curve.map(([f, amp]) => V(FX(f), FY(amp), PZ)))
          }
          const f1 = v / (2 * L)
          fTicks.forEach((r, i) => {
            const f = (i + 1) * f1
            const show = i < n && f >= lo && f <= hi
            r.mesh.visible = show
            fLabels[i].show(show)
            if (show) {
              r.set(V(FX(f), PY0 - 0.08, PZ), V(FX(f), PY0 + PH * 1.02, PZ))
              fLabels[i].at(V(FX(f), PY0 - 0.28, PZ))
            }
          })
          const amp = data.drive.a * peakGain(v, L, data.drive.gamma, TAU * data.drive.f, 120)
          respMarker.position.set(FX(data.drive.f), FY(amp), PZ)
          respDrop.set(V(FX(data.drive.f), PY0, PZ), V(FX(data.drive.f), FY(amp), PZ))
          fdLabel.set(`f_d = ${fmt(data.drive.f, 3)} Hz`).at(V(FX(data.drive.f), FY(amp) + 0.3, PZ))
          panelTitle.show(true)
        }
      },
    }
  },
}

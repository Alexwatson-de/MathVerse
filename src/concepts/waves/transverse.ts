import * as THREE from 'three'
import { ease, phase, random, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { densityRatio, launched, launchedVelocity, trackedFeature, wave, type Wave } from '../../simulations/waves'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { fade, fadeable, finish, place, ramp } from './shared'

/** Metres of medium shown (scene units are metres). */
export const LENGTH = 8
export const modes = ['Transverse', 'Longitudinal', 'Both side by side']
/** Lane heights (scene y of the medium's axis) for each mode. */
export const lanes = (mode: number) => ({ T: mode === 2 ? 2.85 : 1.75, L: mode === 2 ? 0.85 : 1.45 })
/** Longitudinal displacement amplitude, limited so that A·k < 1 (particles never overtake). */
export const longitudinalAmplitude = (A: number, k: number) => Math.min(A, 0.75 / k)

export type TLData = {
  mode: number
  w: Wave
  AL: number
  tau: number
  track: number
  /** Tracked crest (transverse) and compression (longitudinal) positions, or null when not shown. */
  crest: number | null
  compression: number | null
  reveal: { tracked: number; crest: number; lambda: number; front: number; arrow: number }
}

export function transverseModel(v: Values) {
  const mode = v.mode
  const T = mode !== 1,
    L = mode !== 0
  const w = wave(v.A, v.lambda, v.f)
  const AL = longitudinalAmplitude(v.A, w.k)
  const x0 = v.track
  const srcDur = Math.min(7, Math.max(3, x0 / w.v + 1.5))
  const what = T && L ? 'both media' : T ? 'the string' : 'the air column'
  const particle = T && !L ? 'bead' : L && !T ? 'molecule' : 'particle'
  const stages = sequence([
    {
      id: 'rest',
      label: 'The medium at rest',
      duration: 2.5,
      simple:
        T && L
          ? 'Two media at rest: beads on a taut string (top) and gas molecules in a pipe (bottom). Every particle sits at its own equilibrium position.'
          : T
            ? 'A taut string carries a row of beads. Before any wave arrives they all sit at rest on a straight line.'
            : 'A pipe full of gas molecules (an air column) is at rest: the molecules are spread evenly along it.',
      math: `Each particle is labelled by its rest position x₀ (0 ≤ x₀ ≤ ${LENGTH} m). A wave is described by the displacement ψ(x₀, t) of the particle that started at x₀.`,
      advanced:
        'Model: a continuous, linear, non-dispersive medium, so every small disturbance travels at the same speed v (v = √(T/μ) on a string, v = √(γp/ρ) in a gas). The far end is a matched absorbing termination, so nothing is reflected back.',
      tex: `\\text{displacement of particle } x_0:\\quad \\textcolor{${palette.teal}}{\\psi(x_0,\\,t)}`,
    },
    {
      id: 'source',
      label: 'The source starts oscillating',
      duration: srcDur,
      simple: `The driver at the left end starts moving ${T && L ? 'up and down (string) and back and forth (piston)' : T ? 'up and down' : 'back and forth'}. Each particle pushes on its neighbour, so the disturbance spreads to the right through ${what}.`,
      math: `The driven end follows ψ(0, t) = −A sin ωt. The front moves at v = fλ = ${fmt(w.v, 3)} m/s, so after t seconds it has reached x₀ = vt. Behind the front ψ = A sin(kx₀ − ωt); ahead of it the medium is still at rest.`,
      advanced:
        'The wave equation ψ_tt = v²ψ_xx with a driven end has the solution ψ(x₀, t) = g(t − x₀/v): whatever the end did at time t − x₀/v happens at x₀ now. That delay is why the pattern travels without changing shape.',
      tex: `\\psi(x_0,t) = A\\sin(kx_0-\\omega t)\\quad\\text{for } \\textcolor{${palette.amber}}{x_0 \\le v t}`,
    },
    {
      id: 'particle',
      label: `Follow one ${particle}`,
      duration: 6,
      view: 'closeup',
      simple:
        T && L
          ? 'Watch the two highlighted particles. The bead only bobs up and down along its guide; the molecule only slides back and forth along the pipe. Neither travels with the wave.'
          : T
            ? 'Watch the highlighted bead. It only moves up and down along its guide; it never travels along the string.'
            : 'Watch the highlighted molecule. It only slides back and forth around its rest position; it never travels down the pipe.',
      math: `The tracked ${particle} at x₀ = ${fmt(x0, 2)} m has ψ = A sin(kx₀ − ωt) and velocity ∂ψ/∂t = −Aω cos(kx₀ − ωt): simple harmonic motion with period T = 1/f = ${fmt(w.T, 3)} s and peak speed Aω = ${fmt(v.A * w.omega, 3)} m/s.`,
      advanced: `${T ? 'Transverse: the displacement is perpendicular to the direction of travel (y while the wave moves along x). ' : ''}${L ? 'Longitudinal: the displacement is parallel to the direction of travel (along x). ' : ''}The particle speed Aω is set by the source and is unrelated to the wave speed v.`,
      tex: `\\textcolor{${palette.rose}}{\\psi(x_0,t)} = A\\sin(kx_0-\\omega t),\\quad \\textcolor{${palette.rose}}{\\dot\\psi} = -A\\omega\\cos(kx_0-\\omega t)`,
    },
    {
      id: 'travel',
      label: 'The pattern travels',
      duration: 6,
      simple: `Now follow ${T && L ? 'a crest (top) and a compression (bottom)' : T ? 'a crest' : 'a compression'} instead. The pattern glides steadily to the right while every particle stays near home.`,
      math: `${T ? 'A crest is where kx − ωt = π/2 + 2πm' : 'A compression (densest point) is where kx₀ − ωt = π + 2πm'}, so its position grows as (ω/k)t: speed ω/k = ${fmt(w.omega, 3)} / ${fmt(w.k, 3)} = ${fmt(w.v, 3)} m/s.`,
      advanced: `Phase velocity v = ω/k. ${L ? 'The density follows ρ/ρ₀ = 1/(1 + ∂ψ/∂x₀) = 1/(1 + Ak cos(kx₀ − ωt)); the colour shows it (amber = compression, blue = rarefaction). ' : ''}In a non-dispersive medium every frequency has the same ω/k, so energy and pulses move at this speed too.`,
      tex: `v = \\frac{\\textcolor{${palette.amber}}{\\omega}}{\\textcolor{${palette.amber}}{k}} = ${tn(w.omega, 3)}/${tn(w.k, 3)} = ${tn(w.v, 3)}\\,\\text{m/s}`,
    },
    {
      id: 'wavelength',
      label: 'Wavelength, period and v = fλ',
      duration: 5,
      simple: `Neighbouring ${T ? 'crests' : 'compressions'} are one wavelength λ apart. In one period T the pattern moves exactly one wavelength, so speed = λ/T.`,
      math: `v = λ/T = fλ = ${fmt(v.f, 2)} Hz × ${fmt(v.lambda, 2)} m = ${fmt(w.v, 3)} m/s. Also k = 2π/λ = ${fmt(w.k, 3)} rad/m and ω = 2πf = ${fmt(w.omega, 3)} rad/s.`,
      advanced: 'In a given medium v is fixed by its stiffness and inertia, while f is fixed by the source. The wavelength follows as λ = v/f: doubling the frequency halves the wavelength.',
      tex: `v = \\textcolor{${palette.amber}}{f}\\,\\textcolor{${palette.teal}}{\\lambda} = \\frac{\\textcolor{${palette.teal}}{\\lambda}}{T}`,
    },
    {
      id: 'compare',
      label: 'Energy moves, matter stays',
      duration: 5,
      view: 'oblique',
      simple:
        'The wave carries energy from the driver to the absorber at the far end, but no particle makes the trip. Transverse: particles move across the direction of travel. Longitudinal: along it, like sound in air.',
      math: 'Both use the same function ψ = A sin(kx₀ − ωt); only the direction of the displacement differs: ψ ŷ for a transverse wave, ψ x̂ for a longitudinal one.',
      advanced: `Strings, surface ripples and electromagnetic waves are transverse; sound in fluids is longitudinal; solids carry both (S and P seismic waves, at different speeds). Linearity requires Ak ≪ 1${L && AL < v.A ? `; here the longitudinal amplitude is limited to ${fmt(AL, 3)} m so that Ak = 0.75 and no molecule overtakes its neighbour` : ''}.`,
      tex: `\\psi\\,\\textcolor{${palette.teal}}{\\hat y}\\ \\text{(transverse)}\\qquad \\psi\\,\\textcolor{${palette.violet}}{\\hat x}\\ \\text{(longitudinal)}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const t0 = S.source.start
  const tauAt = (t: number) => Math.max(0, t - t0)
  const duration = S.compare.end
  const yT = (t: number) => launched(w, x0, tauAt(t))
  const yL = (t: number) => launched(w, x0, tauAt(t), AL)
  const n = Math.max(240, Math.ceil(duration * v.f * 24))
  const crestOffset = w.lambda / 4,
    compOffset = w.lambda / 2
  return {
    duration,
    stages,
    charts: [
      {
        title: `Tracked ${particle} displacement`,
        unit: 'm',
        xLabel: 't (s)',
        series: [
          ...(T ? [{ label: 'y (transverse)', color: palette.rose, points: sample(yT, 0, duration, n) }] : []),
          ...(L ? [{ label: 's (longitudinal)', color: palette.violet, points: sample(yL, 0, duration, n) }] : []),
        ],
      },
      {
        title: `Tracked ${particle} velocity`,
        unit: 'm/s',
        xLabel: 't (s)',
        series: [
          ...(T ? [{ label: 'ẏ', color: palette.rose, points: sample((t) => launchedVelocity(w, x0, tauAt(t)), 0, duration, n) }] : []),
          ...(L ? [{ label: 'ṡ', color: palette.violet, points: sample((t) => launchedVelocity(w, x0, tauAt(t), AL), 0, duration, n) }] : []),
        ],
      },
    ],
    at(t: number) {
      const tau = tauAt(t)
      const front = w.v * tau
      const arrived = x0 <= front
      const y = launched(w, x0, tau),
        vy = launchedVelocity(w, x0, tau)
      const s = launched(w, x0, tau, AL),
        vs = launchedVelocity(w, x0, tau, AL)
      const crest = t >= S.travel.start ? trackedFeature(w, crestOffset, tau, LENGTH) : null
      const comp = t >= S.travel.start ? trackedFeature(w, compOffset, tau, LENGTH) : null
      const values: Readout[] = [
        { label: 'Wave speed v = fλ', value: w.v, unit: 'm/s', kind: 'exact', digits: 3, emphasis: t >= S.wavelength.start && t < S.wavelength.end },
        { label: 'Period T = 1/f', value: w.T, unit: 's', kind: 'exact', digits: 3 },
        { label: 'Wavenumber k = 2π/λ', value: w.k, unit: 'rad/m', kind: 'exact', digits: 3 },
        { label: 'Angular frequency ω', value: w.omega, unit: 'rad/s', kind: 'exact', digits: 3 },
        { label: 'Time since source started', value: tau, unit: 's', kind: 'model', digits: 2 },
        { label: 'Wave front x = vt', value: front > LENGTH ? `${fmt(front, 2)} (past the end)` : fmt(front, 3), unit: 'm', kind: 'exact' },
        { label: 'Tracked rest position x₀', value: x0, unit: 'm', kind: 'model', digits: 2 },
      ]
      const turning = arrived && Math.abs(Math.cos(w.k * x0 - w.omega * tau)) < 0.12
      if (T)
        values.push(
          { label: 'Bead displacement y', value: y, unit: 'm', kind: 'exact', digits: 4, emphasis: turning && t >= S.particle.start },
          { label: 'Bead velocity ẏ', value: vy, unit: 'm/s', kind: 'exact', digits: 4 },
        )
      if (L)
        values.push(
          { label: 'Molecule displacement s', value: s, unit: 'm', kind: 'exact', digits: 4, emphasis: turning && t >= S.particle.start },
          { label: 'Molecule velocity ṡ', value: vs, unit: 'm/s', kind: 'exact', digits: 4 },
          { label: 'Density ρ/ρ₀ at molecule', value: densityRatio(w, x0, tau, AL), kind: 'exact', digits: 3 },
          { label: 'Longitudinal amplitude', value: AL, unit: 'm', kind: 'model', digits: 3 },
        )
      if (crest !== null && T) values.push({ label: 'Tracked crest position', value: crest, unit: 'm', kind: 'exact', digits: 3 })
      if (comp !== null && L) values.push({ label: 'Tracked compression position', value: comp, unit: 'm', kind: 'exact', digits: 3 })
      values.push({ label: 'Peak particle speed Aω', value: v.A * w.omega, unit: 'm/s', kind: 'exact', digits: 3 })

      const sym = T ? 'y' : 's'
      const amp = T ? v.A : AL
      let tex = `${sym}(${tn(x0)},\\,${tn(tau)}) = ${tn(amp, 3)}\\sin(${tn(w.k, 3)}\\cdot ${tn(x0)} - ${tn(w.omega, 3)}\\cdot ${tn(tau)}) = ${tn(T ? y : s, 4)}\\,\\text{m}`
      if (!arrived) tex = `${sym}(${tn(x0)},\\,${tn(tau)}) = 0\\quad(\\text{front at } vt = ${tn(front, 2)}\\,\\text{m} < x_0)`
      if (t >= S.travel.start && t < S.wavelength.start)
        tex = `x_{${T ? 'crest' : 'comp'}} = x_{0} + \\tfrac{\\omega}{k}t \\pmod{\\lambda}:\\ \\ ${tn((T ? crest : comp) ?? 0, 3)}\\,\\text{m},\\quad v = ${tn(w.v, 3)}\\,\\text{m/s}`
      if (t >= S.wavelength.start && t < S.compare.start) tex = `v = f\\lambda = ${tn(v.f)}\\times ${tn(v.lambda)} = ${tn(w.v, 3)}\\,\\text{m/s},\\quad T = ${tn(w.T, 3)}\\,\\text{s}`

      let note: string
      if (t < S.source.start) note = `At rest. The source will drive the left end at f = ${fmt(v.f, 2)} Hz.`
      else if (t < S.particle.start)
        note = front < LENGTH ? `The front has travelled ${fmt(front, 2)} m at ${fmt(w.v, 3)} m/s; particles beyond it have not moved yet.` : `The wave now fills the medium and is absorbed at the far end.`
      else if (t < S.travel.start)
        note = arrived
          ? `Tracked ${particle}: ${T ? `y = ${fmt(y, 3)} m, ẏ = ${fmt(vy, 3)} m/s (vertical only)` : `s = ${fmt(s, 3)} m, ṡ = ${fmt(vs, 3)} m/s (along x only)`}${T && L ? `; molecule s = ${fmt(s, 3)} m` : ''}.`
          : `The front has not reached the tracked ${particle} at x₀ = ${fmt(x0, 2)} m yet.`
      else if (t < S.wavelength.start) note = `The ${T ? 'crest' : 'compression'} marker moves at ω/k = ${fmt(w.v, 3)} m/s while each ${particle} only oscillates about its rest position.`
      else if (t < S.compare.start) note = `λ = ${fmt(v.lambda, 2)} m and T = ${fmt(w.T, 3)} s, so v = λ/T = ${fmt(w.v, 3)} m/s.`
      else note = `Energy flows left to right at ${fmt(w.v, 3)} m/s; every ${particle} stays within ±${fmt(T ? v.A : AL, 2)} m of home.`
      const data: TLData = {
        mode,
        w,
        AL,
        tau,
        track: x0,
        crest,
        compression: comp,
        reveal: {
          tracked: ease.out(phase(t, S.particle.start, S.particle.start + 0.8)),
          crest: ease.out(phase(t, S.travel.start, S.travel.start + 0.8)),
          lambda: ease.out(phase(t, S.wavelength.start, S.wavelength.start + 0.8)) * (1 - phase(t, S.compare.start + 2.5, S.compare.start + 3.2)),
          front: phase(t, S.source.start, S.source.start + 0.3) * (1 - phase(t, S.travel.start, S.travel.start + 0.6)),
          arrow: v.arrow ? ease.out(phase(t, S.source.start, S.source.start + 1)) : 0,
        },
      }
      return { values, tex, note, data }
    },
  }
}

export const transverseLongitudinal: Concept<TLData> = {
  id: 'transverse-longitudinal',
  title: 'Transverse and longitudinal waves',
  category: 'Waves and Oscillations',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'See that a wave moves a pattern and energy, not matter: particles oscillate in place, across (transverse) or along (longitudinal) the direction of travel.',
  summary: 'Beads on a taut string and molecules in an air column follow ψ = A sin(kx₀ − ωt). A tracked particle only oscillates while crests and compressions travel at v = ω/k = fλ.',
  formula: '\\psi(x_0,t) = A\\sin(kx_0-\\omega t),\\qquad v = \\frac{\\omega}{k} = f\\lambda',
  expected: [
    'Transverse beads keep their x position; only y changes, with y = A sin(kx − ωt) behind the front.',
    'Longitudinal molecules keep their y and z; only x changes, with x = x₀ + A sin(kx₀ − ωt).',
    'The crest/compression marker advances at exactly ω/k; the wave front at vt.',
    'Compressions are coloured amber where ρ/ρ₀ = 1/(1 + Ak cos(kx₀ − ωt)) is largest.',
  ],
  related: ['standing-waves', 'superposition-beats', 'interference'],
  keywords: ['transverse', 'longitudinal', 'wave', 'waves', 'travelling wave', 'traveling wave', 'sound', 'slinky', 'string', 'compression', 'rarefaction', 'wavelength', 'frequency', 'wave speed', 'v = f lambda', 'particle motion', 'oscillation'],
  params: [
    { key: 'mode', label: 'Wave type', min: 0, max: 2, step: 1, value: 2, options: modes, group: 'Wave' },
    { key: 'A', label: 'Amplitude A', min: 0.1, max: 0.6, step: 0.01, value: 0.35, unit: 'm', group: 'Wave' },
    { key: 'lambda', label: 'Wavelength λ', min: 1.5, max: 6, step: 0.1, value: 3, unit: 'm', group: 'Wave' },
    { key: 'f', label: 'Frequency f', min: 0.2, max: 1.2, step: 0.05, value: 0.5, unit: 'Hz', group: 'Wave' },
    { key: 'track', label: 'Tracked particle rest position x₀', min: 0.5, max: 4, step: 0.1, value: 2, unit: 'm', group: 'Display' },
    { key: 'arrow', label: 'Propagation direction arrow', min: 0, max: 1, step: 1, value: 1, options: ['Hide', 'Show'], group: 'Display' },
  ],
  views: {
    default: { position: [3.6, 5.6, 13.6], target: [3.6, 2.05, 0] },
    closeup: { position: [1.0, 3.6, 7.8], target: [2.5, 1.95, 0] },
    oblique: { position: [11.8, 4.9, 8.8], target: [3.7, 1.8, -0.3] },
    end: { position: [-6.5, 2.6, 2.6], target: [3, 1.7, 0] },
  },
  environment: { ground: 0, radius: 7.5 },
  model: transverseModel,
  scene(kit) {
    const high = kit.high
    const NT = high ? 61 : 41
    const NS = high ? 72 : 44,
      M = high ? 9 : 5
    const STR = high ? 180 : 100
    const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    const metal = kit.mat.metal('#b3bdcc', 0.25)
    const dark = kit.mat.metal('#3a414d', 0.42)
    const unitCyl = kit.track(new THREE.CylinderGeometry(1, 1, 1, 20))

    // ── Transverse lane: beads on a taut string ──
    const gT = kit.add(new THREE.Group())
    gT.name = 'transverseLane'
    const beads = kit.instanced(new THREE.SphereGeometry(1, high ? 18 : 12, high ? 12 : 8), kit.mat.plastic('#ffffff', 0.2), NT, gT)
    beads.name = 'beads'
    const beadX = Array.from({ length: NT }, (_, i) => (i * LENGTH) / (NT - 1))
    const string = kit.tube(
      Array.from({ length: STR + 1 }, (_, i) => V((i * LENGTH) / STR, 0)),
      0.014,
      kit.mat.matte('#d7dce6', 0.55),
      gT,
    )
    string.mesh.name = 'string'
    const tStand = kit.mesh(unitCyl, metal, gT)
    const tBase = kit.mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 28), dark, gT)
    const slider = kit.box(0.24, 0.26, 0.34, kit.mat.metal('#59616e', 0.32), gT)
    slider.name = 'driverT'
    const sliderArm = kit.rod(metal, 0.02, gT)
    const rail = kit.rod(kit.mat.metal('#d0d6df', 0.18), 0.035, gT)
    const dStand = kit.mesh(unitCyl, metal, gT)
    const dBase = kit.mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.06, 28), dark, gT)
    const dashpot = kit.mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.7, 24), kit.mat.matte('#262c35', 0.6), gT)
    const ring = kit.mesh(new THREE.TorusGeometry(0.075, 0.024, 12, 28), metal, gT)
    ring.rotation.x = Math.PI / 2
    const ringArm = kit.rod(metal, 0.016, gT)
    const tracked = kit.sphere(0.11, kit.mat.plastic(palette.rose, 0.18), gT)
    tracked.name = 'trackedBead'
    const guideT = kit.rod(kit.mat.glow(palette.rose, 0.55), 0.012, gT)
    const capsT = [kit.box(0.16, 0.012, 0.16, kit.mat.glow(palette.rose, 0.8), gT), kit.box(0.16, 0.012, 0.16, kit.mat.glow(palette.rose, 0.8), gT)]
    const velT = kit.arrow(palette.white, { radius: 0.022, head: 0.14 }, gT)
    const crestCone = kit.mesh(new THREE.ConeGeometry(0.1, 0.24, 24), kit.mat.glow(palette.amber), gT)
    crestCone.rotation.z = Math.PI
    crestCone.name = 'crest'
    const crestLabel = kit.label('crest', { kind: 'value', parent: gT })
    const arrowMatT = fadeable(kit, palette.teal, { emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.25 })
    const propT = kit.arrow(arrowMatT, { radius: 0.04, head: 0.3 }, gT)
    propT.group.name = 'propagationT'
    const propTLabel = kit.label('', { kind: 'value', parent: gT })
    const lamT = kit.line(palette.amber, 2.4, { parent: gT })
    const lamTicksT = [kit.rod(kit.mat.glow(palette.amber), 0.012, gT), kit.rod(kit.mat.glow(palette.amber), 0.012, gT)]
    const lamLabelT = kit.label('', { kind: 'value', parent: gT })
    const frontMat = kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.4 })
    const frontT = kit.box(0.025, 1.7, 0.9, frontMat, gT)
    frontT.castShadow = false
    const frontLabel = kit.label('wave front', { kind: 'label', parent: gT })
    const driverLabelT = kit.label('driver', { kind: 'label', parent: gT })
    const absorbLabelT = kit.label('absorbing end', { kind: 'label', parent: gT })
    const trackLabelT = kit.label('', { kind: 'value', parent: gT })

    // ── Longitudinal lane: molecules in an air column ──
    const gL = kit.add(new THREE.Group())
    gL.name = 'longitudinalLane'
    const pipe = kit.mesh(new THREE.CylinderGeometry(0.5, 0.5, LENGTH + 0.1, high ? 56 : 32, 1, true), kit.mat.glass('#a9dcff', 0.13), gL)
    pipe.rotation.z = Math.PI / 2
    pipe.position.x = LENGTH / 2
    pipe.castShadow = false
    pipe.receiveShadow = false
    for (const x of [-0.05, LENGTH + 0.05]) {
      const r = kit.mesh(new THREE.TorusGeometry(0.5, 0.025, 10, 48), metal, gL)
      r.rotation.y = Math.PI / 2
      r.position.x = x
    }
    const rnd = random(424242)
    const lattice: { x0: number; y: number; z: number }[] = []
    const dx = LENGTH / NS
    for (let i = 0; i < NS; i++)
      for (let j = 0; j < M; j++) {
        const r = 0.37 * Math.sqrt((j + 0.5) / M)
        const a = j * 2.39996 + i * 0.83
        lattice.push({ x0: (i + 0.5) * dx + (rnd() - 0.5) * 0.5 * dx, y: r * Math.cos(a), z: r * Math.sin(a) })
      }
    const molecules = kit.instanced(new THREE.SphereGeometry(1, high ? 10 : 8, high ? 7 : 6), kit.mat.plastic('#ffffff', 0.3), lattice.length, gL)
    molecules.castShadow = false
    molecules.name = 'molecules'
    const piston = kit.mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 40), metal, gL)
    piston.rotation.z = Math.PI / 2
    piston.name = 'piston'
    const pistonRod = kit.rod(metal, 0.04, gL)
    const motor = kit.box(0.42, 0.62, 0.62, dark, gL)
    const lStand = kit.mesh(unitCyl, metal, gL)
    const foam = kit.box(0.34, 1.12, 1.12, kit.mat.matte('#2a2f38', 0.95), gL)
    const saddles = [kit.mesh(unitCyl, metal, gL), kit.mesh(unitCyl, metal, gL)]
    const trackedL = kit.sphere(0.1, kit.mat.fresh(palette.rose, { roughness: 0.2, clearcoat: 0.8, emissive: new THREE.Color(palette.rose), emissiveIntensity: 0.55 }), gL)
    trackedL.name = 'trackedParticle'
    const guideL = kit.rod(kit.mat.glow(palette.rose, 0.6), 0.012, gL)
    const restTick = kit.rod(kit.mat.glow(palette.rose, 0.8), 0.01, gL)
    const velL = kit.arrow(palette.white, { radius: 0.02, head: 0.13 }, gL)
    const compCone = kit.mesh(new THREE.ConeGeometry(0.1, 0.24, 24), kit.mat.glow(palette.amber), gL)
    compCone.rotation.z = Math.PI
    compCone.name = 'compression'
    const compLabel = kit.label('compression', { kind: 'value', parent: gL })
    const arrowMatL = fadeable(kit, palette.violet, { emissive: new THREE.Color(palette.violet), emissiveIntensity: 0.25 })
    const propL = kit.arrow(arrowMatL, { radius: 0.04, head: 0.3 }, gL)
    propL.group.name = 'propagationL'
    const propLLabel = kit.label('', { kind: 'value', parent: gL })
    const lamL = kit.line(palette.amber, 2.4, { parent: gL })
    const lamTicksL = [kit.rod(kit.mat.glow(palette.amber), 0.012, gL), kit.rod(kit.mat.glow(palette.amber), 0.012, gL)]
    const lamLabelL = kit.label('', { kind: 'value', parent: gL })
    const frontL = kit.box(0.025, 1.2, 1.2, frontMat, gL)
    frontL.castShadow = false
    const driverLabelL = kit.label('piston', { kind: 'label', parent: gL })
    const absorbLabelL = kit.label('absorber', { kind: 'label', parent: gL })
    const trackLabelL = kit.label('', { kind: 'value', parent: gL })

    const c = new THREE.Color()
    const beadStops = ['#3d6dff', '#4ce7c2', '#ffd166']
    const densStops = ['#3b6cff', '#a9b9cc', '#ff8a5c']
    const info = { y: 0, s: 0 }
    kit.inspect(tracked, () => ({ name: 'Tracked bead', lines: [`y = ${fmt(info.y, 4)} m`, 'Moves only perpendicular to the string (transverse).'] }))
    kit.inspect(trackedL, () => ({ name: 'Tracked molecule', lines: [`s = ${fmt(info.s, 4)} m`, 'Moves only along the pipe (longitudinal).'] }))

    const stand = (m: THREE.Mesh, x: number, from: number, to: number, r: number, z = 0) => {
      m.position.set(x, (from + to) / 2, z)
      m.scale.set(r, Math.max(0.001, to - from), r)
    }
    type Rod2 = ReturnType<typeof kit.rod>[]
    const bracket = (line: ReturnType<typeof kit.line>, ticks: Rod2, label: ReturnType<typeof kit.label>, a: number, b: number, y: number, z: number, show: boolean, text: string, below = false) => {
      line.set(show ? [V(a, y, z), V(b, y, z)] : [])
      ticks[0].mesh.visible = ticks[1].mesh.visible = show
      label.show(show)
      if (!show) return
      ticks[0].set(V(a, y - 0.1, z), V(a, y + 0.1, z))
      ticks[1].set(V(b, y - 0.1, z), V(b, y + 0.1, z))
      label.set(text).at(V((a + b) / 2, y + (below ? -0.26 : 0.24), z))
    }

    return {
      update({ data }, _values, opts) {
        const { w, tau, mode, AL, track, reveal } = data
        const T = mode !== 1,
          L = mode !== 0
        const lane = lanes(mode)
        gT.visible = T
        gL.visible = L
        gT.position.y = lane.T
        gL.position.y = lane.L
        const A = w.A
        const front = w.v * tau
        const showFront = reveal.front > 0 && front < LENGTH && opts.helpers

        if (T) {
          for (let i = 0; i < NT; i++) {
            const y = launched(w, beadX[i], tau)
            place(beads, i, [beadX[i], y, 0], 0.075)
            beads.setColorAt(i, ramp(beadStops, (y / A + 1) / 2, c))
          }
          finish(beads, NT)
          string.set(Array.from({ length: STR + 1 }, (_, i) => V((i * LENGTH) / STR, launched(w, (i * LENGTH) / STR, tau))))
          const y0 = launched(w, 0, tau),
            yEnd = launched(w, LENGTH, tau)
          stand(tStand, -0.42, -lane.T, 0.95, 0.045)
          tBase.position.set(-0.42, -lane.T + 0.03, 0)
          rail.set(V(-0.3, -0.9, 0), V(-0.3, 0.9, 0))
          slider.position.set(-0.3, y0, 0)
          sliderArm.set(V(-0.18, y0, 0), V(0, y0, 0))
          stand(dStand, LENGTH + 0.32, -lane.T, 0.95, 0.03)
          dBase.position.set(LENGTH + 0.32, -lane.T + 0.03, 0)
          dashpot.position.set(LENGTH + 0.32, -0.75, 0)
          ring.position.set(LENGTH + 0.32, yEnd, 0)
          ringArm.set(V(LENGTH, yEnd, 0), V(LENGTH + 0.25, yEnd, 0))
          driverLabelT.at(V(-0.5, 1.2, 0))
          absorbLabelT.at(V(LENGTH + 0.3, 1.2, 0))

          const yTr = launched(w, track, tau)
          const vTr = launchedVelocity(w, track, tau)
          info.y = yTr
          const kt = reveal.tracked
          tracked.visible = kt > 0
          tracked.scale.setScalar(0.11 * Math.max(0.001, kt))
          tracked.position.set(track, yTr, 0)
          const g = kt > 0.3 && opts.helpers
          guideT.mesh.visible = capsT[0].visible = capsT[1].visible = g
          if (g) {
            guideT.set(V(track, -A, 0), V(track, A, 0))
            capsT[0].position.set(track, -A, 0)
            capsT[1].position.set(track, A, 0)
          }
          velT.set(V(track, yTr, 0), V(track, yTr + vTr * 0.42, 0))
          velT.group.visible = kt > 0.6 && Math.abs(vTr) > 1e-3
          trackLabelT.show(kt > 0.6).set(`y = ${fmt(yTr, 2)} m`).at(V(track + 0.55, yTr + 0.05, 0))

          const showCrest = data.crest !== null && reveal.crest > 0 && data.crest <= front
          crestCone.visible = showCrest
          crestLabel.show(showCrest)
          if (showCrest) {
            crestCone.position.set(data.crest!, A + 0.3, 0)
            crestCone.scale.setScalar(Math.max(0.001, reveal.crest))
            crestLabel.at(V(data.crest!, A + 0.62, 0))
          }
          const ya = -(A + 0.32)
          propT.set(V(2.6, ya, 0), V(5.4, ya, 0))
          fade(propT.group, arrowMatT, reveal.arrow)
          propTLabel.show(reveal.arrow > 0.5).set(`travels → v = fλ = ${fmt(w.v, 2)} m/s`).at(V(6.75, ya, 0))

          const lamOn = reveal.lambda > 0.02
          const base = data.crest ?? 0
          const a = base + w.lambda <= LENGTH ? base : base - w.lambda
          bracket(lamT, lamTicksT, lamLabelT, a, a + w.lambda * reveal.lambda, A + 0.18, 0, lamOn && a >= 0 && data.crest !== null && a + w.lambda <= front, `λ = ${fmt(w.lambda, 2)} m`)
          frontT.visible = showFront
          frontT.position.set(front, 0, 0)
          frontLabel.show(showFront).at(V(front, 1.05, 0))
        }

        if (L) {
          for (let i = 0; i < lattice.length; i++) {
            const p = lattice[i]
            place(molecules, i, [p.x0 + launched(w, p.x0, tau, AL), p.y, p.z], high ? 0.045 : 0.055)
            const rho = densityRatio(w, p.x0, tau, AL)
            molecules.setColorAt(i, ramp(densStops, 0.5 + 0.5 * Math.max(-1, Math.min(1, Math.log(rho) / 0.75)), c))
          }
          finish(molecules, lattice.length)
          const s0 = launched(w, 0, tau, AL)
          piston.position.set(s0 - 0.05, 0, 0)
          pistonRod.set(V(s0 - 0.05, 0, 0), V(-1.0, 0, 0))
          motor.position.set(-1.2, 0, 0)
          stand(lStand, -1.2, -lane.L, -0.31, 0.05)
          foam.position.set(LENGTH + 0.24, 0, 0)
          stand(saddles[0], 1.6, -lane.L, -0.5, 0.05)
          stand(saddles[1], LENGTH - 1.6, -lane.L, -0.5, 0.05)
          driverLabelL.at(V(-1.2, 0.62, 0))
          absorbLabelL.at(V(LENGTH + 0.3, 0.78, 0))

          const sTr = launched(w, track, tau, AL)
          const vTr = launchedVelocity(w, track, tau, AL)
          info.s = sTr
          const kt = reveal.tracked
          trackedL.visible = kt > 0
          trackedL.scale.setScalar(0.1 * Math.max(0.001, kt))
          trackedL.position.set(track + sTr, 0, 0.42)
          const g = kt > 0.3 && opts.helpers
          guideL.mesh.visible = restTick.mesh.visible = g
          if (g) {
            guideL.set(V(track - AL, 0, 0.42), V(track + AL, 0, 0.42))
            restTick.set(V(track, -0.12, 0.42), V(track, 0.12, 0.42))
          }
          velL.set(V(track + sTr, 0.16, 0.42), V(track + sTr + vTr * 0.42, 0.16, 0.42))
          velL.group.visible = kt > 0.6 && Math.abs(vTr) > 1e-3
          trackLabelL.show(kt > 0.6).set(`s = ${fmt(sTr, 2)} m`).at(V(track + sTr, -0.34, 0.5))

          const showComp = data.compression !== null && reveal.crest > 0 && data.compression <= front
          compCone.visible = showComp
          compLabel.show(showComp)
          if (showComp) {
            compCone.position.set(data.compression!, 0.68, 0)
            compCone.scale.setScalar(Math.max(0.001, reveal.crest))
            compLabel.at(V(data.compression! + 0.82, 0.7, 0))
          }
          fade(propL.group, arrowMatL, reveal.arrow)
          propL.set(V(2.6, -0.98, 0), V(5.4, -0.98, 0))
          propL.group.visible = reveal.arrow > 0.002 && !T
          propLLabel.show(reveal.arrow > 0.5 && !T).set(`wave travels → v = fλ = ${fmt(w.v, 2)} m/s`).at(V(4, -1.24, 0))

          const lamOn = reveal.lambda > 0.02
          const base = data.compression ?? 0
          const a = base + w.lambda <= LENGTH ? base : base - w.lambda
          bracket(lamL, lamTicksL, lamLabelL, a, a + w.lambda * reveal.lambda, -0.68, 0, lamOn && a >= 0 && data.compression !== null && a + w.lambda <= front, `λ = ${fmt(w.lambda, 2)} m`, true)
          frontL.visible = showFront
          frontL.position.set(front, 0, 0)
        }
      },
    }
  },
}

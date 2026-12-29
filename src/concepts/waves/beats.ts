import * as THREE from 'three'
import { ease, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { beatFrequency, envelope, glideFrequency, glidePhase, TAU } from '../../simulations/waves'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { fade, fadeable } from './shared'

export const SPAN = 10
export const LANES = { one: 3.55, two: 2.45, sum: 0.95 }
export const DETECTOR = SPAN
const PROBE = 6.2

export type BeatsData = {
  A1: number
  A2: number
  f1: number
  /** Source-2 frequency schedule: f2 until g0, linear glide to f2end at g1. */
  f2: number
  f2end: number
  g0: number
  g1: number
  v: number
  t: number
  show: { one: number; two: number; sum: number; probe: number; envelope: number; detector: number }
}

/** Phase of each source at source time s (wave reaching x at time t left the source at s = t − x/v). */
export const phase1 = (d: BeatsData, s: number) => TAU * d.f1 * s
export const phase2 = (d: BeatsData, s: number) => glidePhase(d.f2, d.f2end, d.g0, d.g1, s)
/** y_i(x, t) = −A_i sin Φ_i(t − x/v); for constant f this is A_i sin(k_i x − ω_i t). */
export function lanes(d: BeatsData, x: number, t: number) {
  const s = t - x / d.v
  const p1 = phase1(d, s),
    p2 = phase2(d, s)
  const y1 = -d.A1 * Math.sin(p1),
    y2 = -d.A2 * Math.sin(p2)
  return { y1, y2, sum: y1 + y2, env: envelope(d.A1, d.A2, p1 - p2) }
}

export function beatsModel(v: Values) {
  const f1 = v.f1,
    f2 = v.f2,
    A1 = v.A1,
    A2 = v.A2,
    c = v.v
  const df = beatFrequency(f1, f2)
  const fbar = (f1 + f2) / 2
  const f2end = df === 0 ? f2 : f1 + 0.04 * Math.sign(f2 - f1)
  const equal = Math.abs(A1 - A2) < 1e-9
  const stages = sequence([
    {
      id: 'wave1',
      label: 'Wave 1',
      duration: 4,
      simple: `A loudspeaker sends a steady tone along the top lane: a sine wave at ${fmt(f1, 2)} Hz travelling to the right.`,
      math: `y₁(x, t) = A₁ sin(k₁x − ω₁t) with ω₁ = 2πf₁ = ${fmt(TAU * f1, 3)} rad/s and k₁ = ω₁/v = ${fmt((TAU * f1) / c, 3)} rad/m (v = ${fmt(c, 2)} m/s).`,
      advanced: 'All lanes are the same non-dispersive medium, so every frequency travels at the same speed v. Frequencies are kept low so the motion can be followed by eye; the mathematics of beats does not depend on the scale.',
      tex: `\\textcolor{${palette.teal}}{y_1 = A_1\\sin(k_1x-\\omega_1 t)}`,
    },
    {
      id: 'wave2',
      label: 'Wave 2, slightly different pitch',
      duration: 4,
      simple: `A second speaker plays a nearby tone, ${fmt(f2, 2)} Hz. On its own it looks almost the same as wave 1.`,
      math: `y₂ = A₂ sin(k₂x − ω₂t) with f₂ = ${fmt(f2, 2)} Hz, so |f₁ − f₂| = ${fmt(df, 3)} Hz.`,
      advanced: 'Because the frequencies differ, the two waves slowly slip in and out of step: their relative phase changes at the rate 2π|f₁ − f₂| per second.',
      tex: `\\textcolor{${palette.violet}}{y_2 = A_2\\sin(k_2x-\\omega_2 t)}`,
    },
    {
      id: 'add',
      label: 'Add them point by point',
      duration: 6,
      simple: 'The bottom lane is the sum of the two waves at every point. Follow the dashed probe: the teal and violet arrows stack to give the white point.',
      math: `y = y₁ + y₂ at every x and t. Superposition holds because the wave equation is linear.`,
      advanced: 'Linearity means any sum of solutions is again a solution. It breaks down for very large amplitudes (shock waves, overdriven speakers), where waves start to distort each other.',
      tex: `\\textcolor{${palette.white}}{y} = \\textcolor{${palette.teal}}{y_1} + \\textcolor{${palette.violet}}{y_2}`,
    },
    {
      id: 'beats',
      label: 'Beats',
      duration: 7,
      view: 'detector',
      simple: `The sum swells and fades: loud where the waves are in step, quiet where they cancel. The listener on the right hears the loudness pulse ${fmt(df, 2)} times per second.`,
      math: `The dashed envelope is √(A₁² + A₂² + 2A₁A₂ cos Δφ), where Δφ = 2π(f₁ − f₂)t + … is the slipping phase. Loudness peaks repeat with the beat frequency |f₁ − f₂| = ${fmt(df, 3)} Hz (period ${df > 0 ? fmt(1 / df, 3) + ' s' : '∞'}).`,
      advanced: `${equal ? 'With equal amplitudes the waves cancel completely at the quiet points.' : `With unequal amplitudes the quietest sound is |A₁ − A₂| = ${fmt(Math.abs(A1 - A2), 3)}, not silence.`} The loud groups travel at v = ${fmt(c, 2)} m/s and are spaced v/|Δf| = ${df > 0 ? fmt(c / df, 2) + ' m' : '∞'} apart.`,
      tex: `f_{beat} = \\textcolor{${palette.amber}}{|f_1 - f_2|}`,
    },
    {
      id: 'formula',
      label: 'Product form',
      duration: 5,
      simple: 'The sum behaves like a tone at the average pitch whose volume is turned slowly up and down by the envelope.',
      math: `For equal amplitudes: y = 2A cos(2π·½(f₁ − f₂)t′) sin(2π·½(f₁ + f₂)t′) with t′ = x/v − t. The envelope cosine has frequency |Δf|/2 = ${fmt(df / 2, 3)} Hz, but loudness peaks twice per envelope cycle, giving ${fmt(df, 3)} Hz beats.`,
      advanced: 'This is the identity sin a + sin b = 2 cos((a − b)/2) sin((a + b)/2). It is also amplitude modulation: a carrier at f̄ multiplied by a slow envelope, exactly what an AM radio signal looks like.',
      tex: `y = 2A\\,\\textcolor{${palette.amber}}{\\cos\\!\\Big(2\\pi\\tfrac{f_1-f_2}{2}t'\\Big)}\\,\\sin\\!\\Big(2\\pi\\tfrac{f_1+f_2}{2}t'\\Big)`,
    },
    {
      id: 'tuning',
      label: 'Tuning by ear',
      duration: 6,
      simple: 'Now the second speaker glides toward the first pitch, like a musician tuning a string. The beats slow down until they almost disappear.',
      math: `f₂ glides from ${fmt(f2, 2)} Hz to ${fmt(f2end, 2)} Hz, so the beat frequency falls to ${fmt(Math.abs(f2end - f1), 3)} Hz (one beat every ${Math.abs(f2end - f1) > 0 ? fmt(1 / Math.abs(f2end - f1), 1) : '∞'} s).`,
      advanced: 'The glide changes the source frequency in time; each point of the medium receives it later, at t = s + x/v, so the slow-down sweeps along the lanes from the speakers to the listener. Phases are integrated exactly (Φ = 2π∫f dt).',
      tex: `f_{beat}(t) = |f_1 - \\textcolor{${palette.violet}}{f_2(t)}| \\to 0`,
    },
    {
      id: 'summary',
      label: 'Hearing beats',
      duration: 3,
      view: 'default',
      simple: 'Piano tuners and guitarists listen for beats: when two notes are almost in tune you hear a slow wah-wah; when it stops, they match.',
      math: 'Beat frequency = difference of the two frequencies. The perceived pitch is their average.',
      advanced: 'Beats are heard when |Δf| is below roughly 10–15 Hz; for larger differences the ear separates two tones or hears roughness. The same envelope mathematics describes wave groups and group velocity in dispersive media.',
      tex: `y_1 + y_2,\\quad f_{beat} = |f_1-f_2|,\\quad \\bar f = \\tfrac{f_1+f_2}{2}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const g0 = S.tuning.start + 0.5,
    g1 = S.tuning.end - 0.6
  const base: Omit<BeatsData, 't' | 'show'> = { A1, A2, f1, f2, f2end, g0, g1, v: c }
  const duration = S.summary.end
  const det = (t: number) => lanes({ ...base, t, show: null as never }, DETECTOR, t)
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Signal at the listener (x = 10 m)',
        unit: 'm',
        xLabel: 't (s)',
        series: [
          { label: 'y₁ + y₂', color: palette.white, points: sample((t) => det(t).sum, 0, duration, 1800) },
          { label: 'envelope', color: palette.amber, points: sample((t) => det(t).env, 0, duration, 400) },
        ],
      },
      {
        title: 'Beat frequency |f₁ − f₂(t)| at the source',
        unit: 'Hz',
        xLabel: 't (s)',
        series: [{ label: 'f_beat', color: palette.violet, points: sample((t) => Math.abs(f1 - glideFrequency(f2, f2end, g0, g1, t)), 0, duration, 200) }],
      },
    ],
    at(t: number) {
      const f2now = glideFrequency(f2, f2end, g0, g1, t)
      // Frequency arriving at the listener left the source at s = t − x/v.
      const f2det = glideFrequency(f2, f2end, g0, g1, t - DETECTOR / c)
      const dfNow = Math.abs(f1 - f2now)
      const d = det(t)
      const values: Readout[] = [
        { label: 'f₁', value: f1, unit: 'Hz', kind: 'model', digits: 3 },
        { label: 'f₂ (at the speaker)', value: f2now, unit: 'Hz', kind: 'model', digits: 3 },
        { label: 'Beat frequency |f₁ − f₂|', value: dfNow, unit: 'Hz', kind: 'exact', digits: 4, emphasis: t >= S.beats.start && t < S.formula.end },
        { label: 'Beat period 1/|f₁ − f₂|', value: dfNow > 0 ? 1 / dfNow : Infinity, unit: 's', kind: 'exact', digits: 3 },
        { label: 'Mean frequency (f₁ + f₂)/2', value: (f1 + f2now) / 2, unit: 'Hz', kind: 'exact', digits: 4 },
        { label: 'Envelope frequency |f₁ − f₂|/2', value: dfNow / 2, unit: 'Hz', kind: 'exact', digits: 4 },
        { label: 'Beat spacing v/|Δf|', value: dfNow > 0 ? c / dfNow : Infinity, unit: 'm', kind: 'exact', digits: 3 },
        { label: 'Listener: y₁', value: d.y1, unit: 'm', kind: 'exact', digits: 4 },
        { label: 'Listener: y₂', value: d.y2, unit: 'm', kind: 'exact', digits: 4 },
        { label: 'Listener: y₁ + y₂', value: d.sum, unit: 'm', kind: 'exact', digits: 4 },
        { label: 'Listener: envelope', value: d.env, unit: 'm', kind: 'exact', digits: 4, emphasis: d.env > 0.97 * (A1 + A2) || d.env < Math.abs(A1 - A2) + 0.03 * (A1 + A2) },
      ]
      let tex = `y_1 + y_2 = ${tn(d.y1, 3)} + (${tn(d.y2, 3)}) = ${tn(d.sum, 3)}\\,\\text{m}`
      if (t >= S.beats.start && t < S.tuning.start) tex = `f_{beat} = |${tn(f1, 2)} - ${tn(f2now, 2)}| = ${tn(dfNow, 3)}\\,\\text{Hz},\\quad \\text{env} = ${tn(d.env, 3)}\\,\\text{m}`
      if (t >= S.tuning.start) tex = `f_2 = ${tn(f2now, 3)}\\,\\text{Hz}\\;\\Rightarrow\\; f_{beat} = ${tn(dfNow, 3)}\\,\\text{Hz}`
      let note: string
      if (t < S.wave2.start) note = `Wave 1: ${fmt(f1, 2)} Hz, wavelength ${fmt(c / f1, 3)} m.`
      else if (t < S.add.start) note = `Wave 2: ${fmt(f2, 2)} Hz, wavelength ${fmt(c / f2, 3)} m — almost the same.`
      else if (t < S.beats.start) note = 'Bottom lane = top lane + middle lane, point by point.'
      else if (t < S.tuning.start)
        note =
          d.env > 0.9 * (A1 + A2)
            ? `Loud: the waves arrive in step at the listener (envelope ${fmt(d.env, 2)} m).`
            : d.env < Math.abs(A1 - A2) + 0.15 * (A1 + A2)
              ? `Quiet: the waves arrive out of step and nearly cancel (envelope ${fmt(d.env, 2)} m).`
              : `${df > 0 ? fmt(df, 2) + ' beats per second' : 'No beats: equal frequencies'}; the loud groups travel toward the listener at ${fmt(c, 2)} m/s.`
      else if (t < S.summary.start) note = `Tuning: speaker at ${fmt(f2now, 3)} Hz, the listener still receives ${fmt(f2det, 3)} Hz (it left the speaker ${fmt(DETECTOR / c, 2)} s ago).`
      else note = `Nearly in tune: beats at ${fmt(dfNow, 3)} Hz.`
      const data: BeatsData = {
        ...base,
        t,
        show: {
          one: ease.out(phase(t, 0, 0.8)),
          two: ease.out(phase(t, S.wave2.start, S.wave2.start + 0.8)),
          sum: ease.out(phase(t, S.add.start + 0.4, S.add.start + 1.6)),
          probe: t >= S.add.start + 0.4 && t < S.beats.start ? 1 : 0,
          envelope: ease.out(phase(t, S.beats.start, S.beats.start + 1)),
          detector: ease.out(phase(t, S.beats.start, S.beats.start + 0.8)),
        },
      }
      return { values, tex, note, data }
    },
  }
}

export const superpositionBeats: Concept<BeatsData> = {
  id: 'superposition-beats',
  title: 'Superposition and beats',
  category: 'Waves and Oscillations',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Add two travelling waves of nearby frequencies point by point and see the sum swell and fade at the beat frequency |f₁ − f₂|.',
  summary: 'Two tones travel in parallel lanes; the third lane is their sum with a dashed envelope. A listener at the end hears loudness pulse at |f₁ − f₂|, and beats slow down as the second tone is tuned.',
  formula: 'y_1 + y_2 = 2A\\cos\\!\\Big(2\\pi\\tfrac{f_1-f_2}{2}t\\Big)\\sin\\!\\Big(2\\pi\\tfrac{f_1+f_2}{2}t\\Big),\\quad f_{beat} = |f_1-f_2|',
  expected: [
    'The bottom tube is exactly the sum of the two lane tubes at every x and t.',
    'The dashed envelope bounds the sum and touches it at its local extremes.',
    'Loudness peaks at the listener repeat every 1/|f₁ − f₂| seconds.',
  ],
  related: ['interference', 'standing-waves', 'fourier-series'],
  keywords: ['beats', 'beat frequency', 'superposition', 'sum of waves', 'interference in time', 'tuning', 'envelope', 'amplitude modulation', 'two tones', 'sound', 'frequency difference'],
  params: [
    { key: 'f1', label: 'Frequency f₁', min: 1, max: 3, step: 0.05, value: 2, unit: 'Hz', group: 'Waves' },
    { key: 'f2', label: 'Frequency f₂', min: 1, max: 3, step: 0.05, value: 2.3, unit: 'Hz', group: 'Waves' },
    { key: 'A1', label: 'Amplitude A₁', min: 0.1, max: 0.45, step: 0.01, value: 0.35, unit: 'm', group: 'Waves' },
    { key: 'A2', label: 'Amplitude A₂', min: 0.1, max: 0.45, step: 0.01, value: 0.35, unit: 'm', group: 'Waves' },
    { key: 'v', label: 'Wave speed v', min: 1.2, max: 3, step: 0.1, value: 1.6, unit: 'm/s', group: 'Medium' },
  ],
  views: {
    default: { position: [4.9, 5.0, 15.4], target: [4.9, 2.0, 0] },
    detector: { position: [13.2, 3.8, 8.6], target: [6.4, 1.6, -0.2] },
    side: { position: [-5.5, 3.6, 6.5], target: [4, 2.1, 0] },
  },
  environment: { ground: 0, radius: 8 },
  model: beatsModel,
  scene(kit) {
    const high = kit.high
    const N = high ? 320 : 200
    const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z)
    const xs = Array.from({ length: N + 1 }, (_, i) => (SPAN * i) / N)
    const axisMat = kit.mat.matte('#7c8696', 0.6)
    const mk = (y: number, color: string, label: string, r: number) => {
      const base = kit.rod(axisMat, 0.01)
      base.set(V(0, y), V(SPAN, y))
      const mat = fadeable(kit, color, { roughness: 0.25, clearcoat: 0.6 })
      const tube = kit.tube([V(0, y), V(SPAN, y)], r, mat)
      // Speaker: cabinet + cone
      const cab = kit.box(0.42, 0.62, 0.5, kit.mat.metal('#2f3540', 0.45))
      cab.position.set(-0.55, y, 0)
      const cone = kit.mesh(new THREE.ConeGeometry(0.22, 0.2, 28, 1, true), kit.mat.metal('#9aa4b4', 0.3))
      cone.rotation.z = -Math.PI / 2
      cone.position.set(-0.27, y, 0)
      const ring = kit.mesh(new THREE.TorusGeometry(0.22, 0.025, 10, 32), kit.mat.glow(color, 0.9))
      ring.rotation.y = Math.PI / 2
      ring.position.set(-0.32, y, 0)
      const lab = kit.label(label, { kind: 'value' }).at(V(-0.6, y + 0.58))
      return { base, mat, tube, cab, cone, ring, lab }
    }
    const one = mk(LANES.one, palette.teal, 'y₁', 0.03)
    const two = mk(LANES.two, palette.violet, 'y₂', 0.03)
    one.tube.mesh.name = 'wave1'
    two.tube.mesh.name = 'wave2'
    const sumBase = kit.rod(axisMat, 0.01)
    sumBase.set(V(0, LANES.sum), V(SPAN, LANES.sum))
    const sumMat = fadeable(kit, '#f2f5fa', { roughness: 0.22, clearcoat: 0.8 })
    const sum = kit.tube([V(0, LANES.sum), V(SPAN, LANES.sum)], 0.036, sumMat)
    sum.mesh.name = 'sum'
    const sumLab = kit.label('y₁ + y₂', { kind: 'value' }).at(V(-0.6, LANES.sum + 0.62))
    const mixer = kit.box(0.42, 0.5, 0.5, kit.mat.metal('#2f3540', 0.45))
    mixer.position.set(-0.55, LANES.sum, 0)
    const plus = kit.label('Σ', { kind: 'axis' }).at(V(-0.55, LANES.sum, 0.3))
    const envUp = kit.line(palette.amber, 2, { dashed: true })
    const envDn = kit.line(palette.amber, 2, { dashed: true })
    const loudMat = kit.mat.glow(palette.amber, 0.95)
    const loud = Array.from({ length: 4 }, (_, i) => {
      const c = kit.mesh(new THREE.ConeGeometry(0.09, 0.22, 20), loudMat)
      c.rotation.z = Math.PI
      c.name = 'loud' + i
      return c
    })
    const loudLabel = kit.label('loud', { kind: 'value' })

    // Probe column (point-by-point addition)
    const probeLine = kit.line(palette.steel, 1.3, { dashed: true, opacity: 0.8 })
    const d1 = kit.sphere(0.065, kit.mat.plastic(palette.teal, 0.2))
    const d2 = kit.sphere(0.065, kit.mat.plastic(palette.violet, 0.2))
    const a1 = kit.arrow(palette.teal, { radius: 0.022, head: 0.12 })
    const a2 = kit.arrow(palette.violet, { radius: 0.022, head: 0.12 })
    const ds = kit.sphere(0.075, kit.mat.plastic(palette.white, 0.2))
    ds.name = 'probeSum'
    const probeLab = kit.label('', { kind: 'value' })

    // Listener: microphone with a level meter and halo
    const micG = kit.add(new THREE.Group())
    micG.name = 'listener'
    const mic = kit.mesh(new THREE.SphereGeometry(0.16, 28, 18), kit.mat.metal('#c7ced8', 0.35), micG)
    mic.position.set(DETECTOR + 0.35, LANES.sum, 0)
    const stick = kit.rod(kit.mat.metal('#4b525e', 0.4), 0.035, micG)
    stick.set(V(DETECTOR + 0.35, 0, 0), V(DETECTOR + 0.35, LANES.sum - 0.14, 0))
    const haloMat = kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.6, emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.8, depthWrite: false })
    const halo = kit.mesh(new THREE.TorusGeometry(1, 0.03, 10, 48), haloMat, micG)
    halo.rotation.y = Math.PI / 2
    halo.position.set(DETECTOR + 0.35, LANES.sum, 0)
    halo.castShadow = false
    const meterBack = kit.box(0.16, 2.0, 0.16, kit.mat.glass('#9fb3c8', 0.15), micG)
    meterBack.position.set(DETECTOR + 0.95, 1.0, 0)
    const meter = kit.box(1, 1, 1, kit.mat.glow(palette.amber, 0.95), micG)
    meter.name = 'meter'
    kit.label('listener', { kind: 'label', parent: micG }).at(V(DETECTOR + 0.55, 2.35))
    const levelLab = kit.label('', { kind: 'value', parent: micG })

    let last: BeatsData | null = null
    kit.inspect(sum.mesh, () => ({ name: 'Sum y₁ + y₂', lines: last ? [`beat frequency ${fmt(Math.abs(last.f1 - last.f2), 3)} Hz (before tuning)`] : [] }))

    return {
      update({ data }, _values, opts) {
        last = data
        const { show, t } = data
        const samples = xs.map((x) => lanes(data, x, t))
        fade(one.tube.mesh, one.mat, show.one)
        fade(two.tube.mesh, two.mat, show.two)
        fade(sum.mesh, sumMat, show.sum)
        if (one.tube.mesh.visible) one.tube.set(xs.map((x, i) => V(x, LANES.one + samples[i].y1)))
        if (two.tube.mesh.visible) two.tube.set(xs.map((x, i) => V(x, LANES.two + samples[i].y2)))
        if (sum.mesh.visible) sum.set(xs.map((x, i) => V(x, LANES.sum + samples[i].sum)))
        for (const [lane, k] of [
          [two, show.two],
          [one, show.one],
        ] as const)
          lane.cab.visible = lane.cone.visible = lane.ring.visible = lane.base.mesh.visible = k > 0
        two.lab.show(show.two > 0)
        mixer.visible = sumBase.mesh.visible = show.sum > 0
        sumLab.show(show.sum > 0)
        plus.show(show.sum > 0)
        // Speaker rings pulse with each source's own phase.
        one.ring.scale.setScalar(1 + 0.12 * Math.sin(phase1(data, t)))
        two.ring.scale.setScalar(1 + 0.12 * Math.sin(phase2(data, t)))

        const env = show.envelope > 0
        const reach = SPAN * show.envelope
        envUp.set(env ? xs.filter((x) => x <= reach).map((x, i) => V(x, LANES.sum + samples[i].env, 0.02)) : [])
        envDn.set(env && opts.helpers ? xs.filter((x) => x <= reach).map((x, i) => V(x, LANES.sum - samples[i].env, 0.02)) : [])
        // Loudness maxima of the envelope inside the window.
        const peaks: number[] = []
        if (env)
          for (let i = 1; i < N && peaks.length < loud.length; i++)
            if (samples[i].env >= samples[i - 1].env && samples[i].env > samples[i + 1].env && samples[i].env > 0.8 * (data.A1 + data.A2)) peaks.push(i)
        loud.forEach((c, j) => {
          const i = peaks[j]
          c.visible = i !== undefined && show.envelope > 0.9
          if (c.visible) c.position.set(xs[i], LANES.sum + samples[i].env + 0.24, 0)
        })
        loudLabel.show(loud[0].visible).at(loud[0].position.clone().add(V(0, 0.3, 0)))

        const probe = show.probe > 0
        d1.visible = d2.visible = ds.visible = probe
        probeLab.show(probe)
        if (probe) {
          const p = lanes(data, PROBE, t)
          d1.position.set(PROBE, LANES.one + p.y1, 0)
          d2.position.set(PROBE, LANES.two + p.y2, 0)
          a1.set(V(PROBE + 0.12, LANES.sum, 0.05), V(PROBE + 0.12, LANES.sum + p.y1, 0.05))
          a2.set(V(PROBE + 0.12, LANES.sum + p.y1, 0.05), V(PROBE + 0.12, LANES.sum + p.sum, 0.05))
          ds.position.set(PROBE, LANES.sum + p.sum, 0)
          probeLab.set(`${fmt(p.y1, 2)} + ${fmt(p.y2, 2)} = ${fmt(p.sum, 2)}`).at(V(PROBE + 0.9, LANES.sum + p.sum + 0.3))
          probeLine.set(opts.helpers ? [V(PROBE, LANES.one + 0.6), V(PROBE, LANES.sum - 0.95)] : [])
        } else {
          a1.group.visible = a2.group.visible = false
          probeLine.set([])
        }

        micG.visible = show.detector > 0
        if (micG.visible) {
          const p = lanes(data, DETECTOR, t)
          const lvl = Math.max(0.001, p.env)
          meter.scale.set(0.12, lvl * 2, 0.12)
          meter.position.set(DETECTOR + 0.95, lvl, 0)
          halo.scale.setScalar(Math.max(0.001, 0.25 + p.env * 0.9 * show.detector))
          haloMat.opacity = 0.25 + 0.6 * (p.env / (data.A1 + data.A2))
          levelLab.set(`envelope ${fmt(p.env, 2)} m`).at(V(DETECTOR - 0.45, LANES.sum + 1.05))
        }
      },
    }
  },
}

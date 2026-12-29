// Original, procedurally synthesised background beds for narrated lessons.
//
// Each track is a short score (one musical phrase, 22–36 s) of soft voices: warm pads, a muted
// arpeggio, a low drone with sparse bells, or light mallets. The phrase is rendered once with an
// OfflineAudioContext (oscillators → filters → gain envelopes), and
// everything that rings past the end of the phrase (release tails) is folded back onto
// its start; a seeded-noise convolution reverb is then applied circularly (FFT) to that period.
// The result is one period of the music's steady state, so it loops with no seam;
// renderMusic() tiles it to any length. A seeded PRNG drives every variation (no Math.random), and
// the loop is cached per track and sample rate, so export and live playback in a session use the
// very same samples; separate renders agree to float rounding (engines may sum inputs in any order).
import type { MusicTrack } from '../lessons/schema'
import { MUSIC_RMS_DB } from './levels'
import { renderJustInTime } from './offline'
import {
  channelsOf,
  dbToGain,
  fold,
  hash,
  limit,
  meanSquare,
  midiHz,
  periodicConvolve,
  prng,
  reverbImpulse,
  scale,
  toAudioBuffer,
} from './dsp'

export const tracks: { id: MusicTrack; name: string; description: string }[] = [
  {
    id: 'calm',
    name: 'Calm',
    description: 'Slow, warm pad chords in C (Cmaj7 – Am7 – Fmaj7 – G), 32 s phrase, no rhythm or melody.',
  },
  {
    id: 'focus',
    name: 'Focus',
    description:
      'A soft, muted eighth-note arpeggio at 72 bpm over a quiet pad in D (Bm7 – Gmaj7 – Dmaj7 – A).',
  },
  {
    id: 'night',
    name: 'Night',
    description:
      'A warm, low D drone that shifts slowly between three colours, with sparse soft pentatonic bells.',
  },
  {
    id: 'bright',
    name: 'Bright',
    description:
      'Light, sparse mallet figures in G major (G – D – Em – C) at 88 bpm with a soft bass and airy pad.',
  },
]

type Voice = 'pad' | 'pluck' | 'bell' | 'drone' | 'mallet' | 'bass'
type Note = { t: number; dur: number; midi: number; v: number; voice: Voice; pan: number }
type Score = {
  period: number
  notes: Note[]
  reverb: { seconds: number; wet: number; dry: number }
  lowpass: number
  highpass: number
}

const PAD_ATTACK = 2.2
const PAD_RELEASE = 3.2

/** Seconds a note keeps sounding after its start (envelope incl. release/decay). */
function extent(n: Note): number {
  switch (n.voice) {
    case 'pad':
      return n.dur + PAD_RELEASE
    case 'drone':
      return n.dur + 5
    case 'bass':
      return n.dur + 1.2
    case 'pluck':
      return 1.4
    case 'mallet':
      return 2.8
    case 'bell':
      return 5.5
  }
}

function score(track: MusicTrack): Score {
  const rnd = prng(hash('mathverse-music-' + track))
  const jitter = (amt: number) => (rnd() * 2 - 1) * amt
  const notes: Note[] = []
  const push = (n: Omit<Note, 'pan'> & { pan?: number }) => notes.push({ pan: 0, ...n })

  if (track === 'calm') {
    // Imaj7 – vi7 – IVmaj7 – V, 8 s each, smooth voice leading in the middle register.
    const chords = [
      { bass: 48, pad: [52, 55, 59, 64] }, // Cmaj7: E3 G3 B3 E4 over C3
      { bass: 45, pad: [52, 55, 60, 64] }, // Am7:   E3 G3 C4 E4 over A2
      { bass: 41, pad: [52, 57, 60, 64] }, // Fmaj7: E3 A3 C4 E4 over F2
      { bass: 43, pad: [50, 55, 59, 62] }, // G:     D3 G3 B3 D4 over G2
    ]
    chords.forEach((c, i) => {
      const t = i * 8
      c.pad.forEach((m, k) =>
        push({
          t: t + k * 0.12,
          dur: 8.4,
          midi: m,
          v: 0.16 * (1 + jitter(0.08)),
          voice: 'pad',
          pan: [-0.45, 0.3, -0.2, 0.45][k],
        }),
      )
      push({ t, dur: 8.4, midi: c.bass, v: 0.2, voice: 'bass' })
    })
    return { period: 32, notes, reverb: { seconds: 3.6, wet: 0.42, dry: 0.75 }, lowpass: 4200, highpass: 70 }
  }

  if (track === 'focus') {
    const beat = 60 / 72
    const eighth = beat / 2
    const bar = beat * 4
    const chords = [
      { bass: 47, pad: [50, 54, 57, 62], arp: [59, 62, 66, 69] }, // Bm7
      { bass: 43, pad: [50, 54, 59, 62], arp: [55, 59, 62, 66] }, // Gmaj7
      { bass: 50, pad: [54, 57, 61, 64], arp: [57, 61, 62, 66] }, // Dmaj7
      { bass: 45, pad: [52, 57, 61, 64], arp: [57, 61, 64, 69] }, // A
    ]
    const pattern = [0, 2, 1, 3, 0, 2, 1, 2]
    chords.forEach((c, i) => {
      const t0 = i * 2 * bar
      c.pad.forEach((m, k) =>
        push({
          t: t0,
          dur: 2 * bar + 0.3,
          midi: m,
          v: 0.075,
          voice: 'pad',
          pan: [-0.4, 0.25, -0.15, 0.4][k],
        }),
      )
      push({ t: t0, dur: 2 * bar, midi: c.bass, v: 0.12, voice: 'bass' })
      for (let b = 0; b < 2; b++)
        for (let e = 0; e < 8; e++) {
          const accent = e === 0 ? 1 : e % 2 === 0 ? 0.8 : 0.66
          push({
            t: t0 + b * bar + e * eighth + jitter(0.006),
            dur: eighth,
            midi: c.arp[pattern[e]],
            v: 0.15 * accent * (1 + jitter(0.1)),
            voice: 'pluck',
            pan: (pattern[e] - 1.5) * 0.18,
          })
        }
    })
    return {
      period: 8 * bar,
      notes,
      reverb: { seconds: 2.8, wet: 0.36, dry: 0.8 },
      lowpass: 4500,
      highpass: 75,
    }
  }

  if (track === 'night') {
    // Overlapping drone layers every 12 s (each lasts 14 s plus a 5 s release).
    const layers = [
      [38, 45, 50, 52], // D(add9)
      [38, 47, 50, 55], // G/D colour
      [38, 45, 50, 54], // D
    ]
    layers.forEach((l, i) =>
      l.forEach((m, k) =>
        push({
          t: i * 12,
          dur: 14,
          midi: m,
          v: (k === 0 ? 0.13 : 0.1) * (1 + jitter(0.05)),
          voice: 'drone',
          pan: [0, -0.35, 0.35, 0.1][k],
        }),
      ),
    )
    const bells = [74, 76, 78, 81, 83, 86]
    let t = 2.5
    let last = -1
    while (t < 34) {
      let k = Math.floor(rnd() * bells.length)
      if (k === last) k = (k + 2) % bells.length
      last = k
      push({ t, dur: 0.1, midi: bells[k], v: 0.07 * (0.75 + 0.25 * rnd()), voice: 'bell', pan: jitter(0.55) })
      t += 3.6 + rnd() * 3
    }
    return { period: 36, notes, reverb: { seconds: 4.2, wet: 0.5, dry: 0.7 }, lowpass: 4800, highpass: 70 }
  }

  // bright
  const beat = 60 / 88
  const eighth = beat / 2
  const bar = beat * 4
  const chords = [
    { bass: 43, tones: [67, 71, 74, 79], pad: [55, 59, 62] }, // G
    { bass: 50, tones: [66, 69, 74, 78], pad: [54, 57, 62] }, // D
    { bass: 52, tones: [67, 71, 76, 79], pad: [55, 59, 64] }, // Em
    { bass: 48, tones: [67, 72, 76, 79], pad: [55, 60, 64] }, // C
  ]
  // Sparse 2-bar cell: (eighth index, chord-tone index)
  const cell: [number, number][] = [
    [0, 0],
    [3, 2],
    [6, 1],
    [10, 3],
    [12, 2],
  ]
  chords.forEach((c, i) => {
    const t0 = i * 2 * bar
    c.pad.forEach((m, k) =>
      push({ t: t0, dur: 2 * bar + 0.2, midi: m, v: 0.05, voice: 'pad', pan: [-0.35, 0.35, 0][k] }),
    )
    push({ t: t0, dur: bar * 0.9, midi: c.bass, v: 0.16, voice: 'bass' })
    push({ t: t0 + bar, dur: bar * 0.9, midi: c.bass, v: 0.12, voice: 'bass' })
    for (const [e, k] of cell)
      push({
        t: t0 + e * eighth + jitter(0.005),
        dur: eighth,
        midi: c.tones[k],
        v: 0.17 * (e === 0 ? 1 : 0.8) * (1 + jitter(0.1)),
        voice: 'mallet',
        pan: (k - 1.5) * 0.25,
      })
  })
  return {
    period: 8 * bar,
    notes,
    reverb: { seconds: 2.6, wet: 0.34, dry: 0.8 },
    lowpass: 5000,
    highpass: 70,
  }
}

function warmWave(ctx: BaseAudioContext, tilt: number): PeriodicWave {
  const N = 18
  const real = new Float32Array(N)
  const imag = new Float32Array(N)
  for (let n = 1; n < N; n++) imag[n] = 1 / Math.pow(n, tilt)
  return ctx.createPeriodicWave(real, imag)
}

function addNote(
  ctx: BaseAudioContext,
  out: AudioNode,
  n: Note,
  waves: { pad: PeriodicWave; drone: PeriodicWave },
  rnd: () => number,
) {
  const f = midiHz(n.midi)
  const t = n.t
  const end = t + extent(n)
  const pan = ctx.createStereoPanner()
  pan.pan.value = n.pan
  pan.connect(out)
  const env = ctx.createGain()
  env.gain.value = 0
  const osc = (type: OscillatorType | PeriodicWave, freq: number, detuneCents = 0) => {
    const o = ctx.createOscillator()
    if (typeof type === 'string') o.type = type as OscillatorType
    else o.setPeriodicWave(type as PeriodicWave)
    o.frequency.value = freq
    o.detune.value = detuneCents
    o.start(t)
    o.stop(end + 0.05)
    return o
  }
  const g = env.gain

  switch (n.voice) {
    case 'pad':
    case 'drone': {
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.Q.value = 0.4
      const base = n.voice === 'pad' ? 850 : 480
      lp.frequency.setValueAtTime(base, t)
      lp.frequency.linearRampToValueAtTime(base * 1.6, t + n.dur * 0.5)
      lp.frequency.linearRampToValueAtTime(base, end)
      const d = 5 + rnd() * 3
      const w = n.voice === 'pad' ? waves.pad : waves.drone
      osc(w, f, -d).connect(lp)
      osc(w, f, d).connect(lp)
      lp.connect(env)
      const atk = n.voice === 'pad' ? PAD_ATTACK : 4
      g.setValueAtTime(0, t)
      g.linearRampToValueAtTime(n.v * 0.5, t + atk)
      g.setValueAtTime(n.v * 0.5, t + n.dur)
      g.linearRampToValueAtTime(0, end)
      break
    }
    case 'bass': {
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 380
      lp.Q.value = 0.3
      osc('triangle', f).connect(lp)
      lp.connect(env)
      g.setValueAtTime(0, t)
      g.linearRampToValueAtTime(n.v, t + 0.06)
      g.setTargetAtTime(n.v * 0.55, t + 0.06, 0.8)
      g.setValueAtTime(n.v * (0.55 + 0.45 * Math.exp(-(n.dur - 0.06) / 0.8)), t + n.dur)
      g.linearRampToValueAtTime(0, end)
      break
    }
    case 'pluck': {
      // Muted (palm-damped) pluck: triangle + quiet octave through a closing low-pass.
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.Q.value = 0.6
      lp.frequency.setValueAtTime(2200, t)
      lp.frequency.setTargetAtTime(700, t, 0.08)
      osc('triangle', f).connect(lp)
      const o2 = ctx.createGain()
      o2.gain.value = 0.18
      osc('sine', f * 2)
        .connect(o2)
        .connect(lp)
      lp.connect(env)
      g.setValueAtTime(0, t)
      g.linearRampToValueAtTime(n.v, t + 0.008)
      g.setTargetAtTime(0, t + 0.008, 0.22)
      g.setValueAtTime(0, end)
      break
    }
    case 'mallet': {
      // Soft wooden mallet: fundamental plus a quickly decaying 4th partial.
      const p2 = ctx.createGain()
      p2.gain.setValueAtTime(0.22, t)
      p2.gain.setTargetAtTime(0, t, 0.05)
      osc('sine', f).connect(env)
      osc('sine', f * 4)
        .connect(p2)
        .connect(env)
      g.setValueAtTime(0, t)
      g.linearRampToValueAtTime(n.v, t + 0.006)
      g.setTargetAtTime(0, t + 0.006, 0.42)
      g.setValueAtTime(0, end)
      break
    }
    case 'bell': {
      // Soft bell: three inharmonic partials, higher ones decay sooner.
      const partials: [number, number, number][] = [
        [1, 1, 1.5],
        [2.76, 0.28, 0.7],
        [5.4, 0.07, 0.3],
      ]
      for (const [ratio, amp, tau] of partials) {
        const pg = ctx.createGain()
        pg.gain.setValueAtTime(0, t)
        pg.gain.linearRampToValueAtTime(amp, t + 0.012)
        pg.gain.setTargetAtTime(0, t + 0.012, tau)
        osc('sine', f * ratio)
          .connect(pg)
          .connect(env)
      }
      g.value = n.v
      break
    }
  }
  env.connect(pan)
}

const loopCache = new Map<string, Promise<Float32Array[]>>()

/** Forget cached loops (tests use this to prove renders are deterministic). */
export function clearMusicCache() {
  loopCache.clear()
}

/** Length of one seamless loop of the track, in seconds. */
export function loopSeconds(track: MusicTrack): number {
  return score(track).period
}

async function renderLoopChannels(track: MusicTrack, sampleRate: number): Promise<Float32Array[]> {
  const sc = score(track)
  const rnd = prng(hash('mathverse-voice-' + track))
  const maxEnd = Math.max(sc.period, ...sc.notes.map((n) => n.t + extent(n)))
  const length = Math.ceil((maxEnd + 0.1) * sampleRate)
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate })

  const bus = ctx.createGain()
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = sc.highpass
  hp.Q.value = Math.SQRT1_2
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = sc.lowpass
  lp.Q.value = Math.SQRT1_2
  bus.connect(hp).connect(lp).connect(ctx.destination)

  const waves = { pad: warmWave(ctx, 1.7), drone: warmWave(ctx, 2.1) }
  const rendered = await renderJustInTime(
    ctx,
    sc.notes.map((n) => ({ t: n.t, add: () => addNote(ctx, bus, n, waves, rnd) })),
  )
  // Dry steady-state loop, then the seeded-noise convolution reverb applied circularly in JS
  // (exact steady state of the looping reverb, deterministic, and far faster than a long
  // ConvolverNode in an OfflineAudioContext).
  const loop = fold(channelsOf(rendered), Math.round(sc.period * sampleRate))
  const mid = new Float32Array(loop[0].length)
  for (let i = 0; i < mid.length; i++) mid[i] = 0.5 * (loop[0][i] + loop[1][i])
  const wet = periodicConvolve(
    mid,
    reverbImpulse(sampleRate, sc.reverb.seconds, hash('mathverse-ir-' + track)),
  )
  for (let c = 0; c < 2; c++)
    for (let i = 0; i < mid.length; i++) loop[c][i] = loop[c][i] * sc.reverb.dry + wet[c][i] * sc.reverb.wet
  // Consistent level: −26 dBFS RMS; a gentle safety limiter keeps rare bell peaks below −6 dBFS.
  const ms = meanSquare(loop)
  if (ms > 0) scale(loop, dbToGain(MUSIC_RMS_DB) / Math.sqrt(ms))
  limit(loop, sampleRate, -6, 0.004, 0.2)
  return loop
}

function loopChannels(track: MusicTrack, sampleRate: number) {
  const key = track + '@' + sampleRate
  let p = loopCache.get(key)
  if (!p) {
    p = renderLoopChannels(track, sampleRate)
    loopCache.set(key, p)
    p.catch(() => loopCache.delete(key))
    if (loopCache.size > 8) loopCache.delete(loopCache.keys().next().value as string)
  }
  return p
}

/** One seamless period of the track (stereo). Play it with `loop = true`. */
export async function renderMusicLoop(track: MusicTrack, sampleRate = 48000): Promise<AudioBuffer> {
  return toAudioBuffer(await loopChannels(track, sampleRate), sampleRate)
}

/** The track rendered to exactly `seconds` (stereo, −26 dBFS RMS, no fades: the mixer fades). */
export async function renderMusic(
  track: MusicTrack,
  seconds: number,
  sampleRate = 48000,
): Promise<AudioBuffer> {
  const loop = await loopChannels(track, sampleRate)
  const n = Math.max(1, Math.round(seconds * sampleRate))
  const P = loop[0].length
  const out = loop.map((ch) => {
    const d = new Float32Array(n)
    for (let i = 0; i < n; i += P) d.set(i + P <= n ? ch : ch.subarray(0, n - i), i)
    return d
  })
  return toAudioBuffer(out, sampleRate)
}

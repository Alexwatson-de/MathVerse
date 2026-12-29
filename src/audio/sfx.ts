// Short, subtle, synthesised interface cues for lesson events. Original sounds (no samples),
// deterministic (seeded noise), band-limited (no content above ~5 kHz) and normalised to the
// same peak (−12 dBFS) so the mixer's sfx volume behaves predictably.
import type { SfxName } from '../lessons/schema'
import { SFX_PEAK_DB } from './levels'
import {
  channelsOf,
  dbToGain,
  hash,
  peakOf,
  prng,
  reverbImpulse,
  scale,
  toAudioBuffer,
  writeBack,
} from './dsp'

export const sfxInfo: Record<SfxName, { label: string; description: string; seconds: number }> = {
  select: {
    label: 'Select',
    description: 'Soft wooden tick when a point or object is selected',
    seconds: 0.18,
  },
  transition: { label: 'Transition', description: 'Soft airy whoosh between lesson stages', seconds: 0.6 },
  rotate: {
    label: 'Rotate',
    description: 'Low, soft mechanical whir while an object rotates',
    seconds: 0.85,
  },
  connect: { label: 'Connect', description: 'Light, soft impact when two objects connect', seconds: 0.45 },
  accumulate: {
    label: 'Accumulate',
    description: 'Soft rising tone while a sum or integral accumulates',
    seconds: 1.05,
  },
  reveal: { label: 'Reveal', description: 'Subtle two-partial chime when a result appears', seconds: 1.5 },
}

function noiseBuffer(sampleRate: number, seconds: number, seed: number): AudioBuffer {
  const rnd = prng(seed)
  const d = new Float32Array(Math.max(1, Math.round(seconds * sampleRate)))
  for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1
  return toAudioBuffer([d], sampleRate)
}

type Build = (ctx: OfflineAudioContext, out: AudioNode, sr: number) => void

const builders: Record<SfxName, Build> = {
  select(ctx, out, sr) {
    // A rounded tick: 1.1 kHz body + 2.3 kHz click, both decaying in tens of milliseconds.
    const t = 0.005
    for (const [f, a, tau] of [
      [1120, 1, 0.018],
      [2300, 0.35, 0.006],
      [560, 0.4, 0.03],
    ] as const) {
      const o = ctx.createOscillator()
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(a, t + 0.0015)
      g.gain.setTargetAtTime(0, t + 0.0015, tau)
      o.connect(g).connect(out)
      o.start(t)
      o.stop(0.18)
    }
    const n = ctx.createBufferSource()
    n.buffer = noiseBuffer(sr, 0.02, hash('sfx-select'))
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 2600
    bp.Q.value = 1.2
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.5, t)
    ng.gain.setTargetAtTime(0, t, 0.003)
    n.connect(bp).connect(ng).connect(out)
    n.start(t)
  },

  transition(ctx, out, sr) {
    // Band-passed noise whose centre sweeps up then settles, panned gently left → right.
    const n = ctx.createBufferSource()
    n.buffer = noiseBuffer(sr, 0.6, hash('sfx-transition'))
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 0.9
    bp.frequency.setValueAtTime(450, 0)
    bp.frequency.exponentialRampToValueAtTime(2400, 0.28)
    bp.frequency.exponentialRampToValueAtTime(900, 0.58)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(1, 0.26)
    g.gain.linearRampToValueAtTime(0, 0.58)
    const p = ctx.createStereoPanner()
    p.pan.setValueAtTime(-0.5, 0)
    p.pan.linearRampToValueAtTime(0.5, 0.58)
    const soft = ctx.createBiquadFilter()
    soft.type = 'lowpass'
    soft.frequency.value = 3200
    n.connect(bp).connect(soft).connect(g).connect(p).connect(out)
    n.start(0)
  },

  rotate(ctx, out, sr) {
    // Two low partials gliding slightly upward, amplitude-modulated at ~16 Hz (the "whir"),
    // plus a little band-passed noise for mechanical texture.
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 700
    lp.Q.value = 0.5
    const am = ctx.createGain()
    am.gain.value = 0.65
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 16
    const lfoDepth = ctx.createGain()
    lfoDepth.gain.value = 0.35
    lfo.connect(lfoDepth).connect(am.gain)
    lfo.start(0)
    lfo.stop(0.85)
    for (const [ratio, a] of [
      [1, 1],
      [1.5, 0.45],
    ] as const) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(88 * ratio, 0)
      o.frequency.linearRampToValueAtTime(112 * ratio, 0.8)
      const g = ctx.createGain()
      g.gain.value = a
      o.connect(g).connect(lp)
      o.start(0)
      o.stop(0.85)
    }
    const n = ctx.createBufferSource()
    n.buffer = noiseBuffer(sr, 0.85, hash('sfx-rotate'))
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 320
    bp.Q.value = 2
    const ng = ctx.createGain()
    ng.gain.value = 0.6
    n.connect(bp).connect(ng).connect(lp)
    n.start(0)
    lp.connect(am)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, 0)
    env.gain.linearRampToValueAtTime(1, 0.15)
    env.gain.setValueAtTime(1, 0.5)
    env.gain.linearRampToValueAtTime(0, 0.82)
    am.connect(env).connect(out)
  },

  connect(ctx, out, sr) {
    // Soft "tok": a pitch-dropping low sine, a short low-passed noise transient and a light 660 Hz knock.
    const t = 0.004
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(190, t)
    o.frequency.exponentialRampToValueAtTime(105, t + 0.09)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(1, t + 0.004)
    g.gain.setTargetAtTime(0, t + 0.004, 0.07)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(0.45)
    const k = ctx.createOscillator()
    k.frequency.value = 660
    const kg = ctx.createGain()
    kg.gain.setValueAtTime(0, t)
    kg.gain.linearRampToValueAtTime(0.28, t + 0.003)
    kg.gain.setTargetAtTime(0, t + 0.003, 0.035)
    k.connect(kg).connect(out)
    k.start(t)
    k.stop(0.45)
    const n = ctx.createBufferSource()
    n.buffer = noiseBuffer(sr, 0.05, hash('sfx-connect'))
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1500
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.45, t)
    ng.gain.setTargetAtTime(0, t, 0.008)
    n.connect(lp).connect(ng).connect(out)
    n.start(t)
  },

  accumulate(ctx, out) {
    // A gentle rising triangle (330 → 660 Hz) with a quiet fifth, faded in and out.
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 2400
    lp.Q.value = 0.5
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, 0)
    env.gain.linearRampToValueAtTime(1, 0.22)
    env.gain.setValueAtTime(1, 0.72)
    env.gain.linearRampToValueAtTime(0, 1.0)
    for (const [ratio, a, det] of [
      [1, 1, 0],
      [1.5, 0.3, 4],
      [1, 0.5, -7],
    ] as const) {
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.detune.value = det
      o.frequency.setValueAtTime(330 * ratio, 0)
      o.frequency.exponentialRampToValueAtTime(660 * ratio, 1.0)
      const g = ctx.createGain()
      g.gain.value = a
      o.connect(g).connect(lp)
      o.start(0)
      o.stop(1.05)
    }
    lp.connect(env).connect(out)
  },

  reveal(ctx, out, sr) {
    // Two sine partials a fifth apart (A5, E6), the second 70 ms later, with a short soft room.
    const conv = ctx.createConvolver()
    conv.normalize = false
    conv.buffer = toAudioBuffer(reverbImpulse(sr, 0.8, hash('sfx-reveal-ir'), 0.7), sr)
    const wet = ctx.createGain()
    wet.gain.value = 0.25
    conv.connect(wet).connect(out)
    for (const [f, a, t, tau] of [
      [880, 1, 0.004, 0.42],
      [1318.5, 0.7, 0.074, 0.34],
    ] as const) {
      const o = ctx.createOscillator()
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(a, t + 0.006)
      g.gain.setTargetAtTime(0, t + 0.006, tau)
      o.connect(g)
      g.connect(out)
      g.connect(conv)
      o.start(t)
      o.stop(1.5)
    }
  },
}

async function renderSfxChannels(name: SfxName, sampleRate: number): Promise<AudioBuffer> {
  const seconds = sfxInfo[name].seconds
  const ctx = new OfflineAudioContext({
    numberOfChannels: 2,
    length: Math.round(seconds * sampleRate),
    sampleRate,
  })
  // Common polish: remove rumble below 70 Hz and anything harsh above 5 kHz.
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 70
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 5000
  const lp2 = ctx.createBiquadFilter()
  lp2.type = 'lowpass'
  lp2.frequency.value = 5000
  hp.connect(lp).connect(lp2).connect(ctx.destination)
  builders[name](ctx, hp, sampleRate)
  const buf = await ctx.startRendering()
  const ch = channelsOf(buf)
  // Short fade at the very end so nothing is truncated with a click.
  const fade = Math.round(0.01 * sampleRate)
  for (const d of ch) for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade
  const p = peakOf(ch)
  if (p > 0) scale(ch, dbToGain(SFX_PEAK_DB) / p)
  writeBack(buf, ch)
  return buf
}

const cache = new Map<string, Promise<AudioBuffer>>()

export function clearSfxCache() {
  cache.clear()
}

/** Render one cue (stereo, peak −12 dBFS). Cached per name and sample rate; treat the buffer as read-only. */
export function renderSfx(name: SfxName, sampleRate = 48000): Promise<AudioBuffer> {
  const key = name + '@' + sampleRate
  let p = cache.get(key)
  if (!p) {
    p = renderSfxChannels(name, sampleRate)
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return p
}

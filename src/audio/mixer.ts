// Offline soundtrack mixer for narrated-video export.
//
//   narration clips ─► clip level (→ −18 dBFS speech RMS) ─► narration bus ┐
//   music loop ─► fade-in ─► duck (speech spans) ─► music bus ─────────────┼─► master ─► compressor ─► −1 dBFS limiter ─► fades
//   sfx cues ─► sfx bus ───────────────────────────────────────────────────┘
//
// The graph renders in an OfflineAudioContext (which also resamples narration clips from their
// own rate); the master compression, limiting and fades are deterministic JS post-processing,
// so the result is the same in every browser run and never exceeds the ceiling.
import type { SfxName } from '../lessons/schema'
import { channelsOf, compress, gainToDb, limit, writeBack } from './dsp'
import { applyEnvelope, duckEnvelope, mergeSpans } from './ducking'
import { busGain, CEILING_DB, MUSIC_FADE_IN, speechGain, type Bus } from './levels'
import { renderMusicLoop } from './music'
import { renderJustInTime, type TimedEvent } from './offline'
import { renderSfx } from './sfx'
import type { MixSettings, Soundtrack, SpeechSpan } from './types'

export type MixOptions = {
  sampleRate?: number
  /** Master fade-in, seconds (default 0.05). */
  fadeIn?: number
  /** Master fade-out, seconds (default 0.75). */
  fadeOut?: number
  channels?: 1 | 2
}

const allBuses: Bus[] = ['narration', 'music', 'sfx']

/** Narration clip as an AudioBuffer at its own sample rate, levelled to the speech target. */
export function clipBuffer(
  samples: Float32Array,
  sampleRate: number,
  gain = speechGain(samples, sampleRate),
): AudioBuffer {
  const buf = new AudioBuffer({ length: Math.max(1, samples.length), sampleRate, numberOfChannels: 1 })
  const d = buf.getChannelData(0)
  for (let i = 0; i < samples.length; i++) d[i] = samples[i] * gain
  return buf
}

async function renderBuses(
  track: Soundtrack,
  mix: MixSettings,
  buses: readonly Bus[],
  opts: MixOptions,
): Promise<AudioBuffer> {
  const sampleRate = opts.sampleRate ?? 48000
  const channels = opts.channels ?? 2
  const length = Math.max(1, Math.round(track.duration * sampleRate))
  const ctx = new OfflineAudioContext({ numberOfChannels: channels, length, sampleRate })
  const end = length / sampleRate
  const events: TimedEvent[] = []

  const bus = (b: Bus) => {
    const g = ctx.createGain()
    g.gain.value = busGain(mix, b)
    g.connect(ctx.destination)
    return g
  }

  if (buses.includes('narration') && busGain(mix, 'narration') > 0) {
    const out = bus('narration')
    for (const c of track.clips) {
      if (!c.samples.length || c.start >= end || c.start + c.samples.length / c.sampleRate <= 0) continue
      events.push({
        t: Math.max(0, c.start),
        add: () => {
          const src = ctx.createBufferSource()
          src.buffer = clipBuffer(c.samples, c.sampleRate)
          src.connect(out)
          if (c.start >= 0) src.start(c.start)
          else src.start(0, -c.start)
        },
      })
    }
  }

  if (buses.includes('music') && busGain(mix, 'music') > 0) {
    const out = bus('music')
    const src = ctx.createBufferSource()
    src.buffer = await renderMusicLoop(mix.music.track, sampleRate)
    src.loop = true
    const fade = ctx.createGain()
    fade.gain.setValueAtTime(0, 0)
    fade.gain.linearRampToValueAtTime(1, Math.min(MUSIC_FADE_IN, end))
    const duck = ctx.createGain()
    applyEnvelope(duck.gain, duckEnvelope(track.speech, mix.duckDb), 0, 0)
    src.connect(fade).connect(duck).connect(out)
    src.start(0)
  }

  if (buses.includes('sfx') && busGain(mix, 'sfx') > 0) {
    const out = bus('sfx')
    const names = [...new Set(track.cues.map((c) => c.sfx))] as SfxName[]
    const bufs = new Map<SfxName, AudioBuffer>()
    await Promise.all(names.map(async (n) => bufs.set(n, await renderSfx(n, sampleRate))))
    for (const c of track.cues) {
      if (!(c.at >= 0) || c.at >= end) continue
      events.push({
        t: c.at,
        add: () => {
          const src = ctx.createBufferSource()
          src.buffer = bufs.get(c.sfx)!
          src.connect(out)
          src.start(c.at)
        },
      })
    }
  }

  return renderJustInTime(ctx, events)
}

function fades(ch: Float32Array[], sampleRate: number, fadeIn: number, fadeOut: number) {
  const n = ch[0]?.length ?? 0
  const fi = Math.min(Math.round(fadeIn * sampleRate), Math.floor(n / 2))
  const fo = Math.min(Math.round(fadeOut * sampleRate), Math.floor(n / 2))
  for (const d of ch) {
    for (let i = 0; i < fi; i++) d[i] *= Math.sin((Math.PI / 2) * (i / fi))
    for (let i = 0; i < fo; i++) d[n - 1 - i] *= Math.sin((Math.PI / 2) * (i / fo))
  }
}

/** Final mixed soundtrack, exactly track.duration long. */
export async function mixSoundtrack(
  track: Soundtrack,
  mix: MixSettings,
  opts: MixOptions = {},
): Promise<AudioBuffer> {
  const buf = await renderBuses(track, mix, allBuses, opts)
  const sr = buf.sampleRate
  const ch = channelsOf(buf)
  // Gentle glue: 2:1 above −18 dBFS with a soft knee (no make-up gain), then a −1 dBFS ceiling.
  compress(ch, sr, { thresholdDb: -18, ratio: 2, kneeDb: 6, attack: 0.012, release: 0.25 })
  limit(ch, sr, CEILING_DB)
  fades(ch, sr, opts.fadeIn ?? 0.05, opts.fadeOut ?? 0.75)
  writeBack(buf, ch)
  return buf
}

/** Each bus rendered alone (after its volume, ducking and music fade-in; before master processing). */
export async function renderStems(
  track: Soundtrack,
  mix: MixSettings,
  opts: MixOptions = {},
): Promise<Record<Bus, AudioBuffer>> {
  const [narration, music, sfx] = await Promise.all(allBuses.map((b) => renderBuses(track, mix, [b], opts)))
  return { narration, music, sfx }
}

export type Analysis = {
  duration: number
  /** RMS over the whole buffer, dBFS. */
  rmsDb: number
  /** RMS inside the (merged) speech spans, dBFS. */
  rmsInDb: number
  /** RMS outside the speech spans, dBFS. */
  rmsOutDb: number
  peakDb: number
  inSeconds: number
  outSeconds: number
}

/** RMS of all channels between two times (seconds), dBFS. */
export function rmsDbBetween(buffer: AudioBuffer, from: number, to: number): number {
  const sr = buffer.sampleRate
  const a = Math.max(0, Math.floor(from * sr))
  const b = Math.min(buffer.length, Math.ceil(to * sr))
  let s = 0
  let n = 0
  for (const d of channelsOf(buffer)) {
    for (let i = a; i < b; i++) s += d[i] * d[i]
    n += Math.max(0, b - a)
  }
  return n ? gainToDb(Math.sqrt(s / n)) : -Infinity
}

/** Levels inside/outside speech and the peak. Used by the tests and for export verification. */
export function analyse(buffer: AudioBuffer, spans: readonly SpeechSpan[]): Analysis {
  const sr = buffer.sampleRate
  const n = buffer.length
  const mask = new Uint8Array(n)
  for (const s of mergeSpans(spans, 0)) {
    const a = Math.max(0, Math.floor(s.start * sr))
    const b = Math.min(n, Math.ceil(s.end * sr))
    mask.fill(1, a, Math.max(a, b))
  }
  let sIn = 0
  let sOut = 0
  let nIn = 0
  let nOut = 0
  let peak = 0
  const ch = channelsOf(buffer)
  for (const d of ch)
    for (let i = 0; i < n; i++) {
      const v = d[i] * d[i]
      if (mask[i]) {
        sIn += v
        nIn++
      } else {
        sOut += v
        nOut++
      }
      const a = Math.abs(d[i])
      if (a > peak) peak = a
    }
  const db = (s: number, k: number) => (k ? gainToDb(Math.sqrt(s / k)) : -Infinity)
  const r = (x: number) => Math.round(x * 100) / 100
  return {
    duration: n / sr,
    rmsDb: r(db(sIn + sOut, nIn + nOut)),
    rmsInDb: r(db(sIn, nIn)),
    rmsOutDb: r(db(sOut, nOut)),
    peakDb: r(gainToDb(peak)),
    inSeconds: r(nIn / ch.length / sr),
    outSeconds: r(nOut / ch.length / sr),
  }
}

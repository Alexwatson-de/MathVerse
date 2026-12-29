// Test-only Web Audio for Node: node-web-audio-api (Rust engine, prebuilt binaries for
// darwin-arm64/x64, linux-x64/arm64 gnu and win32 shipped inside the npm package).
import { AudioBuffer, OfflineAudioContext } from 'node-web-audio-api'
import type { PlacedClip, Soundtrack } from '../../src/audio/types'

import { offlineOptions } from '../../src/audio/offline'

Object.assign(globalThis, { AudioBuffer, OfflineAudioContext })
// node-web-audio-api registers OfflineAudioContext.suspend() asynchronously, so a just-in-time
// render can race under load. Node renders build the whole graph up front instead (same output);
// browser/audio-check.mjs exercises the just-in-time path in Chromium.
offlineOptions.justInTime = false

/** Deterministic voice-like test signal: a 220 Hz glottal buzz through three formant resonators,
 *  amplitude-shaped into ~4 syllables per second, with short gaps. Mono at `sampleRate`. */
export function fakeSpeech(seconds: number, sampleRate = 22050, level = 0.25): Float32Array {
  const n = Math.round(seconds * sampleRate)
  const out = new Float32Array(n)
  const formants = [
    [700, 110, 1],
    [1220, 120, 0.5],
    [2600, 160, 0.25],
  ]
  const res = formants.map(([f, bw, g]) => {
    const r = Math.exp((-Math.PI * bw) / sampleRate)
    return { a1: 2 * r * Math.cos((2 * Math.PI * f) / sampleRate), a2: -r * r, g: g * (1 - r), y1: 0, y2: 0 }
  })
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate
    const f0 = 220 * (1 + 0.05 * Math.sin(2 * Math.PI * 0.7 * t))
    phase += f0 / sampleRate
    if (phase >= 1) phase -= 1
    const src = 1 - 2 * phase // sawtooth
    let y = 0
    for (const r of res) {
      const v = r.g * src + r.a1 * r.y1 + r.a2 * r.y2
      r.y2 = r.y1
      r.y1 = v
      y += v
    }
    const syl = Math.max(0, Math.sin(2 * Math.PI * 2 * t)) ** 0.6 // 4 syllables / s
    const edge = Math.min(1, t / 0.02, (seconds - t) / 0.02)
    out[i] = y * syl * edge
  }
  let p = 0
  for (const v of out) p = Math.max(p, Math.abs(v))
  for (let i = 0; i < n; i++) out[i] *= level / p
  return out
}

export function clip(start: number, seconds: number, sampleRate = 22050, level = 0.25): PlacedClip {
  return { start, samples: fakeSpeech(seconds, sampleRate, level), sampleRate }
}

/** 20 s lesson: two sentences, three cues. */
export function demoTrack(): Soundtrack {
  const clips = [clip(2, 5), clip(10, 6, 24000, 0.4)]
  return {
    duration: 20,
    clips,
    cues: [
      { at: 1, sfx: 'transition' },
      { at: 8.3, sfx: 'select' },
      { at: 17, sfx: 'reveal' },
    ],
    speech: clips.map((c) => ({ start: c.start, end: c.start + c.samples.length / c.sampleRate })),
  }
}

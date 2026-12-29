import { describe, expect, it } from 'vitest'
import './helpers'
import { channelsOf, gainToDb, meanSquare, peakOf } from '../../src/audio/dsp'
import { analyse, rmsDbBetween } from '../../src/audio/mixer'
import { clearMusicCache, loopSeconds, renderMusic, renderMusicLoop, tracks } from '../../src/audio/music'
import { clearSfxCache, renderSfx, sfxInfo } from '../../src/audio/sfx'
import { musicTracks, sfxNames } from '../../src/lessons/schema'

const SR = 24000 // lower rate keeps the suite light; the code is rate-agnostic

/** RMS (dB) of a buffer after a steep (4th-order) high- or low-pass. */
async function bandDb(buf: AudioBuffer, type: 'highpass' | 'lowpass', freq: number) {
  const ctx = new OfflineAudioContext({
    numberOfChannels: buf.numberOfChannels,
    length: buf.length,
    sampleRate: buf.sampleRate,
  })
  const src = ctx.createBufferSource()
  src.buffer = buf
  let node: AudioNode = src
  for (let i = 0; i < 2; i++) {
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    node = node.connect(f)
  }
  node.connect(ctx.destination)
  src.start()
  const out = await ctx.startRendering()
  return gainToDb(Math.sqrt(meanSquare(channelsOf(out))))
}

/** Largest sample difference between two renders. Web Audio engines may sum a node's inputs in
 *  varying order, so renders agree to float rounding (~1e-7, about −140 dBFS), not always bit for bit. */
const maxDiff = (a: AudioBuffer, b: AudioBuffer) => {
  if (a.length !== b.length || a.numberOfChannels !== b.numberOfChannels) return Infinity
  let d = 0
  channelsOf(a).forEach((ch, c) => {
    const o = b.getChannelData(c)
    for (let i = 0; i < ch.length; i++) d = Math.max(d, Math.abs(ch[i] - o[i]))
  })
  return d
}

describe('music', () => {
  it('has the four schema tracks with names and descriptions', () => {
    expect(tracks.map((t) => t.id).sort()).toEqual([...musicTracks].sort())
    for (const t of tracks) expect(t.name.length * t.description.length).toBeGreaterThan(0)
  })

  it('renders deterministically (identical to float rounding, no randomness)', async () => {
    clearMusicCache()
    const a = await renderMusic('focus', 6, SR)
    clearMusicCache()
    const b = await renderMusic('focus', 6, SR)
    expect(maxDiff(a, b)).toBeLessThanOrEqual(1e-6)
    // the seed matters: different tracks differ grossly
    clearMusicCache()
    expect(maxDiff(a, await renderMusic('bright', 6, SR))).toBeGreaterThan(0.01)
  }, 30000)

  it.each(musicTracks)(
    '%s: stereo, exact length, −26 dBFS RMS, safe peak, gentle spectrum',
    async (id) => {
      const buf = await renderMusic(id, 40, SR)
      expect(buf.numberOfChannels).toBe(2)
      expect(buf.length).toBe(40 * SR)
      const a = analyse(buf, [])
      expect(a.rmsDb).toBeGreaterThan(-27)
      expect(a.rmsDb).toBeLessThan(-25)
      expect(a.peakDb).toBeLessThanOrEqual(-5.9)
      // No harsh highs, no rumble: content above 6 kHz and below 50 Hz is far below the bed.
      expect(await bandDb(buf, 'highpass', 6000)).toBeLessThan(a.rmsDb - 30)
      expect(await bandDb(buf, 'lowpass', 45)).toBeLessThan(a.rmsDb - 20)
      // Stereo width: channels are related but not identical.
      const [l, r] = channelsOf(buf)
      let dot = 0
      for (let i = 0; i < l.length; i++) dot += l[i] * r[i]
      const corr = dot / l.length / Math.sqrt(meanSquare([l]) * meanSquare([r]))
      expect(corr).toBeGreaterThan(0.3)
      expect(corr).toBeLessThan(0.99)
      // Steady: no section is silent or swells far above the average (1 s windows).
      for (let t = 0; t + 1 <= 40; t += 1) {
        const w = rmsDbBetween(buf, t, t + 1)
        expect(w).toBeGreaterThan(a.rmsDb - 9)
        expect(w).toBeLessThan(a.rmsDb + 6)
      }
    },
    30000,
  )

  it('loops seamlessly: the jump across the loop point is no bigger than ordinary sample steps', async () => {
    for (const id of musicTracks) {
      const loop = await renderMusicLoop(id, SR)
      expect(loop.duration).toBeCloseTo(loopSeconds(id), 3)
      for (const ch of channelsOf(loop)) {
        let maxStep = 0
        for (let i = 1; i < ch.length; i++) maxStep = Math.max(maxStep, Math.abs(ch[i] - ch[i - 1]))
        expect(Math.abs(ch[0] - ch[ch.length - 1])).toBeLessThanOrEqual(maxStep)
      }
      // The tiled render equals the loop repeated.
      const two = await renderMusic(id, loop.duration * 2 + 0.5, SR)
      const P = loop.length
      expect(two.getChannelData(0)[P + 1234]).toBe(loop.getChannelData(0)[1234])
    }
  }, 30000)
})

describe('sfx', () => {
  it('has a label for every schema cue', () => {
    expect(Object.keys(sfxInfo).sort()).toEqual([...sfxNames].sort())
  })

  it('renders deterministically', async () => {
    clearSfxCache()
    const a = await renderSfx('transition', SR)
    clearSfxCache()
    const b = await renderSfx('transition', SR)
    expect(maxDiff(a, b)).toBeLessThanOrEqual(1e-6)
  })

  it.each(sfxNames)('%s: −12 dBFS peak, short, starts at once, no harsh highs', async (name) => {
    const buf = await renderSfx(name, SR)
    expect(gainToDb(peakOf(channelsOf(buf)))).toBeCloseTo(-12, 1)
    expect(buf.duration).toBeCloseTo(sfxInfo[name].seconds, 2)
    expect(buf.duration).toBeLessThanOrEqual(1.5)
    // energy in the first 50 ms
    expect(rmsDbBetween(buf, 0, 0.05)).toBeGreaterThan(-60)
    // ends in silence (no truncation click)
    expect(Math.abs(buf.getChannelData(0)[buf.length - 1])).toBeLessThan(1e-3)
    const rms = analyse(buf, []).rmsDb
    expect(await bandDb(buf, 'highpass', 6000)).toBeLessThan(rms - 20)
  })

  it('has the intended lengths: whoosh ≈ 0.5 s, whir ≈ 0.8 s, rising tone ≈ 1 s', () => {
    expect(sfxInfo.transition.seconds).toBeGreaterThanOrEqual(0.45)
    expect(sfxInfo.transition.seconds).toBeLessThanOrEqual(0.65)
    expect(sfxInfo.rotate.seconds).toBeCloseTo(0.8, 0)
    expect(sfxInfo.accumulate.seconds).toBeCloseTo(1, 0)
  })
})

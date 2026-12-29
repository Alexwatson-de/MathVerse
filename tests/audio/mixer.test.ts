import { beforeAll, describe, expect, it } from 'vitest'
import { clip, demoTrack } from './helpers'
import { analyse, mixSoundtrack, renderStems, rmsDbBetween } from '../../src/audio/mixer'
import { busGain } from '../../src/audio/levels'
import { defaultMix, type MixSettings, type Soundtrack } from '../../src/audio/types'

const SR = 24000
const opts = { sampleRate: SR }
const track = demoTrack()
let mix: AudioBuffer
let stems: Record<'narration' | 'music' | 'sfx', AudioBuffer>

beforeAll(async () => {
  ;[mix, stems] = await Promise.all([
    mixSoundtrack(track, defaultMix, opts),
    renderStems(track, defaultMix, opts),
  ])
}, 60000)

const withMix = (patch: (m: MixSettings) => void): MixSettings => {
  const m = structuredClone(defaultMix)
  patch(m)
  return m
}

describe('mixSoundtrack with defaultMix', () => {
  it('is exactly the track duration, stereo, at the requested rate', () => {
    expect(mix.length).toBe(track.duration * SR)
    expect(mix.numberOfChannels).toBe(2)
    expect(mix.sampleRate).toBe(SR)
  })

  it('keeps narration ≥ 15 dB above the music during speech', () => {
    const n = analyse(stems.narration, track.speech)
    const m = analyse(stems.music, track.speech)
    expect(n.rmsInDb - m.rmsInDb).toBeGreaterThanOrEqual(15)
    // narration bus: speech present only inside spans
    expect(n.rmsOutDb).toBe(-Infinity)
  })

  it('music is audible but quiet between sentences (−28 … −20 dBFS)', () => {
    const a = analyse(mix, track.speech)
    expect(a.rmsOutDb).toBeGreaterThan(-28)
    expect(a.rmsOutDb).toBeLessThan(-20)
    const m = analyse(stems.music, track.speech)
    expect(m.rmsOutDb).toBeGreaterThan(-28)
    expect(m.rmsOutDb).toBeLessThan(-20)
    // and clearly ducked under speech (≈ duckDb)
    expect(rmsDbBetween(stems.music, 3, 6.5)).toBeLessThan(rmsDbBetween(stems.music, 17.5, 19) - 11)
  })

  it('never clips (peak ≤ −0.9 dBFS)', () => {
    expect(analyse(mix, track.speech).peakDb).toBeLessThanOrEqual(-0.9)
  })

  it('places every sfx cue within 50 ms of its time', () => {
    for (const c of track.cues) {
      const before = rmsDbBetween(stems.sfx, c.at - 0.1, c.at - 0.002)
      const at = rmsDbBetween(stems.sfx, c.at, c.at + 0.05)
      expect(before).toBe(-Infinity)
      expect(at).toBeGreaterThan(-50)
    }
  })

  it('places narration clips at clip.start (resampled from the clip rate)', () => {
    for (const c of track.clips) {
      expect(rmsDbBetween(stems.narration, c.start - 0.2, c.start - 0.001)).toBe(-Infinity)
      expect(rmsDbBetween(stems.narration, c.start, c.start + 0.3)).toBeGreaterThan(-40)
    }
    // 5 s clip at 22.05 kHz ends at 7 s; 6 s clip at 24 kHz ends at 16 s
    expect(rmsDbBetween(stems.narration, 7.01, 9.99)).toBe(-Infinity)
    expect(rmsDbBetween(stems.narration, 15.6, 15.95)).toBeGreaterThan(-40)
    expect(rmsDbBetween(stems.narration, 16.01, 20)).toBe(-Infinity)
  })

  it('levels quiet and loud narration clips to the same speech level', () => {
    const a = rmsDbBetween(stems.narration, 2.5, 6.5)
    const b = rmsDbBetween(stems.narration, 10.5, 15.5)
    expect(Math.abs(a - b)).toBeLessThan(1)
  })

  it('fades in and out', () => {
    expect(Math.abs(mix.getChannelData(0)[0])).toBe(0)
    expect(Math.abs(mix.getChannelData(1)[mix.length - 1])).toBeLessThan(1e-4)
  })
})

describe('bus controls', () => {
  it.each(['narration', 'music', 'sfx'] as const)(
    'turning %s off removes it',
    async (bus) => {
      const off = withMix((m) => (m[bus].on = false))
      expect(busGain(off, bus)).toBe(0)
      const s = await renderStems(track, off, opts)
      expect(analyse(s[bus], []).rmsDb).toBeLessThanOrEqual(-80)
    },
    30000,
  )

  it('everything off gives silence of the right length', async () => {
    const off = withMix((m) => {
      m.narration.on = false
      m.music.on = false
      m.sfx.on = false
    })
    const b = await mixSoundtrack(track, off, opts)
    expect(b.length).toBe(20 * SR)
    expect(analyse(b, []).rmsDb).toBeLessThanOrEqual(-80)
  }, 30000)

  it('volume scales a bus linearly', async () => {
    const quiet = withMix((m) => (m.sfx.volume = 0.25))
    const s = await renderStems({ ...track, clips: [] }, quiet, opts)
    expect(analyse(s.sfx, []).rmsDb - analyse(stems.sfx, []).rmsDb).toBeCloseTo(-6.02, 1)
  }, 30000)
})

describe('robustness', () => {
  it('limits a hot mix (everything at full volume, loud dense speech) to −1 dBFS', async () => {
    const hot = withMix((m) => {
      m.narration.volume = 1
      m.music.volume = 1
      m.sfx.volume = 1
      m.duckDb = 0
      m.music.track = 'bright'
    })
    const t: Soundtrack = {
      duration: 6,
      clips: [clip(0.2, 2.5, 16000, 1), clip(2.8, 3, 48000, 1)],
      cues: (['connect', 'reveal', 'select', 'accumulate', 'rotate', 'transition'] as const).map(
        (sfx, i) => ({ at: 0.3 + i * 0.9, sfx }),
      ),
      speech: [{ start: 0.2, end: 5.8 }],
    }
    const b = await mixSoundtrack(t, hot, { sampleRate: SR, fadeIn: 0, fadeOut: 0 })
    const a = analyse(b, t.speech)
    expect(a.peakDb).toBeLessThanOrEqual(-0.9)
    expect(a.rmsInDb).toBeGreaterThan(-25)
  }, 30000)

  it('renders mono, handles clips before 0 / past the end, cues outside the lesson and live-speech-only tracks', async () => {
    const t: Soundtrack = {
      duration: 4,
      clips: [clip(-0.5, 1), clip(3.5, 2)],
      cues: [
        { at: -1, sfx: 'select' },
        { at: 9, sfx: 'reveal' },
      ],
      speech: [{ start: 1, end: 2 }],
    }
    const b = await mixSoundtrack(t, defaultMix, { sampleRate: 16000, channels: 1 })
    expect(b.numberOfChannels).toBe(1)
    expect(b.length).toBe(4 * 16000)
    const live = await renderStems(
      { duration: 4, clips: [], cues: [], speech: [{ start: 1, end: 3 }] },
      defaultMix,
      { sampleRate: 16000 },
    )
    expect(rmsDbBetween(live.music, 1.2, 2.8)).toBeLessThan(rmsDbBetween(live.music, 3.5, 4) - 10)
  }, 30000)

  it('is deterministic', async () => {
    const again = await mixSoundtrack(track, defaultMix, opts)
    const a = mix.getChannelData(1)
    const b = again.getChannelData(1)
    let diff = 0
    for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i] - b[i]))
    expect(diff).toBeLessThanOrEqual(1e-6) // float summation order only
  }, 30000)
})

describe('analyse()', () => {
  it('measures RMS inside/outside spans and the peak', () => {
    const b = new AudioBuffer({ length: 8000, sampleRate: 8000, numberOfChannels: 1 })
    const d = b.getChannelData(0)
    for (let i = 0; i < 8000; i++) d[i] = i < 4000 ? 0.5 * (i % 2 ? 1 : -1) : 0.05 * (i % 2 ? 1 : -1)
    const a = analyse(b, [{ start: 0, end: 0.5 }])
    expect(a.rmsInDb).toBeCloseTo(-6.02, 1)
    expect(a.rmsOutDb).toBeCloseTo(-26.02, 1)
    expect(a.peakDb).toBeCloseTo(-6.02, 1)
    expect(a.inSeconds).toBe(0.5)
  })
})

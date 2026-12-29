import { describe, expect, it } from 'vitest'
import { duckEnvelope, envelopeAt, mergeSpans } from '../../src/audio/ducking'
import { schedule, TransportClock } from '../../src/audio/schedule'
import type { Soundtrack } from '../../src/audio/types'

const sr = 1000
const clip = (start: number, seconds: number) => ({
  start,
  samples: new Float32Array(seconds * sr),
  sampleRate: sr,
})
const track: Soundtrack = {
  duration: 30,
  clips: [clip(1, 4), clip(6, 3), clip(12, 5)], // [1,5] [6,9] [12,17]
  cues: [
    { at: 0.5, sfx: 'transition' },
    { at: 6, sfx: 'select' },
    { at: 20, sfx: 'reveal' },
  ],
  speech: [
    { start: 1, end: 5 },
    { start: 6, end: 9 },
    { start: 12, end: 17 },
  ],
}

describe('schedule()', () => {
  it('from 0 at 1x schedules every clip and cue at its own time', () => {
    const p = schedule(track, 0, 1)
    expect(p.clips).toEqual([
      { index: 0, when: 1, offset: 0, duration: 4 },
      { index: 1, when: 6, offset: 0, duration: 3 },
      { index: 2, when: 12, offset: 0, duration: 5 },
    ])
    expect(p.cues.map((c) => [c.sfx, c.when])).toEqual([
      ['transition', 0.5],
      ['select', 6],
      ['reveal', 20],
    ])
    expect(p.endsIn).toBe(30)
    expect(p.duck[0]).toEqual({ when: 0, gain: 1 })
  })

  it('seeking into the middle of a clip starts it immediately with an offset', () => {
    const p = schedule(track, 7.5, 1)
    expect(p.clips[0]).toEqual({ index: 1, when: 0, offset: 1.5, duration: 1.5 })
    expect(p.clips[1]).toEqual({ index: 2, when: 4.5, offset: 0, duration: 5 })
    expect(p.clips).toHaveLength(2)
    // cue at 6 is in the past, cue at 20 is 12.5 s ahead
    expect(p.cues.map((c) => c.sfx)).toEqual(['reveal'])
    expect(p.cues[0].when).toBeCloseTo(12.5)
    // music is ducked at 7.5 (inside the merged 6–9 span)
    expect(p.duck[0].gain).toBeLessThan(0.25)
  })

  it('a clip that ends exactly at `from` is not scheduled; one starting at `from` is', () => {
    expect(schedule(track, 5, 1).clips.map((c) => c.index)).toEqual([1, 2])
    expect(schedule(track, 6, 1).clips[0]).toEqual({ index: 1, when: 0, offset: 0, duration: 3 })
    expect(schedule(track, 6, 1).cues[0].sfx).toBe('select')
  })

  it('after the last clip nothing narrates; remaining cues still play', () => {
    const p = schedule(track, 18, 1)
    expect(p.clips).toEqual([])
    expect(p.cues.map((c) => c.sfx)).toEqual(['reveal'])
    expect(p.endsIn).toBe(12)
    expect(p.duck.at(-1)?.gain ?? 1).toBe(1)
    expect(schedule(track, 40, 1)).toMatchObject({ from: 30, clips: [], cues: [], endsIn: 0 })
  })

  it('speed scales real times and buffer offsets, keeping lesson-time footprints', () => {
    const p2 = schedule(track, 2, 2)
    expect(p2.clips[0]).toEqual({ index: 0, when: 0, offset: 0.5, duration: 1.5 })
    expect(p2.clips[1]).toEqual({ index: 1, when: 2, offset: 0, duration: 1.5 })
    expect(p2.cues.find((c) => c.sfx === 'reveal')!.when).toBe(9)
    expect(p2.endsIn).toBe(14)
    const half = schedule(track, 2, 0.5)
    expect(half.clips[0]).toEqual({ index: 0, when: 0, offset: 2, duration: 6 })
    expect(half.clips[1].when).toBe(8)
    // ducking breakpoints are on the same lesson times
    const d1 = schedule(track, 0, 1).duck.map((d) => d.when)
    const d2 = schedule(track, 0, 2).duck.map((d) => d.when * 2)
    d1.forEach((w, i) => expect(d2[i]).toBeCloseTo(w))
  })

  it('clamps speed to [0.5, 2] and loops the music offset', () => {
    expect(schedule(track, 0, 5).speed).toBe(2)
    expect(schedule(track, 0, 0.1).speed).toBe(0.5)
    expect(schedule(track, 0, NaN).speed).toBe(1)
    expect(schedule(track, 25, 1, { loopSeconds: 8 }).musicOffset).toBe(1)
  })
})

describe('ducking envelope', () => {
  it('merges spans closer than 0.8 s', () => {
    expect(mergeSpans(track.speech)).toHaveLength(3) // 1 s gaps stay separate
    expect(
      mergeSpans([
        { start: 6, end: 9 },
        { start: 1, end: 5.4 },
        { start: 12, end: 17 },
        { start: 17.7, end: 19 },
      ]),
    ).toEqual([
      { start: 1, end: 9 },
      { start: 12, end: 19 },
    ])
    expect(
      mergeSpans([
        { start: 3, end: 4 },
        { start: 0, end: 1 },
        { start: 5, end: 5 },
      ]),
    ).toHaveLength(2)
  })

  it('falls by duckDb over 0.25 s from 0.2 s before speech and recovers over 0.6 s', () => {
    const env = duckEnvelope([{ start: 2, end: 4 }], 14)
    const low = Math.pow(10, -14 / 20)
    expect(env).toEqual([
      { t: 1.8, g: 1 },
      { t: 2.05, g: low },
      { t: 4, g: low },
      { t: 4.6, g: 1 },
    ])
    expect(envelopeAt(env, 0)).toBe(1)
    expect(envelopeAt(env, 3)).toBeCloseTo(low)
    expect(envelopeAt(env, 4.3)).toBeCloseTo((1 + low) / 2)
    expect(envelopeAt(env, 9)).toBe(1)
    expect(duckEnvelope([{ start: 2, end: 4 }], 0)).toEqual([])
  })
})

describe('TransportClock', () => {
  let now = 0
  const c = new TransportClock(() => now, 30)

  it('holds during the scheduling lead, then advances with the audio clock × speed', () => {
    now = 10
    c.start(5, 10.04, 1)
    expect(c.read()).toBe(5)
    now = 10.03
    expect(c.read()).toBe(5)
    now = 11.04
    expect(c.read()).toBeCloseTo(6)
  })

  it('pause freezes; resume continues from the frozen position', () => {
    now = 12.04
    const p = c.stop()
    expect(p).toBeCloseTo(7)
    now = 50
    expect(c.read()).toBeCloseTo(7)
    c.start(p, 50.04, 1)
    now = 50.04
    expect(c.read()).toBeCloseTo(7)
    now = 51.04
    expect(c.read()).toBeCloseTo(8)
  })

  it('speed changes are continuous and monotonic', () => {
    const before = c.read()
    const pos = c.retime(2, 51.08) // takes effect 40 ms from now
    expect(pos).toBeCloseTo(8.04)
    let last = before
    for (let i = 0; i <= 208; i++) {
      now = 51.04 + i * 0.005
      const v = c.read()
      expect(v).toBeGreaterThanOrEqual(last)
      expect(v - last).toBeLessThan(0.0101 + 1e-9)
      last = v
    }
    // 40 ms at 1x, then 1 s at 2x
    expect(last).toBeCloseTo(8.04 + 2)
  })

  it('clamps at the duration and seeks backwards on demand', () => {
    now = 100
    expect(c.read()).toBe(30)
    c.stop()
    c.start(3, 100.04, 1)
    now = 101.04
    expect(c.read()).toBeCloseTo(4)
  })
})

// Live player wiring against a scripted fake AudioContext (time advances only when the test says so).
// Real buffers come from node-web-audio-api (see helpers.ts); no audio device is opened.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clip } from './helpers'
import { createLessonAudio, ensureAudioUnlocked, type LessonAudioPlayer } from '../../src/audio/player'
import { busGain } from '../../src/audio/levels'
import { defaultMix, type Soundtrack } from '../../src/audio/types'

class Param {
  events: [string, ...number[]][] = []
  constructor(public value = 1) {}
  setValueAtTime(v: number, t: number) {
    this.events.push(['set', v, t])
    this.value = v
    return this
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push(['ramp', v, t])
    return this
  }
  setTargetAtTime(v: number, t: number, c: number) {
    this.events.push(['target', v, t, c])
    return this
  }
  cancelScheduledValues(t: number) {
    this.events.push(['cancel', t])
    return this
  }
}
class Node {
  outputs: Node[] = []
  constructor(public ctx: FakeContext) {}
  connect<T extends Node>(n: T): T {
    this.outputs.push(n)
    return n
  }
  disconnect() {
    this.outputs = []
  }
}
class Gain extends Node {
  gain = new Param(1)
}
class Source extends Node {
  buffer: AudioBuffer | null = null
  loop = false
  offset = new Param(1)
  startAt: number | null = null
  startOffset = 0
  stopAt: number | null = null
  onended: (() => void) | null = null
  start(when = 0, offset = 0) {
    this.startAt = when
    this.startOffset = offset
    this.ctx.sources.push(this)
  }
  stop(when = 0) {
    this.stopAt = when
  }
}
class FakeContext {
  currentTime = 0
  sampleRate = 24000
  state: string = 'suspended'
  onstatechange: (() => void) | null = null
  destination = new Node(this)
  sources: Source[] = []
  resumes = 0
  closed = false
  createGain() {
    return new Gain(this)
  }
  createBufferSource() {
    return new Source(this)
  }
  createConstantSource() {
    return new Source(this)
  }
  createDynamicsCompressor() {
    const n = new Node(this) as Node & Record<string, Param>
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0)
    return n
  }
  createBuffer(ch: number, len: number, sr: number) {
    return new AudioBuffer({ numberOfChannels: ch, length: len, sampleRate: sr })
  }
  async resume() {
    this.resumes++
    this.setState('running')
  }
  async close() {
    this.closed = true
    this.setState('closed')
  }
  setState(s: string) {
    this.state = s
    this.onstatechange?.()
  }
  /** Advance the audio clock (only while running) and fire `ended` for sources that stopped. */
  advance(dt: number) {
    if (this.state !== 'running') return
    this.currentTime += dt
    for (const s of this.sources)
      if (s.stopAt !== null && s.stopAt <= this.currentTime && s.onended) {
        const f = s.onended
        s.onended = null
        f()
      }
  }
  /** Started, not-stopped-before-now narration sources (mono buffers). */
  narration() {
    return this.sources.filter(
      (s) => s.buffer?.numberOfChannels === 1 && (s.stopAt === null || s.stopAt > this.currentTime),
    )
  }
}

const stretchCalls: number[] = []
const stretch = (samples: Float32Array, _sr: number, factor: number) => {
  stretchCalls.push(factor)
  const out = new Float32Array(Math.round(samples.length * factor))
  for (let i = 0; i < out.length; i++) out[i] = samples[Math.min(samples.length - 1, Math.floor(i / factor))]
  return out
}

const track: Soundtrack = {
  duration: 12,
  clips: [clip(1, 3, 16000), clip(6, 2, 22050)], // [1,4] [6,8]
  cues: [
    { at: 0.5, sfx: 'transition' },
    { at: 5, sfx: 'select' },
    { at: 9, sfx: 'reveal' },
  ],
  speech: [
    { start: 1, end: 4 },
    { start: 6, end: 8 },
  ],
}

let ctx: FakeContext
let player: LessonAudioPlayer
let ended = 0

beforeEach(async () => {
  ctx = new FakeContext()
  ended = 0
  stretchCalls.length = 0
  player = createLessonAudio({
    createContext: () => ctx as unknown as AudioContext,
    stretch,
    onEnded: () => ended++,
  })
  await player.load(track, defaultMix)
}, 30000)
afterEach(() => player.dispose())

const LEAD = 0.04

describe('live player', () => {
  it('load() prepares everything without starting sound; the clock sits at 0', () => {
    expect(player.loaded).toBe(true)
    expect(player.playing).toBe(false)
    expect(ctx.sources).toHaveLength(0)
    expect(player.clock()).toBe(0)
  })

  it('play(0) resumes the context and schedules clips, music, cues and the end marker on one anchor', async () => {
    await player.play(0)
    expect(ctx.resumes).toBe(1)
    expect(player.playing).toBe(true)
    const narr = ctx.narration()
    expect(narr.map((s) => [s.startAt, s.startOffset])).toEqual([
      [1 + LEAD, 0],
      [6 + LEAD, 0],
    ])
    const music = ctx.sources.find((s) => s.loop)!
    expect(music.startAt).toBe(LEAD)
    expect(music.startOffset).toBe(0)
    const cues = ctx.sources.filter((s) => !s.loop && s.buffer && s.buffer.numberOfChannels === 2)
    expect(cues.map((s) => s.startAt)).toEqual([0.5 + LEAD, 5 + LEAD, 9 + LEAD])
    const end = ctx.sources.find((s) => !s.buffer)!
    expect(end.stopAt).toBeCloseTo(12 + LEAD)
  })

  it('seeking into the middle of a clip starts it at once with an offset; past events are skipped', async () => {
    await player.play(2.5)
    const narr = ctx.narration()
    expect(narr[0].startAt).toBe(LEAD)
    expect(narr[0].startOffset).toBeCloseTo(1.5)
    expect(narr[1].startAt).toBeCloseTo(3.5 + LEAD)
    const cues = ctx.sources.filter((s) => !s.loop && s.buffer?.numberOfChannels === 2)
    expect(cues.map((s) => s.startAt)).toEqual([2.5 + LEAD, 6.5 + LEAD])
  })

  it('after the last clip only the remaining cue is scheduled', async () => {
    await player.play(8.5)
    expect(ctx.narration()).toHaveLength(0)
    expect(ctx.sources.filter((s) => !s.loop && s.buffer?.numberOfChannels === 2)).toHaveLength(1)
  })

  it('clock() follows the audio clock, freezes on pause and resumes at the paused position', async () => {
    await player.play(0)
    const readings: number[] = []
    for (let i = 0; i < 50; i++) {
      ctx.advance(0.02)
      readings.push(player.clock())
    }
    for (let i = 1; i < readings.length; i++) expect(readings[i]).toBeGreaterThanOrEqual(readings[i - 1])
    expect(player.clock()).toBeCloseTo(1 - LEAD)
    player.pause()
    const p = player.clock()
    expect(player.playing).toBe(false)
    // all sources were told to stop (after a short fade)
    expect(ctx.sources.every((s) => s.stopAt !== null && s.stopAt <= ctx.currentTime + 0.05)).toBe(true)
    ctx.advance(3)
    expect(player.clock()).toBe(p)
    const before = ctx.sources.length
    await player.play(player.clock())
    expect(player.clock()).toBe(p)
    ctx.advance(LEAD + 0.5)
    expect(player.clock()).toBeCloseTo(p + 0.5)
    // the first clip resumes mid-way
    const resumed = ctx.sources.slice(before).filter((s) => s.buffer?.numberOfChannels === 1)
    expect(resumed[0].startOffset).toBe(0)
    expect(resumed[0].startAt).toBeCloseTo(ctx.currentTime - 0.5 + (1 - p))
  })

  it('setSpeed() while playing re-plans seamlessly with time-stretched narration', async () => {
    await player.play(1.5)
    ctx.advance(LEAD + 0.5) // lesson 2.0
    const before = player.clock()
    const n0 = ctx.sources.length
    player.setSpeed(2)
    expect(player.speed).toBe(2)
    expect(stretchCalls).toEqual([0.5, 0.5])
    // clock is continuous across the change
    expect(player.clock()).toBeCloseTo(before)
    const fresh = ctx.sources.slice(n0)
    const narr = fresh.filter((s) => s.buffer?.numberOfChannels === 1)
    // at the new anchor (now + 40 ms) the lesson is at 2.04 → 1.04 s into clip 0 → 0.52 s into the 2× buffer
    expect(narr[0].startAt).toBeCloseTo(ctx.currentTime + LEAD)
    expect(narr[0].startOffset).toBeCloseTo((2.04 - 1) / 2)
    expect(narr[0].buffer!.duration).toBeCloseTo(1.5, 2)
    // next clip at lesson 6 → (6 − 2.04) / 2 s after the anchor
    expect(narr[1].startAt).toBeCloseTo(ctx.currentTime + LEAD + (6 - 2.04) / 2)
    ctx.advance(LEAD + 1)
    expect(player.clock()).toBeCloseTo(2.04 + 2)
    // cached per speed: going back to 2× later doesn't stretch again
    player.setSpeed(1)
    player.setSpeed(2)
    expect(stretchCalls).toHaveLength(2)
  })

  it('at speeds other than 1x, narration is stretched lazily: due clips now, later ones just ahead of time', async () => {
    const c3 = new FakeContext()
    const p3 = createLessonAudio({ createContext: () => c3 as unknown as AudioContext, stretch })
    const long: Soundtrack = {
      duration: 60,
      clips: [0, 10, 20, 30, 40, 50].map((t) => clip(t + 1, 2, 8000)),
      cues: [],
      speech: [],
    }
    await p3.load(long, defaultMix)
    stretchCalls.length = 0
    p3.setSpeed(2)
    await p3.play(0)
    // clip 0 is due (0.5 s away); clip 1 (5.5 s) is inside the 6 s horizon; one more is stretched ahead
    expect(stretchCalls).toHaveLength(3)
    expect(c3.narration().map((s) => s.startAt)).toEqual([0.5 + LEAD, 5.5 + LEAD, 10.5 + LEAD])
    // as the audio clock advances, the pump stretches and schedules the rest in time
    for (let t = 0; t < 30 && c3.narration().length < 6; t++) {
      c3.advance(1)
      await new Promise((r) => setTimeout(r, 260))
    }
    const starts = c3.sources.filter((s) => s.buffer?.numberOfChannels === 1).map((s) => s.startAt!)
    expect(starts).toEqual([0.5, 5.5, 10.5, 15.5, 20.5, 25.5].map((x) => x + LEAD))
    expect(stretchCalls).toHaveLength(6)
    p3.dispose()
  }, 30000)

  it('setSpeed() while paused only affects the next play', async () => {
    player.setSpeed(0.5)
    expect(ctx.sources).toHaveLength(0)
    await player.play(0)
    expect(ctx.narration()[0].startAt).toBeCloseTo(LEAD + 2)
    player.setSpeed(9)
    expect(player.speed).toBe(2)
  })

  it('fires onEnded at the end, stops, and holds the clock at the duration', async () => {
    await player.play(11)
    ctx.advance(0.5)
    expect(ended).toBe(0)
    ctx.advance(0.6)
    expect(ended).toBe(1)
    expect(player.playing).toBe(false)
    expect(player.clock()).toBe(12)
  })

  it('a suspended / interrupted context freezes the clock with the audio', async () => {
    await player.play(0)
    ctx.advance(1)
    ctx.state = 'interrupted'
    ctx.onstatechange?.()
    expect(player.state).toBe('interrupted')
    const t = player.clock()
    ctx.advance(2) // no progress while not running
    expect(player.clock()).toBe(t)
    ctx.setState('running')
    ctx.advance(1)
    expect(player.clock()).toBeCloseTo(t + 1)
  })

  it('setMix ramps bus gains over 50 ms without rescheduling; off means 0', async () => {
    await player.play(0)
    const n = ctx.sources.length
    const m = structuredClone(defaultMix)
    m.music.on = false
    m.narration.volume = 0.45
    player.setMix(m)
    expect(ctx.sources.length).toBe(n)
    // the three bus gains are the params ramped to their targets at now + 50 ms
    const ramps = allParams(ctx).filter((p) =>
      p.events.some((e) => e[0] === 'ramp' && e[2] === ctx.currentTime + 0.05),
    )
    const targets = ramps.map((p) => p.events.at(-1)![1]).sort()
    expect(targets).toEqual([busGain(m, 'music'), busGain(m, 'narration'), busGain(m, 'sfx')].sort())
    expect(busGain(m, 'music')).toBe(0)
  })

  it('changing the music track while playing swaps the bed at the current position', async () => {
    await player.play(0)
    ctx.advance(2)
    const before = ctx.sources.filter((s) => s.loop)
    const m = structuredClone(defaultMix)
    m.music.track = 'focus'
    player.setMix(m)
    await until(() => ctx.sources.filter((s) => s.loop).length > before.length)
    const bed = ctx.sources.filter((s) => s.loop).at(-1)!
    expect(bed.buffer).not.toBe(before[0].buffer)
    expect(bed.startAt).toBeCloseTo(ctx.currentTime + LEAD)
    // lesson position at the new anchor: 2 s of audio clock minus the initial lead, plus the new lead
    expect(bed.startOffset).toBeCloseTo(2, 2)
    expect(before[0].stopAt).not.toBeNull()
  }, 30000)

  it('backgroundMusic: load() resolves before the bed renders; the bed joins playback at the current position', async () => {
    const c2 = new FakeContext()
    const p2 = createLessonAudio({
      createContext: () => c2 as unknown as AudioContext,
      stretch,
      backgroundMusic: true,
    })
    const m = structuredClone(defaultMix)
    m.music.track = 'night'
    await p2.load(track, m)
    await p2.play(0)
    expect(c2.sources.some((s) => s.loop)).toBe(false) // narration and cues are already running
    expect(c2.narration()).toHaveLength(2)
    c2.advance(0.54)
    await until(() => c2.sources.some((s) => s.loop))
    const bed = c2.sources.find((s) => s.loop)!
    expect(bed.startAt).toBeCloseTo(c2.currentTime + LEAD)
    expect(bed.startOffset).toBeCloseTo(0.54, 2)
    p2.dispose()
  }, 30000)

  it('ensureAudioUnlocked() resumes live contexts; dispose() stops and closes', async () => {
    ctx.state = 'suspended'
    expect(await ensureAudioUnlocked()).toBe(true)
    await player.play(0)
    player.dispose()
    expect(ctx.closed).toBe(true)
    expect(player.playing).toBe(false)
    expect(() => player.dispose()).not.toThrow()
  })
})

async function until(cond: () => boolean, ms = 20000) {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

/** Gain params of every gain node the player created on the fake context. */
function allParams(c: FakeContext): Param[] {
  return (c as unknown as { __gains: Gain[] }).__gains.map((g) => g.gain)
}
const origGain = FakeContext.prototype.createGain
FakeContext.prototype.createGain = function (this: FakeContext & { __gains?: Gain[] }) {
  const g = origGain.call(this)
  ;(this.__gains ??= []).push(g)
  return g
}

// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { byId } from '../../src/concepts/registry'
import { defaults } from '../../src/concepts/types'
import { buildLesson } from '../../src/lessons/registry'
import { compileLesson, stateAt } from '../../src/lessons/compile'
import { LessonController, MAX_HOLD } from '../../src/lessons/controller'
import { sentencesOf } from '../../src/lessons/soundtrack'
import { defaultMix, type LessonAudio, type MixSettings, type Soundtrack } from '../../src/audio/types'
import type { SpeakHandle, SpokenClip } from '../../src/narration/types'

/** A scripted audio player: its clock advances only when the test says so. */
function fakeAudio() {
  let now = 0
  const s = { anchor: 0, from: 0, playing: false, speed: 1, track: null as Soundtrack | null, loads: 0, plays: [] as number[] }
  const audio: LessonAudio & { advance(dt: number): void; state: typeof s } = {
    state: s,
    async load(track) {
      s.track = track
      s.loads++
    },
    setMix() {},
    async play(from) {
      s.playing = true
      s.from = from
      s.anchor = now
      s.plays.push(from)
    },
    pause() {
      if (s.playing) s.from = audio.clock()
      s.playing = false
    },
    clock: () => (s.playing ? s.from + (now - s.anchor) * s.speed : s.from),
    get playing() {
      return s.playing
    },
    setSpeed(x) {
      if (s.playing) {
        s.from = audio.clock()
        s.anchor = now
      }
      s.speed = x
    },
    dispose() {},
    advance(dt) {
      now += dt
    },
  }
  return audio
}

const c = byId('projectile')!
const v = defaults(c)
const script = buildLesson(c, v)
const dur = (s: string) => s.length / 15
const timeline = (clips?: Map<string, SpokenClip>) => compileLesson(script, c, v, { detail: 'standard', durationOf: (s) => clips?.get(s)?.duration ?? dur(s), pause: 0.35 })
const clip = (text: string, d = dur(text)): SpokenClip => ({ text, spoken: text, key: text, samples: new Float32Array(Math.round(d * 100)), sampleRate: 100, duration: d })
const flush = () => new Promise((r) => setTimeout(r, 0))

function setup(mode: 'sample' | 'live' | 'none' = 'none', clips = new Map<string, SpokenClip>(), mix: MixSettings = defaultMix) {
  const audio = fakeAudio()
  const frames: (() => void)[] = []
  const spoken: { text: string; done: () => void; handle: SpeakHandle; state: string }[] = []
  const needed: string[][] = []
  const ctrl = new LessonController(timeline(clips), mix, {
    audio,
    raf: (cb) => (frames.push(cb), frames.length),
    cancelRaf: () => void (frames.length = 0),
    need: (texts) => needed.push(texts),
    speak: (text) => {
      let done!: () => void
      const p = new Promise<void>((r) => (done = r))
      const entry = { text, done, state: 'speaking', handle: { cancel: () => ((entry.state = 'cancelled'), done()), pause: () => (entry.state = 'paused'), resume: () => (entry.state = 'speaking'), done: p } }
      spoken.push(entry)
      return entry.handle
    },
  })
  ctrl.setTimeline(timeline(clips), clips, mode)
  /** Advance audio time and run one animation frame. */
  const step = async (dt: number) => {
    audio.advance(dt)
    const f = frames.splice(0)
    for (const cb of f) cb()
    await flush()
  }
  return { ctrl, audio, step, spoken, frames, needed }
}

describe('LessonController', () => {
  it('plays from the audio clock, pauses at the same point and resumes from it', async () => {
    const { ctrl, audio, step } = setup()
    await ctrl.play()
    await step(1.5)
    expect(ctrl.snapshot.t).toBeCloseTo(1.5, 6)
    ctrl.pause()
    expect(ctrl.snapshot.playing).toBe(false)
    const t = ctrl.snapshot.t
    audio.advance(5)
    expect(ctrl.snapshot.t).toBe(t)
    await ctrl.play()
    expect(audio.state.plays.at(-1)).toBeCloseTo(t, 9)
    await step(0.5)
    expect(ctrl.snapshot.t).toBeCloseTo(t + 0.5, 6)
  })

  it('seeks, steps between scenes and replays the current narration', async () => {
    const { ctrl, step } = setup()
    const tl = ctrl.timeline
    ctrl.seek(tl.scenes[2].start + 0.3)
    expect(stateAt(tl, ctrl.snapshot.t).index).toBe(2)
    ctrl.next()
    expect(ctrl.snapshot.t).toBeCloseTo(tl.scenes[3].start, 9)
    ctrl.previous()
    expect(ctrl.snapshot.t).toBeCloseTo(tl.scenes[2].start, 9)
    // More than 1.5 s into a step, "previous" restarts that step (like a media player).
    ctrl.seek(tl.scenes[2].start + 2)
    ctrl.previous()
    expect(ctrl.snapshot.t).toBeCloseTo(tl.scenes[2].start, 9)
    ctrl.seek(tl.scenes[2].narrationEnd - 0.2)
    ctrl.replayNarration()
    expect(ctrl.snapshot.t).toBeCloseTo(tl.scenes[2].narrationStart - 0.05, 9)
    await ctrl.play()
    await step(0.1)
    expect(ctrl.snapshot.playing).toBe(true)
  })

  it('stops at the end and restarts from the beginning', async () => {
    const { ctrl, step } = setup()
    ctrl.seek(ctrl.timeline.duration - 0.2)
    await ctrl.play()
    await step(0.5)
    expect(ctrl.snapshot).toMatchObject({ ended: true, playing: false })
    expect(ctrl.snapshot.t).toBeCloseTo(ctrl.timeline.duration, 9)
    await ctrl.play()
    expect(ctrl.snapshot.t).toBe(0)
  })

  it('waits at a sentence whose narration clip is not synthesized yet, then continues in sync', async () => {
    const first = sentencesOf(timeline())[0]
    const { ctrl, audio, step, needed } = setup('sample')
    await ctrl.play()
    await step(0.7) // passes the first sentence start (0.6 s)
    expect(ctrl.snapshot.waiting).toBe(first)
    // It asks for the awaited sentence (and the ones after it) to be synthesized first.
    expect(needed.at(-1)?.[0]).toBe(first)
    expect(needed.at(-1)?.[1]).toBe(sentencesOf(timeline())[1])
    expect(ctrl.snapshot.t).toBeCloseTo(ctrl.timeline.scenes[0].sentences[0].start, 9)
    expect(audio.state.playing).toBe(false)
    const clips = new Map([[first, clip(first)]])
    ctrl.setTimeline(timeline(clips), clips, 'sample')
    await new Promise((r) => setTimeout(r, 200))
    expect(ctrl.snapshot.waiting).toBe(null)
    expect(audio.state.playing).toBe(true)
    expect(audio.state.track!.clips[0].start).toBeCloseTo(0.6, 9)
    expect(audio.state.plays.at(-1)).toBeCloseTo(0.6, 9)
  })

  it('live voice: speaks each sentence when it starts and holds the clock while the voice overruns', async () => {
    const { ctrl, step, spoken } = setup('live')
    await ctrl.play()
    await step(0.65)
    expect(spoken.map((s) => s.text)).toEqual([ctrl.timeline.scenes[0].sentences[0].text])
    const end = ctrl.timeline.scenes[0].sentences[0].end
    await step(end - 0.65 + 0.2)
    expect(ctrl.snapshot.holding).toBe(true)
    expect(ctrl.snapshot.t).toBeCloseTo(end, 9)
    spoken[0].done()
    await flush()
    await flush()
    expect(ctrl.snapshot.holding).toBe(false)
    ctrl.pause()
    expect(MAX_HOLD).toBeLessThanOrEqual(5)
  })

  it('live voice pauses and resumes with the lesson; muting narration silences it without stopping the animation', async () => {
    const { ctrl, step, spoken } = setup('live')
    await ctrl.play()
    await step(0.7)
    ctrl.pause()
    expect(spoken[0].state).toBe('paused')
    await ctrl.play()
    expect(spoken[0].state).toBe('speaking')
    ctrl.setMix({ ...defaultMix, narration: { on: false, volume: 0.9 } })
    expect(spoken[0].state).toBe('cancelled')
    const t = ctrl.snapshot.t
    await step(3)
    expect(ctrl.snapshot.t).toBeGreaterThan(t + 2.9)
    expect(spoken.length).toBe(1)
  })

  it('a new timeline (e.g. another explanation level) keeps the position inside the current scene', async () => {
    const { ctrl } = setup()
    const tl = ctrl.timeline
    ctrl.seek(tl.scenes[3].start + 1.25)
    const longer = compileLesson(script, c, v, { detail: 'detailed', durationOf: (s) => dur(s) * 1.5, pause: 0.35 })
    ctrl.setTimeline(longer, new Map(), 'none')
    expect(ctrl.snapshot.t).toBeCloseTo(longer.scenes[3].start + 1.25, 9)
  })
})

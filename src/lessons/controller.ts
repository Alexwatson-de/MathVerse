import type { LessonAudio, MixSettings } from '../audio/types'
import type { SpeakHandle, SpokenClip } from '../narration/types'
import { sceneIndexAt, type LessonTimeline, type Sentence } from './compile'
import { soundtrackOf } from './soundtrack'

// One clock for the whole lesson. While playing, lesson time is read from the audio clock, so the
// animation (a pure function of time), subtitles, narration, music and effects cannot drift apart.
//
// Narration engines:
//  - 'sample' (Piper or a configured service): sentences are PCM clips scheduled by the audio player.
//    Playback waits at a sentence whose clip is still being synthesized ("Preparing narration…").
//  - 'live' (the browser's system voice): sentences are spoken as their start time is reached; if the
//    voice runs past its slot, the clock holds until it finishes ("pause/advance per sequence").
//  - 'none': subtitles only.

export type NarrationMode = 'sample' | 'live' | 'none'
export type LiveSpeaker = (text: string, rate: number) => SpeakHandle

export type Snapshot = {
  t: number
  playing: boolean
  /** Waiting for a narration clip to be synthesized (sentence text), or null. */
  waiting: string | null
  /** The live voice is still speaking past its slot; the clock holds. */
  holding: boolean
  ended: boolean
  speed: number
}

type Clock = { now(): number }
const key = (x: Sentence) => x.start.toFixed(3) + '|' + x.text
/** Longest wait (seconds) for a live voice that overruns its slot. */
export const MAX_HOLD = 4
const perfClock: Clock = { now: () => performance.now() / 1000 }

export type ControllerDeps = {
  /** Audio player (Web Audio). Null when Web Audio is unavailable: a silent wall clock is used. */
  audio: LessonAudio | null
  speak?: LiveSpeaker
  /** Called when playback waits for a sentence: synthesize these texts first (the awaited one, then what follows). */
  need?: (texts: string[]) => void
  clock?: Clock
  raf?: (cb: () => void) => number
  cancelRaf?: (id: number) => void
}

export class LessonController {
  private tl: LessonTimeline
  private clips = new Map<string, SpokenClip>()
  private mode: NarrationMode = 'none'
  private mix: MixSettings
  private snap: Snapshot = { t: 0, playing: false, waiting: null, holding: false, ended: false, speed: 1 }
  private listeners = new Set<() => void>()
  private raf = 0
  /** Clip texts included in the soundtrack the player currently holds. */
  private loaded = new Set<string>()
  private loadedFor: LessonTimeline | null = null
  private loadedMix = ''
  private dirty = true
  private busy: Promise<void> | null = null
  private wall: { anchor: number; from: number } | null = null
  private live: { handle: SpeakHandle; sentence: Sentence; done: boolean } | null = null
  /** Sentences the live voice has already started (key: start|text). */
  private spoken = new Set<string>()
  private run = 0
  private disposed = false
  /** Lesson time of the last frame (to detect scene boundaries). */
  private last = 0

  constructor(
    tl: LessonTimeline,
    mix: MixSettings,
    private deps: ControllerDeps,
  ) {
    this.tl = tl
    this.mix = mix
  }

  get snapshot() {
    return this.snap
  }
  get timeline() {
    return this.tl
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private emit(patch: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...patch }
    for (const l of this.listeners) l()
  }

  /** New compiled timeline (clip durations arrived, detail changed, edits…). Keeps the position within the current scene. */
  setTimeline(tl: LessonTimeline, clips: Map<string, SpokenClip>, mode: NarrationMode) {
    const old = this.tl
    const t = this.snap.t
    const i = sceneIndexAt(old, t)
    const id = old.scenes[i]?.id
    const local = t - (old.scenes[i]?.start ?? 0)
    const same = tl.scenes.find((s) => s.id === id)
    const next = same ? Math.min(same.start + local, same.end - 1e-3) : Math.min(t, tl.duration)
    const modeChanged = mode !== this.mode
    this.tl = tl
    this.clips = clips
    this.mode = mode
    this.dirty = true
    if (modeChanged) this.stopLive()
    if (Math.abs(next - t) > 1e-6 || modeChanged) {
      // Earlier scenes changed (e.g. a new narration level): jump to the same place in the new timeline.
      this.reposition(next)
    }
  }

  /** Load the soundtrack ahead of the first click so playback starts at once. */
  async preload() {
    if (!this.snap.playing) await this.ensureLoaded().catch(() => undefined)
  }

  setMix(mix: MixSettings) {
    this.mix = mix
    this.deps.audio?.setMix(mix)
    if (mix.music.track !== JSON.parse(this.loadedMix || '{"music":{}}').music?.track) this.dirty = true
    if (!mix.narration.on) this.stopLive()
  }

  setSpeed(speed: number) {
    this.deps.audio?.setSpeed(speed)
    if (this.wall && this.snap.playing) this.wall = { anchor: this.now(), from: this.snap.t }
    this.emit({ speed })
  }

  private now() {
    return (this.deps.clock ?? perfClock).now()
  }

  private trackFor() {
    return soundtrackOf(this.tl, this.mode === 'sample' ? this.clips : null)
  }

  /** Give the player the current soundtrack (if it changed). Returns when loaded. */
  private async ensureLoaded() {
    const audio = this.deps.audio
    if (!audio) return
    const mixKey = JSON.stringify(this.mix)
    if (!this.dirty && this.loadedFor === this.tl && mixKey === this.loadedMix) return
    const track = this.trackFor()
    const included = new Set<string>()
    if (this.mode === 'sample') for (const s of this.tl.scenes) for (const x of s.sentences) if (this.clips.has(x.text)) included.add(x.text)
    this.dirty = false
    this.loadedFor = this.tl
    this.loadedMix = mixKey
    this.loaded = included
    await audio.load(track, this.mix)
  }

  /** Start (or resume) from the current position. Call from a click handler. */
  async play() {
    if (this.disposed) return
    let t = this.snap.t
    if (this.snap.ended || t >= this.tl.duration - 1e-3) t = 0
    this.emit({ playing: true, ended: false, t })
    await this.start(t)
  }

  private async start(t: number) {
    const audio = this.deps.audio
    const run = ++this.run
    this.last = t
    if (audio) {
      const job = (async () => {
        await this.ensureLoaded()
        if (!this.snap.playing || this.disposed || run !== this.run) return
        await audio.play(t)
      })().catch((e: unknown) => {
        // Sound could not start (audio device busy, context closed): the lesson still plays silently
        // on the wall clock, with subtitles, rather than stalling.
        console.warn('Lesson audio could not start; continuing without sound.', e)
        this.deps.audio = null
      })
      this.busy = job
      await job
      if (this.busy === job) this.busy = null
      if (run !== this.run) return
      if (!this.deps.audio) this.wall = { anchor: this.now(), from: t }
    } else this.wall = { anchor: this.now(), from: t }
    if (this.live && !this.live.done) this.live.handle.resume()
    this.deps.cancelRaf ? this.deps.cancelRaf(this.raf) : cancelAnimationFrame(this.raf)
    this.loop()
  }

  pause() {
    this.run++
    this.deps.cancelRaf ? this.deps.cancelRaf(this.raf) : cancelAnimationFrame(this.raf)
    const t = this.read()
    this.deps.audio?.pause()
    this.wall = null
    this.live?.handle.pause()
    this.emit({ playing: false, t, waiting: null, holding: false })
  }

  toggle() {
    return this.snap.playing ? this.pause() : this.play()
  }

  /** Jump to lesson time t (keeps playing if playing). */
  seek(t: number) {
    this.reposition(Math.min(Math.max(0, t), this.tl.duration))
  }

  private reposition(t: number) {
    this.stopLive()
    // Sentences already behind the new position count as spoken; the one under it is spoken again (live voice).
    this.spoken = new Set(this.tl.scenes.flatMap((s) => s.sentences).filter((x) => x.end <= t).map(key))
    const wasPlaying = this.snap.playing
    this.run++
    this.deps.audio?.pause()
    this.emit({ t, ended: false, waiting: null, holding: false })
    if (wasPlaying) void this.start(t)
  }

  sceneIndex() {
    return sceneIndexAt(this.tl, this.snap.t)
  }
  next() {
    const i = this.sceneIndex()
    if (i < this.tl.scenes.length - 1) this.seek(this.tl.scenes[i + 1].start)
  }
  previous() {
    const i = this.sceneIndex()
    const s = this.tl.scenes[i]
    this.seek(this.snap.t - s.start > 1.5 || i === 0 ? s.start : this.tl.scenes[i - 1].start)
  }
  /** Hear the current scene's narration again from its first sentence. */
  replayNarration() {
    const s = this.tl.scenes[this.sceneIndex()]
    this.seek(s.narrationStart - 0.05)
  }
  restart() {
    this.seek(0)
    if (!this.snap.playing) void this.play()
  }

  private read() {
    if (!this.snap.playing) return this.snap.t
    if (this.deps.audio) return this.deps.audio.playing ? this.deps.audio.clock() : this.snap.t
    if (this.wall) return this.wall.from + (this.now() - this.wall.anchor) * this.snap.speed
    return this.snap.t
  }

  private stopLive() {
    if (this.live && !this.live.done) this.live.handle.cancel()
    this.live = null
  }

  private loop = () => {
    if (this.disposed) return
    const schedule = this.deps.raf ?? requestAnimationFrame
    this.raf = schedule(this.loop)
    if (!this.snap.playing || this.snap.waiting || this.busy) return
    let t = this.read()
    const narrate = this.mix.narration.on
    const sentences = this.tl.scenes.flatMap((s) => s.sentences)

    // Sample narration: never start a sentence the player does not hold yet.
    if (this.mode === 'sample' && narrate) {
      const due = sentences.find((x) => x.start >= this.last - 0.05 && x.start <= t + 0.08 && !this.loaded.has(x.text))
      if (due) {
        this.hold(due.start, due.text)
        return
      }
    }
    // Reload at scene boundaries when the soundtrack changed (later scenes re-timed), masked by the transition.
    if (this.dirty && this.deps.audio && sceneIndexAt(this.tl, t) !== sceneIndexAt(this.tl, this.last)) {
      this.hold(this.tl.scenes[sceneIndexAt(this.tl, t)].start, null)
      return
    }
    // Live narration: speak each sentence as it starts; hold the clock if the voice overruns its slot.
    if (this.mode === 'live' && narrate && this.deps.speak) {
      if (this.live && !this.live.done && t >= this.live.sentence.end - 0.03) {
        this.holdForVoice(this.live.sentence.end)
        return
      }
      const cur = sentences.find((x) => x.start <= t && t < x.end && !this.spoken.has(key(x)))
      if (cur && (!this.live || this.live.done || this.live.sentence !== cur)) {
        this.stopLive()
        this.spoken.add(key(cur))
        const handle = this.deps.speak(cur.text, this.snap.speed)
        const entry = { handle, sentence: cur, done: false }
        this.live = entry
        // A failed or cancelled utterance ends the hold the same way as a finished one.
        const finished = () => {
          entry.done = true
          if (this.snap.holding && this.live === entry) this.release()
        }
        void handle.done.then(finished, finished)
      }
    }
    if (t >= this.tl.duration) {
      t = this.tl.duration
      this.deps.audio?.pause()
      this.wall = null
      this.last = t
      this.emit({ t, playing: false, ended: true })
      return
    }
    this.last = t
    this.emit({ t })
  }

  /** Stop at lesson time `at`; reload the soundtrack once the awaited clip exists (or right away), then continue. */
  private hold(at: number, waitingFor: string | null) {
    this.run++
    this.deps.audio?.pause()
    this.wall = null
    this.last = at
    this.emit({ t: at, waiting: waitingFor ?? '' })
    if (waitingFor && this.deps.need) {
      const all = this.tl.scenes.flatMap((s) => s.sentences.map((x) => x.text))
      const i = all.indexOf(waitingFor)
      this.deps.need(i >= 0 ? all.slice(i, i + 8) : [waitingFor])
    }
    void this.resumeWhenReady(at, waitingFor)
  }

  private async resumeWhenReady(at: number, text: string | null) {
    const run = this.run
    while (text && !this.clips.has(text)) {
      await new Promise((r) => setTimeout(r, 120))
      if (this.disposed || !this.snap.playing || this.snap.t !== at || run !== this.run) return
    }
    if (!this.snap.playing || this.disposed || run !== this.run) return
    this.dirty = true
    this.emit({ waiting: null })
    await this.start(this.snap.t)
  }

  /** Clip arrived (or the controller learned of new clips): the waiting loop picks it up. */
  addClips(clips: Map<string, SpokenClip>) {
    this.clips = clips
  }

  private holdForVoice(at: number) {
    this.run++
    this.deps.audio?.pause()
    this.wall = null
    this.last = at
    this.emit({ t: at, holding: true })
    // Some system voices never report the end of an utterance: never hold for more than a few seconds.
    const run = this.run
    setTimeout(() => {
      if (this.snap.holding && run === this.run && !this.disposed) this.release()
    }, MAX_HOLD * 1000)
  }
  private release() {
    if (!this.snap.playing) return this.emit({ holding: false })
    this.emit({ holding: false })
    void this.start(this.snap.t)
  }

  dispose() {
    this.disposed = true
    this.deps.cancelRaf ? this.deps.cancelRaf(this.raf) : cancelAnimationFrame(this.raf)
    this.stopLive()
    this.listeners.clear()
  }
}

// Pure scheduling and clock arithmetic for the live player (no Web Audio here, fully testable).
//
// Lesson time is the single source of truth. Playing from lesson time `from` at speed `speed`,
// an event at lesson time t happens (t − from) / speed seconds after the anchor. Narration keeps
// its lesson-time footprint at every speed because it is time-stretched by 1/speed.
import type { SfxName } from '../lessons/schema'
import { duckEnvelope, envelopeAt } from './ducking'
import type { PlacedClip, Soundtrack } from './types'

export const MIN_SPEED = 0.5
export const MAX_SPEED = 2

export const clampSpeed = (s: number) =>
  Number.isFinite(s) ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, s)) : 1

/** Lesson-time length of a clip (seconds at 1×). */
export const clipSeconds = (c: PlacedClip) => c.samples.length / c.sampleRate

export type ClipStart = {
  index: number
  /** Real seconds after the anchor when the source starts. */
  when: number
  /** Seconds into the (stretched) clip buffer where playback begins. */
  offset: number
  /** Real seconds the clip will sound from `when`. */
  duration: number
}
export type CueStart = { index: number; sfx: SfxName; when: number }
export type DuckStart = { when: number; gain: number }

export type Plan = {
  from: number
  speed: number
  clips: ClipStart[]
  cues: CueStart[]
  /** Duck gain breakpoints (real seconds after the anchor); the first one is the value at `from`. */
  duck: DuckStart[]
  /** Offset into the looping music bed (seconds) when `loopSeconds` is given, else `from`. */
  musicOffset: number
  /** Real seconds until the lesson ends. */
  endsIn: number
}

const EPS = 1e-6

export function schedule(
  track: Soundtrack,
  from: number,
  speed: number,
  opts: { duckDb?: number; loopSeconds?: number } = {},
): Plan {
  const s = clampSpeed(speed)
  const f = Math.min(Math.max(0, from), track.duration)
  const clips: ClipStart[] = []
  track.clips.forEach((c, index) => {
    const len = clipSeconds(c)
    const end = c.start + len
    if (len <= 0 || end <= f + EPS || c.start >= track.duration) return
    if (c.start >= f) clips.push({ index, when: (c.start - f) / s, offset: 0, duration: len / s })
    else clips.push({ index, when: 0, offset: (f - c.start) / s, duration: (end - f) / s })
  })
  clips.sort((a, b) => a.when - b.when || a.index - b.index)
  const cues: CueStart[] = []
  track.cues.forEach((c, index) => {
    if (c.at >= f - EPS && c.at < track.duration)
      cues.push({ index, sfx: c.sfx, when: Math.max(0, c.at - f) / s })
  })
  cues.sort((a, b) => a.when - b.when || a.index - b.index)
  const env = duckEnvelope(track.speech, opts.duckDb ?? 14)
  const duck: DuckStart[] = [{ when: 0, gain: envelopeAt(env, f) }]
  for (const p of env) if (p.t > f) duck.push({ when: (p.t - f) / s, gain: p.g })
  const L = opts.loopSeconds
  return {
    from: f,
    speed: s,
    clips,
    cues,
    duck,
    musicOffset: L && L > 0 ? f % L : f,
    endsIn: (track.duration - f) / s,
  }
}

type Segment = { from: number; anchor: number; speed: number }

/** Lesson clock anchored to an audio clock (`now`, e.g. ctx.currentTime).
 *  Monotonic while running; frozen while stopped; speed changes are continuous. */
export class TransportClock {
  private seg: Segment = { from: 0, anchor: 0, speed: 1 }
  private prev: Segment | null = null
  private frozen = 0
  private last = 0
  running = false

  constructor(
    private readonly now: () => number,
    public duration = Infinity,
  ) {}

  /** Start at lesson time `from`; the lesson starts moving at audio time `anchor` (≥ now). */
  start(from: number, anchor: number, speed: number) {
    this.seg = { from, anchor, speed }
    this.prev = null
    this.running = true
    this.last = from
  }

  /** Lesson time at audio time t (on the current timeline). */
  at(t: number): number {
    const seg = this.prev && t < this.seg.anchor ? this.prev : this.seg
    const dt = seg === this.prev ? t - seg.anchor : Math.max(0, t - seg.anchor)
    return Math.min(this.duration, seg.from + dt * seg.speed)
  }

  read(): number {
    if (!this.running) return this.frozen
    const v = Math.max(this.last, this.at(this.now()))
    this.last = v
    return v
  }

  /** Change speed from audio time `at` (≥ now) without a jump. Returns the lesson time at `at`. */
  retime(speed: number, at: number): number {
    if (!this.running) return this.frozen
    const pos = this.at(at)
    this.prev = { ...this.seg }
    if (this.prev.anchor > at) this.prev = null
    this.seg = { from: pos, anchor: at, speed }
    return pos
  }

  stop(): number {
    const v = this.read()
    this.running = false
    this.frozen = v
    this.prev = null
    return v
  }

  /** Set the frozen position while stopped (e.g. after load or reaching the end). */
  set(position: number) {
    this.running = false
    this.frozen = position
    this.prev = null
  }
}

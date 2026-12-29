import type { MusicTrack, SfxName } from '../lessons/schema'

export type MixSettings = {
  narration: { on: boolean; volume: number }
  music: { on: boolean; volume: number; track: MusicTrack }
  sfx: { on: boolean; volume: number }
  /** How far music drops under speech, in dB (positive number, e.g. 14). */
  duckDb: number
}

export const defaultMix: MixSettings = {
  narration: { on: true, volume: 0.9 },
  music: { on: true, volume: 0.28, track: 'calm' },
  sfx: { on: true, volume: 0.5 },
  duckDb: 14,
}

/** A narration sentence placed on the lesson timeline (lesson seconds at 1×). */
export type PlacedClip = { start: number; samples: Float32Array; sampleRate: number }
export type PlacedCue = { at: number; sfx: SfxName }
/** Intervals where someone is speaking; music ducks under them. Used even when the narration is live system speech. */
export type SpeechSpan = { start: number; end: number }

export type Soundtrack = {
  duration: number
  clips: PlacedClip[]
  cues: PlacedCue[]
  speech: SpeechSpan[]
}

/** Live playback clock and scheduler. Lesson time is the single source of truth:
 *  the animation reads clock() every frame, so audio and pictures cannot drift. */
export interface LessonAudio {
  load(track: Soundtrack, mix: MixSettings): Promise<void>
  setMix(mix: MixSettings): void
  play(from: number): Promise<void>
  pause(): void
  /** Current lesson time in seconds (advances with the audio clock while playing). */
  clock(): number
  readonly playing: boolean
  setSpeed(speed: number): void
  dispose(): void
}

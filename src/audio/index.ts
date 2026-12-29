// Public surface of the MathVerse audio layer.
export * from './types'
export { tracks, renderMusic, renderMusicLoop, loopSeconds, clearMusicCache } from './music'
export { sfxInfo, renderSfx, clearSfxCache } from './sfx'
export {
  mixSoundtrack,
  renderStems,
  analyse,
  rmsDbBetween,
  clipBuffer,
  type Analysis,
  type MixOptions,
} from './mixer'
export {
  createLessonAudio,
  ensureAudioUnlocked,
  type LessonAudioOptions,
  type LessonAudioPlayer,
} from './player'
export { schedule, TransportClock, clampSpeed, MIN_SPEED, MAX_SPEED, type Plan } from './schedule'
export { duckEnvelope, mergeSpans, envelopeAt } from './ducking'
export { busGain, speechGain, SPEECH_RMS_DB, MUSIC_RMS_DB, SFX_PEAK_DB, CEILING_DB } from './levels'

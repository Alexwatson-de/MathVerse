// Level plan shared by the offline mixer and the live player, so export and playback match.
//
//  narration  clips are levelled to SPEECH_RMS_DB = −18 dBFS (active-speech RMS), then × volume / 0.9
//  music      tracks are normalised to MUSIC_RMS_DB, then × MUSIC_REF_GAIN × volume / 0.28
//  sfx        cues peak at SFX_PEAK_DB, then × volume / 0.5
//  duck       music falls by mix.duckDb under speech
//
// With defaultMix: speech ≈ −18 dBFS RMS (while talking), music ≈ −25 dBFS RMS between sentences and
// ≈ −39 dBFS under speech (≈ 20 dB below the voice), sfx peaks ≈ −12 dBFS.
import { activeRms, dbToGain } from './dsp'
import { defaultMix, type MixSettings } from './types'

export const SPEECH_RMS_DB = -18
export const MUSIC_RMS_DB = -26
export const SFX_PEAK_DB = -12
/** Music bus gain at the default slider position (+1 dB → bed ≈ −25 dBFS). */
export const MUSIC_REF_GAIN = dbToGain(1)
export const CEILING_DB = -1
/** Music fades in over this long at the start of a lesson. */
export const MUSIC_FADE_IN = 1.5

export type Bus = 'narration' | 'music' | 'sfx'

/** Linear gain of a bus for the given mix (0 when the bus is off). */
export function busGain(mix: MixSettings, bus: Bus): number {
  const s = mix[bus]
  if (!s.on) return 0
  const v = Math.max(0, Math.min(1, s.volume))
  const ref = defaultMix[bus].volume
  const base = bus === 'music' ? MUSIC_REF_GAIN : 1
  return (base * v) / ref
}

/** Gain that brings one narration clip to SPEECH_RMS_DB (limited to ±12 dB; silent clips unchanged). */
export function speechGain(samples: Float32Array, sampleRate: number): number {
  const r = activeRms(samples, sampleRate)
  if (r <= 0) return 1
  return Math.max(0.25, Math.min(4, dbToGain(SPEECH_RMS_DB) / r))
}

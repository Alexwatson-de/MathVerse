// Narration engine contracts. Every engine turns verified, already-spoken text
// (see speech.ts) into sound; nothing here computes or invents mathematics.

export type EngineId = 'kokoro' | 'piper' | 'system' | 'openai' | 'piper-http'
export type Gender = 'female' | 'male' | 'neutral'
export type Detail = 'simple' | 'standard' | 'detailed'

export type VoiceInfo = {
  /** Unique within its engine, e.g. 'en_US-kristin-medium' or a SpeechSynthesis voiceURI. */
  id: string
  engine: EngineId
  name: string
  gender?: Gender
  /** BCP-47, e.g. 'en-US'. */
  lang: string
  /** Short human description: accent, quality, licence. */
  description?: string
  licence?: string
  /** Bytes to download before first use (0 or undefined when built in / already cached). */
  download?: number
  /** True when the audio is produced on this device. */
  local: boolean
}

export type HttpEngineConfig = {
  /** Base URL. openai: POST {url}/v1/audio/speech ; piper-http: POST {url}/ (Piper HTTP server). */
  url: string
  model?: string
  voice?: string
  /** Optional bearer token, stored only in this browser when the user enters one. */
  key?: string
}

export type VoiceSettings = {
  engine: 'auto' | EngineId
  /** Voice id for the chosen engine; '' = engine default for the language. */
  voice: string
  /** Speech speed multiplier, 0.6–1.6 (1 = natural). */
  rate: number
  /** Pitch offset in semitones, −6…+6. */
  pitch: number
  /** Narration volume 0–1 (applied by the mixer). */
  volume: number
  /** Preferred voice language/accent, e.g. 'en-US', 'en-GB'. Scripts are English. */
  lang: string
  /** Silence inserted between sentences, milliseconds (0–1500). */
  pauseMs: number
  detail: Detail
  http: HttpEngineConfig
}

export const defaultVoiceSettings: VoiceSettings = {
  engine: 'auto',
  voice: '',
  rate: 1,
  pitch: 0,
  volume: 0.9,
  lang: 'en-US',
  pauseMs: 350,
  detail: 'standard',
  http: { url: 'http://localhost:8880', model: 'kokoro', voice: 'af_heart' },
}

/** Mono PCM produced by an engine. */
export type Pcm = { samples: Float32Array; sampleRate: number }

/** One synthesized sentence, after rate/pitch processing and silence trimming. */
export type SpokenClip = Pcm & { text: string; spoken: string; duration: number; key: string }

export type SpeakHandle = { cancel(): void; pause(): void; resume(): void; done: Promise<void> }
export type SpeakEvents = { onBoundary?: (charIndex: number) => void }

export interface SpeechEngine {
  readonly id: EngineId
  /** Whether this engine can make sound right now (no network fetch unless the user asked). */
  available(settings: VoiceSettings): Promise<boolean>
  voices(settings: VoiceSettings): Promise<VoiceInfo[]>
  /** Sample-producing engines (piper, openai, piper-http). Required for video export. */
  synthesize?(spoken: string, voice: string, settings: VoiceSettings, signal?: AbortSignal): Promise<Pcm>
  /** Live-only engines (system SpeechSynthesis): speaks directly, cannot be captured. */
  speak?(spoken: string, voice: string, settings: VoiceSettings, events?: SpeakEvents): SpeakHandle
}

export type Progress = { stage: 'download' | 'load' | 'synthesize'; loaded: number; total: number; label?: string }

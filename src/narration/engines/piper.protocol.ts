// Messages between PiperEngine (main thread) and piper.worker.ts.

export type PiperVoiceConfig = {
  audio: { sample_rate: number }
  espeak: { voice: string }
  inference: { noise_scale: number; length_scale: number; noise_w: number }
  speaker_id_map?: Record<string, number>
  num_speakers?: number
}

export type ToWorker =
  | { type: 'init'; id: number; ortBase: string; piperBase: string; threads: number }
  | { type: 'load-voice'; id: number; voice: string; model: ArrayBuffer; config: PiperVoiceConfig }
  | { type: 'synthesize'; id: number; voice: string; text: string; lengthScale?: number; noiseScale?: number; noiseW?: number; speaker?: number }
  | { type: 'cancel'; id: number }

export type FromWorker =
  | { type: 'ready'; id: number; threads: number }
  | { type: 'loaded'; id: number; voice: string; ms: number }
  | { type: 'audio'; id: number; samples: Float32Array; sampleRate: number; phonemes: number; ms: number }
  | { type: 'error'; id: number; message: string }
  | { type: 'cancelled'; id: number }

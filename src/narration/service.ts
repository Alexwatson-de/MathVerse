// NarrationService: the single entry point the lesson player, the UI and the
// video exporter use. It turns written narration into spoken text (speech.ts),
// picks an engine, synthesizes, post-processes and caches clips.
//
// Engines
//   kokoro      Kokoro-82M natural neural voices (default), samples          → live + video
//   piper       smaller local neural voice (fallback), produce samples      → live + video
//   system      OS SpeechSynthesis, speaks directly                        → live only
//   openai      user-configured OpenAI-compatible service, samples         → live + video
//   piper-http  user-configured Piper HTTP server, samples                 → live + video
// 'auto' = Kokoro (downloaded automatically on first use), else Piper if installed, else the system voice.

import { ClipCache, clipKey } from './cache'
import { fade, normalize, pitchShift, timeStretch, trimSilence } from './dsp'
import { OpenAiSpeechEngine, PiperHttpEngine } from './engines/http'
import { KokoroEngine } from './engines/kokoro'
import { AbortError, PiperEngine, type VoiceStatus } from './engines/piper'
import { isNoveltyVoice, SystemEngine } from './engines/system'
import { splitSentences } from './sentences'
import { textToSpeech } from './speech'
import type { EngineId, Pcm, Progress, SpeakEvents, SpeakHandle, SpeechEngine, SpokenClip, VoiceInfo, VoiceSettings } from './types'

export { AbortError } from './engines/piper'
export type { VoiceStatus } from './engines/piper'

export const PREVIEW_TEXT = "Hello, I'm your MathVerse narrator. The derivative of x squared is two x, so the slope doubles as x doubles."

type SampleEngine = SpeechEngine & { synthesize: NonNullable<SpeechEngine['synthesize']> }
type Job = { text: string; settings: VoiceSettings; priority: number; seq: number; signal?: AbortSignal; resolve: (c: SpokenClip) => void; reject: (e: unknown) => void; onProgress?: (p: Progress) => void }

export type PrepareOptions = {
  onProgress?: (done: number, total: number, text?: string) => void
  signal?: AbortSignal
  /** Lower runs first (default: input order). Use prioritize() to bump texts while preparing. */
  priority?: (text: string, index: number) => number
}

/** Spoken word count; numbers count as the words a voice reads ("9.81" → nine point eight one). */
export function spokenWords(s: string): number {
  let n = 0
  for (const w of s.split(/\s+/)) {
    if (!w) continue
    const num = /^[-−]?(\d+)(?:\.(\d+))?[,.;:!?]?$/.exec(w)
    if (!num) {
      n++
      continue
    }
    const int = +num[1]
    n += int <= 20 ? 1 : int < 100 ? (int % 10 ? 2 : 1) : int < 1000 ? 3 : Math.min(6, num[1].length)
    if (num[2]) n += 1 + num[2].length
  }
  return n
}

export class NarrationService {
  readonly piper: PiperEngine
  readonly kokoro: KokoroEngine
  readonly system = new SystemEngine()
  readonly openai = new OpenAiSpeechEngine()
  readonly piperHttp = new PiperHttpEngine()
  readonly cache: ClipCache
  private queue: Job[] = []
  private running = false
  private seq = 0
  private urgent = -1e9
  /** Decreasing priorities for prioritize(): always ahead of everything queued so far. */
  private front = -1e9

  /** `ttsBase`: absolute URL of the self-hosted tts/ folder (default: resolved against document.baseURI). */
  constructor(opts: { cache?: ClipCache; ttsBase?: string } = {}) {
    this.cache = opts.cache ?? new ClipCache()
    this.piper = new PiperEngine({ base: opts.ttsBase })
    this.kokoro = new KokoroEngine({ base: opts.ttsBase })
  }

  private byId(id: EngineId): SpeechEngine {
    switch (id) {
      case 'kokoro':
        return this.kokoro
      case 'piper':
        return this.piper
      case 'system':
        return this.system
      case 'openai':
        return this.openai
      case 'piper-http':
        return this.piperHttp
    }
  }

  /** The engine used for live narration with these settings ('auto' → Kokoro, Piper or the system voice). */
  async engine(settings: VoiceSettings): Promise<SpeechEngine> {
    if (settings.engine !== 'auto') return this.byId(settings.engine)
    return (await this.sampleEngine(settings)) ?? this.system
  }

  /** Kokoro voice ids are short ('af_heart'); a voice id from another engine falls back to Kokoro's default. */
  private kokoroSettings(settings: VoiceSettings): VoiceSettings {
    return /^[ab][fm]_/.test(settings.voice) ? settings : { ...settings, voice: '' }
  }

  /** The sample-producing engine for these settings, or undefined (system-only setups cannot render). */
  async sampleEngine(settings: VoiceSettings): Promise<SampleEngine | undefined> {
    if (settings.engine === 'openai') return this.openai
    if (settings.engine === 'piper-http') return this.piperHttp
    if (settings.engine === 'kokoro') return this.kokoro
    if (settings.engine === 'piper') return this.piper
    if (settings.engine === 'system') return undefined
    // auto: the natural Kokoro voice whenever this build has it (it downloads itself on first use),
    // then an installed Piper voice chosen explicitly, else nothing (system voice, live only).
    if ((await this.piper.catalogue()).some((v) => v.id === settings.voice) && (await this.piper.available(settings))) return this.piper
    if ((await this.kokoro.catalogue()).length) return this.kokoro
    const piperSettings = { ...settings, voice: '' }
    return (await this.piper.available(piperSettings)) ? this.piper : undefined
  }

  /** Natural voice that still has to be downloaded before it can speak (for "preparing voice" messages). */
  async pendingDownload(settings: VoiceSettings): Promise<{ id: string; bytes: number } | null> {
    const engine = await this.sampleEngine(settings)
    if (engine !== this.kokoro) return null
    const v = await this.kokoro.pick(this.kokoroSettings(settings))
    if (!v || (await this.kokoro.status(v.id)) === 'ready') return null
    const info = (await this.kokoro.voices(settings)).find((x) => x.id === v.id)
    return { id: v.id, bytes: info?.download ?? 0 }
  }

  /** True when narration can be rendered to samples (needed for video export and timeline playback with audio). */
  async canRender(settings: VoiceSettings): Promise<boolean> {
    if (settings.engine === 'openai') return !!settings.http.url && this.openai.lastOk === true
    if (settings.engine === 'piper-http') return !!settings.http.url && this.piperHttp.lastOk === true
    return !!(await this.sampleEngine(settings))
  }

  /** Voice id the given sample engine will use. */
  private async voiceFor(engine: SampleEngine, settings: VoiceSettings): Promise<string> {
    if (engine === this.kokoro) return (await this.kokoro.pick(this.kokoroSettings(settings)))?.id ?? ''
    if (engine === this.piper) return (await this.piper.pick(settings))?.id ?? ''
    return settings.voice || settings.http.voice || ''
  }

  async key(text: string, settings: VoiceSettings): Promise<string | undefined> {
    const engine = await this.sampleEngine(settings)
    if (!engine) return undefined
    const voice = await this.voiceFor(engine, settings)
    return this.keyFor(engine, voice, settings, textToSpeech(text))
  }

  private keyFor(engine: SampleEngine, voice: string, settings: VoiceSettings, spoken: string): string {
    const extra = engine === this.piper || engine === this.kokoro ? '' : `${settings.http.url}|${settings.http.model}`
    return clipKey({ engine: engine.id, voice, rate: settings.rate, pitch: settings.pitch, spoken, extra })
  }

  /** Synthesize (or fetch from cache) one sentence of narration as processed mono PCM. */
  clip(text: string, settings: VoiceSettings, signal?: AbortSignal, onProgress?: (p: Progress) => void): Promise<SpokenClip> {
    return new Promise<SpokenClip>((resolve, reject) => {
      this.queue.push({ text, settings, priority: this.urgent++, seq: this.seq++, signal, resolve, reject, onProgress })
      void this.pump()
    })
  }

  /** Sentences waiting to be synthesized (for progress displays and checks). */
  get queued() {
    return this.queue.length
  }

  /** Move queued texts to the front of the queue, in the given order (e.g. the scene the learner just jumped to). */
  prioritize(texts: string[]) {
    const order = new Map<string, number>()
    texts.forEach((t, i) => order.has(t) || order.set(t, i))
    const base = this.front - texts.length - 1
    this.front = base
    for (const j of this.queue) {
      const i = order.get(j.text)
      if (i !== undefined) j.priority = base + i
    }
  }

  private async pump() {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq)
        const job = this.queue.shift()!
        if (job.signal?.aborted) {
          job.reject(new AbortError())
          continue
        }
        try {
          job.resolve(await this.render(job.text, job.settings, job.signal, job.onProgress))
        } catch (e) {
          job.reject(e)
        }
      }
    } finally {
      this.running = false
    }
  }

  private async render(text: string, settings: VoiceSettings, signal?: AbortSignal, onProgress?: (p: Progress) => void): Promise<SpokenClip> {
    const engine = await this.sampleEngine(settings)
    if (!engine) throw new Error('No natural voice is available. Choose a natural voice in the sound and voice settings.')
    const spoken = textToSpeech(text)
    const voice = await this.voiceFor(engine, settings)
    const key = this.keyFor(engine, voice, settings, spoken)
    const hit = await this.cache.get(key)
    if (hit) return { ...hit, text }
    if (!spoken) {
      const empty: SpokenClip = { key, text, spoken, samples: new Float32Array(0), sampleRate: 22050, duration: 0 }
      return empty
    }
    if (engine === this.piper) await this.piper.load(voice, onProgress)
    if (engine === this.kokoro) await this.kokoro.load(voice, onProgress)
    onProgress?.({ stage: 'synthesize', loaded: 0, total: 1, label: text })
    const pcm: Pcm = await engine.synthesize(spoken, voice, settings, signal)
    if (signal?.aborted) throw new AbortError()
    const processed = this.process(pcm, settings, engine)
    const clip: SpokenClip = { key, text, spoken, samples: processed, sampleRate: pcm.sampleRate, duration: processed.length / pcm.sampleRate }
    onProgress?.({ stage: 'synthesize', loaded: 1, total: 1, label: text })
    await this.cache.put(clip)
    return clip
  }

  /** trim → pitch → rate (when the engine cannot) → loudness → 8 ms fades. */
  private process(pcm: Pcm, settings: VoiceSettings, engine: SampleEngine): Float32Array {
    const sr = pcm.sampleRate
    let x = trimSilence(pcm.samples, sr, { thresholdDb: -45, padMs: 40 })
    if (!x.length) return x
    if (Math.abs(settings.pitch) >= 0.05) x = pitchShift(x, sr, settings.pitch)
    const nativeRate = engine === this.piper || engine === this.kokoro || (engine === this.openai && this.openai.nativeSpeed)
    if (!nativeRate && Math.abs(settings.rate - 1) > 0.01) x = timeStretch(x, sr, 1 / settings.rate)
    x = normalize(x, { targetRmsDb: -20, peakDb: -1 })
    return fade(x, sr, 8, 8)
  }

  /** Synthesize many sentences one at a time (priority order); resolves to text → clip. Failed texts are omitted. */
  async prepare(texts: string[], settings: VoiceSettings, options: PrepareOptions = {}): Promise<Map<string, SpokenClip>> {
    const unique = [...new Set(texts.filter((t) => t.trim()))]
    const out = new Map<string, SpokenClip>()
    let done = 0
    options.onProgress?.(0, unique.length)
    const base = this.seq
    const jobs = unique.map(
      (text, i) =>
        new Promise<void>((resolve) => {
          this.queue.push({
            text,
            settings,
            priority: options.priority ? options.priority(text, i) : base + i,
            seq: this.seq++,
            signal: options.signal,
            resolve: (c) => {
              out.set(text, c)
              options.onProgress?.(++done, unique.length, text)
              resolve()
            },
            reject: (e) => {
              if (!(e instanceof AbortError)) console.warn('Narration clip failed:', text, e)
              options.onProgress?.(++done, unique.length, text)
              resolve()
            },
          })
        }),
    )
    void this.pump()
    await Promise.all(jobs)
    if (options.signal?.aborted) throw new AbortError()
    return out
  }

  /**
   * Seconds a sentence will take before it is synthesized (use clip.duration once a clip exists):
   * an estimate from the spoken word count (numbers expanded): words / (2.8 × rate) + 0.25 s per , ; : + 0.35 s per extra sentence + 0.2 s.
   * 2.8 words/s (≈ 170 wpm) was fitted on Piper Kristin reading converted maths prose: 2.55, 15.6 and
   * 8.4 s measured vs 3.1, 15.3 and 7.8 s estimated (browser/narration-check.mjs). The pause terms
   * dominate for short formula-heavy sentences. macOS Samantha at rate 1 speaks at a similar pace.
   */
  estimate(text: string, settings: VoiceSettings): number {
    const spoken = textToSpeech(text)
    if (!spoken) return 0
    const pauses = (spoken.match(/[,;:]/g) ?? []).length
    const ends = Math.max(0, splitSentences(spoken).length - 1)
    const rate = Math.min(1.6, Math.max(0.6, settings.rate || 1))
    return spokenWords(spoken) / (2.8 * rate) + 0.25 * pauses + 0.35 * ends + 0.2
  }

  /** Speak live with the system voice (or a sample engine through a temporary AudioContext). */
  speakLive(text: string, settings: VoiceSettings, events?: SpeakEvents): SpeakHandle {
    const spoken = textToSpeech(text)
    // A natural-voice id (Kokoro/Piper) is not a system voice: let the system engine pick its most natural voice.
    const voice = (settings.engine === 'system' || settings.engine === 'auto') && !isNoveltyVoice(settings.voice) ? settings.voice : ''
    return this.system.speak(spoken, voice, settings, events)
  }

  /** Speak a sample sentence with the current settings. */
  async preview(settings: VoiceSettings, text = PREVIEW_TEXT): Promise<SpeakHandle> {
    const live = await this.engine(settings)
    if (live === this.system) return this.speakLive(text, settings)
    const ctl = new AbortController()
    const clip = await this.clip(text, settings, ctl.signal)
    return playClip(clip, settings.volume)
  }

  /** All voices: Kokoro natural voices first, then Piper, the configured service and the system voices (novelty voices hidden). */
  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    const [kokoro, piper, system] = await Promise.all([this.kokoro.voices(settings), this.piper.voices(settings), this.system.voices(settings).catch(() => [])])
    const http = settings.engine === 'openai' ? await this.openai.voices(settings) : settings.engine === 'piper-http' ? await this.piperHttp.voices(settings) : []
    return [...kokoro, ...piper, ...http, ...system]
  }

  /** Name of the voice that will speak with these settings, e.g. "Heart" (natural) or "Samantha" (system). */
  async describeVoice(settings: VoiceSettings): Promise<{ name: string; kind: 'natural' | 'system' | 'server' }> {
    const engine = await this.sampleEngine(settings)
    if (engine === this.kokoro) return { name: (await this.kokoro.pick(this.kokoroSettings(settings)))?.name ?? 'Heart', kind: 'natural' }
    if (engine === this.piper) return { name: (await this.piper.pick(settings))?.name ?? 'Kristin', kind: 'natural' }
    if (engine) return { name: settings.http.voice || 'speech server', kind: 'server' }
    const v = await this.system.resolve(isNoveltyVoice(settings.voice) ? '' : settings.voice, settings)
    return { name: v?.name.replace(/\s*\(.*\)$/, '') ?? 'system voice', kind: 'system' }
  }

  async voiceStatus(id: string): Promise<VoiceStatus> {
    if ((await this.kokoro.catalogue()).some((v) => v.id === id)) return this.kokoro.status(id)
    return this.piper.status(id)
  }

  /** Download (if needed) and load a natural voice (Kokoro or Piper). */
  async installVoice(id: string, onProgress?: (p: Progress) => void): Promise<void> {
    if ((await this.kokoro.catalogue()).some((v) => v.id === id)) return this.kokoro.load(id, onProgress)
    await this.piper.install(id, onProgress)
    await this.piper.load(id, onProgress)
  }

  dispose() {
    for (const j of this.queue) j.reject(new AbortError('Narration stopped'))
    this.queue = []
    this.piper.dispose()
    this.kokoro.dispose()
  }
}

/** Play a clip through a temporary AudioContext; the handle controls it. */
export function playClip(clip: Pcm, volume = 1): SpeakHandle {
  const Ctx = typeof AudioContext !== 'undefined' ? AudioContext : undefined
  if (!Ctx || !clip.samples.length) return { cancel() {}, pause() {}, resume() {}, done: Promise.resolve() }
  const ctx = new Ctx()
  const buffer = ctx.createBuffer(1, clip.samples.length, clip.sampleRate)
  buffer.getChannelData(0).set(clip.samples)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const gain = ctx.createGain()
  gain.gain.value = Math.max(0, Math.min(1, volume))
  src.connect(gain).connect(ctx.destination)
  const done = new Promise<void>((resolve) => {
    src.onended = () => {
      void ctx.close()
      resolve()
    }
  })
  void ctx.resume().then(() => src.start())
  return {
    cancel() {
      try {
        src.stop()
      } catch {
        /* not started */
      }
    },
    pause() {
      void ctx.suspend()
    },
    resume() {
      void ctx.resume()
    },
    done,
  }
}

let shared: NarrationService | undefined
/** The app-wide service (one worker per engine, one cache). Also reachable as window.__mvNarration for checks. */
export function narration(): NarrationService {
  shared ??= new NarrationService()
  if (typeof window !== 'undefined') (window as unknown as { __mvNarration?: NarrationService }).__mvNarration = shared
  return shared
}

export { textToSpeech, texToSpeech } from './speech'
export { splitSentences } from './sentences'
export { encodeWav, decodeWav } from './wav'
export { loadVoiceSettings, saveVoiceSettings, subscribeVoiceSettings } from './settings'

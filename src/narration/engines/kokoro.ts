// Kokoro-82M: the default natural narrator. A modern neural voice (Apache-2.0) that runs on this
// device in a WebAssembly worker. Model (88 MB, 8-bit) and voice packs (0.5 MB each) are self-hosted
// under <base>/tts/kokoro/ and kept in Cache Storage on http(s); in the desktop app they ship locally.

import { shorten } from '../sentences'
import type { Pcm, Progress, SpeechEngine, VoiceInfo, VoiceSettings } from '../types'
import { AbortError, fetchWithProgress, openCache, ttsBase, webOrigin, type VoiceStatus } from './piper'
import type { KokoroFromWorker, KokoroToWorker } from './kokoro.worker'

export type KokoroVoiceEntry = { id: string; name: string; gender: 'female' | 'male'; lang: string; grade: string; file: string; bytes: number }
type KokoroIndex = { version: number; model: string; modelBytes: number; sampleRate: number; voices: KokoroVoiceEntry[] }

/** Default narrator: Heart, the highest-rated Kokoro voice (warm, clear American English, female). */
export const DEFAULT_KOKORO_VOICE = 'af_heart'
const DEFAULT_BY_LANG: Record<string, string> = { 'en-gb': 'bf_emma' }
const DEFAULT_MALE: Record<string, string> = { 'en-gb': 'bm_george' }

/** Threads for WebAssembly inference: only possible when the page is cross-origin isolated. */
export function speechThreads() {
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated
  return isolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1
}

type Pending = { resolve: (m: KokoroFromWorker) => void; reject: (e: Error) => void }

export class KokoroEngine implements SpeechEngine {
  readonly id = 'kokoro' as const
  readonly base: string
  private index: Promise<KokoroIndex | null> | undefined
  private worker: Worker | undefined
  private ready: Promise<void> | undefined
  private seq = 1
  private pending = new Map<number, Pending>()
  private modelLoaded: Promise<void> | undefined
  private voicesLoaded = new Map<string, Promise<void>>()
  private installs = new Map<string, Promise<void>>()
  /** Files downloaded in this session when Cache Storage is unavailable. */
  private memory = new Map<string, ArrayBuffer>()
  lastTiming: { ms: number; samples: number; sampleRate: number } | undefined

  constructor(opts: { base?: string } = {}) {
    this.base = opts.base ?? ttsBase()
  }

  private catalogueIndex(): Promise<KokoroIndex | null> {
    this.index ??= fetch(this.base + 'kokoro/index.json')
      .then((r) => (r.ok ? (r.json() as Promise<KokoroIndex>) : null))
      .then((j) => (j && Array.isArray(j.voices) ? j : null))
      .catch(() => null)
    return this.index
  }
  async catalogue(): Promise<KokoroVoiceEntry[]> {
    return (await this.catalogueIndex())?.voices ?? []
  }
  private url(file: string) {
    return this.base + 'kokoro/' + file
  }

  /** The Kokoro voice for these settings: the selected one, else the default for the language and gender. */
  async pick(settings: VoiceSettings, gender?: 'female' | 'male'): Promise<KokoroVoiceEntry | undefined> {
    const list = await this.catalogue()
    const chosen = list.find((v) => v.id === settings.voice)
    if (chosen) return chosen
    const lang = settings.lang.toLowerCase()
    const want = gender === 'male' ? (DEFAULT_MALE[lang] ?? 'am_michael') : (DEFAULT_BY_LANG[lang] ?? DEFAULT_KOKORO_VOICE)
    return list.find((v) => v.id === want) ?? list.find((v) => v.lang.toLowerCase() === lang) ?? list[0]
  }

  private async cached(file: string): Promise<boolean> {
    if (this.memory.has(file)) return true
    const cache = await openCache()
    return !!(cache && (await cache.match(this.url(file))))
  }

  async status(voiceId: string): Promise<VoiceStatus> {
    const idx = await this.catalogueIndex()
    const v = idx?.voices.find((x) => x.id === voiceId)
    if (!idx || !v) return 'missing'
    if (!webOrigin()) return 'ready' // desktop app: files ship with it
    return (await this.cached(idx.model)) && (await this.cached(v.file)) ? 'ready' : 'downloadable'
  }

  /** True while a voice is downloading (narration requests wait for it instead of failing). */
  installing(voiceId?: string) {
    return voiceId ? this.installs.has(voiceId) : this.installs.size > 0
  }

  async available(settings: VoiceSettings): Promise<boolean> {
    const v = await this.pick(settings)
    return !!v && (await this.status(v.id)) === 'ready'
  }

  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    void settings
    const idx = await this.catalogueIndex()
    if (!idx) return []
    const modelReady = !webOrigin() || (await this.cached(idx.model))
    return Promise.all(
      idx.voices.map(async (v) => ({
        id: v.id,
        engine: 'kokoro' as const,
        name: v.name,
        gender: v.gender,
        lang: v.lang,
        description: `Kokoro neural voice (quality ${v.grade}), runs on this device`,
        licence: 'Apache-2.0 (Kokoro-82M by hexgrad)',
        download: (await this.status(v.id)) === 'ready' ? 0 : (modelReady ? 0 : idx.modelBytes) + v.bytes,
        local: true,
      })),
    )
  }

  private async fetchFile(file: string, expected: number, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
    const mem = this.memory.get(file)
    if (mem) return mem.slice(0)
    const cache = await openCache()
    const hit = cache ? await cache.match(this.url(file)) : undefined
    if (hit) return hit.arrayBuffer()
    const buf = await fetchWithProgress(this.url(file), onProgress, signal, expected)
    if (buf.byteLength < expected * 0.98) throw new Error(`${file} looks truncated (${buf.byteLength} bytes)`)
    if (webOrigin()) {
      let stored = false
      if (cache)
        try {
          await cache.put(this.url(file), new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream', 'content-length': String(buf.byteLength) } }))
          stored = true
        } catch (e) {
          console.warn('Speech file could not be stored in Cache Storage; it will be downloaded again next visit.', e)
        }
      if (!stored) this.memory.set(file, buf.slice(0))
    }
    return buf
  }

  /** Download the model and a voice pack (once; concurrent calls share the download). */
  install(voiceId: string, onProgress?: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
    const running = this.installs.get(voiceId)
    if (running) return running
    const job = (async () => {
      const idx = await this.catalogueIndex()
      const v = idx?.voices.find((x) => x.id === voiceId)
      if (!idx || !v) throw new Error(`Voice ${voiceId} is not available in this build (run npm run tts)`)
      if ((await this.status(voiceId)) === 'ready') {
        onProgress?.({ stage: 'download', loaded: 1, total: 1, label: v.name })
        return
      }
      const total = idx.modelBytes + v.bytes
      const modelDone = await this.cached(idx.model)
      const report = (loaded: number) => onProgress?.({ stage: 'download', loaded, total, label: v.name })
      if (!modelDone) await this.fetchFile(idx.model, idx.modelBytes, (l) => report(l), signal)
      await this.fetchFile(v.file, v.bytes, (l) => report(idx.modelBytes + l), signal)
      report(total)
    })()
    // Callers handle the failure; the bookkeeping chain must not surface as an unhandled rejection
    // (e.g. a download cut off by a page reload in WebKit: "NotReadableError").
    job.finally(() => this.installs.delete(voiceId)).catch(() => undefined)
    this.installs.set(voiceId, job)
    return job
  }

  // ——— worker

  private start(): Promise<void> {
    if (this.ready) return this.ready
    this.worker = new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module', name: 'kokoro-tts' })
    this.worker.onmessage = (e: MessageEvent<KokoroFromWorker>) => {
      const p = this.pending.get(e.data.id)
      if (!p) return
      this.pending.delete(e.data.id)
      if (e.data.type === 'error') p.reject(new Error(e.data.message))
      else if (e.data.type === 'cancelled') p.reject(new AbortError())
      else p.resolve(e.data)
    }
    this.worker.onerror = (e) => {
      const err = new Error(`Speech worker failed: ${e.message || 'could not start (WebAssembly or module workers unsupported?)'}`)
      for (const p of this.pending.values()) p.reject(err)
      this.pending.clear()
      this.reset()
    }
    this.ready = this.call({ type: 'init', id: 0, ortBase: this.base + 'ort/', threads: speechThreads() }).then(() => undefined)
    return this.ready
  }
  private reset() {
    this.worker?.terminate()
    this.worker = undefined
    this.ready = undefined
    this.modelLoaded = undefined
    this.voicesLoaded.clear()
  }
  private call(msg: KokoroToWorker, transfer: Transferable[] = []): Promise<KokoroFromWorker> {
    const id = this.seq++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker!.postMessage({ ...msg, id }, transfer)
    })
  }

  /** Download if needed, start the worker and load the model and voice. */
  async load(voiceId: string, onProgress?: (p: Progress) => void): Promise<void> {
    const idx = await this.catalogueIndex()
    const v = idx?.voices.find((x) => x.id === voiceId)
    if (!idx || !v) throw new Error(`Voice ${voiceId} is not available`)
    if ((await this.status(voiceId)) !== 'ready') await this.install(voiceId, onProgress)
    await this.start()
    this.modelLoaded ??= (async () => {
      onProgress?.({ stage: 'load', loaded: 0, total: 1, label: 'Kokoro' })
      const model = await this.fetchFile(idx.model, idx.modelBytes)
      await this.call({ type: 'load-model', id: 0, model }, [model])
      onProgress?.({ stage: 'load', loaded: 1, total: 1, label: 'Kokoro' })
    })().catch((e) => {
      this.modelLoaded = undefined
      throw e
    })
    await this.modelLoaded
    let voice = this.voicesLoaded.get(voiceId)
    if (!voice) {
      voice = (async () => {
        const pack = await this.fetchFile(v.file, v.bytes)
        await this.call({ type: 'load-voice', id: 0, voice: voiceId, pack }, [pack])
      })().catch((e) => {
        this.voicesLoaded.delete(voiceId)
        throw e
      })
      this.voicesLoaded.set(voiceId, voice)
    }
    await voice
  }

  /** Synthesize one sentence. Speed is native (the model's speed input), so rate changes keep a natural voice. */
  async synthesize(spoken: string, voice: string, settings: VoiceSettings, signal?: AbortSignal): Promise<Pcm> {
    const entry = (await this.catalogue()).find((v) => v.id === voice) ?? (await this.pick(settings))
    if (!entry) throw new Error('No Kokoro voice is available in this build')
    if (signal?.aborted) throw new AbortError()
    await this.load(entry.id)
    const speed = Math.min(1.6, Math.max(0.6, settings.rate || 1))
    const parts = spoken.length > 300 ? shorten(spoken, 240) : [spoken]
    const pieces: Float32Array[] = []
    for (const text of parts) {
      if (!text.trim()) continue
      const id = this.seq
      const onAbort = () => this.worker?.postMessage({ type: 'cancel', id } satisfies KokoroToWorker)
      signal?.addEventListener('abort', onAbort, { once: true })
      try {
        const m = await this.call({ type: 'synthesize', id: 0, voice: entry.id, text, american: entry.id.startsWith('a'), speed })
        if (m.type !== 'audio') throw new Error('Unexpected reply from the speech worker')
        pieces.push(m.samples)
        this.lastTiming = { ms: m.ms, samples: m.samples.length, sampleRate: m.sampleRate }
      } finally {
        signal?.removeEventListener('abort', onAbort)
      }
    }
    if (pieces.length === 1) return { samples: pieces[0], sampleRate: 24000 }
    const gap = Math.round(24000 * 0.12)
    const out = new Float32Array(pieces.reduce((s, p) => s + p.length + gap, 0))
    let o = 0
    for (const p of pieces) {
      out.set(p, o)
      o += p.length + gap
    }
    return { samples: out, sampleRate: 24000 }
  }

  dispose() {
    for (const p of this.pending.values()) p.reject(new AbortError('Engine disposed'))
    this.pending.clear()
    this.reset()
  }
}

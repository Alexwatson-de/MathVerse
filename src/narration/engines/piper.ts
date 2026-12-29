// Piper: local neural TTS (VITS voices + espeak-ng phonemizer) running in a
// WebAssembly worker. Voices are self-hosted under <base>/tts/voices/ and
// installed into Cache Storage on http(s); in the Electron app (mathverse://)
// they are local files and always ready. Nothing is fetched from a CDN.

import { shorten } from '../sentences'
import type { Pcm, Progress, SpeechEngine, VoiceInfo, VoiceSettings } from '../types'
import type { FromWorker, PiperVoiceConfig, ToWorker } from './piper.protocol'

export const TTS_CACHE = 'mathverse-tts-v1'

export type PiperVoiceEntry = {
  id: string
  name: string
  gender: 'female' | 'male' | 'neutral'
  lang: string
  quality: string
  bytes: number
  licence: string
  sampleRate: number
  model: string
  config: string
}
export type VoiceStatus = 'ready' | 'downloadable' | 'missing'

export class AbortError extends Error {
  name = 'AbortError'
  constructor(message = 'Cancelled') {
    super(message)
  }
}

/** Absolute URL of the self-hosted TTS folder, resolved against the document base (works under sub-paths and mathverse://). */
export function ttsBase(): string {
  const base = typeof document !== 'undefined' ? document.baseURI : typeof location !== 'undefined' ? location.href : 'http://localhost/'
  return new URL('tts/', base).href
}

/** Cache Storage only works for http(s) (not custom schemes such as mathverse://). */
export function webOrigin(): boolean {
  return typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:')
}
export async function openCache(): Promise<Cache | undefined> {
  if (!webOrigin() || typeof caches === 'undefined') return undefined
  try {
    return await caches.open(TTS_CACHE)
  } catch {
    return undefined
  }
}

/** Fetch with byte progress. */
export async function fetchWithProgress(url: string, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal, expected = 0): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Download failed: ${url} (HTTP ${res.status})`)
  const total = Number(res.headers.get('content-length')) || expected
  if (!res.body || !onProgress) return res.arrayBuffer()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  onProgress(0, total)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onProgress(loaded, total)
  }
  const out = new Uint8Array(loaded)
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.length
  }
  return out.buffer
}

type Pending = { resolve: (m: FromWorker) => void; reject: (e: Error) => void }

export class PiperEngine implements SpeechEngine {
  readonly id = 'piper' as const
  private worker: Worker | undefined
  private ready: Promise<void> | undefined
  private seq = 1
  private pending = new Map<number, Pending>()
  private loaded = new Set<string>()
  private loading = new Map<string, Promise<void>>()
  private configs = new Map<string, PiperVoiceConfig>()
  /** Installed in this session without Cache Storage (e.g. non-secure http). */
  private memory = new Map<string, ArrayBuffer>()
  private index: Promise<PiperVoiceEntry[]> | undefined
  private statusCache = new Map<string, VoiceStatus>()
  readonly base: string

  constructor(opts: { base?: string } = {}) {
    this.base = opts.base ?? ttsBase()
  }

  /** Voices listed in the self-hosted voices/index.json ([] when the assets are not deployed). */
  catalogue(): Promise<PiperVoiceEntry[]> {
    this.index ??= fetch(this.base + 'voices/index.json')
      .then((r) => (r.ok ? (r.json() as Promise<{ voices?: PiperVoiceEntry[] }>) : { voices: [] }))
      .then((j) => (Array.isArray(j.voices) ? j.voices : []))
      .catch(() => [])
    return this.index
  }

  private url(file: string) {
    return this.base + 'voices/' + file
  }

  async status(voiceId: string): Promise<VoiceStatus> {
    const entry = (await this.catalogue()).find((v) => v.id === voiceId)
    if (!entry) return 'missing'
    if (this.loaded.has(voiceId) || this.memory.has(voiceId)) return 'ready'
    if (!webOrigin()) return 'ready' // Electron/file: the voice ships with the app.
    const cache = await openCache()
    if (cache && (await cache.match(this.url(entry.model))) && (await cache.match(this.url(entry.config)))) {
      this.statusCache.set(voiceId, 'ready')
      return 'ready'
    }
    return 'downloadable'
  }

  /** Download a voice into Cache Storage (http/https) or memory. Resolves when it can be synthesized. */
  async install(voiceId: string, onProgress?: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
    const entry = (await this.catalogue()).find((v) => v.id === voiceId)
    if (!entry) throw new Error(`Voice ${voiceId} is not available in this build (run npm run tts)`)
    if ((await this.status(voiceId)) === 'ready' && webOrigin()) {
      onProgress?.({ stage: 'download', loaded: entry.bytes, total: entry.bytes, label: entry.name })
      return
    }
    if (!webOrigin()) return
    const cfgBuf = await fetchWithProgress(this.url(entry.config), undefined, signal)
    const model = await fetchWithProgress(this.url(entry.model), (loaded, total) => onProgress?.({ stage: 'download', loaded, total: total || entry.bytes, label: entry.name }), signal, entry.bytes)
    if (model.byteLength < 1_000_000) throw new Error(`Voice model ${entry.model} looks truncated (${model.byteLength} bytes)`)
    this.configs.set(voiceId, JSON.parse(new TextDecoder().decode(cfgBuf)) as PiperVoiceConfig)
    const cache = await openCache()
    if (cache) {
      try {
        await cache.put(this.url(entry.config), new Response(cfgBuf, { headers: { 'content-type': 'application/json' } }))
        await cache.put(this.url(entry.model), new Response(model.slice(0), { headers: { 'content-type': 'application/octet-stream', 'content-length': String(model.byteLength) } }))
      } catch (e) {
        // Quota exceeded: keep it for this session only.
        console.warn('Voice could not be stored in Cache Storage; it will be re-downloaded next visit.', e)
      }
    }
    this.memory.set(voiceId, model)
    this.statusCache.set(voiceId, 'ready')
  }

  /** Remove an installed voice from Cache Storage. */
  async uninstall(voiceId: string): Promise<void> {
    const entry = (await this.catalogue()).find((v) => v.id === voiceId)
    this.memory.delete(voiceId)
    this.statusCache.delete(voiceId)
    const cache = await openCache()
    if (entry && cache) {
      await cache.delete(this.url(entry.model))
      await cache.delete(this.url(entry.config))
    }
  }

  /** The Piper voice to use for these settings: the selected one if it is a Piper voice, else the first matching the language. */
  async pick(settings: VoiceSettings): Promise<PiperVoiceEntry | undefined> {
    const list = await this.catalogue()
    const chosen = list.find((v) => v.id === settings.voice)
    if (chosen) return chosen
    const lang = settings.lang.toLowerCase()
    return list.find((v) => v.lang.toLowerCase() === lang) ?? list.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2))) ?? list[0]
  }

  async available(settings: VoiceSettings): Promise<boolean> {
    const v = await this.pick(settings)
    return !!v && (await this.status(v.id)) === 'ready'
  }

  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    void settings
    const list = await this.catalogue()
    return Promise.all(
      list.map(async (v) => {
        const st = await this.status(v.id)
        return {
          id: v.id,
          engine: 'piper' as const,
          name: `${v.name} (natural, offline)`,
          gender: v.gender,
          lang: v.lang,
          description: `Piper neural voice, ${v.quality} quality, runs on this device`,
          licence: v.licence,
          download: st === 'ready' ? 0 : v.bytes,
          local: true,
        }
      }),
    )
  }

  // ——— worker plumbing

  private start(): Promise<void> {
    if (this.ready) return this.ready
    this.worker = new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module', name: 'piper-tts' })
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      const p = this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      if (m.type === 'error') p.reject(new Error(m.message))
      else if (m.type === 'cancelled') p.reject(new AbortError())
      else p.resolve(m)
    }
    this.worker.onerror = (e) => {
      const err = new Error(`Speech worker failed: ${e.message || 'could not start (WebAssembly or module workers unsupported?)'}`)
      for (const p of this.pending.values()) p.reject(err)
      this.pending.clear()
      this.worker?.terminate()
      this.worker = undefined
      this.ready = undefined
      this.loaded.clear()
    }
    const threads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    this.ready = this.call({ type: 'init', id: 0, ortBase: this.base + 'ort/', piperBase: this.base + 'piper/', threads }).then(() => undefined)
    return this.ready
  }

  private call(msg: ToWorker, transfer: Transferable[] = []): Promise<FromWorker> {
    const id = this.seq++
    const m = { ...msg, id } as ToWorker
    return new Promise<FromWorker>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker!.postMessage(m, transfer)
    })
  }

  private async config(entry: PiperVoiceEntry): Promise<PiperVoiceConfig> {
    const known = this.configs.get(entry.id)
    if (known) return known
    const cache = await openCache()
    const hit = cache ? await cache.match(this.url(entry.config)) : undefined
    const res = hit ?? (await fetch(this.url(entry.config)))
    if (!res.ok) throw new Error(`Voice settings for ${entry.name} could not be read`)
    const cfg = (await res.json()) as PiperVoiceConfig
    this.configs.set(entry.id, cfg)
    return cfg
  }

  /** Start the worker and load a voice model into it (installs it first if needed). */
  load(voiceId: string, onProgress?: (p: Progress) => void): Promise<void> {
    if (this.loaded.has(voiceId)) return Promise.resolve()
    const existing = this.loading.get(voiceId)
    if (existing) return existing
    const job = (async () => {
      const entry = (await this.catalogue()).find((v) => v.id === voiceId)
      if (!entry) throw new Error(`Voice ${voiceId} is not available`)
      if ((await this.status(voiceId)) !== 'ready') await this.install(voiceId, onProgress)
      onProgress?.({ stage: 'load', loaded: 0, total: 1, label: entry.name })
      await this.start()
      const cfg = await this.config(entry)
      let model = this.memory.get(voiceId)
      if (!model) {
        const cache = await openCache()
        const hit = cache ? await cache.match(this.url(entry.model)) : undefined
        model = hit ? await hit.arrayBuffer() : await fetchWithProgress(this.url(entry.model), (l, t) => onProgress?.({ stage: 'load', loaded: l, total: t, label: entry.name }), undefined, entry.bytes)
      }
      this.memory.delete(voiceId) // ownership moves to the worker
      await this.call({ type: 'load-voice', id: 0, voice: voiceId, model, config: cfg }, [model])
      this.loaded.add(voiceId)
      onProgress?.({ stage: 'load', loaded: 1, total: 1, label: entry.name })
    })().finally(() => this.loading.delete(voiceId))
    this.loading.set(voiceId, job)
    return job
  }

  /** Synthesize one sentence. Speed uses Piper's native length scale (no time stretching). */
  async synthesize(spoken: string, voice: string, settings: VoiceSettings, signal?: AbortSignal): Promise<Pcm> {
    const entry = voice ? (await this.catalogue()).find((v) => v.id === voice) : await this.pick(settings)
    const chosen = entry ?? (await this.pick(settings))
    if (!chosen) throw new Error('No Piper voice is installed in this build')
    if (signal?.aborted) throw new AbortError()
    await this.load(chosen.id)
    const cfg = await this.config(chosen)
    const rate = Math.min(1.6, Math.max(0.6, settings.rate || 1))
    const lengthScale = (cfg.inference?.length_scale ?? 1) / rate
    const parts = spoken.length > 400 ? shorten(spoken, 300) : [spoken]
    const pieces: Float32Array[] = []
    let sampleRate = cfg.audio.sample_rate
    for (const text of parts) {
      if (!text.trim()) continue
      const id = this.seq
      const onAbort = () => this.worker?.postMessage({ type: 'cancel', id } satisfies ToWorker)
      signal?.addEventListener('abort', onAbort, { once: true })
      try {
        const m = await this.call({ type: 'synthesize', id: 0, voice: chosen.id, text, lengthScale })
        if (m.type !== 'audio') throw new Error('Unexpected reply from the speech worker')
        pieces.push(m.samples)
        sampleRate = m.sampleRate
        this.lastTiming = { ms: m.ms, samples: m.samples.length, sampleRate: m.sampleRate }
      } finally {
        signal?.removeEventListener('abort', onAbort)
      }
    }
    if (pieces.length === 1) return { samples: pieces[0], sampleRate }
    const gap = Math.round(sampleRate * 0.12)
    const out = new Float32Array(pieces.reduce((s, p) => s + p.length + gap, 0))
    let o = 0
    for (const p of pieces) {
      out.set(p, o)
      o += p.length + gap
    }
    return { samples: out, sampleRate }
  }

  /** Timing of the most recent synthesis (for real-time-factor diagnostics). */
  lastTiming: { ms: number; samples: number; sampleRate: number } | undefined

  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    this.ready = undefined
    this.loaded.clear()
    for (const p of this.pending.values()) p.reject(new AbortError('Engine disposed'))
    this.pending.clear()
  }
}

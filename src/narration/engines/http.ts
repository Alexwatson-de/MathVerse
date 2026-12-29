// User-configured speech services. Only used when the user selects them in the
// voice settings (never automatically): an OpenAI-compatible /v1/audio/speech
// endpoint (Kokoro-FastAPI, LocalAI, OpenAI…) or a Piper HTTP server.

import { decodeWav, WavError } from '../wav'
import type { Pcm, SpeechEngine, VoiceInfo, VoiceSettings } from '../types'

export const HTTP_TIMEOUT_MS = 30_000

export class HttpSpeechError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'HttpSpeechError'
  }
}

function joinUrl(base: string, path: string) {
  return base.replace(/\/+$/, '') + path
}

/** Combine the caller's signal with a timeout. */
function withTimeout(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const ctl = new AbortController()
  let timedOut = false
  const t = setTimeout(() => {
    timedOut = true
    ctl.abort()
  }, ms)
  const onAbort = () => ctl.abort()
  if (signal?.aborted) ctl.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  return {
    signal: ctl.signal,
    done: () => {
      clearTimeout(t)
      signal?.removeEventListener('abort', onAbort)
    },
    timedOut: () => timedOut,
  }
}

function explain(url: string, e: unknown, timedOut: boolean): HttpSpeechError {
  if (timedOut) return new HttpSpeechError(`The speech service at ${url} did not answer within ${HTTP_TIMEOUT_MS / 1000} s.`)
  if (e instanceof DOMException && e.name === 'AbortError') return new HttpSpeechError('Cancelled')
  const page = typeof location !== 'undefined' ? location.origin : ''
  const mixed = typeof location !== 'undefined' && location.protocol === 'https:' && url.startsWith('http:')
  return new HttpSpeechError(
    mixed
      ? `This page is served over HTTPS, so the browser blocks the plain-HTTP service at ${url} (mixed content). Use an https:// URL or run MathVerse locally.`
      : `Could not reach the speech service at ${url}. Check that it is running and that it allows cross-origin requests from ${page || 'this page'} (CORS: Access-Control-Allow-Origin).`,
  )
}

async function readAudio(res: Response, url: string): Promise<Pcm> {
  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 300)
    } catch {
      /* ignore */
    }
    const hint = res.status === 401 || res.status === 403 ? ' (check the API key)' : res.status === 404 ? ' (check the URL and model name)' : ''
    throw new HttpSpeechError(`Speech service error ${res.status}${hint}${detail ? ': ' + detail : ''}`, res.status)
  }
  const buf = await res.arrayBuffer()
  try {
    return decodeWav(buf)
  } catch (e) {
    const type = res.headers.get('content-type') ?? 'unknown type'
    throw new HttpSpeechError(`The service at ${url} did not return WAV audio (${type}): ${e instanceof WavError ? e.message : String(e)}`)
  }
}

abstract class HttpEngine implements SpeechEngine {
  abstract readonly id: 'openai' | 'piper-http'
  /** Set after the last request: true if it succeeded. Used by canRender() without a network probe. */
  lastOk: boolean | undefined
  /** Whether the service applied the speed itself (so no time stretching is needed). */
  nativeSpeed = false

  async available(settings: VoiceSettings): Promise<boolean> {
    // No network probe: the service is considered usable when configured and not known to fail.
    return !!settings.http.url && this.lastOk !== false
  }
  abstract voices(settings: VoiceSettings): Promise<VoiceInfo[]>
  abstract request(spoken: string, voice: string, settings: VoiceSettings, signal: AbortSignal): Promise<Pcm>

  async synthesize(spoken: string, voice: string, settings: VoiceSettings, signal?: AbortSignal): Promise<Pcm> {
    const t = withTimeout(signal, HTTP_TIMEOUT_MS)
    try {
      const pcm = await this.request(spoken, voice, settings, t.signal)
      this.lastOk = true
      return pcm
    } catch (e) {
      if (signal?.aborted) throw new HttpSpeechError('Cancelled')
      this.lastOk = false
      if (e instanceof HttpSpeechError) throw e
      throw explain(settings.http.url, e, t.timedOut())
    } finally {
      t.done()
    }
  }
}

/** OpenAI-compatible POST {url}/v1/audio/speech. */
export class OpenAiSpeechEngine extends HttpEngine {
  readonly id = 'openai' as const
  nativeSpeed = true

  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    const v = settings.http.voice || 'alloy'
    return [{ id: v, engine: 'openai', name: `${v} (${settings.http.model || 'tts'})`, lang: settings.lang, description: `Speech service at ${settings.http.url}`, local: /localhost|127\.0\.0\.1|\[::1\]/.test(settings.http.url) }]
  }

  async request(spoken: string, voice: string, settings: VoiceSettings, signal: AbortSignal): Promise<Pcm> {
    const url = joinUrl(settings.http.url, settings.http.url.endsWith('/v1') ? '/audio/speech' : '/v1/audio/speech')
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (settings.http.key) headers.authorization = `Bearer ${settings.http.key}`
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: settings.http.model || 'tts-1',
        input: spoken,
        voice: voice || settings.http.voice || 'alloy',
        response_format: 'wav',
        speed: Math.min(4, Math.max(0.25, settings.rate)),
      }),
    })
    return readAudio(res, url)
  }
}

/** Piper HTTP server (python -m piper.http_server): POST {url} {"text"} → WAV, falling back to GET {url}/?text=. */
export class PiperHttpEngine extends HttpEngine {
  readonly id = 'piper-http' as const
  nativeSpeed = false

  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    return [{ id: settings.http.voice || 'default', engine: 'piper-http', name: 'Piper server voice', lang: settings.lang, description: `Piper HTTP server at ${settings.http.url}`, local: /localhost|127\.0\.0\.1|\[::1\]/.test(settings.http.url) }]
  }

  async request(spoken: string, voice: string, settings: VoiceSettings, signal: AbortSignal): Promise<Pcm> {
    const url = settings.http.url.replace(/\/+$/, '') + '/'
    const body: Record<string, unknown> = { text: spoken }
    if (voice && voice !== 'default') body.voice = voice
    let res: Response | undefined
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
    } catch (e) {
      if (signal.aborted) throw e
      res = undefined
    }
    // Older servers only accept GET ?text=…
    if (!res || res.status === 404 || res.status === 405 || res.status === 400) {
      const q = new URLSearchParams({ text: spoken })
      res = await fetch(`${url}?${q}`, { signal })
    }
    return readAudio(res, url)
  }
}

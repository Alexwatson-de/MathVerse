// Voice settings persisted in localStorage ('mv-voice'). Stored data is untrusted:
// every field is validated and clamped, unknown fields are dropped, and anything
// unreadable falls back to the defaults.

import { z } from 'zod'
import { defaultVoiceSettings, type VoiceSettings } from './types'

export const STORAGE_KEY = 'mv-voice'

const clamp = (lo: number, hi: number, fallback: number) =>
  z
    .unknown()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : fallback))
const str = (max: number, fallback: string) => z.unknown().transform((v) => (typeof v === 'string' ? v.slice(0, max) : fallback))
const httpUrl = (fallback: string) =>
  z.unknown().transform((v) => {
    if (typeof v !== 'string') return fallback
    const s = v.trim().slice(0, 500)
    if (s === '') return ''
    try {
      const u = new URL(s)
      return u.protocol === 'http:' || u.protocol === 'https:' ? s.replace(/\/+$/, '') : fallback
    } catch {
      return fallback
    }
  })

const d = defaultVoiceSettings
const engineIds = ['auto', 'kokoro', 'piper', 'system', 'openai', 'piper-http'] as const

export const voiceSettingsSchema = z.object({
  engine: z.unknown().transform((v) => ((engineIds as readonly unknown[]).includes(v) ? (v as VoiceSettings['engine']) : d.engine)),
  voice: str(300, d.voice),
  rate: clamp(0.6, 1.6, d.rate),
  pitch: clamp(-6, 6, d.pitch),
  volume: clamp(0, 1, d.volume),
  lang: z.unknown().transform((v) => (typeof v === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(v) ? v : d.lang)),
  pauseMs: clamp(0, 1500, d.pauseMs).transform(Math.round),
  detail: z.unknown().transform((v) => (v === 'simple' || v === 'standard' || v === 'detailed' ? v : d.detail)),
  http: z
    .unknown()
    .transform((v) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {}))
    .transform((h) => ({
      url: httpUrl(d.http.url).parse(h.url ?? d.http.url),
      model: str(100, d.http.model ?? '').parse(h.model ?? d.http.model),
      voice: str(100, d.http.voice ?? '').parse(h.voice ?? d.http.voice),
      ...(typeof h.key === 'string' && h.key ? { key: h.key.slice(0, 500) } : {}),
    })),
})

/** Validate untrusted input into complete settings (never throws). */
export function parseVoiceSettings(raw: unknown): VoiceSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const filled: Record<string, unknown> = { ...defaultVoiceSettings, ...obj }
  const r = voiceSettingsSchema.safeParse(filled)
  return r.success ? (r.data as VoiceSettings) : structuredClone(defaultVoiceSettings)
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

let current: VoiceSettings | undefined
const listeners = new Set<(s: VoiceSettings) => void>()

export function loadVoiceSettings(): VoiceSettings {
  if (current) return current
  let raw: unknown
  try {
    const s = storage()?.getItem(STORAGE_KEY)
    raw = s ? JSON.parse(s) : undefined
  } catch {
    raw = undefined
  }
  current = parseVoiceSettings(raw)
  return current
}

/** Merge a partial update, validate, persist and notify subscribers. Returns the stored settings. */
export function saveVoiceSettings(update: Partial<VoiceSettings>): VoiceSettings {
  const base = loadVoiceSettings()
  const next = parseVoiceSettings({ ...base, ...update, http: { ...base.http, ...(update.http ?? {}) } })
  current = next
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Quota or privacy mode: keep the in-memory value.
  }
  for (const l of listeners) l(next)
  return next
}

export function resetVoiceSettings(): VoiceSettings {
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
  current = undefined
  return saveVoiceSettings({})
}

/** Subscribe to changes; returns an unsubscribe function. */
export function subscribeVoiceSettings(fn: (s: VoiceSettings) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Other tabs/windows editing the same settings.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return
    current = undefined
    const s = loadVoiceSettings()
    for (const l of listeners) l(s)
  })
}

/** For tests: forget the cached value. */
export function _resetVoiceSettingsCache() {
  current = undefined
}

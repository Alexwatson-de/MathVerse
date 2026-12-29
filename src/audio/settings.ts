import { z } from 'zod'
import { musicTracks } from '../lessons/schema'
import { defaultMix, type MixSettings } from './types'

// Narration / music / effects levels, stored per browser ('mv-mix'). Input is untrusted and clamped.
const KEY = 'mv-mix'
const level = z.number().min(0).max(1)
const bus = z.object({ on: z.boolean(), volume: level })
const schema = z.object({
  narration: bus,
  music: bus.extend({ track: z.enum(musicTracks) }),
  sfx: bus,
  duckDb: z.number().min(0).max(30),
})

export function loadMix(): MixSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    const r = schema.safeParse(raw)
    return r.success ? r.data : structuredClone(defaultMix)
  } catch {
    return structuredClone(defaultMix)
  }
}
export function saveMix(m: MixSettings) {
  const r = schema.safeParse(m)
  if (r.success) localStorage.setItem(KEY, JSON.stringify(r.data))
  return r.success ? r.data : loadMix()
}

import { z } from 'zod'
import { param, type Project } from '../project'

// Integer thousandths keep key positions exact when retiming a clip.
export const end = 1000
export const limit = 32
export const easing = ['Smooth', 'Linear', 'Ease in', 'Ease out', 'Hold'] as const
const schema = z.object({
  enabled: z.boolean(),
  ease: z.enum(easing),
  keys: z
    .array(z.tuple([z.int().min(0).max(end), z.number().min(-1e8).max(1e8)]))
    .min(1)
    .max(limit)
    .refine((keys) => keys.every(([t], i) => !i || t > keys[i - 1][0])),
})
export type Track = z.infer<typeof schema>

export function timing({ motionDuration: d, motionFps: fps }: Project['settings']) {
  return { duration: typeof d === 'number' && d >= 0.5 && d <= 15 ? d : 4, fps: fps === 24 ? 24 : 12 }
}

export function readTrack(raw: unknown, { value, min, max } = param()): Track {
  if (typeof raw === 'string' && raw.length <= 2048) {
    try {
      const parsed = schema.safeParse(JSON.parse(raw))
      if (parsed.success) return parsed.data
    } catch {
      /* Recover this parameter only. */
    }
  }
  const delta = Math.min(2, (max - min) / 3)
  const peak = value + delta <= max ? value + delta : Math.max(min, value - delta)
  return {
    enabled: true,
    ease: 'Smooth',
    keys: [
      [0, value],
      [500, peak],
      [end, value],
    ],
  }
}

export function sample({ keys, ease }: Track, t: number) {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [right, b] = keys[i]
    if (t >= right) continue
    const [left, a] = keys[i - 1]
    const x = (t - left) / (right - left)
    const k =
      ease === 'Smooth'
        ? x * x * (3 - 2 * x)
        : ease === 'Ease in'
          ? x * x
          : ease === 'Ease out'
            ? x * (2 - x)
            : ease === 'Hold'
              ? 0
              : x
    return a + (b - a) * k
  }
  return keys[keys.length - 1][1]
}

export function keyed(track: Track, t: number, value?: number) {
  const keys = track.keys.filter(([at]) => at !== t)
  if (value !== undefined) keys.push([t, value])
  if (!keys.length || keys.length > limit) return track
  return { ...track, keys: keys.sort(([a], [b]) => a - b) }
}

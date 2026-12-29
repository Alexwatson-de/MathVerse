// Music ducking under speech, as a pure breakpoint envelope in lesson seconds.
import { dbToGain } from './dsp'
import type { SpeechSpan } from './types'

export const DUCK_LEAD = 0.2 // start falling this long before speech
export const DUCK_ATTACK = 0.25 // fall time
export const DUCK_RELEASE = 0.6 // recovery time after speech
export const DUCK_MERGE_GAP = 0.8 // spans closer than this stay ducked in between

export type EnvPoint = { t: number; g: number }

/** Sort, clean and merge spans whose gap is below `gap` seconds. */
export function mergeSpans(spans: readonly SpeechSpan[], gap = DUCK_MERGE_GAP): SpeechSpan[] {
  const s = spans
    .filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start)
    .map((x) => ({ start: x.start, end: x.end }))
    .sort((a, b) => a.start - b.start)
  const out: SpeechSpan[] = []
  for (const x of s) {
    const last = out[out.length - 1]
    if (last && x.start - last.end < gap) last.end = Math.max(last.end, x.end)
    else out.push(x)
  }
  return out
}

/** Breakpoints of the duck gain (1 = full music). Linear interpolation between points;
 *  value is 1 before the first point and equals the last point after it. */
export function duckEnvelope(spans: readonly SpeechSpan[], duckDb: number): EnvPoint[] {
  const low = dbToGain(-Math.max(0, duckDb))
  const pts: EnvPoint[] = []
  if (low >= 1) return pts
  for (const s of mergeSpans(spans)) {
    const a = s.start - DUCK_LEAD
    const prev = pts[pts.length - 1]
    // Merged spans are ≥ 0.8 s apart, so the previous recovery (0.6 s) ends before this lead (0.2 s).
    if (prev && prev.t > a) {
      pts.push({ t: s.start - DUCK_LEAD + DUCK_ATTACK, g: low })
    } else {
      pts.push({ t: a, g: 1 }, { t: a + DUCK_ATTACK, g: low })
    }
    pts.push(
      { t: Math.max(s.end, a + DUCK_ATTACK), g: low },
      { t: Math.max(s.end, a + DUCK_ATTACK) + DUCK_RELEASE, g: 1 },
    )
  }
  return pts
}

export function envelopeAt(pts: readonly EnvPoint[], t: number): number {
  if (!pts.length || t <= pts[0].t) return pts.length ? (t < pts[0].t ? 1 : pts[0].g) : 1
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i]
    if (t <= b.t) {
      const a = pts[i - 1]
      const span = b.t - a.t
      return span <= 0 ? b.g : a.g + ((b.g - a.g) * (t - a.t)) / span
    }
  }
  return pts[pts.length - 1].g
}

/** Write an envelope (lesson seconds) onto an AudioParam, starting at lesson time `from`,
 *  which plays at context time `anchor`, at playback `speed`. Times before `from` are dropped. */
export function applyEnvelope(
  param: AudioParam,
  pts: readonly EnvPoint[],
  from: number,
  anchor: number,
  speed = 1,
  scaleBy = 1,
) {
  param.setValueAtTime(envelopeAt(pts, from) * scaleBy, anchor)
  for (const p of pts)
    if (p.t > from) param.linearRampToValueAtTime(p.g * scaleBy, anchor + (p.t - from) / speed)
}

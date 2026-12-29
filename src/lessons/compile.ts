import type { Concept, Frame, Model, Values } from '../concepts/types'
import { sanitize } from '../concepts/types'
import type { View, Vec3 } from '../visualization/host'
import type { Detail } from '../narration/types'
import { splitSentences } from '../narration/sentences'
import { lessonScript, narrationFor, type Anchor, type CameraMove, type LessonEdits, type LessonInput, type LessonScript, type MusicTrack, type Scene, type SfxName } from './schema'

/** Builds a lesson from the concept's verified model. Every number in the narration must come from `model`. */
export type LessonBuilder = (ctx: { concept: Concept; values: Values; model: Model }) => LessonInput

export type CompileOptions = {
  detail: Detail
  /** Seconds a sentence takes when spoken (a synthesized clip's duration, or an estimate for live speech). */
  durationOf: (sentence: string) => number
  /** Silence between sentences, seconds. */
  pause: number
  edits?: LessonEdits
  /** Skip scenes marked optional (short videos). */
  short?: boolean
}

export type Sentence = { text: string; start: number; end: number }
export type SubtitleCue = { text: string; start: number; end: number; scene: number; index: number }
export type CompiledCue = { at: number; sfx: SfxName }

export type CompiledScene = {
  id: string
  index: number
  kind: Scene['kind']
  title: string
  purpose?: string
  start: number
  end: number
  /** Lesson time when the narrator starts and stops. */
  narrationStart: number
  narrationEnd: number
  narration: string
  sentences: Sentence[]
  subtitles: SubtitleCue[]
  /** Concept time window and how fast it plays. */
  from: number
  to: number
  playSeconds: number
  values: Values
  modelKey: string
  formula?: string
  keyValues: string[]
  camera: CameraMove
  cues: CompiledCue[]
  optional: boolean
}

export type LessonTimeline = {
  script: LessonScript
  concept: Concept
  duration: number
  scenes: CompiledScene[]
  subtitles: SubtitleCue[]
  cues: CompiledCue[]
  speech: { start: number; end: number }[]
  music: MusicTrack
  models: Map<string, Model>
}

export const LEAD = { intro: 0.6, explain: 1.0, result: 0.8 } as const
export const TAIL = 0.7
export const MIN_SCENE = 1.5

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
export const smoothstep = (x: number) => {
  const k = clamp(x, 0, 1)
  return k * k * (3 - 2 * k)
}

/** Validate a builder's output. Throws a readable error listing every problem. */
export function validate(input: LessonInput): LessonScript {
  const r = lessonScript.safeParse(input)
  if (!r.success) throw Error(`Invalid lesson ${input.id ?? ''}: ` + r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
  return r.data
}

export function resolveAnchor(a: Anchor, model: Model): number {
  if ('t' in a) return clamp(a.t, 0, model.duration)
  const s = model.stages.find((x) => x.id === a.stage)
  if (!s) throw Error(`Unknown stage "${a.stage}" (stages: ${model.stages.map((x) => x.id).join(', ')})`)
  return clamp(s.start + (s.end - s.start) * a.at, 0, model.duration)
}

/** Shared camera view lookup: concept views plus generic front / side / top around the default target. */
export function conceptViews(c: Concept): Record<string, View> {
  const d = c.views.default
  const dist = Math.hypot(...d.position.map((p, i) => p - d.target[i]))
  const [x, y, z] = d.target
  return {
    front: { position: [x, y, z + dist], target: [x, y, z] },
    side: { position: [x + dist, y, z], target: [x, y, z] },
    top: { position: [x, y + dist, z + 0.01], target: [x, y, z] },
    ...c.views,
  }
}

function ordered(script: LessonScript, edits: LessonEdits | undefined, short: boolean) {
  const byId = new Map(script.scenes.map((s) => [s.id, s]))
  let list = script.scenes
  if (edits?.order?.length) {
    const seen = new Set<string>()
    const out: Scene[] = []
    for (const id of edits.order) {
      const s = byId.get(id)
      if (s && !seen.has(id)) out.push(s), seen.add(id)
    }
    for (const s of script.scenes) if (!seen.has(s.id)) out.push(s)
    // The intro stays first and the result stays last whatever the order says.
    list = [out.find((s) => s.kind === 'intro')!, ...out.filter((s) => s.kind === 'explain'), out.find((s) => s.kind === 'result')!].filter(Boolean)
  }
  return list.filter((s) => (s.kind !== 'explain' || edits?.scenes[s.id]?.include !== false) && !(short && s.optional))
}

/** Split replacement subtitle text across the narration span, proportional to length. */
function spreadSubtitles(lines: string[], start: number, end: number, scene: number): SubtitleCue[] {
  const total = lines.reduce((n, l) => n + Math.max(1, l.length), 0)
  let t = start
  return lines.map((text, index) => {
    const d = ((end - start) * Math.max(1, text.length)) / total
    const cue = { text, start: t, end: t + d, scene, index }
    t += d
    return cue
  })
}

export function compileLesson(script: LessonScript, concept: Concept, base: Values, opts: CompileOptions): LessonTimeline {
  const models = new Map<string, Model>()
  const modelFor = (v: Values) => {
    const key = JSON.stringify(concept.params.map((p) => v[p.key]))
    let m = models.get(key)
    if (!m) models.set(key, (m = concept.model(v)))
    return { key, model: m }
  }
  const scenes: CompiledScene[] = []
  const subtitles: SubtitleCue[] = []
  const cues: CompiledCue[] = []
  const speech: { start: number; end: number }[] = []
  let t = 0
  for (const s of ordered(script, opts.edits, !!opts.short)) {
    const edit = opts.edits?.scenes[s.id]
    const values = sanitize(concept, { ...base, ...(s.values ?? {}) })
    const { key, model } = modelFor(values)
    const from = resolveAnchor(s.from, model)
    const to = Math.max(from, resolveAnchor(s.to, model))
    const text = (edit?.narration ?? narrationFor(s, opts.detail)).trim()
    const parts = text ? splitSentences(text) : []
    const lead = LEAD[s.kind]
    const durations = parts.map((p) => Math.max(0.2, opts.durationOf(p)))
    const narr = durations.reduce((a, b) => a + b, 0) + Math.max(0, parts.length - 1) * opts.pause
    const span = to - from
    let play = span / (s.rate ?? 1)
    if (edit?.animSeconds) play = edit.animSeconds
    else if (s.pace === 'fit' && span > 0) play = clamp(lead + narr, span / 2, span * 2)
    const duration = Math.max(span > 0 ? play + 0.4 : 0, lead + narr + TAIL, s.minDuration ?? 0, MIN_SCENE)
    const index = scenes.length
    const sentences: Sentence[] = []
    let at = t + lead
    parts.forEach((p, i) => {
      sentences.push({ text: p, start: at, end: at + durations[i] })
      at += durations[i] + opts.pause
    })
    const narrationStart = t + lead
    const narrationEnd = sentences.length ? sentences.at(-1)!.end : narrationStart
    if (sentences.length) speech.push({ start: narrationStart, end: narrationEnd })
    const override = edit?.subtitle ?? s.subtitle
    const subs = override
      ? spreadSubtitles(splitSentences(override), narrationStart, Math.max(narrationEnd, narrationStart + 1), index)
      : sentences.map((x, i) => ({ text: x.text, start: x.start, end: x.end, scene: index, index: i }))
    subtitles.push(...subs)
    const sceneCues: CompiledCue[] = s.cues.map((c) => ({
      at: c.at === 'start' ? t : c.at === 'narration' ? narrationStart : c.at === 'end' ? t + duration - 0.4 : t + c.at,
      sfx: c.sfx,
    }))
    // A soft transition between stages, and a chime when the result appears, unless the script says otherwise.
    if (index > 0 && !s.cues.some((c) => c.at === 'start')) sceneCues.unshift({ at: t, sfx: 'transition' })
    if (s.kind === 'result' && !s.cues.some((c) => c.sfx === 'reveal')) sceneCues.push({ at: narrationStart, sfx: 'reveal' })
    cues.push(...sceneCues)
    const camera: CameraMove = edit?.camera ? { ...(s.camera ?? { mode: 'glide' }), view: edit.camera } : (s.camera ?? { view: 'default', mode: 'glide' })
    scenes.push({
      id: s.id,
      index,
      kind: s.kind,
      title: s.title,
      purpose: s.purpose,
      start: t,
      end: t + duration,
      narrationStart,
      narrationEnd,
      narration: text,
      sentences,
      subtitles: subs,
      from,
      to,
      playSeconds: span > 0 ? play : 0,
      values,
      modelKey: key,
      formula: s.formula,
      keyValues: s.keyValues,
      camera,
      cues: sceneCues,
      optional: s.optional,
    })
    t += duration
  }
  return { script, concept, duration: t, scenes, subtitles, cues, speech, music: script.music, models }
}

export function sceneIndexAt(tl: LessonTimeline, T: number) {
  let lo = 0,
    hi = tl.scenes.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tl.scenes[mid].start <= T) lo = mid
    else hi = mid - 1
  }
  return lo
}

export type LessonState = {
  scene: CompiledScene
  index: number
  conceptT: number
  model: Model
  frame: Frame
  values: Values
  /** Seconds into the scene. */
  local: number
  subtitle: SubtitleCue | null
  speaking: boolean
}

/** The complete lesson state at lesson time T – a pure function, so seeking is exact. */
export function stateAt(tl: LessonTimeline, T: number): LessonState {
  const time = clamp(T, 0, tl.duration)
  const index = sceneIndexAt(tl, time)
  const s = tl.scenes[index]
  const local = time - s.start
  const k = s.playSeconds > 0 ? clamp(local / s.playSeconds, 0, 1) : 1
  const conceptT = s.from + (s.to - s.from) * k
  const model = tl.models.get(s.modelKey)!
  const subtitle = s.subtitles.find((c) => time >= c.start && time < c.end) ?? null
  return { scene: s, index, conceptT, model, frame: model.at(conceptT), values: s.values, local, subtitle, speaking: time >= s.narrationStart && time < s.narrationEnd }
}

function viewOf(views: Record<string, View>, name: string | undefined): View {
  return (name && views[name]) || views.default
}
function lerpV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}
function lerpView(a: View, b: View, k: number): View {
  return { position: lerpV(a.position, b.position, k), target: lerpV(a.target, b.target, k), fov: (a.fov ?? 40) + ((b.fov ?? 40) - (a.fov ?? 40)) * k }
}
function orbitView(v: View, radians: number): View {
  const [tx, , tz] = v.target
  const dx = v.position[0] - tx,
    dz = v.position[2] - tz
  const c = Math.cos(radians),
    s = Math.sin(radians)
  return { ...v, position: [tx + dx * c - dz * s, v.position[1], tz + dx * s + dz * c] }
}
/** Where the camera rests at the end of a scene. */
function restingView(views: Record<string, View>, s: CompiledScene): View {
  const v = viewOf(views, s.camera.view)
  if (s.camera.mode === 'orbit') return orbitView(v, ((s.camera.degrees ?? 40) * Math.PI) / 180)
  if (s.camera.mode === 'dolly') return viewOf(views, s.camera.to ?? s.camera.view)
  return v
}

/** Deterministic camera: glide to the scene's view during its lead-in, then hold (or orbit / dolly)
 *  while the narrator speaks. A pure function of lesson time, identical in preview and export. */
export function cameraAt(tl: LessonTimeline, T: number): View {
  const views = conceptViews(tl.concept)
  const time = clamp(T, 0, tl.duration)
  const i = sceneIndexAt(tl, time)
  const s = tl.scenes[i]
  const target = viewOf(views, s.camera.view)
  const prev = i > 0 ? restingView(views, tl.scenes[i - 1]) : target
  const local = time - s.start
  const lead = Math.min(LEAD[s.kind], (s.end - s.start) / 2)
  if (s.camera.mode === 'cut' || i === 0) {
    if (s.camera.mode !== 'orbit' && s.camera.mode !== 'dolly') return target
  }
  if (local < lead && i > 0) return lerpView(prev, target, smoothstep(local / lead))
  const rest = (local - lead) / Math.max(0.001, s.end - s.start - lead)
  if (s.camera.mode === 'orbit') return orbitView(target, smoothstep(rest) * (((s.camera.degrees ?? 40) * Math.PI) / 180))
  if (s.camera.mode === 'dolly') return lerpView(target, viewOf(views, s.camera.to ?? s.camera.view), smoothstep(rest))
  return target
}

/** The resolved, human-readable script (scene, title, duration, animation, equation, narration, subtitles, audio, key values). */
export function scriptJson(tl: LessonTimeline) {
  return tl.scenes.map((s) => {
    const end = stateAt(tl, s.end - 1e-6)
    return {
      scene: s.id,
      title: s.title,
      start: +s.start.toFixed(2),
      duration: +(s.end - s.start).toFixed(2),
      animation: { type: s.playSeconds > 0 ? 'play' : 'hold', concept: tl.concept.id, from: +s.from.toFixed(2), to: +s.to.toFixed(2), seconds: +s.playSeconds.toFixed(2), values: s.values },
      camera: s.camera,
      equation: s.formula ?? null,
      narration: s.narration,
      subtitles: s.subtitles.map((c) => ({ text: c.text, start: +c.start.toFixed(2), end: +c.end.toFixed(2) })),
      audio: { narration: s.sentences.length > 0, soundEffects: s.cues.map((c) => ({ sfx: c.sfx, at: +c.at.toFixed(2) })) },
      keyValues: Object.fromEntries(
        s.keyValues.map((label) => {
          const r = end.frame.values.find((v) => v.label === label)
          return [label, r ? { value: r.value, unit: r.unit ?? null, kind: r.kind } : null]
        }),
      ),
    }
  })
}

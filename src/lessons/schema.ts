import { z } from 'zod'
import type { Detail } from '../narration/types'

// A lesson script sequences scenes over a concept's deterministic animation.
// Scene text is narration; every number in it comes from {fact} placeholders
// resolved from the concept's verified model, never typed in by hand.

export const sfxNames = ['select', 'transition', 'rotate', 'connect', 'accumulate', 'reveal'] as const
export type SfxName = (typeof sfxNames)[number]
export const musicTracks = ['calm', 'focus', 'night', 'bright'] as const
export type MusicTrack = (typeof musicTracks)[number]

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/)

/** A point in concept time: a stage id with a fraction through it, or absolute concept seconds. */
export const anchor = z.union([
  z.object({ stage: z.string().min(1), at: z.number().min(0).max(1).default(0) }),
  z.object({ t: z.number().min(0) }),
])
export type Anchor = z.infer<typeof anchor>

export const cameraMove = z.object({
  /** A view name of the concept (default, top, side… or a concept-specific view). */
  view: z.string().min(1),
  /** glide: ease to the view during the scene lead-in, then hold still while the narrator speaks.
   *  orbit: glide, then turn slowly around the target (degrees over the scene) – for solids.
   *  dolly: glide to `view`, then push in towards `to` over the scene. */
  mode: z.enum(['glide', 'cut', 'orbit', 'dolly']).default('glide'),
  to: z.string().optional(),
  degrees: z.number().min(-360).max(360).optional(),
})
export type CameraMove = z.infer<typeof cameraMove>

export const cue = z.object({
  /** When the sound plays: seconds after the scene starts, or 'narration' (as the narrator starts), or 'end'. */
  at: z.union([z.number().min(0), z.enum(['start', 'narration', 'end'])]),
  sfx: z.enum(sfxNames),
})
export type Cue = z.infer<typeof cue>

const narration = z.object({
  simple: z.string().min(1).max(900),
  standard: z.string().min(1).max(900),
  detailed: z.string().max(1400).optional(),
})

export const scene = z.object({
  id,
  kind: z.enum(['intro', 'explain', 'result']).default('explain'),
  title: z.string().min(1).max(80),
  /** What this scene is for (shown to authors in the editor). */
  purpose: z.string().max(200).optional(),
  /** Concept animation window shown during the scene. from = to holds one frame. */
  from: anchor,
  to: anchor,
  /** Parameter overrides for this scene (e.g. a matrix preset). Sanitized against the concept. */
  values: z.record(z.string(), z.number()).optional(),
  /** natural: play the window at 1× and hold the last frame while narration finishes.
   *  fit: stretch the window (0.5–2×) so it ends with the narration. */
  pace: z.enum(['natural', 'fit']).default('natural'),
  /** Playback rate for natural pacing: 0.25 = quarter-speed slow motion for fast physical events. */
  rate: z.number().min(0.1).max(4).optional(),
  minDuration: z.number().min(0).max(60).optional(),
  narration,
  /** Optional replacement subtitle text. By default subtitles are the narration sentences. */
  subtitle: z.string().max(900).optional(),
  /** The one formula relevant to this scene (KaTeX). */
  formula: z.string().max(400).optional(),
  /** Readout labels (Readout.label) to highlight as this scene's key values. */
  keyValues: z.array(z.string()).max(4).default([]),
  camera: cameraMove.optional(),
  cues: z.array(cue).max(6).default([]),
  /** Scenes that short videos may skip. */
  optional: z.boolean().default(false),
})
export type Scene = z.infer<typeof scene>
export type SceneInput = z.input<typeof scene>

export const lessonScript = z
  .object({
    id,
    concept: z.string().min(1),
    title: z.string().min(1).max(90),
    /** A. What are we learning – one plain-language sentence. */
    lead: z.string().min(10).max(220),
    /** The main question the lesson answers. */
    question: z.string().min(10).max(220),
    /** B. The main formula (KaTeX). */
    formula: z.string().min(1).max(400),
    /** E. The result template, filled from facts. */
    result: z.string().min(1).max(400),
    resultFormula: z.string().max(400).optional(),
    /** F. Real-world application, one or two sentences. */
    application: z.string().min(10).max(400),
    summary: z.string().min(10).max(500),
    music: z.enum(musicTracks).default('calm'),
    scenes: z.array(scene).min(2).max(24),
  })
  .superRefine((l, ctx) => {
    const ids = new Set<string>()
    for (const s of l.scenes) {
      if (ids.has(s.id)) ctx.addIssue({ code: 'custom', message: `Duplicate scene id ${s.id}` })
      ids.add(s.id)
    }
    if (l.scenes[0].kind !== 'intro') ctx.addIssue({ code: 'custom', message: 'First scene must be the intro' })
    if (l.scenes.at(-1)!.kind !== 'result') ctx.addIssue({ code: 'custom', message: 'Last scene must be the result' })
  })
export type LessonScript = z.infer<typeof lessonScript>
export type LessonInput = z.input<typeof lessonScript>

/** Verified numbers available to narration: spoken form for the narrator, written form for subtitles/panels. */
export type Fact = { spoken: string; written: string }
export type Facts = Record<string, Fact>

// ——— User edits made in the video timeline editor (persisted, untrusted) ———
export const sceneEdit = z.object({
  include: z.boolean().optional(),
  narration: z.string().max(1400).optional(),
  subtitle: z.string().max(1400).optional(),
  /** Extra seconds of animation hold (positive) or a fixed animation playing time. */
  animSeconds: z.number().min(0.2).max(120).optional(),
  camera: z.string().max(40).optional(),
})
export const lessonEdits = z.object({
  order: z.array(z.string().max(48)).max(24).optional(),
  scenes: z.record(z.string().max(48), sceneEdit).default({}),
})
export type LessonEdits = z.infer<typeof lessonEdits>

export function narrationFor(s: Scene, detail: Detail) {
  if (detail === 'simple') return s.narration.simple
  if (detail === 'detailed') return s.narration.detailed ?? s.narration.standard
  return s.narration.standard
}

import type { Concept, Values } from '../concepts/types'
import { validate, type LessonBuilder } from './compile'
import type { LessonInput, LessonScript, SceneInput } from './schema'
import { projectileLesson } from './scripts/projectile'
import { derivativeLesson } from './scripts/derivative'
import { riemannLesson } from './scripts/riemann'
import { matrixLesson } from './scripts/matrix3d'
import { pendulumLesson } from './scripts/pendulum'

/** Hand-written lesson scripts. Every other concept gets a lesson built from its own verified stage texts. */
export const builders: Record<string, LessonBuilder> = {
  projectile: projectileLesson,
  derivative: derivativeLesson,
  riemann: riemannLesson,
  'matrix-3d': matrixLesson,
  pendulum: pendulumLesson,
}
export const authored = (id: string) => id in builders

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'step'
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim()
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…')

/** A lesson from a concept's stages: intro, one scene per stage, result. Uses only the concept's own texts. */
export const genericLesson: LessonBuilder = ({ concept, model }) => {
  const lead = clip(concept.lead ?? firstSentence(concept.summary), 220)
  const question = clip(concept.objective, 220)
  const application = clip(concept.application ?? `Look for ${concept.title.toLowerCase()} wherever ${concept.category.toLowerCase()} describes a real system.`, 400)
  const seen = new Set<string>(['intro', 'result'])
  const scenes: SceneInput[] = model.stages.map((s) => {
    let id = 'step-' + slug(s.id)
    while (seen.has(id)) id += '-x'
    seen.add(id)
    return {
      id,
      title: clip(s.label, 80),
      from: { stage: s.id, at: 0 },
      to: { stage: s.id, at: 1 },
      narration: { simple: clip(s.simple, 900), standard: clip(s.simple, 900), detailed: clip(`${s.simple} ${s.math}`, 1400) },
      formula: s.tex,
      keyValues: [],
      camera: { view: s.view && concept.views[s.view] ? s.view : 'default', mode: 'glide' },
    }
  })
  const last = model.stages.at(-1)!
  return {
    id: slug(concept.id),
    concept: concept.id,
    title: clip(concept.title, 90),
    lead,
    question,
    formula: concept.formula,
    result: clip(concept.expected[0] ?? concept.summary, 400),
    application,
    summary: clip(concept.summary, 500),
    music: 'calm',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: clip(concept.title, 80),
        from: { t: 0 },
        to: { t: 0 },
        narration: { simple: clip(`${lead}`, 900), standard: clip(`${lead} ${question}`, 900) },
        formula: concept.formula,
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      ...scenes,
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        from: { stage: last.id, at: 1 },
        to: { stage: last.id, at: 1 },
        narration: { simple: clip(application, 900), standard: clip(`${concept.expected[0] ?? ''} ${application}`.trim(), 900) },
        formula: concept.formula,
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
    ],
  }
}

export function buildLesson(concept: Concept, values: Values): LessonScript {
  const model = concept.model(values)
  const input: LessonInput = (builders[concept.id] ?? genericLesson)({ concept, values, model })
  return validate(input)
}

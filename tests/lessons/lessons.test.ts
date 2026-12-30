// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { byId, concepts } from '../../src/concepts/registry'
import { defaults, sanitize, type Concept, type Values } from '../../src/concepts/types'
import { buildLesson, authored, builders } from '../../src/lessons/registry'
import { compileLesson, stateAt, type LessonTimeline } from '../../src/lessons/compile'
import { lessonScript, narrationFor, type LessonScript } from '../../src/lessons/schema'
import { derivativeForms } from '../../src/lessons/scripts/derivative'
import { num, read } from '../../src/lessons/facts'
import { textToSpeech } from '../../src/narration/speech'
import type { Detail } from '../../src/narration/types'

const est = (s: string) => s.split(/\s+/).length / 2.6 + 0.3
const compile = (c: Concept, v: Values, detail: Detail = 'standard', short = false) => compileLesson(buildLesson(c, v), c, v, { detail, durationOf: est, pause: 0.35, short })
const flagship = ['projectile', 'derivative', 'riemann', 'matrix-3d', 'pendulum']
const details: Detail[] = ['simple', 'standard', 'detailed']

/** Every number a model can produce for these values, written the way lessons write numbers. */
function knownNumbers(c: Concept, s: LessonScript, base: Values) {
  const set = new Set<string>()
  const add = (x: number) => {
    for (let d = 0; d <= 4; d++) {
      set.add(num(x, d))
      set.add(num(Math.abs(x), d))
    }
  }
  for (let i = 0; i <= 12; i++) add(i)
  const valueSets = [base, ...s.scenes.map((sc) => sanitize(c, { ...base, ...(sc.values ?? {}) }))]
  for (const v of valueSets) {
    for (const x of Object.values(v)) add(x)
    const m = c.model(v)
    for (const st of m.stages) add(st.start), add(st.end)
    const n = 1500
    for (let i = 0; i <= n; i++)
      for (const r of m.at((m.duration * i) / n).values) {
        if (typeof r.value === 'number') add(r.value)
        else for (const t of String(r.value).match(/[−-]?\d+(\.\d+)?/g) ?? []) add(+t.replace('−', '-'))
      }
  }
  return set
}
const numbersIn = (text: string) => (text.match(/[−-]?\d+(?:\.\d+)?/g) ?? []).map((t) => t.replace('-', '−'))

describe('lesson scripts', () => {
  it('every concept has a valid lesson that compiles: intro first, result last, application and lead present', () => {
    for (const c of concepts) {
      const v = defaults(c)
      const s = buildLesson(c, v)
      expect(lessonScript.safeParse(s).success, c.id).toBe(true)
      expect(s.scenes[0].kind).toBe('intro')
      expect(s.scenes.at(-1)!.kind).toBe('result')
      expect(c.lead, c.id).toBeTruthy()
      expect(c.application, c.id).toBeTruthy()
      const tl = compile(c, v)
      expect(tl.duration, c.id).toBeGreaterThan(10)
      let t = 0
      for (const sc of tl.scenes) {
        expect(sc.start).toBeCloseTo(t, 9)
        expect(sc.end).toBeGreaterThan(sc.start)
        for (const x of sc.sentences) {
          expect(x.start).toBeGreaterThanOrEqual(sc.start)
          expect(x.end).toBeLessThanOrEqual(sc.end)
        }
        t = sc.end
      }
      for (const q of tl.cues) expect(q.at).toBeLessThanOrEqual(tl.duration)
    }
  })

  it('the five demonstrations have hand-written lessons', () => {
    for (const id of flagship) expect(authored(id), id).toBe(true)
    expect(Object.keys(builders).sort()).toEqual([...flagship].sort())
  })

  it('narration never states a number the model did not produce (all detail levels)', () => {
    for (const id of flagship) {
      const c = byId(id)!
      const v = defaults(c)
      const s = buildLesson(c, v)
      const known = knownNumbers(c, s, v)
      const texts = [s.lead, s.question, s.result, s.application, s.summary, ...s.scenes.flatMap((sc) => details.map((d) => narrationFor(sc, d)))]
      for (const text of texts) for (const n of numbersIn(text)) expect(known.has(n) || known.has(n.replace('−', '')), `${id}: "${n}" in "${text}"`).toBe(true)
    }
    // Samples every model densely (thousands of frames per concept): about 2 s idle, much more on a loaded machine.
  }, 30_000)

  it('narration follows the parameters: changing them changes the spoken values', () => {
    const c = byId('projectile')!
    const a = buildLesson(c, defaults(c))
    const v = sanitize(c, { ...defaults(c), v0: 25, angle: 40 })
    const b = buildLesson(c, v)
    const range = read(c.model(v).at(c.model(v).duration), 'Range R')
    expect(narrationFor(b.scenes.at(-1)!, 'standard')).toContain(num(range))
    expect(narrationFor(b.scenes.at(-1)!, 'standard')).not.toEqual(narrationFor(a.scenes.at(-1)!, 'standard'))
  })

  it('spoken narration never contains symbols, LaTeX or units as letters', () => {
    for (const id of flagship) {
      const c = byId(id)!
      const s = buildLesson(c, defaults(c))
      for (const sc of s.scenes)
        for (const d of details) {
          const spoken = textToSpeech(narrationFor(sc, d))
          expect(spoken, `${id}/${sc.id}`).not.toMatch(/[\\{}^_$=√θπ²³°′·×−≈→]/)
          expect(spoken).not.toMatch(/\d\s?(m\/s|m\b|s\b|J\b)/)
        }
    }
  })

  it('derivative formulas agree with the model slope for every function', () => {
    const c = byId('derivative')!
    derivativeForms.forEach((form, fn) => {
      for (const x0 of [-1.5, 0.5, 1.2]) {
        const v = sanitize(c, { ...defaults(c), fn, x0 })
        const m = c.model(v)
        const tan = m.stages.find((s) => s.id === 'tangent')!
        const slope = read(m.at((tan.start + tan.end) / 2), 'Tangent slope f′(x)')
        const x = read(m.at((tan.start + tan.end) / 2), 'x')
        const d = [2 * x, 3 * x * x - 3, Math.cos(x), 0.5 * Math.exp(x)][fn]
        expect(slope, form.d).toBeCloseTo(d, 6)
      }
    })
  })
})

describe('lesson scenes show what they say', () => {
  const at = (tl: LessonTimeline, id: string, k = 1) => {
    const s = tl.scenes.find((x) => x.id === id)!
    return stateAt(tl, s.start + (s.end - s.start) * k - 1e-6)
  }
  it('projectile apex: vertical velocity is zero while the narrator says so', () => {
    const c = byId('projectile')!
    const tl = compile(c, defaults(c))
    expect(Math.abs(read(at(tl, 'apex', 0.5).frame, 'v_y'))).toBeLessThan(0.02)
    expect(read(at(tl, 'landing').frame, 'y')).toBeLessThan(0.05)
  })
  it('pendulum: equilibrium at rest, fastest at the bottom, momentarily still at the turning point', () => {
    const c = byId('pendulum')!
    const tl = compile(c, defaults(c))
    expect(Math.abs(read(at(tl, 'equilibrium', 0.5).frame, 'θ'))).toBeLessThan(0.5)
    const bottom = at(tl, 'velocity').frame
    expect(Math.abs(read(bottom, 'θ'))).toBeLessThan(0.3)
    expect(read(bottom, 'speed v = L|ω|')).toBeGreaterThan(3)
    expect(Math.abs(read(at(tl, 'turning').frame, "ω = θ'"))).toBeLessThan(0.02)
    // Slow motion for the fast part of the swing.
    expect(tl.scenes.find((s) => s.id === 'velocity')!.playSeconds).toBeGreaterThan(2)
  })
  it('matrix lesson shows scaling, rotation and shear with their own matrices', () => {
    const c = byId('matrix-3d')!
    const tl = compile(c, defaults(c))
    const det = (id: string) => read(at(tl, id).frame, 'det M(t)')
    expect(det('scaling')).toBeCloseTo(1.5 * 1 * 0.6, 6)
    expect(det('rotation')).toBeCloseTo(1, 6)
    expect(det('shear')).toBeCloseTo(1, 6)
    for (const id of ['scaling', 'rotation', 'shear']) expect(tl.scenes.find((s) => s.id === id)!.formula).toMatch(/bmatrix/)
  })
  it('riemann: the refined sum approaches the exact integral', () => {
    const c = byId('riemann')!
    const tl = compile(c, defaults(c))
    const f = at(tl, 'refine').frame
    expect(Math.abs(read(f, 'Approximate sum Sₙ') - read(f, 'Exact integral F(b) − F(a)'))).toBeLessThan(0.07)
  })
  it('short videos skip optional scenes', () => {
    for (const id of flagship) {
      const c = byId(id)!
      const full = compile(c, defaults(c))
      const short = compile(c, defaults(c), 'standard', true)
      expect(short.scenes.every((s) => !s.optional)).toBe(true)
      expect(short.duration).toBeLessThanOrEqual(full.duration)
    }
  })
})

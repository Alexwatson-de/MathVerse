// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { concepts } from '../../src/concepts/registry'
import { categories, defaults, sanitize, type Concept, type Values } from '../../src/concepts/types'
import { random } from '../../src/animations/timeline'
import { finiteTransforms, mount, snapshot, times } from './harness'

function randomValues(c: Concept, seed: number): Values {
  const r = random(seed)
  const v: Values = {}
  for (const p of c.params) {
    if (p.options) v[p.key] = Math.floor(r() * p.options.length)
    else v[p.key] = p.min + Math.round((r() * (p.max - p.min)) / p.step) * p.step
  }
  return sanitize(c, v)
}
const text = (f: { values: unknown; tex?: string; note?: string }) => JSON.stringify([f.values, f.tex, f.note])

describe('concept registry', () => {
  it('has a library across every category and phase', () => {
    expect(concepts.length).toBeGreaterThanOrEqual(2)
    for (const c of concepts) expect(categories).toContain(c.category)
  })
})

describe.each(concepts.map((c) => [c.id, c] as const))('%s', (_id, c) => {
  it('declares valid parameters, views and metadata', () => {
    expect(c.title.length).toBeGreaterThan(3)
    expect(c.formula.length).toBeGreaterThan(0)
    expect(c.expected.length).toBeGreaterThan(0)
    expect(c.views.default).toBeDefined()
    const keys = new Set<string>()
    for (const p of c.params) {
      expect(keys.has(p.key), p.key).toBe(false)
      keys.add(p.key)
      expect(p.step).toBeGreaterThan(0)
      if (p.options) expect(p.value).toBeLessThan(p.options.length)
      else {
        expect(p.min).toBeLessThan(p.max)
        expect(p.value).toBeGreaterThanOrEqual(p.min)
        expect(p.value).toBeLessThanOrEqual(p.max)
      }
    }
    for (const k of c.rebuild ?? []) expect(keys.has(k), `rebuild key ${k}`).toBe(true)
  })

  it('sanitizes untrusted values', () => {
    const v = sanitize(c, { ...Object.fromEntries(c.params.map((p) => [p.key, 1e9])), unknown: 4, __proto__: 1 })
    for (const p of c.params) expect(v[p.key]).toBeLessThanOrEqual(p.options ? p.options.length - 1 : p.max)
    expect('unknown' in v).toBe(false)
    expect(sanitize(c, 'bad')).toEqual(defaults(c))
  })

  for (const seed of [0, 1, 2, 3]) {
    const values = seed ? randomValues(c, seed * 7919) : defaults(c)
    const label = seed ? `random parameters #${seed}` : 'default parameters'
    it(`${label}: contiguous stages with three explanation levels`, () => {
      const m = c.model(values)
      expect(m.duration).toBeGreaterThan(0)
      expect(m.duration).toBeLessThanOrEqual(600)
      expect(m.stages.length).toBeGreaterThan(0)
      expect(m.stages[0].start).toBe(0)
      const ids = new Set<string>()
      m.stages.forEach((s, i) => {
        expect(ids.has(s.id), s.id).toBe(false)
        ids.add(s.id)
        if (i) expect(s.start).toBeCloseTo(m.stages[i - 1].end, 9)
        expect(s.end).toBeGreaterThanOrEqual(s.start)
        for (const k of ['simple', 'math', 'advanced'] as const) expect(s[k].length, `${s.id}.${k}`).toBeGreaterThan(20)
        if (s.view) expect(c.views[s.view], `${s.id} view ${s.view}`).toBeDefined()
      })
      expect(m.stages.at(-1)!.end).toBeCloseTo(m.duration, 6)
      for (const chart of m.charts ?? []) for (const s of chart.series) expect(s.points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)).length).toBeGreaterThan(1)
    })

    it(`${label}: frames are pure functions of time`, () => {
      const m = c.model(values)
      const ts = times(m.duration, 30)
      const forward = ts.map((t) => text(m.at(t)))
      const r = random(seed + 11)
      const order = ts.map((t, i) => [t, i] as const).sort(() => r() - 0.5)
      for (const [t, i] of order) expect(text(m.at(t))).toBe(forward[i])
      for (const t of ts)
        for (const v of m.at(t).values) {
          expect(['number', 'string']).toContain(typeof v.value)
          expect(v.label.length).toBeGreaterThan(0)
        }
      expect(text(c.model(values).at(m.duration / 3))).toBe(text(m.at(m.duration / 3)))
    })

    it(`${label}: scene updates, scrubs reproducibly and releases resources`, () => {
      const a = mount(c, values)
      const ts = times(a.model.duration, 16)
      for (const t of ts) {
        a.update(t, { helpers: t % 2 < 1, labels: t % 3 < 1.5 })
        expect(finiteTransforms(a.kit.root), `t=${t}`).toEqual([])
      }
      const after = a.kit.stats()
      for (const t of ts.slice().reverse()) a.update(t)
      expect(a.kit.stats()).toEqual(after)
      const target = a.model.duration * 0.618
      a.update(a.model.duration)
      a.update(0)
      a.update(target)
      const scrubbed = snapshot(a.kit.root)
      const b = mount(c, values)
      b.update(target)
      expect(scrubbed).toEqual(snapshot(b.kit.root))
      a.dispose()
      b.dispose()
      expect(a.host.world.children.length).toBe(0)
      expect(a.kit.stats().geometries).toBe(0)
    })
  }
})

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { interpret, interpretWithModel } from '../../src/explorer/intent'
import { readLink, writeLink } from '../../src/explorer/Explorer'
import { byId, concepts } from '../../src/concepts/registry'
import { defaults } from '../../src/concepts/types'
import { paths, position } from '../../src/concepts/paths'

describe('rule-based scene requests (no AI)', () => {
  it('maps the four example requests from the brief to verified templates', () => {
    const car = interpret('Explain how a derivative works using a moving car.')
    expect(car?.concept.id).toBe('motion-derivatives')

    const sphere = interpret('Show me why the area of a sphere depends on its radius squared.')
    expect(sphere?.concept.id).toBe('solids-lab')
    expect(sphere!.concept.params.find((p) => p.key === 'solid')!.options![sphere!.values.solid]).toBe('Sphere')

    const cross = interpret('Create a 3D explanation of the cross product.')
    expect(cross?.concept.id).toBe('vector-operations')
    expect(cross!.concept.params.find((p) => p.key === 'op')!.options![cross!.values.op]).toBe('Cross product')

    const pendulum = interpret('Show how a pendulum behaves when its length is doubled.')
    expect(pendulum?.concept.id).toBe('pendulum')
    expect(pendulum!.values.L).toBeCloseTo(defaults(byId('pendulum')!).L * 2, 6)
    expect(pendulum!.changes.join(' ')).toMatch(/doubled/)
  })

  it('reads explicit numbers and clamps them to the supported range', () => {
    const r = interpret('projectile with launch speed 25 and launch angle 30')
    expect(r?.concept.id).toBe('projectile')
    expect(r!.values.v0).toBe(25)
    expect(r!.values.angle).toBe(30)
    const big = interpret('pendulum with length 900')
    expect(big!.values.L).toBe(byId('pendulum')!.params.find((p) => p.key === 'L')!.max)
    expect(big!.changes.join(' ')).toMatch(/limited/)
  })

  it('compares rather than overwrites when a template has a comparison slot', () => {
    const r = interpret('projectile: what if the launch speed is doubled?')
    expect(r!.values.compare).toBe(1)
    expect(r!.values.v0b).toBeCloseTo(Math.min(40, defaults(byId('projectile')!).v0 * 2), 6)
  })

  it('finds a template for each subject and refuses unrelated requests', () => {
    const cases: [string, string][] = [
      ['riemann sum rectangles under a curve', 'riemann'],
      ['rotate a curve to make a solid of revolution', 'solid-of-revolution'],
      ['eigenvectors of a matrix', 'eigenvectors'],
      ['slice a cone to get an ellipse', 'conic-sections'],
      ['galton board bell curve', 'galton-board'],
      ['damped spring oscillation', 'spring-mass'],
      ['electric field of a dipole', 'electric-field'],
      ['fourier series square wave harmonics', 'fourier-series'],
      ['4d hypercube tesseract', 'tesseract'],
      ['pythagoras theorem proof', 'pythagoras'],
    ]
    for (const [q, id] of cases) expect(interpret(q)?.concept.id, q).toBe(id)
    expect(interpret('bake a chocolate cake')).toBeNull()
    expect(interpret('')).toBeNull()
  })
})

describe('local model scene configuration', () => {
  afterEach(() => vi.unstubAllGlobals())
  const reply = (content: string) => vi.fn(async () => new Response(JSON.stringify({ message: { content } }), { status: 200 }))

  it('accepts only catalogued ids and validates parameters', async () => {
    const fetch = reply('Sure! {"concept":"pendulum","values":{"L":1e6,"evil":3,"model":2},"explanation":"Doubled length."}')
    vi.stubGlobal('fetch', fetch)
    const r = await interpretWithModel('http://localhost:11434', 'local', 'pendulum longer', new AbortController().signal)
    expect(r!.concept.id).toBe('pendulum')
    expect(r!.values.L).toBe(byId('pendulum')!.params.find((p) => p.key === 'L')!.max)
    expect(r!.values.model).toBe(2)
    expect(r!.changes.join(' ')).toMatch(/limited/)
    expect(r!.changes.join(' ')).toMatch(/Ignored unknown parameters: evil/)
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.messages[1].content).toBe('pendulum longer')
    expect(body.format).toBe('json')
  })

  it('returns null for unknown templates and rejects malformed replies', async () => {
    vi.stubGlobal('fetch', reply('{"concept":"rocket-science","values":{}}'))
    expect(await interpretWithModel('http://127.0.0.1:11434', 'm', 'x', new AbortController().signal)).toBeNull()
    vi.stubGlobal('fetch', reply('{"concept": 5}'))
    await expect(interpretWithModel('http://127.0.0.1:11434', 'm', 'x', new AbortController().signal)).rejects.toThrow(/format/)
  })

  it('never contacts non-local hosts', async () => {
    const fetch = reply('{}')
    vi.stubGlobal('fetch', fetch)
    await expect(interpretWithModel('https://api.example.com', 'm', 'x', new AbortController().signal)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('deep links and guided paths', () => {
  it('round-trips concept, parameters and time, sanitizing untrusted input', () => {
    const c = byId('pendulum')!
    const v = { ...defaults(c), L: 2 }
    expect(readLink(writeLink(c, v, 4.5))).toEqual({ id: 'pendulum', values: v, t: 4.5 })
    const hostile = readLink('#concept=pendulum&L=1e99&t=-3&__proto__=1')!
    expect(hostile.values.L).toBe(c.params.find((p) => p.key === 'L')!.max)
    expect(hostile.t).toBeUndefined()
    expect(readLink('#concept=nope')).toBeNull()
    // No time in the link: start at the beginning and autoplay rather than pausing at t = 0.
    expect(readLink('#concept=pendulum')!.t).toBeUndefined()
    expect(readLink('#concept=pendulum&t=0')!.t).toBe(0)
  })

  it('every guided path step exists and positions are consistent', () => {
    for (const p of paths()) {
      expect(p.concepts.length).toBe(p.steps.length)
      p.concepts.forEach((c, i) => {
        const at = position(c.id, p.id)!
        expect(at.index).toBe(i)
        expect(at.next?.id).toBe(p.concepts[i + 1]?.id)
      })
    }
    expect(new Set(concepts.map((c) => c.category)).size).toBe(12)
  })
})

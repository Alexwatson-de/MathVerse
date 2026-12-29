import { test, expect } from 'vitest'
import { assemble, terms, solve } from '../src/engine/transform'
import { csvPoints, fresh, equation, schema } from '../src/project'
import { parsePlots } from '../src/engine/parser'
import { makePath, mapping, pathFor } from '../src/engine/plot'
import { localEndpoint, contextFor } from '../src/engine/tutor'
import { renderAudio, spectrum, wav, wave } from '../src/engine/audio'
const graph = (s: string) => parsePlots([equation(s)], {})[0]
const m = mapping(fresh().bounds, 800, 500)
test('surgery keeps nested groups and operators, removes individual terms', () => {
  const parts = terms('x^2-(3*x-4)+2*(x+1)')
  expect(parts).toHaveLength(4)
  expect(graph(assemble(parts)).value(3)).toBe(12)
  parts[1].enabled = false
  expect(graph(assemble(parts)).value(3)).toBe(21)
  parts[2].scale = -0.5
  expect(graph(assemble(parts)).value(3)).toBe(15)
})
test('equality-preserving steps, rational roots, impossible equations', () => {
  expect(
    solve('2x + 5 = 15')
      .steps.map((s) => s.tex)
      .at(-1),
  ).toBe('x=5')
  expect(solve('3(x-2)=7x+1').solution).toBe(-7 / 4)
  expect(solve('4x=3x+1').balance).toBe(4)
  expect(solve('2x=2x+1').solution).toBeUndefined()
  expect(() => solve('x^2=4')).toThrow()
})
test('WAV is mono PCM with bounded nonzero signal and known spectral lines', async () => {
  const v = { shape: 'Sine', multiple: 1, level: 1, phase: 0, terms: 3 },
    s = renderAudio([v], 440, 10)
  expect(Math.max(...s)).toBeLessThan(0.081)
  expect(Math.max(...s)).toBeGreaterThan(0.04)
  const buf = await wav(s).arrayBuffer()
  expect(new DataView(buf).getUint32(24, true)).toBe(48000)
  expect(buf.byteLength).toBe(96044)
  const a = spectrum((t) => wave({ ...v, shape: 'Fourier square' }, t))
  expect(a[0]).toBeCloseTo(4 / Math.PI, 10)
  expect(a[2]).toBeCloseTo(4 / (3 * Math.PI), 10)
  expect(a[6]).toBeCloseTo(0, 10)
})
test('loopback only, context constrained to selected function', () => {
  expect(localEndpoint('http://localhost:11434')).toBe('http://localhost:11434/api/chat')
  for (const host of ['http://localhost.example', 'https://example.com', 'http://127.0.0.1:11434/extra'])
    expect(() => localEndpoint(host)).toThrow()
  expect(JSON.parse(contextFor(graph('y=x^2-4'), -5, 5)).graphEstimates.firstZeros).toEqual([-2, 2])
})
test('project data round trip and rejection of malformed files', () => {
  const p = fresh()
  expect(schema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p)
  expect(() => schema.parse({ ...p, bounds: { ...p.bounds, xmin: 20 } })).toThrow()
  expect(csvPoints('x,y\n1,2\n3,4')).toEqual([
    [1, 2],
    [3, 4],
  ])
  expect(() => csvPoints('3,')).toThrow()
})
test('curve samples break at a pole, contour and half-plane have geometry', () => {
  const d = pathFor(m, (t) => [t, 1 / (t - 1.3)], -5, 5, 107)
  expect(d.split('M').length).toBeGreaterThan(2)
  expect(makePath(graph('x^2+y^2=9'), m).d.length).toBeGreaterThan(80)
  expect(makePath(graph('y>x^2'), m).fill.length).toBeGreaterThan(50)
})
import { suggest } from '../src/engine/commands'
test('commands recommend workspaces without model inference', () => {
  for (const [text, mode] of [
    ['A = pi*r^2', 'geometry'],
    ['Find the volume of a sphere with radius 5.', '3d'],
    ['2x+5=15', 'surgery'],
    ['A=[[2,1],[0,1]]', 'linear'],
    ['dy/dx=2x', 'ode'],
    ['integral(x^2, x)', 'calculus'],
    ['Show the derivative of x squared.', 'calculus'],
    ['lim(x -> 2) (x^2 - 4)/(x - 2)', 'calculus'],
  ])
    expect(suggest(equation(text))?.mode, text).toBe(mode)
  expect(suggest(equation('integral(x+, x)'))).toBeUndefined()
})

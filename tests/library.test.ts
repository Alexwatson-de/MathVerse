import { expect, it } from 'vitest'
import { renderToString } from 'katex'
import { parsePlots } from '../src/engine/parser'
import { equation } from '../src/project'
import { grade, lessons } from '../src/studios/libraryData'

it.each(lessons)('$title has valid notation, links and practice', (l) => {
  for (const tex of [l.tex, l.example]) renderToString(tex, { strict: 'error', throwOnError: true })
  for (const id of [l.id, l.related]) expect(lessons.filter((x) => x.id === id)).toHaveLength(1)
  expect(l.related).not.toBe(l.id)
  if (!l.demo.includes('='))
    expect(['statistics', 'linear', 'geometry', 'physics', 'ode', 'calculus', '3d']).toContain(l.demo)
  const [, answer, hint, solution] = l.practice
  expect(hint && solution).toBeTruthy()
  expect(grade(String(answer), answer)).toBe('correct')
  expect(grade(String(answer + 1), answer)).toBe('retry')
})

it('plots all examples together without named functions or parameters', () => {
  const graphs = lessons.map((l) => l.demo).filter((x) => x.includes('='))
  expect(graphs.length).toBeGreaterThan(0)
  for (const plot of parsePlots(graphs.map(equation), {})) {
    expect(plot.text).toMatch(/^(y=|x\^2\+y\^2=)/)
    expect(['cartesian', 'implicit']).toContain(plot.kind)
    expect(plot.params).toEqual([])
  }
})

it('accepts equivalent fractions and rejects malformed input', () => {
  expect(grade(' −6 / 8 ', -0.75)).toBe('correct')
  for (const input of ['', '1/0', '2/3/4', '0x0', 'NaN', '2+2']) expect(grade(input, 0)).toBe('invalid')
})

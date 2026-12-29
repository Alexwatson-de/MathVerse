import { expect, it } from 'vitest'
import { parsePlots } from '../src/engine/parser'
import { ripple, rippleText, shapes, solid, tangent, tesseract } from '../src/studios/spaceMath'
import { mesh } from '../src/studios/spaceDraw'

const pi = Math.PI
it.each(shapes)('%s: section integrates to volume', (name) => {
  const cut = (t: number) => solid(name, 2, 6, 4, 3, t)
  const mid = cut(0.5),
    i = shapes.indexOf(name)
  expect(mid.area).toBeCloseTo([16 * pi, 2 * pi * (2 + Math.sqrt(40)), 32 * pi, 108, 32 * pi * pi][i])
  expect(mid.section).toBeCloseTo([4 * pi, pi, 4 * pi, 12, 32 * pi][i])
  expect(cut(1).section).toBeCloseTo([0, 0, 4 * pi, 12, 0][i])
  let sum = 0
  for (let j = 0; j < 4096; j++) sum += cut((j + 0.5) / 4096).section
  expect((sum * (cut(1).z - cut(0).z)) / 4096).toBeCloseTo(mid.volume, 2)
})
it('matches the editable ripple and skips undefined samples', () => {
  const [q] = parsePlots(
    [{ text: rippleText, id: 'q', group: '', name: '', visible: true, color: '#ffffff' }],
    {},
  )
  expect(q.kind).toBe('surface')
  expect(q.value(-0.6, 2)).toBeCloseTo(ripple(-0.6, 2))
  expect(mesh((x) => Math.sqrt(x)).low).toBe(0)
  expect(mesh(() => Infinity).high).toBe(-Infinity)
})
it('estimates partial derivatives, not across corners', () => {
  const p = tangent((x, y) => x * x - 3 * y, 2, 1)
  expect(p?.dx).toBeCloseTo(4)
  expect(p?.dy).toBeCloseTo(-3)
  expect(tangent(Math.abs, 0, 0)).toBeUndefined()
})
it('projects two concentric cubes at zero rotation', () => {
  expect(tesseract(0)[0]).toEqual([-1.5, -1.5, -1.5])
  expect(tesseract(0)[8]).toEqual([-3, -3, -3])
})

import { expect, it } from 'vitest'
import type { Point } from '../src/engine/types'
import { analyze, apply, circumcenter, mul, points, polygon, project } from '../src/studios/lg'

it('maps, inverts and solves a nonsymmetric system', () => {
  const a: Point[] = [
      [1, 2],
      [3, 4],
    ],
    m = analyze(a)
  expect([m.det, m.rank, m.trace]).toEqual([-2, 2, 5])
  expect(m.solve(apply(a, [3, 7]))).toEqual([3, 7])
  m.directions.forEach((v, i) =>
    apply(a, v!).forEach((x, j) => expect(x).toBeCloseTo(mul(v!, m.values[i])[j], 12)),
  )
})
it('distinguishes complex, repeated and scalar eigenspaces', () => {
  expect(
    analyze([
      [0, -1],
      [1, 0],
    ]).imag,
  ).toBe(1)
  expect(
    analyze([
      [1, 1],
      [0, 1],
    ]).directions,
  ).toEqual([[-1, 0]])
  expect(
    analyze([
      [2, 0],
      [0, 2],
    ]).directions,
  ).toEqual([undefined])
})
it('handles singular systems and small nonzero determinants', () => {
  const m = analyze([
    [1, 2],
    [2, 4],
  ])
  expect(m.inverse).toBeUndefined()
  expect(m.solve([3, 6])).toBe('Infinitely many')
  expect(m.solve([3, 7])).toBe('No solution')
  expect(
    analyze([
      [0, 0],
      [0, 0],
    ]).rank,
  ).toBe(0)
  expect(
    analyze([
      [1, 0],
      [0, 1e-14],
    ]).rank,
  ).toBe(2)
})
it('projects onto a line, never onto zero', () => {
  expect(project([4, 2], [1, 1])).toEqual([3, 3])
  expect(project([4, 2], [0, 0])).toBeUndefined()
})
it('measures translated triangles and rejects collinear circumcircles', () => {
  const p: Point[] = [
    [1, 1],
    [4, 1],
    [1, 5],
  ]
  expect(circumcenter(p)).toEqual([2.5, 3])
  expect(polygon(p)).toMatchObject({ area: 6, perimeter: 12, invalid: false })
  expect(
    circumcenter([
      [0, 0],
      [1, 1],
      [2, 2],
    ]),
  ).toBeUndefined()
})
it('retains reflex angles in either winding, rejecting crossed paths', () => {
  const p: Point[] = [
    [0, 0],
    [2, 0],
    [2, 2],
    [1, 1],
    [0, 2],
  ]
  expect(polygon(p).angles[3]).toBe(270)
  expect(polygon(p.reverse()).angles[1]).toBe(270)
  expect(
    polygon([
      [0, 0],
      [3, 2],
      [2, 0],
      [0, 2],
    ]).invalid,
  ).toBe(true)
})
it('rejects invalid or oversized saved data', () => {
  for (const value of [false, '{', '[null]', '[[0,"2"]]', '[[1e309,0]]', '[[1,2],[3,4]]'])
    expect(points(value, 1, [])).toEqual([])
  expect(points('[[1,2]]', 2, [], 2)).toEqual([])
  expect(points('[[1,2]]', 2, [])).toEqual([[1, 2]])
})

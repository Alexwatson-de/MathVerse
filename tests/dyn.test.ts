import { expect, it } from 'vitest'
import { bounded, harmonic, launch, slope, solve, tau, wave } from '../src/studios/dyn'

it('integrates y′ = y both ways, including a partial step', () => {
  const f = slope('y').p.value
  const { points } = solve(f, 0, 1, 0.03, 1)
  expect(points[0][1]).toBeCloseTo(1 / Math.E, 7)
  expect(points.at(-1)![1]).toBeCloseTo(Math.E, 7)
  expect(solve(f, 0, 1, 0.5, 1, true).points.at(-1)).toEqual([1, 2.25])
  expect(slope('x-y').p.value(3, 2)).toBe(1)
})

it('rejects unknown parameters, malformed inputs and singular stages', () => {
  for (const bad of ['a*x', 'sin(', '']) expect(slope(bad).error).toBeTruthy()
  expect(bounded('1', 2, 0, 3)).toBe(2)
  expect(solve(slope('1/x').p.value, -0.5, 0, 1, 1).points).toHaveLength(2)
  expect(solve(() => 1, 0, 1, 0, 10).warning).toBeTruthy()
})

it('matches level-ground range and free fall', () => {
  expect(launch(20, 45, 0, 10).range).toBeCloseTo(40)
  const drop = launch(0, 0, 20, 10)
  expect(drop.duration).toBe(2)
  expect(drop.at(2)).toEqual({ x: 0, y: 0, speed: 20 })
})

it('conserves oscillator energy per unit mass', () => {
  const { x, v } = harmonic(2, 3, 0.71)
  expect((v * v + 9 * x * x) / 2).toBeCloseTo(18)
})

it('keeps standing nodes fixed while a traveling crest advances', () => {
  expect(wave(Math.PI, 0.7, true)).toBeCloseTo(0)
  expect(wave(tau / 4 + 0.7, 0.7, false)).toBeCloseTo(1)
})

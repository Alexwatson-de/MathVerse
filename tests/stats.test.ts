import { expect, it } from 'vitest'
import { binomial, describe, fit, histogram, normalCDF, parseData, poisson } from '../src/studios/stats'

it('reads lists and quoted CSV with a header', () => {
  expect(parseData('1, .5, -2e2')).toEqual({ x: [1, 0.5, -200], y: [] })
  expect(parseData('time,score\r\n"2",4\n3,6', true)).toEqual({ x: [2, 3], y: [4, 6] })
  expect(typeof parseData('x,y\n1', true)).toBe('string')
})
it.each(['', '1,\n2,3', '1,2\n3', '0x10', '1e999', '1e-400', 'NaN', '1\n'.repeat(2001)])(
  'rejects malformed or oversized samples',
  (s) => expect(typeof parseData(s)).toBe('string'),
)
it('uses interpolated quartiles and sample variance', () => {
  expect(describe([3, 1, 2, 4])).toMatchObject({
    median: 2.5,
    q1: 1.75,
    q3: 3.25,
    mean: 2.5,
    variance: 5 / 3,
  })
  expect(describe([3]).variance).toBeNaN()
  expect(describe([1e12, 3e-6, -1e12]).mean).toBeCloseTo(1e-6, 14)
})
it('distinguishes a flat line from a vertical one', () => {
  const x = describe([1, 2, 3]),
    y = describe([5, 5, 5])
  expect(fit(y, x)).toBeNull()
  expect(fit(x, y)).toMatchObject({ slope: 0, r: NaN })
  expect(fit(x, describe([4, 2, 0]))).toMatchObject({ slope: -2, intercept: 6 })
  expect(describe([1e12, 1e12 - 1, 1e12 - 2]).variance).toBe(1)
})
it('counts the maximum once', () => {
  expect(histogram([-1, 0, 1], 2)).toEqual([1, 2])
  expect(histogram([0.1, 0.3, 0.5], 2)).toEqual([1, 2])
  expect(histogram([5, 5], 8)).toEqual([2])
})
it('preserves normal tails', () => {
  expect(normalCDF(1.96)).toBeCloseTo(0.975002104852, 11)
  expect(normalCDF(-8) / 6.22096057427e-16).toBeCloseTo(1, 10)
})
it('normalizes probability mass, including deterministic outcomes', () => {
  expect(binomial(2, 0.5)).toEqual([0.25, 0.5, 0.25])
  expect(binomial(1, 1)).toEqual([0, 1])
  expect(binomial(1, 0)).toEqual([1, 0])
  expect(poisson(2)[2]).toBeCloseTo(2 * Math.exp(-2), 12)
  for (const mass of [poisson(20), binomial(60, 0.97)])
    expect(mass.reduce((a, b) => a + b)).toBeCloseTo(1, 12)
})

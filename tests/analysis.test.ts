import { describe, expect, it, vi } from 'vitest'
import { renderToString } from 'katex'
import { parse } from 'mathjs'
import { analyze, approach, derivative, integrate, riemann, type Fn } from '../src/engine/analysis'
import { compute, type Symbolic } from '../src/engine/symbolic'

const pi = Math.PI

function close(actual: number[], expected: number[], digits = 8) {
  expect(actual).toHaveLength(expected.length)
  expected.forEach((x, i) => expect(actual[i]).toBeCloseTo(x, digits))
}

describe('analysis on a finite window', () => {
  it('finds the three zeros and both turns of a cubic in order', () => {
    const r = analyze((x) => x ** 3 - 3 * x, -2, 2)
    close(r.roots, [-Math.sqrt(3), 0, Math.sqrt(3)], 12)
    close(r.maxima.flat(), [-1, 2], 7)
    close(r.minima.flat(), [1, -2], 7)
    expect(r.range).toEqual([-2, 2])
    expect(r.gaps).toBe(false)
    expect(r.intercept).toBe(0)
  })

  it('includes endpoint roots without listing endpoints as local turns', () => {
    const r = analyze(Math.sin, -pi, pi)
    close(r.roots, [-pi, 0, pi])
    close(r.maxima.flat(), [pi / 2, 1])
    close(r.minima.flat(), [-pi / 2, -1])
    expect(r.range).toEqual([-1, 1])
  })

  it('refines touching roots, corners and the range between samples', () => {
    const a = Math.SQRT2
    for (const f of [(x: number) => (x - a) ** 4, (x: number) => Math.abs(x - a)]) {
      const r = analyze(f, 1, 3)
      close(r.roots, [a], 10)
      close(r.minima.flat(), [a, 0], 10)
      expect(r.range?.[0]).toBeCloseTo(0, 12)
      expect(r.intercept).toBeCloseTo(f(0), 12)
      expect(r.gaps).toBe(false)
    }
    expect(analyze((x) => (x - a) ** 2 + 1e-12, 1, 3).roots).toEqual([])
  })

  it('resolves a close root pair around a single sampled turn', () => {
    const r = analyze((x) => 1e-18 * ((x - 0.1234) ** 2 - 1e-10), -1, 1)
    close(r.roots, [0.12339, 0.12341], 11)
  })

  it('does not invent isolated roots or turns on flat intervals', () => {
    for (const c of [0, 1e-25, 4]) {
      expect(analyze(() => c, -1, 1)).toEqual({
        roots: [],
        minima: [],
        maxima: [],
        range: [c, c],
        gaps: false,
        intercept: c,
      })
    }
  })

  it('does not count vertical asymptotes as zeros or extrema', () => {
    const r = analyze(Math.tan, -4, 4)
    close(r.roots, [-pi, 0, pi])
    expect(r.gaps).toBe(true)
    expect(r.maxima.concat(r.minima)).toEqual([])
    for (const n of [1, 2]) {
      const pole = analyze((x) => 1 / (x - 0.12345) ** n, -2, 2)
      expect(pole).toMatchObject({ gaps: true, roots: [], maxima: [], minima: [] })
    }
  })

  it('distinguishes jumps from steep continuous crossings and handles missing domains', () => {
    expect(analyze((x) => (x < 0.1 ? -1 : 1), -1, 1)).toMatchObject({ gaps: true, roots: [] })
    expect(analyze(Math.sign, -1, 1).gaps).toBe(true)
    const steep = analyze((x) => 1e20 * (x - 0.1), -1, 1)
    expect(steep.gaps).toBe(false)
    close(steep.roots, [0.1])
    expect(analyze(Math.sqrt, -2, 4)).toMatchObject({ gaps: true, roots: [0], range: [0, 2] })
    expect(analyze(Math.log, -3, -1)).toMatchObject({ gaps: true, range: null, intercept: null })
    expect(analyze((x) => 1 / x, -1, 2)).toMatchObject({ gaps: true, roots: [], intercept: null })
  })
})

describe('two-sided derivatives', () => {
  const cases: [string, Fn, number, number, number][] = [
    ['quartic', (x) => x ** 4 - 3 * x + 9, 2, 29, 48],
    ['sine at a maximum', Math.sin, pi / 2, 0, -1],
    ['large argument', Math.sin, 1e6, Math.cos(1e6), -Math.sin(1e6)],
    ['logarithm', Math.log, 0.125, 8, -64],
    ['chain rule', (x) => Math.exp(-x * x), 1, -2 / Math.E, 2 / Math.E],
    ['product rule', (x) => x * Math.sin(x), pi, -pi, -2],
    ['reciprocal', (x) => 1 / x, -2, -0.25, -0.25],
  ]
  it.each(cases)('%s', (_, f, x, first, second) => {
    expect(derivative(f, x)).toBeCloseTo(first, 8)
    expect(derivative(f, x, 2)).toBeCloseTo(second, 7)
  })

  it('does not accept symmetry as proof of differentiability', () => {
    expect(derivative(Math.abs, 0)).toBeNaN()
    expect(derivative(Math.sqrt, 0)).toBeNaN()
    expect(derivative((x) => x * Math.abs(x), 0, 2)).toBeNaN()
    expect(derivative((x) => (x === 0 ? 1 : x), 0)).toBeNaN()
    expect(derivative((x) => 1 / x, 0)).toBeNaN()
    expect(derivative(Math.sin, 0, 3)).toBeNaN()
  })
})

describe('definite integrals', () => {
  const cases: [string, Fn, number, number, number][] = [
    ['sine', Math.sin, 0, pi, 2],
    ['reversed exponential', Math.exp, 1, 0, 1 - Math.E],
    ['Gaussian', (x) => Math.exp(-x * x), -2, 2, 1.764162781524843],
    ['arctangent', (x) => 1 / (1 + x * x), -1, 1, pi / 2],
    ['square-root endpoint', Math.sqrt, 0, 1, 2 / 3],
    ['unit semicircle', (x) => Math.sqrt(1 - x * x), -1, 1, pi / 2],
    ['off-grid corner', (x) => Math.abs(x - 0.1234), 0, 1, (0.1234 ** 2 + 0.8766 ** 2) / 2],
    ['periodic function aliased on dyadic grids', (x) => Math.sin(128 * pi * x) ** 2, 0, 1, 0.5],
    ['zero width', Math.cos, 2, 2, 0],
  ]
  it.each(cases)('%s', (_, f, a, b, reference) => {
    expect(integrate(f, a, b)).toBeCloseTo(reference, 9)
  })

  it('rejects poles, undefined samples and unresolved jumps, not just infinite sums', () => {
    expect(integrate((x) => 1 / x, -1, 1)).toBeNaN()
    expect(integrate((x) => 1 / (x - 0.12345), 0, 1)).toBeNaN()
    expect(integrate((x) => 1 / (x - 0.12345) ** 2, 0, 1)).toBeNaN()
    expect(integrate(Math.tan, 0, pi)).toBeNaN()
    expect(integrate((x) => 1 / Math.sqrt(x), 0, 1)).toBeNaN()
    expect(integrate((x) => (x < 0.37 ? -1 : 1), 0, 1)).toBeNaN()
    expect(
      integrate(
        (x) => {
          if (x < 0) throw new Error()
          return x
        },
        -1,
        1,
      ),
    ).toBeNaN()
    expect(integrate(Math.exp, -Infinity, 0)).toBeNaN()
  })

  it('does not return an unconverged high-frequency approximation', () => {
    let calls = 0
    expect(
      integrate(
        (x) => {
          calls++
          return Math.sin(1e8 * x)
        },
        0,
        1,
      ),
    ).toBeNaN()
    expect(calls).toBeLessThan(150000)
  })

  it('does not hide a pole behind absolute tolerance at small scales', () => {
    expect(integrate((x) => 1e-20 / (x - 0.12345), 0, 1)).toBeNaN()
    expect(integrate((x) => 1e-20 / (x - 0.12345) ** 2, 0, 1)).toBeNaN()
    expect(integrate((x) => 1e-20 * Math.sin(x), 0, pi) / 1e-20).toBeCloseTo(2, 9)
  })
})

describe('Riemann sums', () => {
  it('matches finite sums of squares, including orientation', () => {
    const square = (x: number) => x * x
    expect(riemann(square, 0, 1, 4, 'left')).toBe(14 / 64)
    expect(riemann(square, 0, 1, 4, 'right')).toBe(30 / 64)
    expect(riemann(square, 0, 1, 4, 'midpoint')).toBe(21 / 64)
    expect(riemann(square, 0, 1, 4, 'trapezoid')).toBe(22 / 64)
    expect(riemann(square, 1, 0, 4, 'left')).toBe(-30 / 64)
    expect(riemann(square, 1, 0, 4, 'trapezoid')).toBe(-22 / 64)
  })
  it('only evaluates the selected nodes and rejects invalid partitions', () => {
    expect(riemann((x) => 1 / x, 0, 1, 2, 'right')).toBe(1.5)
    expect(riemann((x) => 1 / x, 0, 1, 2, 'left')).toBeNaN()
    for (const n of [0, -1, 0.5, Infinity, NaN]) expect(riemann(Math.sin, 0, 1, n, 'midpoint')).toBeNaN()
  })
})

describe('punctured limits', () => {
  it('estimates removable holes independently of the value at the point', () => {
    const sinc = approach((x) => (x === 0 ? 123 : Math.sin(x) / x), 0)
    close([sinc.left, sinc.right, sinc.estimate!], [1, 1, 1])
    expect(approach((x) => (x ** 2 - 1) / (x - 1), 1).estimate).toBeCloseTo(2, 8)
    expect(approach((x) => (x ** 2 - 9) / (x - 3), 3).estimate).toBeCloseTo(6, 8)
    expect(approach((x) => (Math.exp(x) - 1) / x, 0).estimate).toBeCloseTo(1, 7)
    expect(approach(Math.cbrt, 0).estimate).toBeCloseTo(0, 8)
    expect(approach(() => 1e12, 0).estimate).toBe(1e12)
  })
  it('reports unequal sides, divergent sides and domain boundaries separately', () => {
    expect(approach(Math.sign, 0)).toEqual({ left: -1, right: 1, estimate: null })
    expect(approach((x) => 1e-10 * Math.sign(x), 0).estimate).toBeNull()
    expect(approach((x) => 1 / x, 0)).toEqual({ left: -Infinity, right: Infinity, estimate: null })
    expect(approach((x) => 1 / (x - 1) ** 2, 1)).toEqual({ left: Infinity, right: Infinity, estimate: null })
    expect(approach(Math.log, 0)).toEqual({ left: NaN, right: -Infinity, estimate: null })
    const boundary = approach(Math.sqrt, 0)
    expect(boundary.left).toBeNaN()
    expect(boundary.right).toBeCloseTo(0, 8)
    expect(boundary.estimate).toBeNull()
  })
  it('withholds oscillatory or cancellation-dominated estimates', () => {
    expect(approach((x) => Math.sin(1 / x), 0).estimate).toBeNull()
    expect(approach((x) => Math.cos(pi / x), 0).estimate).toBeNull()
    expect(approach((x) => 1e10 + Math.cos(1 / x), 0).estimate).toBeNull()
    expect(approach((x) => (1 - Math.cos(x)) / x ** 2, 0).estimate).toBeNull()
  })
})

// Use mathjs only to typeset independently supplied reference expressions.
const tex = (expr: string) => parse(expr).toTex({ parenthesis: 'auto' }).replace(/\s+/g, '')
const clean = (s?: string) => s?.replace(/\s+/g, '')

describe('symbolic results', () => {
  it('differentiates and integrates a polynomial with exact coefficients', () => {
    const r = compute('x^3 + 2*x^2 + 5')
    expect(clean(r.first)).toBe(tex('3*x^2 + 4*x'))
    expect(clean(r.second)).toBe(tex('6*x + 4'))
    expect(clean(r.primitive)).toBe(tex('x^4/4 + 2*x^3/3 + 5*x') + '+C')
    expect(clean(compute('(x+1)^2').primitive)).toBe(tex('x^3/3 + x^2 + x') + '+C')
    expect(clean(compute('2*x + 3*x').simplified)).toBe(tex('5*x'))
  })
  it('keeps symbolic parameters constant and uses the product and chain rules', () => {
    const r = compute('a*x^2 + b*x + c')
    expect(clean(r.first)).toBe(tex('2*a*x + b'))
    expect(clean(r.second)).toBe(tex('2*a'))
    expect(clean(r.primitive)).toBe(tex('a*x^3/3 + b*x^2/2 + c*x') + '+C')
    expect(clean(compute('a*sin(b*x)').first)).toBe(tex('a*b*cos(b*x)'))
    expect(clean(compute('sin(x)*cos(x)').first)).toBe(tex('cos(x)^2 - sin(x)^2'))
    expect(clean(compute('sin(x)').second)).toBe(tex('-sin(x)'))
  })
  it('does not cancel holes or collapse fractional powers of squares', () => {
    for (const expr of ['x/x', '0*(1/x)', 'sqrt(x^2)', '(x^2)^0.5', 'x^1.00000000000001']) {
      const r = compute(expr)
      expect(clean(r.simplified)).toBe(tex(expr))
      expect(r.primitive).toBeUndefined()
    }
    expect(compute('(x^2)^0.5').first).not.toBe('1')
    expect(compute('x^1e-17').first).not.toBe('0')
  })
  it('returns renderable KaTeX, including safe errors for unsupported or excessive work', () => {
    for (const expr of ['log(x)', 'x^x', 'exp(-x^2)', 'a*x+b', 'tan(x)', 'abs(x)', '1/x']) {
      const r = compute(expr)
      expect(r.error).toBeUndefined()
      expect(r.first).toBeTruthy()
      expect(r.second).toBeTruthy()
      for (const s of Object.values(r)) expect(() => renderToString(s, { strict: 'error' })).not.toThrow()
    }
    for (const expr of [
      'x=',
      'x=1',
      'foo(x)',
      'x/0',
      'x^100000',
      'x+'.repeat(300) + 'x',
      'sin('.repeat(20) + 'x' + ')'.repeat(20),
    ]) {
      const r = compute(expr)
      expect(r.error).toBeTruthy()
      expect(r.first).toBeUndefined()
      expect(() => renderToString(r.error!, { strict: 'error' })).not.toThrow()
    }
  })
  it('posts the result object directly from the worker handler', async () => {
    const postMessage = vi.fn<(value: Symbolic) => void>()
    const worker = { onmessage: null as null | ((event: MessageEvent<string>) => void), postMessage }
    vi.stubGlobal('self', worker)
    try {
      await import('../src/engine/symbolic.worker')
      worker.onmessage!(new MessageEvent('message', { data: 'x^2' }))
      expect(postMessage).toHaveBeenCalledExactlyOnceWith(compute('x^2'))
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

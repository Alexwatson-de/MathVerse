import { describe, expect, it } from 'vitest'
import { parse } from 'mathjs'
import { renderToString } from 'katex'
import { parsePlots } from '../src/engine/parser'
import type { Equation, Plot, Scope } from '../src/engine/types'

const row = (text: string, index = 0): Equation => ({
  id: String(index),
  text,
  name: `Line ${index}`,
  color: '#2fc',
  group: 'test',
  visible: index !== 0,
})
function plots(lines: string[], scope: Scope = {}) {
  return parsePlots(lines.map(row), scope)
}
function valid(text: string, scope?: Scope) {
  const [plot] = plots([text], scope)
  expect(plot.error, text).toBeUndefined()
  expect(plot.kind).not.toBe('invalid')
  expect(plot.tex.length).toBeGreaterThan(0)
  expect(() => renderToString(plot.tex, { throwOnError: true, strict: 'error' })).not.toThrow()
  return plot
}
function checkExport(plot: Plot, x: number, expected: number) {
  expect(plot.kind).toBe('cartesian')
  expect(plot.value(x)).toBeCloseTo(expected, 10)
  expect(parse(plot.expr!).evaluate({ ...plot.scope, x })).toBeCloseTo(expected, 10)
}

describe('row identity and scope', () => {
  it('retains order, metadata, hidden rows and editable errors, without input mutations', () => {
    const equations = ['f(x)=x+1', '', 'y=)', 'g(x)=f(x)^2'].map(row).map((eq) => Object.freeze(eq))
    const results = parsePlots(equations, Object.freeze({}))
    expect(results).toHaveLength(4)
    results.forEach((p, i) => expect(p).toMatchObject(equations[i]))
    expect(results.map((p) => p.kind)).toEqual(['cartesian', 'invalid', 'invalid', 'cartesian'])
    expect(results[1].error).toMatch(/enter/i)
    expect(results[2].value(0)).toBeNaN()
    expect(results[3].value(2)).toBe(9)
    expect(plots([])).toEqual([])
  })

  it('uses a shared snapshot with symbolic, transitive parameters; preserves zero', () => {
    const scope = Object.freeze({ a: 2, b: 0 })
    const lines = ['f(x) = ax^2+bx+c', 'g(x)=2f(x-1)+d', 'h(x)=f(g(x))', 'y=a sin(bx+c)']
    const [f, g, h, y] = plots(lines, scope)
    expect(f).toMatchObject({
      label: 'f(x)',
      description: 'Quadratic function',
      params: ['a', 'b', 'c'],
      domain: 'All real numbers',
    })
    expect(f.tex).toMatch(/^f\(x\)=/)
    expect(f.expr).toBe('a*x^2+b*x+c')
    expect(g.params).toEqual(['a', 'b', 'c', 'd'])
    expect(h.params).toEqual(g.params)
    expect(h.scope).toBe(f.scope)
    expect(h.scope).toEqual({ a: 2, b: 0, c: 1, d: 1 })
    expect(scope).toEqual({ a: 2, b: 0 })
    expect(h.expr).not.toMatch(/[fg]\(/)
    expect(h.tex).toContain('g')
    checkExport(f, 3, 19)
    checkExport(g, 3, 19)
    checkExport(h, 3, 723)
    expect(y.description).toBe('Sinusoidal function')
    checkExport(y, 3, 2 * Math.sin(1))
    const updated = plots(lines, { a: 0, b: 1, c: 0, d: 10 })
    expect(updated[2].value(3)).toBe(14)
    expect(h.value(3)).toBe(723)
  })

  it('resolves only prior successful definitions in this batch, not recursive or duplicate rows', () => {
    const rows = plots(['g(x)=f(x)', 'f(x)=f(x)+1', 'f(x)=2x', 'f(x)=3x', 'y=f(4)', 'h(x)=x+', 'y=h(x)'])
    expect(rows.map((p) => p.kind)).toEqual([
      'invalid',
      'invalid',
      'cartesian',
      'invalid',
      'cartesian',
      'invalid',
      'invalid',
    ])
    expect(rows[0].error).toMatch(/earlier/)
    expect(rows[3].error).toMatch(/already/)
    expect(rows[4].value(0)).toBe(8)
    expect(plots(['f(x)'])[0].kind).toBe('invalid')
  })
})

describe('real expressions and typesetting', () => {
  it.each<[string, number, number]>([
    ['x^2', -3, 9],
    ['y=-x^2', -3, -9],
    ['(-x)^2', -3, 9],
    ['2^3^2', 1, 512],
    ['x^-2', 2, 0.25],
    ['(x+1)(x-1)', 3, 8],
    ['x(x-2)', 5, 15],
    ['1/2x', 8, 4],
    ['2.5e-2x + .5', 20, 1],
    ['sin(x) + cos(2x)', Math.PI / 2, 0],
    ['2sin(pi/2)+e^x', 1, 2 + Math.E],
    ['ln(e^x)+log(8,2)+log10(100)', 2, 7],
    ['max(2,min(x,4))', 5, 4],
    ['|x-2|+abs(x)', -3, 8],
    ['cbrt(x)', -8, -2],
    ['round(x)', -2.5, -3],
    ['(atan2(0,-1))', 2, Math.PI],
    ['y = x² − 4x + 3', 4, 3],
    ['√(x³) ÷ 2', 4, 4],
    ['sin π + cos 0', 1, 1],
    [String.raw`$y=\frac{\sqrt{x^{2}+1}}{\frac{1}{2}}$`, -2, 2 * Math.sqrt(5)],
    [String.raw`\(f\left(x\right)=\sin^{2}\left(x\right)+\cos^{2}x\)`, 1.2, 1],
    [String.raw`\sin 2x \cos x`, Math.PI / 4, Math.SQRT1_2],
    [String.raw`\log_{2}\left(x\right) + \log_4 x`, 16, 6],
    [String.raw`y=\sqrt{x}^{2}`, 9, 9],
    [String.raw`\left|x\right|+2\cdot \pi`, -4, 4 + 2 * Math.PI],
    [String.raw`\alpha \sin\left(\beta x+\frac{\pi}{2}\right)`, 0, 1],
  ])('%s at %d', (input, x, expected) => checkExport(valid(input), x, expected))

  it.each(['x^2', 'a sin(bx+c)', 'y=2|x-1|', 'f(x)=(x+1)^2/(x-2)', 'sqrt(x^2+1)', 'log(x,3)'])(
    'can re-read the exported TeX for %s',
    (text) => {
      const original = valid(text)
      const copy = valid(original.tex)
      expect(copy.expr).toBe(original.expr)
      expect(copy.label).toBe(original.label)
    },
  )

  it.each<[string, number]>([
    ['1/x', 0],
    ['log(x)', 0],
    ['ln(x)', -1],
    ['sqrt(x)', -1],
    ['asin(x)', 2],
    ['x^0.5', -4],
    ['exp(x)', 1000],
    ['1/(1/x)', 0],
    ['sqrt(x)^0', -1],
    ['sign(log(x))', 0],
    ['log(x, 1)', 2],
    ['tan(x)', Math.PI / 2],
    ['sec(x)', -Math.PI / 2],
    ['cot(x)', Math.PI],
    [String.raw`\sqrt{x}^{2}`, -2],
  ])('returns NaN outside the real domain of %s', (text, x) => expect(valid(text).value(x)).toBeNaN())

  it('does not clip a finite sample just because it is close to a pole', () => {
    const f = valid('tan(x)')
    const near = Math.PI / 2 - 1e-11
    expect(f.value(near) / Math.tan(near)).toBeCloseTo(1, 12)
  })

  it('reports plain text domains when known, without guessing for compositions', () => {
    expect(valid('x^3').description).toBe('Cubic function')
    expect(valid('sqrt(x)').domain).toBe('x ≥ 0')
    expect(valid('log(x)').domain).toBe('x > 0')
    expect(valid('1/x').domain).toBe('x ≠ 0')
    expect(valid('1/(x-3)').domain).toBe('x ≠ 3')
    expect(valid('sqrt(x+2)^2').domain).toBe('x ≥ -2')
    expect(valid('log(x-1, 10)').domain).toBe('x > 1')
    expect(valid('sin(x)+x').description).not.toBe('Sinusoidal function')
    expect(valid('sin(log(x))').domain).toBe('x > 0')
    expect(valid('sqrt(sin(x))').domain).toBeUndefined()
  })

  it('evaluates only the matching piece, in order, including exact endpoints', () => {
    const f = valid('f(x) = {x^2 when x >= 0, -x when x < 0}')
    expect(f.description).toBe('Piecewise function')
    expect(f.tex).toContain('\\begin{cases}')
    checkExport(f, 2, 4)
    checkExport(f, 0, 0)
    checkExport(f, -3, 3)
    const [p, g] = plots(['p(x)={sqrt(x) when x≥a, 5 when x=0}', 'g(x)=p(x+1)'])
    expect(p.value(-1)).toBeNaN()
    expect(p.value(0)).toBe(5)
    expect(g.params).toEqual(['a'])
    checkExport(g, 8, 3)
    expect(valid('{1 when x>0, 2 when x>=0, 3 otherwise}').value(0)).toBe(2)
  })
})

describe('non-Cartesian graphs', () => {
  it('computes signed implicit residuals and vertical lines', () => {
    const circle = valid('x^2+y^2=25')
    expect(circle.kind).toBe('implicit')
    expect(circle.value(3, 4)).toBe(0)
    expect(circle.value(0, 0)).toBe(-25)
    expect(valid('x=3').value(2, 4)).toBe(-1)
    expect(valid('xy = a', { a: 6 }).value(2, 3)).toBe(0)
    expect(valid('x=sin(y)').value(1, Math.PI / 2)).toBeCloseTo(0)
  })

  it.each(['y>x^2', 'x² ≤ y', String.raw`y\geq x^2`, 'x^2<y'])(
    'makes %s positive inside and zero at the boundary',
    (text) => {
      const plot = valid(text)
      expect(plot.kind).toBe('inequality')
      expect(plot.value(2, 5)).toBe(1)
      expect(plot.value(2, 3)).toBe(-1)
      expect(plot.value(2, 4)).toBe(0)
    },
  )

  it('handles parametric and polar pairs, angles in radians and plotting intervals', () => {
    const p = valid('x=t^2, y=t^3')
    expect(p.kind).toBe('parametric')
    expect(p.params).toEqual([])
    expect(p.pair!(-2)).toEqual([4, -8])
    expect(p.interval![0]).toBeLessThan(0)
    expect(p.interval![1]).toBeGreaterThan(0)
    expect(valid('x=min(t,2), y=at', { a: 3 }).pair!(4)).toEqual([2, 12])
    for (const text of ['r=2+3*cos(theta)', 'r=2+3cos(θ)', String.raw`r=2+3\cos(\theta)`]) {
      const polar = valid(text)
      expect(polar.kind).toBe('polar')
      expect(polar.params).toEqual([])
      expect(polar.interval).toEqual([0, 2 * Math.PI])
      expect(polar.pair!(0)).toEqual([5, 0])
      expect(polar.pair!(Math.PI / 2)[1]).toBeCloseTo(2)
      expect(polar.pair!(Math.PI)[0]).toBeCloseTo(1)
    }
  })

  it('distinguishes finite points, scatter data, and grouped function calls', () => {
    expect(valid('(2,3)')).toMatchObject({ kind: 'point', points: [[2, 3]] })
    expect(valid('[(1,2),(3,4)]')).toMatchObject({
      kind: 'scatter',
      points: [
        [1, 2],
        [3, 4],
      ],
    })
    expect(valid('[(-a, max(3,5)),(2pi,sqrt(4))]', { a: 2 }).points).toEqual([
      [-2, 5],
      [2 * Math.PI, 2],
    ])
    expect(valid('(max(2,x))').kind).toBe('cartesian')
  })

  it('exposes vector and surface evaluators and composes earlier definitions in two dimensions', () => {
    expect(valid('field(-y,x)').pair!(2, 3)).toEqual([-3, 2])
    const surface = valid('z=sin(x)*cos(y)')
    expect(surface.kind).toBe('surface')
    expect(surface.value(Math.PI / 2, Math.PI)).toBeCloseTo(-1)
    const [, v, z, region] = plots(['f(x)=ax^2', 'field(f(y),-f(x))', 'z=f(x)+f(y)', 'y < f(x)'], { a: 2 })
    expect(v.pair!(2, 3)).toEqual([18, -8])
    expect(z.value(2, 3)).toBe(26)
    expect(region.value(2, 3)).toBe(5)
    for (const p of [v, z, region]) expect(p.params).toEqual(['a'])
  })
})

describe('deterministic shortcuts', () => {
  it('turns supported phrases into ordinary expressions', () => {
    checkExport(valid('Create a parabola opening downward.'), 3, -9)
    checkExport(valid('Show me a sine wave with twice the normal frequency.'), Math.PI / 4, 1)
    checkExport(valid('Plot x squared minus 4x plus 3'), 5, 8)
    checkExport(valid('Draw a line with slope 2 and y-intercept -4'), 3, 2)
    expect(valid('Graph a circle with radius 5').value(3, 4)).toBe(0)
  })
})

describe('validation and bounds', () => {
  it.each([
    'y=',
    'sin(',
    'sqrt()',
    'sin(1,2)',
    'min(1)',
    'field(x)',
    'field(x,y,z)',
    'x=t, z=t',
    'g(x,y)=x',
    'f(x)=y',
    'x + * 1',
    '1..2',
    '2 3',
    '1e999',
    'x ≥ ≥ 2',
    'x=1=2',
    'y={x when x}',
    '[(2,3),]',
    '[]',
    '(x,2)',
    '(1/0,2)',
    '[(1,2,3)]',
    'not a graph',
    'unknown(x)',
    'x[1]',
    'x.constructor',
    'constructor(x)',
    'x.__proto__',
    'a=4',
    'y=(a=1)',
    'x; y',
    'y=[1,2]',
    'x # test',
    'true',
    'NaN',
    'Infinity',
    'random()',
    'import(1)',
    'evaluate("x")',
    '5!',
    'x ? 1 : 2',
    'x & 3',
    String.raw`\unknown{x}`,
    String.raw`\frac{1}`,
    String.raw`\href{a}{x}`,
  ])('rejects %s and continues', (text) => {
    const [bad, good] = plots([text, 'y=2x'])
    expect(bad.kind).toBe('invalid')
    expect(bad.params).toEqual([])
    expect(bad.error?.length).toBeGreaterThan(5)
    expect(bad.value(0, 0)).toBeNaN()
    expect(good.value(4)).toBe(8)
  })

  it('does not accept non-numeric scope values or substitute an axis or constant from scope', () => {
    const [bad, good] = plots(['y=ax', 'pi*x'], { a: Infinity, x: 10, pi: 2 })
    expect(bad.kind).toBe('invalid')
    expect(good.value(1)).toBe(Math.PI)
  })

  it('bounds source size, tokens, recursion, compiled call cost and symbolic substitution separately', () => {
    for (const text of [
      'x'.repeat(3000),
      '1+'.repeat(300) + 'x',
      '('.repeat(60) + 'x' + ')'.repeat(60),
      '2^'.repeat(60) + 'x',
    ]) {
      expect(plots([text])[0].error).toMatch(/complex|long|deep/i)
    }
    const chain = ['f0(x)=x']
    for (let i = 1; i < 13; i++) chain.push(`f${i}(x)=f${i - 1}(x)+f${i - 1}(x)`)
    const results = plots(chain)
    expect(results.some((p) => p.error?.includes('complex'))).toBe(true)
    const [, bad, ok] = plots(['f(x)=x+x', 'f('.repeat(18) + 'x' + ')'.repeat(18), 'x+1'])
    expect(bad.error).toMatch(/expanded/i)
    expect(ok.value(2)).toBe(3)
  })

  it('formats each nested base-log argument once', () => {
    const log = valid('log('.repeat(32) + 'x' + ',2)'.repeat(32))
    expect(log.tex.match(/\\log_/g)).toHaveLength(32)
  })
})

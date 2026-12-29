import type { Equation, Plot, Point, Scope } from './types'
import { Compiler, finite, functions, type Definitions } from './parserExpression'
import { describe, expand, format, parens, relationTex, symbolTex } from './parserFormat'
import { Syntax, isRelation, type Expr, type Test } from './parserSyntax'

const undefinedValue = () => NaN
const pairTex = ([a, b]: [Expr, Expr]) => parens(`${format(a)},${format(b)}`)
type Parsed = Omit<Plot, keyof Equation | 'params' | 'scope' | 'value'> & { value?: Plot['value'] }

function parseRow(equation: Equation, scope: Scope, shared: Scope, definitions: Definitions): Plot {
  const input = new Syntax(equation.text, functions)
  const compiler = new Compiler(scope, definitions)
  const complete = (fields: Parsed): Plot => {
    input.finish()
    const params = Array.from(compiler.params).sort()
    for (const p of params) shared[p] = Object.hasOwn(scope, p) ? scope[p] : 1
    return { ...equation, scope: shared, params, value: undefinedValue, ...fields }
  }

  const scatter = input.eat('[')
  if (scatter || input.startsPoint()) {
    const points: Point[] = [],
      labels: string[] = []
    do {
      if (points.length >= 64) throw Error('Use at most 64 points per scatter plot.')
      const pair = input.pair()
      const x = compiler.compile(pair[0], '')(0),
        y = compiler.compile(pair[1], '')(0)
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Each point needs two finite coordinates.')
      points.push([x, y])
      labels.push(pairTex(pair))
    } while (scatter && input.eat(','))
    if (scatter) input.require(']')
    return complete(
      scatter
        ? {
            kind: 'scatter',
            label: 'Points',
            description: 'Scatter plot',
            tex: `\\left[${labels.join(',')}\\right]`,
            points,
          }
        : { kind: 'point', label: 'Point', description: 'Point', tex: labels[0], points },
    )
  }

  if (input.eat('field')) {
    const pair = input.pair()
    const u = compiler.compile(pair[0], 'xy'),
      v = compiler.compile(pair[1], 'xy')
    return complete({
      kind: 'field',
      label: 'F(x,y)',
      description: 'Vector field',
      tex: `\\mathbf{F}(x,y)=${pairTex(pair)}`,
      pair: (x, y) => [finite(u(x, y)), finite(v(x, y))],
    })
  }

  const head = input.peek()
  if (input.peek(1) === '=' && (head === 'r' || head === 'z')) {
    input.require(head)
    input.require('=')
    const tree = input.expression()
    if (head === 'z') {
      const z = compiler.compile(tree, 'xy')
      return complete({
        kind: 'surface',
        label: 'z',
        description: '3D surface',
        tex: `z=${format(tree)}`,
        value: (x, y) => finite(z(x, y)),
      })
    }
    const radius = compiler.compile(tree, 'theta')
    return complete({
      kind: 'polar',
      label: 'r',
      description: 'Polar curve',
      tex: `r=${format(tree)}`,
      interval: [0, 2 * Math.PI],
      value: (angle) => finite(radius(angle)),
      pair: (angle) => {
        const r = radius(angle)
        return [finite(r * Math.cos(angle)), finite(r * Math.sin(angle))]
      },
    })
  }

  function relation({ left, op, right }: Test) {
    const a = compiler.compile(left, 'xy'),
      b = compiler.compile(right, 'xy')
    const [positive, negative] = op === '<' || op === '<=' ? [b, a] : [a, b]
    return complete({
      kind: op === '=' ? 'implicit' : 'inequality',
      label: op === '=' ? 'Implicit' : 'Inequality',
      description: op === '=' ? 'Implicit curve' : 'Inequality',
      tex: `${format(left)} ${relationTex(op)} ${format(right)}`,
      value: (x, y) => finite(positive(x, y) - negative(x, y)),
    })
  }

  if (head === 'x' && input.peek(1) === '=') {
    input.require('x')
    input.require('=')
    const a = input.expression()
    if (!input.eat(',')) return relation({ left: { kind: 'symbol', name: 'x' }, op: '=', right: a })
    input.require('y')
    input.require('=')
    const b = input.expression()
    const u = compiler.compile(a, 't'),
      v = compiler.compile(b, 't')
    return complete({
      kind: 'parametric',
      label: '(x(t), y(t))',
      description: 'Parametric curve',
      tex: `x=${format(a)},\\quad y=${format(b)}`,
      interval: [-Math.PI, Math.PI],
      pair: (t) => [finite(u(t)), finite(v(t))],
    })
  }

  // Named definitions are univariate, immutable within this batch and only
  // published after validation. A bad row cannot poison the following rows.
  const named =
    /^[A-Za-z]\d{0,2}$/.test(head) &&
    !['x', 'y', 't', 'z', 'e'].includes(head) &&
    input.peek(1) === '(' &&
    input.peek(2) === 'x' &&
    input.peek(3) === ')' &&
    input.peek(4) === '='
  const explicit = head === 'y' && input.peek(1) === '='
  if (named) {
    if (definitions.has(head)) throw Error(`${head}(x) is already defined. Use another name.`)
    for (const token of [head, '(', 'x', ')', '=']) input.require(token)
  } else if (explicit) {
    input.require('y')
    input.require('=')
  } else if (/^[a-zA-Z]\d*$/.test(head) && input.peek(1) === '=') {
    throw Error('Use y = … or define a function like f(x) = …. Set parameters with sliders.')
  }

  const tree = input.peek() === '{' ? input.cases() : input.expression()
  if (!named && !explicit && isRelation(input.peek())) return relation(input.comparison(tree))
  const fn = compiler.compile(tree, 'x')
  const value = (x: number) => (Number.isFinite(x) ? finite(fn(x)) : NaN)
  const expanded = expand(tree, definitions)
  const expr = format(expanded, false)
  if (expr.length > 4096) throw Error('Expanded formula is too long. Shorten the function definitions.')
  const cartesian = complete({
    kind: 'cartesian',
    label: named ? `${head}(x)` : 'y',
    value,
    expr,
    tex: `${named ? `${symbolTex(head)}(x)` : 'y'}=${format(tree)}`,
    ...describe(expanded),
  })
  if (named)
    definitions.set(head, {
      tree,
      value,
      params: cartesian.params,
      cost: compiler.cost,
      depth: compiler.depth,
    })
  return cartesian
}

/** Parse in input order. Each call captures a single slider snapshot, including
 * defaults for newly discovered parameters, without mutating React state. */
export function parsePlots(equations: Equation[], scope: Scope): Plot[] {
  const definitions: Definitions = new Map()
  const shared: Scope = {}
  return equations.map((equation): Plot => {
    try {
      return parseRow(equation, scope, shared, definitions)
    } catch (error) {
      return {
        ...equation,
        kind: 'invalid',
        label: 'Invalid',
        tex: '',
        description: 'Invalid expression',
        error: error instanceof Error ? error.message : 'Check your equation.',
        params: [],
        scope: shared,
        value: undefinedValue,
      }
    }
  })
}

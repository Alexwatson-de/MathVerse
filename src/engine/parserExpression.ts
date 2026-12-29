import type { Plot, Scope } from './types'
import { greek, type Expr, type Operator, type Relation } from './parserSyntax'

type Fn = Plot['value']
type Unary = (x: number) => number
type Binary = (x: number, y: number) => number
export const finite = (x: number) => (Number.isFinite(x) ? x : NaN)

// Avoid turning representable multiples of π/2 into enormous finite values
// at trig poles. Don't apply a fixed epsilon to nearby legitimate samples.
const sin = (x: number) => (x % Math.PI === 0 ? 0 : Math.sin(x))
const cos = (x: number) => (Math.abs(x % Math.PI) === Math.PI / 2 ? 0 : Math.cos(x))
const power = (x: number, y: number) => (x === 0 && y === 0 ? NaN : x ** y)
const unary = new Map<string, Unary>(
  Object.entries({
    sin,
    cos,
    tan: (x) => sin(x) / cos(x),
    sec: (x) => 1 / cos(x),
    csc: (x) => 1 / sin(x),
    cot: (x) => cos(x) / sin(x),
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    sign: Math.sign,
    exp: Math.exp,
    log: Math.log,
    log10: Math.log10,
    log2: Math.log2,
    floor: Math.floor,
    ceil: Math.ceil,
    round: (x) => Math.sign(x) * Math.round(Math.abs(x)),
  }),
)
const binary = new Map<string, Binary>(
  Object.entries({
    atan2: (y, x) => (x === 0 && y === 0 ? NaN : Math.atan2(y, x)),
    min: Math.min,
    max: Math.max,
    pow: power,
    log: (x, base) => (base > 0 && base !== 1 ? Math.log(x) / Math.log(base) : NaN),
  }),
)
export const functions = new Set([...unary.keys(), ...binary.keys()])
const arithmetic: Record<Operator, Binary> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '^': power,
}
const comparisons: Record<Relation, (a: number, b: number) => boolean> = {
  '=': (a, b) => a === b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
}

// Check *intermediate* results too: 1/(1/0), undefined^0 and sign(log(0))
// must not turn back into valid samples. Sampling never walks the AST.
function combine(op: Binary, a: Fn, b: Fn): Fn {
  return (x, y) => {
    const l = a(x, y),
      r = b(x, y)
    return Number.isFinite(l) && Number.isFinite(r) ? finite(op(l, r)) : NaN
  }
}

export type Definition = { tree: Expr; value: Fn; params: string[]; cost: number; depth: number }
export type Definitions = Map<string, Definition>
export type Axes = 'x' | 'xy' | 't' | 'theta' | ''

/** One budget for the whole row, including both sides of a relation, all
 * branches and each invocation of an already compiled function. */
export class Compiler {
  private scope: Scope
  private definitions: Definitions
  readonly params = new Set<string>()
  cost = 0
  depth = 0

  constructor(scope: Scope, definitions: Definitions) {
    this.scope = scope
    this.definitions = definitions
  }

  compile(node: Expr, axes: Axes, depth = 1): Fn {
    this.depth = Math.max(this.depth, depth)
    if (++this.cost > 512 || depth > 48)
      throw Error('Expression too complex. Shorten it or use fewer nested functions.')
    const child = (n: Expr) => this.compile(n, axes, depth + 1)
    switch (node.kind) {
      case 'number':
        return () => node.value
      case 'symbol': {
        const { name } = node
        if (name === 'pi') return () => Math.PI
        if (name === 'e') return () => Math.E
        if (name === 'y' && axes === 'xy') return (_, y) => y ?? NaN
        if (name === axes || (axes === 'xy' && name === 'x')) return (x) => x
        if (['x', 'y', 'z', 'theta'].includes(name))
          throw Error(`“${name}” is not a variable for this graph. Check the coordinate names.`)
        if (!/^[a-zA-Z]\d{0,2}$/.test(name) && !greek.has(name))
          throw Error(`Unknown symbol “${name}”. Use a letter for a parameter.`)
        if (this.definitions.has(name)) throw Error(`Use ${name}(x) to call the function.`)
        this.params.add(name)
        const value = Object.hasOwn(this.scope, name) ? this.scope[name] : 1
        if (!Number.isFinite(value)) throw Error(`Use a finite value for parameter ${name}.`)
        return () => value
      }
      case 'neg': {
        const arg = child(node.arg)
        return (x, y) => -arg(x, y)
      }
      case 'binary':
        return combine(arithmetic[node.op], child(node.left), child(node.right))
      case 'call': {
        const { name, args } = node
        const def = this.definitions.get(name)
        const one = unary.get(name),
          two = binary.get(name)
        if (!def && !one && !two)
          throw Error(`Unknown function “${name}”. Define it on an earlier line or use * for multiplication.`)
        if (args.length === 2 && two) return combine(two, child(args[0]), child(args[1]))
        if (args.length !== 1 || (!def && !one))
          throw Error(
            `${name} expects ${one && two ? 'one or two arguments' : two ? 'two arguments' : 'one argument'}.`,
          )
        const arg = child(args[0])
        if (def) {
          this.cost += def.cost
          this.depth = Math.max(this.depth, depth + def.depth)
          if (this.cost > 512 || this.depth > 48)
            throw Error('Function dependencies are too complex. Shorten the chain of calls.')
          def.params.forEach((p) => this.params.add(p))
        }
        const fn = def?.value ?? one!
        return (x, y) => {
          const input = arg(x, y)
          return Number.isFinite(input) ? finite(fn(input)) : NaN
        }
      }
      case 'cases': {
        const rows = node.rows.map(({ result, test }) => {
          const value = child(result)
          if (!test) return { value, matches: () => true }
          const l = child(test.left),
            r = child(test.right),
            compare = comparisons[test.op]
          return { value, matches: (x: number, y?: number) => compare(l(x, y), r(x, y)) }
        })
        return (x, y) => {
          for (const row of rows) if (row.matches(x, y)) return row.value(x, y)
          return NaN
        }
      }
    }
  }
}

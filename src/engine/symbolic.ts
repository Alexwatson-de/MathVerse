import {
  create,
  derivativeDependencies,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  type MathNode,
} from 'mathjs'

// In the default numeric configuration mathjs can treat an exponent close
// to 1 as exactly 1. Keep comparison settings private to this symbolic engine.
const { parse, derivative, simplify, ConstantNode, OperatorNode, SymbolNode } = create(
  derivativeDependencies,
  { absTol: Number.MIN_VALUE, relTol: Number.MIN_VALUE },
)

export type Symbolic = {
  first?: string
  second?: string
  primitive?: string
  simplified?: string
  error?: string
}

const tooLarge = '\\text{Expression too complex for symbolic analysis}'
const unsupported = '\\text{Symbolic analysis unavailable for this expression}'
const functions = new Set([
  'sin',
  'cos',
  'tan',
  'sec',
  'csc',
  'cot',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'sech',
  'csch',
  'coth',
  'sqrt',
  'abs',
  'exp',
  'log',
  'log10',
])

// Bound the input AND each intermediate tree. Product/chain rules can make
// even a small input too large to differentiate a second time or display.
function check(node: MathNode, budget: number, depth: number) {
  function visit(n: MathNode, remaining: number) {
    if (--budget < 0 || remaining < 0) throw new RangeError()
    if (isConstantNode(n)) {
      if (!Number.isFinite(n.value)) throw new Error()
    } else if (isSymbolNode(n)) {
      if (!/^[\p{L}][\p{L}\d_]{0,31}$/u.test(n.name)) throw new Error()
    } else if (isFunctionNode(n)) {
      if (
        !isSymbolNode(n.fn) ||
        !functions.has(n.fn.name) ||
        (n.args.length !== 1 && !(n.fn.name === 'log' && n.args.length === 2))
      )
        throw new Error()
    } else if (isOperatorNode(n)) {
      if (!['add', 'subtract', 'multiply', 'divide', 'pow', 'unaryMinus', 'unaryPlus'].includes(n.fn))
        throw new Error()
      const rhs = n.args[1]
      if (n.op === '/' && integer(rhs) === 0) throw new Error()
      if (n.op === '^' && Math.abs(literal(rhs)) > 1000) throw new RangeError()
    } else if (!isParenthesisNode(n)) throw new Error()
    n.forEach((child) => visit(child, remaining - 1))
  }
  visit(node, depth)
}

function tex(node: MathNode) {
  check(node, 160, 28)
  const text = node.toTex({ implicit: 'show' }).trim()
  if (!text || text.length > 1800) throw new RangeError()
  return text
}

const num = (value: number) => new ConstantNode(value)
const neg = (a: MathNode) => new OperatorNode('-', 'unaryMinus', [a])
const mul = (a: MathNode, b: MathNode) => new OperatorNode('*', 'multiply', [a, b])
const add = (a: MathNode, b: MathNode) => new OperatorNode('+', 'add', [a, b])
const div = (a: MathNode, b: MathNode) => new OperatorNode('/', 'divide', [a, b])
const power = (a: MathNode, n: number) => new OperatorNode('^', 'pow', [a, num(n)])

function literal(n: MathNode): number {
  if (isOperatorNode(n) && n.fn === 'unaryMinus') return -literal(n.args[0])
  return isConstantNode(n) ? n.value : NaN
}

function integer(n: MathNode): number {
  const v = literal(n)
  return Number.isSafeInteger(v) ? v : NaN
}

// Only fold exact, safe integer operations. Leave fractions and transcendental
// constants symbolic rather than converting them to rounded floating point.
function fold(n: MathNode): MathNode {
  const node = n.map(fold)
  if (!isOperatorNode(node)) return node
  const [a, b] = node.args
  if (node.fn === 'unaryPlus') return a
  if (!b) return node
  const x = integer(a),
    y = integer(b)
  if (Number.isFinite(x) && Number.isFinite(y)) {
    const v =
      node.op === '+'
        ? x + y
        : node.op === '-'
          ? x - y
          : node.op === '*'
            ? x * y
            : node.op === '/' && x % y === 0
              ? x / y
              : node.op === '^' && y > 0 && y <= 32
                ? x ** y
                : NaN
    if (Number.isSafeInteger(v)) return v < 0 ? neg(num(-v)) : num(v)
  }
  if (node.op === '*') {
    if (x === -1) return neg(b)
    if (isOperatorNode(a) && a.fn === 'unaryMinus') return neg(mul(a.args[0], b))
    if (isOperatorNode(b) && b.fn === 'unaryMinus') return neg(mul(a, b.args[0]))
    if (!isConstantNode(a) && isConstantNode(b)) return mul(b, a)
    if (Number.isFinite(x) && isOperatorNode(b) && b.op === '*' && Number.isFinite(integer(b.args[0]))) {
      return mul(mul(a, b.args[0]), b.args[1])
    }
  }
  if (node.op === '-' && isSymbolNode(a) && a.equals(b)) return num(0)
  return node
}

function compact(node: MathNode) {
  check(node, 400, 36)
  // Never use the default x/x -> 1, 0*f -> 0, or (u^v)^w -> u^(v*w)
  // rewrites. They can remove holes or change the answer for negative x.
  return simplify(node, [
    fold,
    'n + 0 -> n',
    'n - 0 -> n',
    '0 - n -> -n',
    'n * 1 -> n',
    'n / 1 -> n',
    'n ^ 1 -> n',
    '-(-n) -> n',
    'n + -n1 -> n - n1',
    'c1 * n + c2 * n -> (c1 + c2) * n',
    'c1 * n + n -> (c1 + 1) * n',
    'n * n -> n ^ 2',
    'n + n -> 2 * n',
    'log(e) -> 1',
  ])
}

// Sparse coefficients, indexed by nonnegative integral degree. Expand only
// small polynomials; no division by an expression or a symbolic parameter.
// Stop during expansion, before constructing a huge symbolic coefficient.
type Polynomial = Map<number, MathNode>
function primitive(node: MathNode): string | undefined {
  let budget = 160
  function insert(p: Polynomial, degree: number, c: MathNode) {
    if (degree > 12 || --budget < 0) throw new RangeError()
    const prior = p.get(degree)
    const coefficient = fold(prior ? add(prior, c) : c)
    check(coefficient, 64, 18)
    p.set(degree, coefficient)
  }
  function product(p: Polynomial, q: Polynomial): Polynomial {
    const result: Polynomial = new Map()
    for (const [i, a] of p) for (const [j, b] of q) insert(result, i + j, mul(a, b))
    return result
  }
  function polynomial(n: MathNode): Polynomial | null {
    if (isParenthesisNode(n)) return polynomial(n.content)
    if (isSymbolNode(n) && n.name === 'x') return new Map([[1, num(1)]])
    if (isConstantNode(n) || isSymbolNode(n)) return new Map([[0, n]])
    if (!isOperatorNode(n)) return null
    const [a, b] = n.args
    const p = polynomial(a)
    if (!p || n.fn === 'unaryPlus') return p
    if (n.fn === 'unaryMinus') return new Map([...p].map(([k, c]) => [k, neg(c)]))
    if (n.op === '/') {
      if (!isConstantNode(b) || !b.value) return null
      return new Map([...p].map(([k, c]) => [k, div(c, b)]))
    }
    if (n.op === '^') {
      if (!isConstantNode(b) || !Number.isInteger(b.value) || b.value < 0 || b.value > 12) return null
      let result: Polynomial = new Map([[0, num(1)]])
      for (let i = 0; i < b.value; i++) result = product(result, p)
      return result
    }
    const q = polynomial(b)
    if (!q) return null
    if (n.op === '*') return product(p, q)
    for (const [k, c] of q) insert(p, k, n.op === '-' ? neg(c) : c)
    return p
  }
  const p = polynomial(node)
  if (!p) return undefined
  let sum: MathNode | undefined
  for (const [k, c] of [...p].sort(([i], [j]) => j - i)) {
    if (integer(c) === 0) continue
    const x = power(new SymbolNode('x'), k + 1)
    const negative = isOperatorNode(c) && c.fn === 'unaryMinus'
    const coeff = negative ? c.args[0] : c
    const term =
      isConstantNode(coeff) && coeff.value % (k + 1) === 0
        ? mul(num(coeff.value / (k + 1)), x)
        : div(mul(coeff, x), num(k + 1))
    const signed = negative ? neg(term) : term
    sum = sum ? add(sum, signed) : signed
  }
  return sum ? tex(compact(sum)) + ' + C' : 'C'
}

/** Formal derivatives on the differentiable part of the original real domain.
 * Parameters stay symbolic. No evaluation, domain solving or general integration.
 * Preserve partial results if a later operation exceeds the display budget. */
export function compute(expr: string): Symbolic {
  const result: Symbolic = {}
  try {
    if (expr.length > 512) return { error: tooLarge }
    const node = parse(expr)
    check(node, 72, 16)
    const simple = compact(node)
    result.simplified = tex(simple)
    try {
      const integral = primitive(simple)
      if (integral) result.primitive = integral
    } catch {
      // Optional: coefficient growth must not prevent differentiation.
    }
    const first = compact(derivative(simple, 'x', { simplify: false }))
    result.first = tex(first)
    result.second = tex(compact(derivative(first, 'x', { simplify: false })))
  } catch (error) {
    result.error = error instanceof RangeError ? tooLarge : unsupported
  }
  return result
}

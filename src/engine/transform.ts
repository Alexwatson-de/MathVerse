import { Syntax, type Expr } from './parserSyntax'
import { format } from './parserFormat'
import { functions } from './parserExpression'
export type Term = { tree: Expr; scale: number; enabled: boolean }
export function terms(expr: string) {
  const input = new Syntax(expr, functions),
    root = input.expression()
  input.finish()
  const result: Term[] = []
  function visit(tree: Expr, scale: number) {
    if (tree.kind === 'binary' && (tree.op === '+' || tree.op === '-')) {
      visit(tree.left, scale)
      visit(tree.right, tree.op === '-' ? -scale : scale)
    } else if (tree.kind === 'neg') visit(tree.arg, -scale)
    else result.push({ tree, scale, enabled: true })
  }
  visit(root, 1)
  return result
}
export function assemble(parts: Term[]) {
  let root: Expr | undefined
  for (const { tree, scale, enabled } of parts) {
    if (!enabled) continue
    const term: Expr =
      Math.abs(scale) === 1
        ? tree
        : { kind: 'binary', op: '*', left: { kind: 'number', value: Math.abs(scale) }, right: tree }
    if (!root) root = scale < 0 ? { kind: 'neg', arg: term } : term
    else root = { kind: 'binary', op: scale < 0 ? '-' : '+', left: root, right: term }
  }
  return root ? format(root, false) : '0'
}
// Equality-preserving linear transformations, restricted to safe integers.
function exact(x: number) {
  if (!Number.isSafeInteger(x) || Math.abs(x) > 1e7)
    throw Error('Use small integer coefficients (up to 10⁷).')
  return x
}
function linear(n: Expr): [number, number] {
  if (n.kind === 'symbol' && n.name === 'x') return [1, 0]
  if (n.kind === 'number') return [0, exact(n.value)]
  if (n.kind === 'neg') {
    const [a, b] = linear(n.arg)
    return [-a, -b]
  }
  if (n.kind === 'binary') {
    const [a, b] = linear(n.left),
      [c, d] = linear(n.right)
    if (n.op === '+') return [exact(a + c), exact(b + d)]
    if (n.op === '-') return [exact(a - c), exact(b - d)]
    if (n.op === '*' && !(a && c)) return [exact(a * d + b * c), exact(b * d)]
  }
  throw Error('Only integer linear equations in x with +, −, × and parentheses are verified here.')
}
const show = ([a, b]: number[]) =>
  a === 0 ? String(b) : (a === 1 ? 'x' : a === -1 ? '-x' : `${a}x`) + (b ? (b > 0 ? '+' : '') + b : '')
function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
export function solve(text: string) {
  const input = new Syntax(text, functions)
  const left = input.expression()
  input.require('=')
  const right = input.expression()
  input.finish()
  const [a, b] = linear(left),
    [c, d] = linear(right),
    k = exact(a - c),
    r = exact(d - b)
  const steps = [
    { tex: format(left) + '=' + format(right), why: 'The two expressions must have the same value.' },
  ]
  function next(tex: string, why: string) {
    if (steps.at(-1)?.tex !== tex) steps.push({ tex, why })
  }
  next(`${show([a, b])}=${show([c, d])}`, 'Distribute and collect like terms without changing either value.')
  if (c) next(`${show([k, b])}=${d}`, `Subtract ${show([c, 0])} from both sides to put x on the left.`)
  if (b)
    next(
      `${show([k, 0])}=${r}`,
      `${b > 0 ? 'Subtract' : 'Add'} ${Math.abs(b)} ${b > 0 ? 'from' : 'to'} both sides. Equality is preserved.`,
    )
  if (!k) {
    next(
      r ? '\\varnothing' : 'x\\in\\mathbb{R}',
      r ? 'A false equality cannot hold for any x.' : 'The two sides agree for every real x.',
    )
    return { steps }
  }
  const g = gcd(Math.abs(r), Math.abs(k)),
    num = (r * Math.sign(k)) / g,
    den = Math.abs(k) / g
  next(
    `x=${den === 1 ? num : `\\frac{${num}}{${den}}`}`,
    `Divide both sides by ${k}. It is nonzero, so this is reversible.`,
  )
  const lhs = a * num + b * den,
    rhs = c * num + d * den
  if (lhs !== rhs) throw Error('Verification failed.')
  return { steps, solution: num / den, balance: lhs / den }
}

import type { Definitions } from './parserExpression'
import { greek, type Expr, type Operator, type Relation } from './parserSyntax'

// Expansion is only for symbolic export. Passing f(g(x)) to a function which
// uses its argument twice is cheap numerically but can double the printed RHS.
// Count every substituted occurrence (not just distinct objects) before printing.
export function expand(tree: Expr, definitions: Definitions): Expr {
  let remaining = 1024
  function visit(node: Expr, binding?: Expr, depth = 0): Expr {
    if (--remaining < 0 || depth > 64)
      throw Error('Expanded function too complex. Reduce repeated or nested calls.')
    const walk = (n: Expr) => visit(n, binding, depth + 1)
    switch (node.kind) {
      case 'number':
        return node
      case 'symbol':
        return binding && node.name === 'x' ? visit(binding, undefined, depth + 1) : node
      case 'neg':
        return { ...node, arg: walk(node.arg) }
      case 'binary':
        return { ...node, left: walk(node.left), right: walk(node.right) }
      case 'call': {
        const def = definitions.get(node.name)
        if (def) return visit(def.tree, walk(node.args[0]), depth + 1)
        return { ...node, args: node.args.map(walk) }
      }
      case 'cases':
        return {
          ...node,
          rows: node.rows.map(({ result, test }) => ({
            result: walk(result),
            test: test && { left: walk(test.left), op: test.op, right: walk(test.right) },
          })),
        }
    }
  }
  return definitions.size ? visit(tree) : tree
}

export const relationTex = (op: Relation) => (op === '>=' ? '\\ge ' : op === '<=' ? '\\le ' : op)
export const parens = (s: string) => `\\left(${s}\\right)`
export const symbolTex = (name: string) =>
  greek.has(name) || name === 'pi' ? `\\${name}` : name.replace(/(\d+)$/, '_{$1}')
const precedence: Record<Operator, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 }

/** Render the validated tree, never the raw input. The two formats share the
 * same grouping rules but use different operators, calls and case notation. */
export function format(n: Expr, tex = true, min = 0): string {
  const print = (a: Expr, rank = 0) => format(a, tex, rank)
  const group = (s: string, rank: number) => (rank >= min ? s : tex ? parens(s) : `(${s})`)
  switch (n.kind) {
    case 'number': {
      const s = String(n.value)
      return tex && s.includes('e') ? group(s.replace(/e\+?(-?\d+)/, '\\cdot 10^{$1}'), 2) : s
    }
    case 'symbol':
      return tex ? symbolTex(n.name) : n.name
    case 'neg':
      return group('-' + print(n.arg, 3), 3)
    case 'binary': {
      const { op, left, right } = n
      if (tex && op === '/') return `\\frac{${print(left)}}{${print(right)}}`
      if (tex && op === '^') return group(`${print(left, 5)}^{${print(right)}}`, 4)
      const rank = precedence[op]
      const a = print(left, op === '^' ? rank + 1 : rank)
      const b = print(right, tex && right.kind === 'neg' ? 4 : rank + 1)
      const sign = tex && op === '*' ? (right.kind === 'number' ? '\\cdot ' : '\\,') : op
      return group(`${a}${sign}${b}`, rank)
    }
    case 'call': {
      const parts = n.args.map((a) => print(a))
      const args = parts.join(',')
      if (!tex) return `${n.name}(${args})`
      if (n.name === 'sqrt') return `\\sqrt{${args}}`
      if (n.name === 'cbrt') return `\\sqrt[3]{${args}}`
      if (n.name === 'abs') return `\\left|${args}\\right|`
      if (n.name === 'log' && parts.length === 2) return `\\log_{${parts[1]}}${parens(parts[0])}`
      if (n.name === 'log') return `\\ln${parens(args)}`
      if (n.name === 'log10' || n.name === 'log2') return `\\log_{${n.name.slice(3)}}${parens(args)}`
      const fn = /^[A-Za-z]\d*$/.test(n.name)
        ? symbolTex(n.name)
        : /^(sin|cos|tan|sinh|cosh|tanh|cot|sec|csc|exp|min|max)$/.test(n.name)
          ? `\\${n.name}`
          : `\\operatorname{${n.name}}`
      return fn + parens(args)
    }
    case 'cases': {
      if (!tex)
        return n.rows.reduceRight(
          (fallback, { result, test }) =>
            test
              ? `(${print(test.left)} ${test.op === '=' ? '==' : test.op} ${print(test.right)} ? ${print(result)} : ${fallback})`
              : print(result),
          'NaN',
        )
      const rows = n.rows.map(
        ({ result, test }) =>
          `${print(result)} & ` +
          (test ? `${print(test.left)} ${relationTex(test.op)} ${print(test.right)}` : '\\text{otherwise}'),
      )
      return `\\begin{cases}${rows.join(' \\\\ ')}\\end{cases}`
    }
  }
}

// Conservative structural metadata. Don't claim a domain from sampling.
const all = 'All real numbers'
type Info = { degree?: number; family?: string; domain?: string }
function restriction(n: Expr, op: '≠' | '≥' | '>') {
  if (n.kind === 'symbol' && n.name === 'x') return `x ${op} 0`
  if (
    n.kind === 'binary' &&
    n.left.kind === 'symbol' &&
    n.left.name === 'x' &&
    (n.op === '+' || n.op === '-') &&
    n.right.kind === 'number'
  ) {
    return `x ${op} ${n.op === '+' ? -n.right.value : n.right.value}`
  }
}

function info(n: Expr): Info {
  switch (n.kind) {
    case 'number':
      return { degree: 0, domain: all }
    case 'symbol':
      return { degree: n.name === 'x' ? 1 : 0, domain: all }
    case 'neg':
      return info(n.arg)
    case 'cases':
      return { family: 'Piecewise' }
    case 'binary': {
      const l = info(n.left),
        r = info(n.right)
      const positivePower =
        n.right.kind === 'number' && Number.isInteger(n.right.value) && n.right.value > 0
          ? n.right.value
          : undefined
      let degree: number | undefined
      if (l.degree !== undefined && r.degree !== undefined) {
        if (n.op === '+' || n.op === '-') degree = Math.max(l.degree, r.degree)
        if (n.op === '*') degree = l.degree + r.degree
        if (n.op === '^' && positivePower) degree = l.degree * positivePower
        if (n.op === '/' && !r.degree) degree = l.degree
      }
      let family = l.degree === 0 ? r.family : r.degree === 0 ? l.family : undefined
      if (l.degree !== 0 && r.degree !== 0 && (l.family === 'Sinusoidal' || r.family === 'Sinusoidal'))
        family = 'Trigonometric'
      let domain =
        l.domain === all ? r.domain : r.domain === all || l.domain === r.domain ? l.domain : undefined
      if (n.op === '/') {
        if (l.degree !== undefined && r.degree) family = 'Rational'
        domain =
          n.right.kind === 'number' && n.right.value
            ? l.domain
            : l.domain === all
              ? restriction(n.right, '≠')
              : undefined
      }
      if (n.op === '^') {
        if (l.degree === 0 && r.degree) family = 'Exponential'
        if (l.family === 'Sinusoidal') family = 'Trigonometric'
        const positiveBase =
          (n.left.kind === 'number' && n.left.value > 0) || (n.left.kind === 'symbol' && n.left.name === 'e')
        if (!positivePower && !positiveBase) {
          domain = undefined
          if (n.right.kind === 'number') domain = restriction(n.left, n.right.value === 0 ? '≠' : '≥')
          if (n.right.kind === 'neg' && n.right.arg.kind === 'number')
            domain = restriction(n.left, Number.isInteger(n.right.arg.value) ? '≠' : '>')
        }
      }
      return { degree, family, domain }
    }
    case 'call': {
      const arg = n.args[0],
        x = arg.kind === 'symbol' && arg.name === 'x'
      const input = info(arg)
      switch (n.name) {
        case 'sin':
        case 'cos':
          return { family: input.degree === 1 ? 'Sinusoidal' : 'Trigonometric', domain: input.domain }
        case 'tan':
        case 'sec':
          return { family: 'Trigonometric', domain: x ? 'x ≠ π/2 + kπ, k integer' : undefined }
        case 'cot':
        case 'csc':
          return { family: 'Trigonometric', domain: x ? 'x ≠ kπ, k integer' : undefined }
        case 'asin':
        case 'acos':
          return { family: 'Inverse trigonometric', domain: x ? '−1 ≤ x ≤ 1' : undefined }
        case 'log':
        case 'log2':
        case 'log10': {
          const base = n.args[1]
          const validBase = !base || (base.kind === 'number' && base.value > 0 && base.value !== 1)
          return { family: 'Logarithmic', domain: validBase ? restriction(arg, '>') : undefined }
        }
        case 'sqrt':
          return { family: 'Square root', domain: restriction(arg, '≥') }
        case 'cbrt':
          return { family: 'Cube root', domain: input.domain }
        case 'abs':
          return { family: 'Absolute value', domain: input.domain }
        case 'exp':
          return { family: 'Exponential', domain: input.domain }
        default:
          return { domain: n.args.length === 1 ? input.domain : undefined }
      }
    }
  }
}

export function describe(tree: Expr) {
  const { degree, family, domain } = info(tree)
  const name =
    degree === undefined
      ? (family ?? 'Cartesian')
      : (['Constant', 'Linear', 'Quadratic', 'Cubic'][degree] ?? 'Polynomial')
  return { description: `${name} function`, domain }
}

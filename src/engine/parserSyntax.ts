// Keep the input language small. In particular, neither TeX nor mathjs is an
// input interpreter: both are output formats for this numeric grammar.
export type Operator = '+' | '-' | '*' | '/' | '^'
export type Relation = '=' | '<' | '>' | '<=' | '>='
export type Test = { left: Expr; op: Relation; right: Expr }
export type Expr =
  | { kind: 'number'; value: number }
  | { kind: 'symbol'; name: string }
  | { kind: 'neg'; arg: Expr }
  | { kind: 'binary'; left: Expr; op: Operator; right: Expr }
  | { kind: 'call'; name: string; args: Expr[] }
  | { kind: 'cases'; rows: { result: Expr; test?: Test }[] }

export const greek = new Set([
  'alpha',
  'beta',
  'gamma',
  'delta',
  'theta',
  'lambda',
  'mu',
  'sigma',
  'phi',
  'omega',
])
const aliases = new Map(Object.entries({ ln: 'log', arcsin: 'asin', arccos: 'acos', arctan: 'atan' }))
const commands = new Map(
  Object.entries({
    left: '',
    right: '',
    cdot: '*',
    times: '*',
    div: '/',
    dfrac: 'frac',
    tfrac: 'frac',
    le: '<=',
    leq: '<=',
    ge: '>=',
    geq: '>=',
    lt: '<',
    gt: '>',
    lvert: '|',
    rvert: '|',
  }),
)
const glyphs = new Map(
  Object.entries({
    '−': '-',
    '×': '*',
    '·': '*',
    '÷': '/',
    '≤': '<=',
    '≥': '>=',
    '√': 'sqrt',
    π: 'pi',
    α: 'alpha',
    β: 'beta',
    γ: 'gamma',
    δ: 'delta',
    θ: 'theta',
    λ: 'lambda',
    μ: 'mu',
    σ: 'sigma',
    φ: 'phi',
    ω: 'omega',
  }),
)

// Anchored shortcuts only; the result still goes through the ordinary parser.
function shortcut(text: string): string {
  const s = text.replace(/^(?:graph|plot|draw|create|show(?: me)?|visualize)\s+/i, '')
  const words = s
    .toLowerCase()
    .replace(/^(?:the |a |an )/, '')
    .replace(/\.$/, '')
  if (words === 'unit circle') return 'x^2+y^2=1'
  const circle = /^circle (?:with |of )?radius (\d+(?:\.\d+)?)$/.exec(words)
  if (circle) return `x^2+y^2=${circle[1]}^2`
  if (/^parabola(?: opening upwards?)?$/.test(words)) return 'x^2'
  if (/^(?:downward parabola|parabola opening downwards?)$/.test(words)) return '-x^2'
  const wave = /^(sine|cosine)(?: wave)?(?: with (?:double|twice the normal) frequency)?$/.exec(words)
  if (wave) return `${wave[1].slice(0, 3)}(${words.includes('frequency') ? '2' : ''}x)`
  const line = /^line (?:with )?slope (-?\d+(?:\.\d+)?)(?: and (?:y[- ])?intercept (-?\d+(?:\.\d+)?))?$/.exec(
    words,
  )
  if (line) return `${line[1]}*x+${line[2] ?? 0}`
  return s
    .replace(/\bx squared\b/gi, 'x^2')
    .replace(/\bx cubed\b/gi, 'x^3')
    .replace(/\bsquare root of x\b/gi, 'sqrt(x)')
    .replace(/\babsolute value of x\b/gi, 'abs(x)')
    .replace(/\bsine of x\b/gi, 'sin(x)')
    .replace(/\bcosine of x\b/gi, 'cos(x)')
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
}

function tokenize(text: string, functions: ReadonlySet<string>) {
  if (typeof text === 'string' && text.length > 2048)
    throw Error('Equation too long. Use at most 2048 characters.')
  if (typeof text !== 'string' || !text.trim()) throw Error('Enter an equation, for example y = x^2.')
  let source = text.trim()
  if (source.startsWith('$') && source.endsWith('$')) source = source.slice(1, -1)
  if (
    (source.startsWith('\\(') && source.endsWith('\\)')) ||
    (source.startsWith('\\[') && source.endsWith('\\]'))
  ) {
    source = source.slice(2, -2)
  }
  source = shortcut(source.trim())
  const tokens: string[] = []
  const pattern = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\\[a-zA-Z]+|\\[,;! ]|[a-zA-Z]+\d*|[<>]=|./gu
  for (const [raw] of source.matchAll(pattern)) {
    if (tokens.length >= 512) throw Error('Expression too complex. Use at most 512 tokens.')
    if (/^\s|^\\[,;! ]/.test(raw)) continue
    if (raw === '²' || raw === '³') {
      tokens.push('^', raw === '²' ? '2' : '3')
      continue
    }
    let token = glyphs.get(raw) ?? raw
    if (raw.startsWith('\\')) {
      const command = raw.slice(1)
      token = commands.get(command) ?? command
      if (token === '' && commands.has(command)) continue
      if (
        !commands.has(command) &&
        !functions.has(token) &&
        !aliases.has(token) &&
        !greek.has(token) &&
        token !== 'pi' &&
        token !== 'frac'
      ) {
        throw Error(`Unsupported LaTeX command “${raw}”.`)
      }
    }
    // Split coefficients next to coordinates, not arbitrary words (e.g. asin).
    const product = /^([a-zA-Z]|pi)(x|y|t|theta|pi)$/.exec(token)
    if (product && !functions.has(token)) tokens.push(product[1], product[2])
    else tokens.push(aliases.get(token) ?? token)
  }
  return tokens
}

export function isRelation(s: string): s is Relation {
  return s === '=' || s === '<' || s === '>' || s === '<=' || s === '>='
}

const numberStart = /^[\d.]/
const identifier = /^[A-Za-z]/
const call = (name: string, ...args: Expr[]): Expr => ({ kind: 'call', name, args })

/** Precedence-climbing parser. The plot grammar consumes complete expressions
 * from the same cursor, so nested calls and cases own their commas and tests. */
export class Syntax {
  private tokens: string[]
  private at = 0
  private depth = 0
  private bars = 0
  private functions: ReadonlySet<string>

  constructor(text: string, functions: ReadonlySet<string>) {
    this.tokens = tokenize(text, functions)
    this.functions = functions
  }

  peek(offset = 0) {
    return this.tokens[this.at + offset] ?? ''
  }
  eat(s: string) {
    if (this.peek() !== s) return false
    this.at++
    return true
  }
  require(s: string) {
    if (!this.eat(s)) throw Error(`Expected “${s}” ${this.here()}.`)
  }
  private here() {
    return this.peek() ? `before “${this.peek()}”` : 'at the end'
  }
  finish() {
    if (this.peek()) throw Error(`Unexpected “${this.peek()}”. Check operators and brackets.`)
  }

  // Only a comma in the outermost parentheses denotes a point. (min(1,2)) is not one.
  startsPoint() {
    if (this.peek() !== '(') return false
    let level = 0
    for (const s of this.tokens) {
      if (s === '(' || s === '{') level++
      if (s === ')' || s === '}') level--
      if (level === 0) break
      if (level === 1 && s === ',') return true
    }
    return false
  }
  pair(): [Expr, Expr] {
    this.require('(')
    const first = this.expression()
    this.require(',')
    const second = this.expression()
    this.require(')')
    return [first, second]
  }
  comparison(left = this.expression()): Test {
    const op = this.peek()
    if (!isRelation(op)) throw Error('Expected a comparison, for example x >= 0.')
    this.at++
    return { left, op, right: this.expression() }
  }
  cases(): Expr {
    this.require('{')
    const rows: Extract<Expr, { kind: 'cases' }>['rows'] = []
    do {
      const result = this.expression()
      if (this.eat('otherwise')) {
        if (!rows.length) throw Error('Add a “when” condition before “otherwise”.')
        rows.push({ result })
        break
      }
      if (!this.eat('when') && !this.eat('if')) throw Error('Use {x^2 when x >= 0, -x when x < 0}.')
      rows.push({ result, test: this.comparison() })
      if (rows.length > 16) throw Error('Use at most 16 piecewise conditions.')
    } while (this.eat(','))
    this.require('}')
    return { kind: 'cases', rows }
  }

  expression(min = 0, bareArgument = false): Expr {
    if (++this.depth > 40) throw Error('Expression nested too deeply. Simplify the parentheses or powers.')
    let left = this.atom()
    for (;;) {
      const next = this.peek()
      if (next === 'when' || next === 'if' || next === 'otherwise') break
      const implicit = next === '(' || identifier.test(next) || (next === '|' && !this.bars)
      const op = implicit ? '*' : next
      // In “sin 2x cos x”, 2x is the first argument; cos x starts a new factor.
      const tight = bareArgument && ['x', 'y', 't', 'theta', 'pi', '('].includes(next)
      const rank = tight
        ? 3
        : op === '+' || op === '-'
          ? 1
          : op === '*' || op === '/'
            ? 2
            : op === '^'
              ? 4
              : 0
      if (!rank || rank < min) break
      if (!implicit) this.at++
      // ^ is right-associative and binds more tightly than unary minus.
      const right = this.expression(op === '^' ? rank : rank + 1)
      left = { kind: 'binary', left, op: op as Operator, right }
    }
    this.depth--
    return left
  }

  private group(open: '(' | '{') {
    this.require(open)
    const body = this.expression()
    this.require(open === '(' ? ')' : '}')
    return body
  }

  private atom(): Expr {
    const name = this.peek()
    if (this.eat('+')) return this.expression(3)
    if (this.eat('-')) return { kind: 'neg', arg: this.expression(3) }
    if (name === '(' || name === '{') return this.group(name)
    if (this.eat('|')) {
      this.bars++
      const arg = this.expression()
      this.require('|')
      this.bars--
      return call('abs', arg)
    }
    if (this.eat('frac')) return { kind: 'binary', op: '/', left: this.group('{'), right: this.group('{') }
    if (numberStart.test(name)) {
      const value = Number(name)
      if (!Number.isFinite(value)) throw Error('Expected a finite decimal number.')
      this.at++
      return { kind: 'number', value }
    }
    if (!identifier.test(name)) throw Error(`Expected a number or variable ${this.here()}.`)
    this.at++
    const builtin = this.functions.has(name)
    // Only coordinates and constants can precede a group without being a call.
    // In particular f(x) must not silently turn into f * x on a forward reference.
    if (!builtin && (this.peek() !== '(' || ['x', 'y', 't', 'theta', 'pi', 'e'].includes(name))) {
      return { kind: 'symbol', name }
    }
    let power: Expr | undefined, base: Expr | undefined
    if (name === 'log' && this.eat('_')) {
      if (this.peek() === '{') base = this.group('{')
      else if (numberStart.test(this.peek())) base = this.atom()
      else throw Error('Specify the logarithm base, for example log_2(x).')
    }
    if (builtin && this.eat('^')) power = this.expression(4)
    const args: Expr[] = []
    if (this.eat('(')) {
      do {
        args.push(this.expression())
      } while (this.eat(','))
      this.require(')')
    } else if (builtin && this.peek() === '{') {
      // \sqrt{x}^2 means (sqrt(x))^2, not sqrt(x^2).
      args.push(this.group('{'))
    } else if (builtin && (identifier.test(this.peek()) || numberStart.test(this.peek()))) {
      // e.g. \sin x; prefer parentheses for compound arguments.
      args.push(this.expression(3, true))
    } else throw Error(`Use ${name}(x) with an argument.`)
    if (base) args.push(base)
    const fn = call(name, ...args)
    return power ? { kind: 'binary', op: '^', left: fn, right: power } : fn
  }
}

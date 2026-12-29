// Written mathematics → natural spoken English for a TTS engine.
//
// The narrator must never read LaTeX, code or raw symbols. Two entry points:
//   texToSpeech(tex)   KaTeX source  (parsed into atoms, then spoken)
//   textToSpeech(text) prose with unicode maths, inline $…$ TeX, units
// Both are pure, deterministic and never throw; anything not understood is
// reduced to plain ASCII words so the engine never spells out a backslash.

// ————————————————————————————————————————— shared vocabulary

const greekNames: Record<string, string> = {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon', varepsilon: 'epsilon',
  zeta: 'zeta', eta: 'eta', theta: 'theta', vartheta: 'theta', iota: 'iota', kappa: 'kappa', varkappa: 'kappa',
  lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'xi', omicron: 'omicron', pi: 'pi', varpi: 'pi', rho: 'rho', varrho: 'rho',
  sigma: 'sigma', varsigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'phi', varphi: 'phi', chi: 'chi',
  psi: 'psi', omega: 'omega',
  Gamma: 'gamma', Delta: 'delta', Theta: 'theta', Lambda: 'lambda', Xi: 'xi', Pi: 'pi', Sigma: 'sigma',
  Upsilon: 'upsilon', Phi: 'phi', Psi: 'psi', Omega: 'omega',
}
const greekChars: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta',
  ϑ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho',
  σ: 'sigma', ς: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'phi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Α: 'alpha', Β: 'beta', Γ: 'gamma', Δ: 'delta', Ε: 'epsilon', Ζ: 'zeta', Η: 'eta', Θ: 'theta', Ι: 'iota',
  Κ: 'kappa', Λ: 'lambda', Μ: 'mu', Ν: 'nu', Ξ: 'xi', Ο: 'omicron', Π: 'pi', Ρ: 'rho', Σ: 'sigma', Τ: 'tau',
  Υ: 'upsilon', Φ: 'phi', Χ: 'chi', Ψ: 'psi', Ω: 'omega',
}

const small = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
/** Integer 0–20 as a word (used in subscripts and bounds), otherwise the digits. */
export function numberWord(n: string): string {
  return /^\d+$/.test(n) && +n <= 20 ? small[+n] : n
}
const ordinalPlural: Record<number, [string, string]> = {
  2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['quarter', 'quarters'], 5: ['fifth', 'fifths'], 6: ['sixth', 'sixths'],
  7: ['seventh', 'sevenths'], 8: ['eighth', 'eighths'], 9: ['ninth', 'ninths'], 10: ['tenth', 'tenths'],
  11: ['eleventh', 'elevenths'], 12: ['twelfth', 'twelfths'],
}
/** "1","2" → "one half"; undefined when not a simple common fraction. */
export function commonFraction(num: string, den: string): string | undefined {
  if (!/^\d{1,2}$/.test(num) || !/^\d{1,2}$/.test(den)) return undefined
  const n = +num, d = +den
  const o = ordinalPlural[d]
  if (!o || n < 1 || n > 12) return undefined
  return `${small[n]} ${n === 1 ? o[0] : o[1]}`
}

/** Functions spoken as "<name> of …". */
const fnWords: Record<string, string> = {
  sin: 'sine', cos: 'cosine', tan: 'tangent', sec: 'secant', csc: 'cosecant', cot: 'cotangent',
  sinh: 'hyperbolic sine', cosh: 'hyperbolic cosine', tanh: 'hyperbolic tangent',
  arcsin: 'arc sine', arccos: 'arc cosine', arctan: 'arc tangent',
  ln: 'the natural log', log: 'log', exp: 'the exponential', erf: 'the error function',
  det: 'the determinant', adj: 'the adjugate', tr: 'the trace', Var: 'the variance', Cov: 'the covariance',
  max: 'the maximum', min: 'the minimum', Re: 'the real part', Im: 'the imaginary part', gcd: 'the greatest common divisor',
  diag: 'the diagonal matrix', sgn: 'the sign', arg: 'the argument', rref: 'the reduced row echelon form',
  rank: 'the rank', div: 'the divergence', curl: 'the curl', grad: 'the gradient', proj: 'the projection',
}

type Unit = { re: string; one: string; many: string }
// Longest first. `re` is matched after a number and optional space; ^{2} markers are already normalized.
const units: Unit[] = [
  { re: 'm/s\\^\\{2\\}', one: 'meter per second squared', many: 'meters per second squared' },
  { re: 'rad/s\\^\\{2\\}', one: 'radian per second squared', many: 'radians per second squared' },
  { re: 'kg·m\\^\\{2\\}', one: 'kilogram meter squared', many: 'kilogram meters squared' },
  { re: 'kg m\\^\\{2\\}', one: 'kilogram meter squared', many: 'kilogram meters squared' },
  { re: 'N·s/m', one: 'newton second per meter', many: 'newton seconds per meter' },
  { re: 'N·m', one: 'newton meter', many: 'newton meters' },
  { re: 'km/h', one: 'kilometer per hour', many: 'kilometers per hour' },
  { re: 'm/s', one: 'meter per second', many: 'meters per second' },
  { re: 'rad/s', one: 'radian per second', many: 'radians per second' },
  { re: 'N/m', one: 'newton per meter', many: 'newtons per meter' },
  { re: 'kg/s', one: 'kilogram per second', many: 'kilograms per second' },
  { re: 'kg/m\\^\\{3\\}', one: 'kilogram per cubic meter', many: 'kilograms per cubic meter' },
  { re: 'J/s', one: 'joule per second', many: 'joules per second' },
  { re: 's\\^\\{-1\\}', one: 'per second', many: 'per second' },
  { re: 'cm\\^\\{2\\}', one: 'square centimeter', many: 'square centimeters' },
  { re: 'm\\^\\{2\\}', one: 'square meter', many: 'square meters' },
  { re: 'm\\^\\{3\\}', one: 'cubic meter', many: 'cubic meters' },
  { re: 'rad', one: 'radian', many: 'radians' },
  { re: 'kHz', one: 'kilohertz', many: 'kilohertz' },
  { re: 'Hz', one: 'hertz', many: 'hertz' },
  { re: 'kg', one: 'kilogram', many: 'kilograms' },
  { re: 'km', one: 'kilometer', many: 'kilometers' },
  { re: 'cm', one: 'centimeter', many: 'centimeters' },
  { re: 'mm', one: 'millimeter', many: 'millimeters' },
  { re: 'nm', one: 'nanometer', many: 'nanometers' },
  { re: 'μm', one: 'micrometer', many: 'micrometers' },
  { re: 'ms', one: 'millisecond', many: 'milliseconds' },
  { re: 'min', one: 'minute', many: 'minutes' },
  { re: 'kW', one: 'kilowatt', many: 'kilowatts' },
  { re: 'Pa', one: 'pascal', many: 'pascals' },
  { re: 'm', one: 'meter', many: 'meters' },
  { re: 's', one: 'second', many: 'seconds' },
  { re: 'N', one: 'newton', many: 'newtons' },
  { re: 'J', one: 'joule', many: 'joules' },
  { re: 'W', one: 'watt', many: 'watts' },
]
const unitExact = new Map<string, Unit>(units.map((u) => [u.re.replace(/\\/g, '').replace('^{2}', '^2').replace('^{3}', '^3').replace('^{-1}', '^-1'), u]))

// Short tokens that are English words, never split into spelled letters.
const englishShort = new Set(
  ('a an as at be by do go he if in is it me my no of on or so to up us we am ok oh ox ' +
    'all and any are but can did due for few get got had has her him his how its let may new nor not now off old ' +
    'one our out own per put ran run say see set she sum the too two use was way who why yes yet you ten six low top ' +
    'end max min sin cos tan sec cot csc log exp det lim arg mod rad var std cut now net big mid far key lag bin die ' +
    'map add odd row raw age era fit gap ice job lot law leg arc ray area eye hex rot tot avg eff ext int pi mu nu xi phi chi psi eta tau rho hat bar dot').split(' '),
)

// ————————————————————————————————————————— TeX → speech

type Tok =
  | { t: 'cmd'; v: string; sp: boolean }
  | { t: 'ch'; v: string; sp: boolean }
  | { t: 'num'; v: string; sp: boolean }
  | { t: 'text'; v: string; cmd: string; sp: boolean }
  | { t: '{' | '}' | '^' | '_' | '&' | "'"; sp: boolean }

const rawTextCmds = new Set(['text', 'textrm', 'textbf', 'textit', 'textsf', 'texttt', 'mathrm', 'mathit', 'mathsf', 'mathtt', 'operatorname', 'mbox', 'textnormal', 'mathbb', 'mathcal', 'mathfrak', 'mathscr'])

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  let sp = false
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) {
      sp = true
      i++
      continue
    }
    if (c === '\\') {
      const m = /^\\([A-Za-z]+)\*?/.exec(src.slice(i))
      if (m) {
        i += m[0].length
        const name = m[1]
        if (rawTextCmds.has(name)) {
          let j = i
          while (j < src.length && /\s/.test(src[j])) j++
          if (src[j] === '{') {
            let depth = 0
            let k = j
            for (; k < src.length; k++) {
              if (src[k] === '{') depth++
              else if (src[k] === '}' && --depth === 0) break
            }
            out.push({ t: 'text', v: src.slice(j + 1, k), cmd: name, sp })
            i = k + 1
            sp = false
            continue
          }
          if (/[A-Za-z0-9]/.test(src[j] ?? '')) {
            out.push({ t: 'text', v: src[j], cmd: name, sp })
            i = j + 1
            sp = false
            continue
          }
        }
        out.push({ t: 'cmd', v: name, sp })
      } else {
        out.push({ t: 'cmd', v: src[i + 1] ?? '', sp })
        i += 2
      }
      sp = false
      continue
    }
    const num = /^\d+(?:\.\d+)?/.exec(src.slice(i))
    if (num) {
      out.push({ t: 'num', v: num[0], sp })
      i += num[0].length
      sp = false
      continue
    }
    if (c === '{' || c === '}' || c === '^' || c === '_' || c === '&' || c === "'") out.push({ t: c, sp })
    else out.push({ t: 'ch', v: c === '−' ? '-' : c, sp })
    i++
    sp = false
  }
  return out
}

type Base =
  | { k: 'num'; v: string }
  | { k: 'letter'; v: string }
  | { k: 'ch'; v: string }
  | { k: 'sym'; v: string }
  | { k: 'text'; v: string; cmd: string }
  | { k: 'group'; body: Node[] }
  | { k: 'frac'; num: Node[]; den: Node[] }
  | { k: 'binom'; n: Node[]; r: Node[] }
  | { k: 'sqrt'; body: Node[]; index?: Node[] }
  | { k: 'accent'; accent: string; body: Node[] }
  | { k: 'env'; name: string; rows: Node[][][] }
  | { k: 'arrow'; label: Node[] }
  | { k: 'empty' }
type Node = { base: Base; sub?: Node[]; sup?: Node[]; primes: number; sp: boolean }

const accentCmds: Record<string, string> = {
  vec: 'vec', overrightarrow: 'vec', mathbf: 'bold', boldsymbol: 'bold', bm: 'bold', pmb: 'bold',
  hat: 'hat', widehat: 'hat', bar: 'bar', overline: 'bar', dot: 'dot', ddot: 'ddot', tilde: 'tilde', widetilde: 'tilde',
  underline: 'plain', mathring: 'plain', check: 'plain', breve: 'plain', acute: 'plain', grave: 'plain',
}
const skipCmds = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr',
  'Biggl', 'Biggr', 'middle', 'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle', 'limits', 'nolimits',
  'mathstrut', 'strut', 'nonumber', 'notag', 'normalsize', 'small', 'large', 'Large', 'tiny', 'huge', 'quad_'])
const dropArgCmds = new Set(['color', 'phantom', 'hphantom', 'vphantom', 'hspace', 'vspace', 'tag', 'label', 'kern', 'mkern', 'mspace'])

class TexParser {
  i = 0
  constructor(readonly toks: Tok[]) {}
  peek(): Tok | undefined {
    return this.toks[this.i]
  }
  seq(stop?: (t: Tok) => boolean): Node[] {
    const out: Node[] = []
    while (this.i < this.toks.length) {
      const t = this.toks[this.i]
      if (t.t === '}') return out
      if (stop?.(t)) return out
      if (t.t === '^' || t.t === '_') {
        this.i++
        const arg = this.arg()
        let last = out.at(-1)
        if (!last) {
          last = { base: { k: 'empty' }, primes: 0, sp: t.sp }
          out.push(last)
        }
        if (t.t === '^') {
          if (last.sup) out.push((last = { base: { k: 'empty' }, primes: 0, sp: false, sup: arg }))
          else last.sup = arg
        } else if (last.sub) out.push({ base: { k: 'empty' }, primes: 0, sp: false, sub: arg })
        else last.sub = arg
        continue
      }
      if (t.t === "'") {
        this.i++
        const last = out.at(-1)
        if (last) last.primes++
        continue
      }
      const n = this.atom()
      if (n) out.push(n)
    }
    return out
  }
  /** One argument: a braced group or a single token. */
  arg(): Node[] {
    const t = this.peek()
    if (!t) return []
    if (t.t === '{') {
      this.i++
      const body = this.seq()
      if (this.peek()?.t === '}') this.i++
      return body
    }
    if (t.t === 'num') {
      // \frac12 : a single digit per argument.
      this.i++
      if (t.v.length > 1 && !t.v.includes('.')) {
        this.toks.splice(this.i, 0, { t: 'num', v: t.v.slice(1), sp: false })
        return [{ base: { k: 'num', v: t.v[0] }, primes: 0, sp: t.sp }]
      }
      return [{ base: { k: 'num', v: t.v }, primes: 0, sp: t.sp }]
    }
    const n = this.atom()
    return n ? [n] : []
  }
  rawArg(): string {
    const t = this.peek()
    if (t?.t !== '{') return ''
    let depth = 0
    let s = ''
    for (; this.i < this.toks.length; this.i++) {
      const x = this.toks[this.i]
      if (x.t === '{') {
        if (depth++ > 0) s += '{'
      } else if (x.t === '}') {
        if (--depth === 0) {
          this.i++
          break
        }
        s += '}'
      } else s += 'v' in x ? x.v : x.t
    }
    return s
  }
  atom(): Node | undefined {
    const t = this.toks[this.i++]
    if (!t) return undefined
    const node = (base: Base): Node => ({ base, primes: 0, sp: t.sp })
    switch (t.t) {
      case '{': {
        const body = this.seq()
        if (this.peek()?.t === '}') this.i++
        return node({ k: 'group', body })
      }
      case 'num':
        return node({ k: 'num', v: t.v })
      case 'text':
        return node({ k: 'text', v: t.v, cmd: t.cmd })
      case '&':
        return node({ k: 'ch', v: '&' })
      case 'ch':
        return node(/[A-Za-z]/.test(t.v) ? { k: 'letter', v: t.v } : { k: 'ch', v: t.v })
      case 'cmd':
        return this.command(t.v, node)
      default:
        return undefined
    }
  }
  command(name: string, node: (b: Base) => Node): Node | undefined {
    if ([',', ';', ':', ' ', 'thinspace', 'medspace', 'thickspace', 'enspace'].includes(name)) {
      const nx = this.peek()
      if (nx) nx.sp = true
      return undefined
    }
    if (name === '!' || name === 'negthinspace') return undefined
    if (skipCmds.has(name)) {
      // \left. and \right. are invisible delimiters.
      const nx = this.peek()
      if ((name === 'left' || name === 'right') && nx?.t === 'ch' && nx.v === '.') this.i++
      return undefined
    }
    if (dropArgCmds.has(name)) {
      this.rawArg()
      return undefined
    }
    switch (name) {
      case 'frac':
      case 'tfrac':
      case 'dfrac':
      case 'cfrac': {
        const num = this.arg()
        const den = this.arg()
        return node({ k: 'frac', num, den })
      }
      case 'binom':
      case 'tbinom':
      case 'dbinom':
      case 'choose': {
        const n = this.arg()
        const r = this.arg()
        return node({ k: 'binom', n, r })
      }
      case 'sqrt': {
        let index: Node[] | undefined
        const nx = this.peek()
        if (nx?.t === 'ch' && nx.v === '[') {
          this.i++
          index = this.seq((x) => x.t === 'ch' && x.v === ']')
          this.i++
        }
        return node({ k: 'sqrt', body: this.arg(), index })
      }
      case 'textcolor':
      case 'colorbox': {
        this.rawArg()
        return node({ k: 'group', body: this.arg() })
      }
      case 'xrightarrow':
      case 'xleftarrow':
      case 'xmapsto': {
        const nx = this.peek()
        if (nx?.t === 'ch' && nx.v === '[') {
          this.i++
          this.seq((x) => x.t === 'ch' && x.v === ']')
          this.i++
        }
        return node({ k: 'arrow', label: this.arg() })
      }
      case 'overset':
      case 'underset':
      case 'stackrel': {
        this.arg()
        return node({ k: 'group', body: this.arg() })
      }
      case 'underbrace':
      case 'overbrace':
      case 'boxed':
      case 'mathop':
      case 'mathbin':
      case 'mathrel':
      case 'mathord':
        return node({ k: 'group', body: this.arg() })
      case 'begin': {
        const env = this.rawArg()
        if (env === 'array') this.rawArg()
        const rows: Node[][][] = [[[]]]
        while (this.i < this.toks.length) {
          const x = this.peek()!
          if (x.t === 'cmd' && x.v === 'end') {
            this.i++
            this.rawArg()
            break
          }
          if (x.t === '&') {
            this.i++
            rows.at(-1)!.push([])
            continue
          }
          if (x.t === 'cmd' && (x.v === '\\' || x.v === 'cr')) {
            this.i++
            rows.push([[]])
            continue
          }
          if (x.t === '}') {
            this.i++
            continue
          }
          const cell = this.seq((y) => y.t === '&' || (y.t === 'cmd' && (y.v === '\\' || y.v === 'end' || y.v === 'cr')))
          rows.at(-1)!.at(-1)!.push(...cell)
        }
        while (rows.length && rows.at(-1)!.every((c) => !c.length)) rows.pop()
        return node({ k: 'env', name: env, rows })
      }
    }
    if (accentCmds[name]) return node({ k: 'accent', accent: accentCmds[name], body: this.arg() })
    return node({ k: 'sym', v: name })
  }
}

const relWords: Record<string, string> = {
  '=': 'equals', '<': 'is less than', '>': 'is greater than', lt: 'is less than', gt: 'is greater than',
  le: 'is less than or equal to', leq: 'is less than or equal to', leqslant: 'is less than or equal to',
  ge: 'is greater than or equal to', geq: 'is greater than or equal to', geqslant: 'is greater than or equal to',
  ne: 'is not equal to', neq: 'is not equal to', approx: 'is approximately', simeq: 'is approximately',
  approxeq: 'is approximately', equiv: 'is identical to', cong: 'is congruent to', sim: 'is distributed as',
  propto: 'is proportional to', ll: 'is much less than', gg: 'is much greater than', in: 'is in', notin: 'is not in',
  subset: 'is a subset of', subseteq: 'is a subset of', perp: 'is perpendicular to', parallel: 'is parallel to',
  Rightarrow: ', so', implies: ', so', Longrightarrow: ', so', Leftarrow: ', because', impliedby: ', because',
  iff: 'if and only if', Leftrightarrow: 'if and only if', Longleftrightarrow: 'if and only if',
  leftrightarrow: 'corresponds to', mapsto: 'maps to', longmapsto: 'maps to', leftarrow: 'becomes', gets: 'becomes',
  longleftarrow: 'becomes', lessgtr: 'is less than or greater than', models: 'models', vdash: 'proves',
}
const binWords: Record<string, string> = {
  '+': 'plus', '-': 'minus', pm: 'plus or minus', mp: 'minus or plus', cdot: 'times', times: 'times', div: 'divided by',
  ast: 'star', star: 'star', circ: 'composed with', cap: 'intersect', cup: 'union', setminus: 'minus', oplus: 'plus',
  otimes: 'tensor', wedge: 'wedge', vee: 'or', land: 'and', lor: 'or', '*': 'times', '/': 'over', bullet: 'times',
}
const symWords: Record<string, string> = {
  infty: 'infinity', partial: 'partial', nabla: 'del', ell: 'l', hbar: 'h bar', imath: 'i', jmath: 'j',
  forall: 'for all', exists: 'there exists', nexists: 'there is no', emptyset: 'the empty set', varnothing: 'the empty set',
  dots: 'and so on', ldots: 'and so on', cdots: 'and so on', vdots: 'and so on', ddots: 'and so on',
  angle: 'angle', triangle: 'triangle', degree: 'degrees', prime: 'prime', neg: 'not', lnot: 'not',
  langle: '', rangle: '', lvert: '|', rvert: '|', vert: '|', lVert: '‖', rVert: '‖', Vert: '‖', '|': '‖',
  lfloor: 'the floor of', rfloor: '', lceil: 'the ceiling of', rceil: '', '{': '', '}': '', lbrace: '', rbrace: '',
  '#': 'the number of', '%': 'percent', '&': 'and', '$': 'dollars', _: ' ', ',': ' ', ';': ' ', ':': ' ', '!': '',
  ' ': ' ', quad: ',', qquad: ',', enspace: ' ', thinspace: ' ', medspace: ' ', thickspace: ' ', negthinspace: '',
  '\\': ';', newline: ';', cr: ';', colon: ':', mid: 'such that', vert_: '|', aleph: 'aleph', Re: 'the real part of',
  Im: 'the imaginary part of', top: 'transpose', intercal: 'transpose', dagger: 'dagger', checkmark: 'check',
  cdotp: 'times', ldotp: '.', lbrack: '(', rbrack: ')', backslash: ' ', to: 'goes to', rightarrow: 'goes to',
  longrightarrow: 'goes to', uparrow: 'up', downarrow: 'down',
}
const bigOps: Record<string, string> = {
  sum: 'the sum', prod: 'the product', int: 'the integral', iint: 'the double integral', iiint: 'the triple integral',
  oint: 'the closed integral', oiint: 'the closed surface integral', bigcup: 'the union', bigcap: 'the intersection',
  lim: 'the limit', limsup: 'the limit superior', liminf: 'the limit inferior', max: 'the maximum', min: 'the minimum',
  sup: 'the supremum', inf: 'the infimum',
}

type Ctx = { sub: boolean; integrals: number }

function isLetterish(n: Node | undefined): boolean {
  if (!n) return false
  const b = n.base
  return b.k === 'letter' || (b.k === 'sym' && !!greekNames[b.v]) || b.k === 'accent'
}
function isFnSym(n: Node | undefined): boolean {
  return !!n && n.base.k === 'sym' && !!fnWords[n.base.v] && !bigOps[n.base.v]
}
function isOpen(n: Node | undefined) {
  return !!n && n.base.k === 'ch' && (n.base.v === '(' || n.base.v === '[')
}
function isClose(n: Node | undefined) {
  return !!n && n.base.k === 'ch' && (n.base.v === ')' || n.base.v === ']')
}
function isRelOrBin(n: Node | undefined): boolean {
  if (!n) return false
  const b = n.base
  if (b.k === 'ch') return !!relWords[b.v] || !!binWords[b.v]
  if (b.k === 'sym') return !!relWords[b.v] || !!binWords[b.v] || b.v === 'to' || b.v === 'rightarrow'
  return false
}
/** Has a top-level operator after the first item (so needs a spoken group boundary). */
function complex(nodes: Node[]): boolean {
  if (nodes.length === 1 && nodes[0].base.k === 'group' && !nodes[0].sup) return complex(nodes[0].base.body)
  return nodes.some((n, i) => i > 0 && isRelOrBin(n) && !(n.base.k === 'sym' && (n.base.v === 'cdot' || n.base.v === 'times')))
}
// Letters that are usually multipliers, not function names, before a parenthesis.
const productLetters = new Set(['k', 'm', 'c', 'b', 'e', 'n', 'L', 'mu', 'rho', 'omega', 'gamma', 'kappa', 'alpha', 'lambda', 'sigma'])

function letterName(n: Node): string {
  const b = n.base
  if (b.k === 'letter') return b.v
  if (b.k === 'sym') return b.v
  return ''
}

function texNodes(nodes: Node[], ctx: Ctx): string {
  const out: string[] = []
  // Stack of open parentheses: whether each is a function argument.
  const parens: { fn: boolean; start: number; abs?: boolean }[] = []
  let absOpen = 0
  let normOpen = 0
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const prev = nodes[i - 1]
    const next = nodes[i + 1]
    const b = n.base
    // Integrand differential: "\, dx" → ", d x".
    if (ctx.integrals > 0 && ((b.k === 'letter' && b.v === 'd') || (b.k === 'text' && b.v.trim() === 'd')) && !n.sub && !n.sup && next && (isLetterish(next) || (next.base.k === 'sym' && next.base.v !== 'cdot')) && (n.sp || i === 0 || !isLetterish(prev) || prev?.base.k === 'sym')) {
      out.push(', d', atomWords(next, nodes, i + 1, ctx))
      ctx.integrals--
      i++
      continue
    }
    if (b.k === 'ch' && (b.v === '(' || b.v === '[')) {
      const prev = unwrap(nodes[i - 1])
      const fnArg =
        !n.sp &&
        prev !== undefined &&
        (!prev.sup || (prev.sup.length === 2 && prev.sup[1].base.k === 'num' && prev.sup[1].base.v === '1')) &&
        ((isFnSym(prev) && !(prev.base.k === 'sym' && prev.base.v === 'det')) ||
          (isLetterish(prev) && !productLetters.has(letterName(prev))) ||
          (prev.primes > 0 && (isLetterish(prev) || isClose(prev))) ||
          (prev.base.k === 'text' && prev.base.cmd === 'operatorname'))
      const product = !fnArg && prev !== undefined && (prev.base.k === 'num' || isClose(prev) || (isLetterish(prev) && !n.sp) || (prev.base.k === 'ch' && prev.base.v === '|' && absOpen === 0))
      if (fnArg && !isFnSym(prev) && !(prev?.base.k === 'text')) out.push('of')
      else if (product) out.push('times')
      parens.push({ fn: fnArg, start: out.length })
      continue
    }
    if (b.k === 'ch' && (b.v === ')' || b.v === ']')) {
      const p = parens.pop()
      const inner = out.slice(p?.start ?? 0).join(' ')
      if (n.primes) out.push(n.primes === 1 ? ', prime' : ', double prime')
      if (n.sup) {
        out.push(',', 'all', supWords(n, n.sup, ctx, true))
        if (next && !isRelOrBin(next) && !isClose(next)) out.push(',')
      } else if (p && /\b(plus|minus|equals|over|is)\b/.test(inner) && next && !isClose(next) && !(next.base.k === 'ch' && /[,;.]/.test(next.base.v))) out.push(',')
      continue
    }
    if (b.k === 'ch' && b.v === '|') {
      // Absolute value / magnitude pairs; a lone bar (augmented matrix) is "bar".
      if (absOpen > 0 && !hasCloser(nodes, i, '|')) {
        absOpen--
        if (n.sup) out.push(',', supWords(n, n.sup, ctx, true))
        else if (next && !isRelOrBin(next) && !isClose(next)) out.push(',')
        continue
      }
      if (hasCloser(nodes, i, '|')) {
        absOpen++
        const inner = nodes.slice(i + 1, closerIndex(nodes, i, '|'))
        const vec = inner.length === 1 && inner[0].base.k === 'accent' && (inner[0].base.accent === 'bold' || inner[0].base.accent === 'vec')
        if (prev && (prev.base.k === 'num' || isLetterish(prev) || isClose(prev) || (prev.base.k === 'ch' && prev.base.v === '|'))) out.push('times')
        const seg = inner.length === 2 && inner.every((x) => x.base.k === 'letter' && /[A-Z]/.test(x.base.v))
        out.push(vec ? 'the magnitude of' : seg ? 'the length of' : 'the absolute value of')
        continue
      }
      if (absOpen > 0) {
        absOpen--
        if (n.sup) out.push(',', supWords(n, n.sup, ctx, true))
        continue
      }
      out.push('bar')
      continue
    }
    if (b.k === 'sym' && (b.v === 'lVert' || b.v === 'rVert' || b.v === 'Vert' || b.v === '|' || b.v === 'lvert' || b.v === 'rvert' || b.v === 'vert')) {
      const norm = b.v !== 'lvert' && b.v !== 'rvert' && b.v !== 'vert'
      if (norm) {
        if (b.v === 'rVert' || normOpen > 0) {
          normOpen = Math.max(0, normOpen - 1)
          if (n.sup) out.push(',', supWords(n, n.sup, ctx, true))
        } else {
          normOpen++
          out.push('the norm of')
        }
      } else {
        // \lvert / \rvert behave like |.
        if (b.v === 'lvert') {
          absOpen++
          out.push('the absolute value of')
        } else if (absOpen > 0) {
          absOpen--
          if (n.sup) out.push(',', supWords(n, n.sup, ctx, true))
        }
      }
      continue
    }
    // Big operators with bounds.
    if (b.k === 'sym' && bigOps[b.v]) {
      if (prev && !n.sp && (prev.base.k === 'num' || isLetterish(prev) || isClose(prev)) && b.v !== 'lim') out.push('times')
      out.push(bigOpWords(n, ctx))
      if (b.v === 'int' || b.v === 'iint' || b.v === 'iiint' || b.v === 'oint' || b.v === 'oiint') ctx.integrals++
      continue
    }
    if (b.k === 'sym' && b.v === 'nabla' && next) {
      const nb = next.base
      if (nb.k === 'sym' && (nb.v === 'cdot' || nb.v === 'bullet')) {
        out.push('the divergence of')
        i++
        continue
      }
      if (nb.k === 'sym' && nb.v === 'times') {
        out.push('the curl of')
        i++
        continue
      }
      if (nb.k === 'sym' && nb.v === 'nabla') {
        out.push('the laplacian of')
        i++
        continue
      }
      if (n.sup && n.sup.length === 1 && n.sup[0].base.k === 'num' && n.sup[0].base.v === '2') {
        out.push('the laplacian of')
        continue
      }
      out.push('the gradient of')
      continue
    }
    if (b.k === 'sym' && (b.v === 'to' || b.v === 'rightarrow' || b.v === 'longrightarrow')) {
      const nb = next?.base
      const value = nb && (nb.k === 'num' || (nb.k === 'sym' && nb.v === 'infty') || (nb.k === 'ch' && nb.v === '-'))
      out.push(ctx.sub || value ? 'approaches' : 'goes to')
      continue
    }
    if ((b.k === 'sym' || b.k === 'ch') && (b.v === 'times' || b.v === 'cdot')) {
      const vecs = prev && next && isVector(prev) && isVector(next)
      if (b.v === 'times' && prev?.base.k === 'num' && next?.base.k === 'num' && !n.sp && !next.sp) out.push('by')
      else out.push(vecs ? (b.v === 'times' ? 'cross' : 'dot') : 'times')
      continue
    }
    if (b.k === 'ch' && b.v === '-' && (i === 0 || isRelOrBin(prev) || isOpen(prev) || (prev?.base.k === 'ch' && /[,;]/.test(prev.base.v)))) {
      out.push('minus')
      continue
    }
    if (b.k === 'ch' && b.v === ',') {
      out.push(',')
      continue
    }
    if (b.k === 'num' && prev && (prev.base.k === 'num' || (isClose(prev) && !prev.sup)) && !ctx.sub) out.push('times')
    if (unwrap(n)?.base.k === 'frac' && (unwrap(prev)?.base.k === 'frac' || isClose(prev))) out.push('times')
    if (b.k === 'sqrt' && prev && (prev.base.k === 'num' || isLetterish(prev) || isClose(prev))) out.push('times')
    out.push(atomWords(n, nodes, i, ctx))
    // Juxtaposed numbers after a closing paren / vectors etc are left as is.
  }
  return out.filter((w) => w !== '').join(' ')
}

function isVector(n: Node): boolean {
  const b = n.base
  if (b.k === 'accent' && (b.accent === 'bold' || b.accent === 'vec' || b.accent === 'hat')) return true
  return false
}
function closerIndex(nodes: Node[], i: number, ch: string): number {
  let depth = 0
  for (let j = i + 1; j < nodes.length; j++) {
    const b = nodes[j].base
    if (b.k !== 'ch') continue
    if (b.v === '(' || b.v === '[') depth++
    else if (b.v === ')' || b.v === ']') {
      if (depth-- === 0) return -1
    } else if (b.v === ch && depth === 0) return j
  }
  return -1
}
/** True when the bar at i opens a pair (a matching bar follows at the same depth). */
function hasCloser(nodes: Node[], i: number, ch: string): boolean {
  // Count bars before i at depth 0: an odd count means this one closes.
  let before = 0
  let depth = 0
  for (let j = 0; j < i; j++) {
    const b = nodes[j].base
    if (b.k !== 'ch') continue
    if (b.v === '(' || b.v === '[') depth++
    else if (b.v === ')' || b.v === ']') depth = Math.max(0, depth - 1)
    else if (b.v === ch) before++
  }
  if (before % 2 === 1) return false
  return closerIndex(nodes, i, ch) > 0
}

function bigOpWords(n: Node, ctx: Ctx): string {
  const b = n.base as { k: 'sym'; v: string }
  const name = bigOps[b.v]
  const sub = n.sub ? texNodes(n.sub, { sub: true, integrals: 0 }) : ''
  const sup = n.sup ? texNodes(n.sup, { sub: true, integrals: 0 }) : ''
  void ctx
  if (b.v === 'lim' || b.v === 'limsup' || b.v === 'liminf') return sub ? `${name} as ${sub} of` : `${name} of`
  if (b.v.endsWith('int')) {
    if (sub && sup) return `${name} from ${sub} to ${sup} of`
    if (sub) return `${name} over ${sub} of`
    return `${name} of`
  }
  if (sub && sup) return `${name} from ${sub} to ${sup} of`
  if (sub) return `${name} over ${sub} of`
  return `${name} of`
}

function subWords(nodes: Node[]): string {
  // v_{y0} → "y naught"; x_0 → "naught"; x_{12} → "twelve"; t_{top} → "top".
  const parts: string[] = []
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const b = n.base
    if (b.k === 'num') {
      const prevLetter = i === 0 || isLetterish(nodes[i - 1])
      if (b.v === '0' && prevLetter) parts.push('naught')
      else if (/^[1-4]{2}$/.test(b.v) || (/^\d+$/.test(b.v) && +b.v > 20)) parts.push(b.v.split('').map((d) => small[+d]).join(' '))
      else parts.push(numberWord(b.v))
      if (n.sup) parts.push(supWords(n, n.sup, { sub: true, integrals: 0 }, false))
      continue
    }
    if (b.k === 'letter') {
      // Run of plain letters: a word if ≥ 3 letters, else spelled.
      let j = i
      let word = ''
      while (j < nodes.length && nodes[j].base.k === 'letter' && !nodes[j].sub && !nodes[j].sup && !nodes[j].primes) {
        word += (nodes[j].base as { v: string }).v
        j++
      }
      if (word.length >= 3 && /^[a-z]+$/i.test(word)) {
        parts.push(word)
        i = j - 1
        continue
      }
      if (word.length > 1) {
        parts.push(word.split('').join(' '))
        i = j - 1
        continue
      }
    }
    parts.push(texNodes([n], { sub: true, integrals: 0 }))
  }
  return parts.join(' ')
}

function supWords(base: Node, sup: Node[], ctx: Ctx, group: boolean): string {
  const s = sup
  const only = s.length === 1 ? s[0] : undefined
  const ob = only?.base
  if (ob?.k === 'num' && ob.v === '2' && !only?.sub && !only?.sup) return 'squared'
  if (ob?.k === 'num' && ob.v === '3' && !only?.sub && !only?.sup) return 'cubed'
  if (ob?.k === 'sym' && (ob.v === 'circ' || ob.v === 'degree')) return 'degrees'
  if (ob?.k === 'sym' && ob.v === 'prime') return 'prime'
  if ((ob?.k === 'ch' && ob.v === '*') || (ob?.k === 'sym' && ob.v === 'ast')) return 'star'
  if (ob?.k === 'sym' && (ob.v === 'top' || ob.v === 'intercal')) return 'transpose'
  if (ob?.k === 'ch' && ob.v === '+') return 'from above'
  if (ob?.k === 'ch' && ob.v === '-') return 'from below'
  const bb = base.base
  const capital = !group && ((bb.k === 'letter' && /[A-Z]/.test(bb.v)) || (bb.k === 'accent' && bb.accent === 'bold'))
  if (ob?.k === 'letter' && ob.v === 'T' && capital) return 'transpose'
  if (ob?.k === 'letter' && ob.v === 'H' && capital) return 'conjugate transpose'
  const minusOne = s.length === 2 && s[0].base.k === 'ch' && s[0].base.v === '-' && s[1].base.k === 'num' && s[1].base.v === '1'
  if (minusOne) {
    const fnLike = !group && (capital || (bb.k === 'letter' && /[fgh]/.test(bb.v)) || isFnSym(base))
    return fnLike ? 'inverse' : 'to the power minus one'
  }
  return `to the power ${texNodes(s, { sub: false, integrals: ctx.integrals })}`
}

function atomWords(n: Node, nodes: Node[], i: number, ctx: Ctx): string {
  const b = n.base
  const words: string[] = []
  const next = nodes[i + 1]
  let applySup = true
  switch (b.k) {
    case 'empty':
      break
    case 'num':
      words.push(ctx.sub ? numberWord(b.v) : b.v)
      break
    case 'letter':
      words.push(b.v)
      break
    case 'ch': {
      const c = b.v
      if (relWords[c]) words.push(relWords[c])
      else if (binWords[c]) words.push(binWords[c])
      else if (c === '!') words.push('factorial')
      else if (c === '.' || c === ';' || c === ':') words.push(c)
      else if (c === '&') words.push(',')
      else if (c === '~') words.push(' ')
      else if (/[A-Za-z0-9]/.test(c)) words.push(c)
      else if (greekChars[c]) words.push(greekChars[c])
      else words.push(textToSpeech(c))
      break
    }
    case 'sym': {
      const v = b.v
      if (greekNames[v]) words.push(greekNames[v])
      else if (fnWords[v]) {
        // \sin^2\theta → "sine squared of theta"; \log_{10} → "log base ten of".
        let w = fnWords[v]
        if (n.sub) w += ` base ${subWords(n.sub)}`
        if (n.sup) w += ` ${supWords(n, n.sup, ctx, false)}`
        applySup = false
        words.push(hasArgument(next) ? `${w} of` : w)
      } else if (relWords[v]) words.push(relWords[v])
      else if (binWords[v]) words.push(binWords[v])
      else if (symWords[v] !== undefined) words.push(symWords[v] === '|' || symWords[v] === '‖' ? '' : symWords[v])
      else words.push(v.length > 1 ? v : '')
      break
    }
    case 'text': {
      const t = b.v.trim()
      const unit = unitExact.get(t + (n.sup ? `^${texNodes(n.sup, { sub: false, integrals: 0 }).replace('minus ', '-')}` : ''))
      const prevNum = nodes[i - 1]?.base.k === 'num' ? (nodes[i - 1].base as { v: string }).v : nodes[i - 2]?.base.k === 'num' && nodes[i - 1]?.base.k === 'sym' ? (nodes[i - 2].base as { v: string }).v : undefined
      if (unit && prevNum !== undefined) {
        words.push(prevNum === '1' ? unit.one : unit.many)
        applySup = false
      } else if (b.cmd === 'operatorname' && fnWords[t]) {
        words.push(hasArgument(next) ? `${fnWords[t]} of` : fnWords[t])
      } else if (b.cmd === 'mathbb' || b.cmd === 'mathcal' || b.cmd === 'mathfrak' || b.cmd === 'mathscr') words.push(t)
      else if (t === 'const') words.push('constant')
      else if (/^[A-Za-z]$/.test(t)) words.push(t)
      else words.push(textToSpeech(t))
      break
    }
    case 'group':
      words.push(texNodes(b.body, ctx))
      if (n.sup && complex(b.body)) {
        words.push(',', 'all', supWords(n, n.sup, ctx, true))
        applySup = false
      }
      break
    case 'frac':
      words.push(fracWords(b.num, b.den, ctx, next))
      break
    case 'binom':
      words.push(`${texNodes(b.n, ctx)} choose ${texNodes(b.r, ctx)}`)
      break
    case 'sqrt': {
      const inner = texNodes(b.body, ctx)
      const idx = b.index ? texNodes(b.index, { sub: true, integrals: 0 }) : ''
      const root = !idx || idx === 'two' ? 'the square root of' : idx === 'three' ? 'the cube root of' : `the ${idx}th root of`
      words.push(`${root} ${inner}`)
      if (complex(b.body) && next && !isRelOrBin(next) && !isClose(next)) words.push(',')
      break
    }
    case 'accent': {
      const inner = texNodes(b.body, ctx)
      const single = b.body.length === 1
      const lower = /^[a-z]$/.test(inner)
      if (b.accent === 'vec') words.push(`vector ${inner}`)
      else if (b.accent === 'bold') words.push(inner === '0' ? 'the zero vector' : lower || (single && greekNames[letterName(b.body[0])]) ? `vector ${inner}` : inner)
      else if (b.accent === 'hat') words.push(`${inner} hat`)
      else if (b.accent === 'bar') words.push(`${inner} bar`)
      else if (b.accent === 'dot') words.push(`${inner} dot`)
      else if (b.accent === 'ddot') words.push(`${inner} double dot`)
      else if (b.accent === 'tilde') words.push(`${inner} tilde`)
      else words.push(inner)
      break
    }
    case 'env':
      words.push(envWords(b.name, b.rows, ctx))
      break
    case 'arrow': {
      const label = texNodes(b.label, ctx)
      words.push(label ? `goes to, by ${label},` : 'goes to')
      break
    }
  }
  if (n.sub && !(b.k === 'sym' && fnWords[b.v])) words.push(subWords(n.sub))
  if (n.primes) words.push(n.primes === 1 ? 'prime' : n.primes === 2 ? 'double prime' : n.primes === 3 ? 'triple prime' : `${n.primes} primes`)
  if (n.sup && applySup && b.k !== 'sym') words.push(supWords(n, n.sup, ctx, false))
  else if (n.sup && applySup && b.k === 'sym' && !fnWords[b.v] && !bigOps[b.v]) words.push(supWords(n, n.sup, ctx, false))
  return words.filter(Boolean).join(' ')
}

function hasArgument(next: Node | undefined): boolean {
  if (!next || isRelOrBin(next)) return false
  const nb = next.base
  if (nb.k === 'ch' && /[,;:.)\]&]/.test(nb.v)) return false
  if (nb.k === 'sym' && (symWords[nb.v] === ',' || symWords[nb.v] === ';' || symWords[nb.v] === ' ' || relWords[nb.v])) return false
  return true
}
function unwrap(n: Node | undefined): Node | undefined {
  if (n && n.base.k === 'group' && n.base.body.length === 1 && !n.sup && !n.sub && !n.primes) return unwrap(n.base.body[0])
  return n
}

function plainNum(nodes: Node[]): string | undefined {
  return nodes.length === 1 && nodes[0].base.k === 'num' && !nodes[0].sup && !nodes[0].sub ? nodes[0].base.v : undefined
}
function isDiffOp(nodes: Node[]): boolean {
  if (nodes.length > 2 || nodes.some((n) => isRelOrBin(n))) return false
  const f = nodes[0]?.base
  return !!f && ((f.k === 'letter' && f.v === 'd') || (f.k === 'sym' && f.v === 'partial') || (f.k === 'text' && f.v.trim() === 'd'))
}

function fracWords(num: Node[], den: Node[], ctx: Ctx, next: Node | undefined): string {
  const a = plainNum(num)
  const b = plainNum(den)
  if (a !== undefined && b !== undefined) {
    const f = commonFraction(a, b)
    if (f) return f
  }
  // Leibniz notation: d/dx, dy/dx, d²s/dt², ∂f/∂x.
  if (isDiffOp(num) && isDiffOp(den)) {
    const top = num.map((n, i) => (i === 0 ? diffWord(n, ctx) : atomWords(n, num, i, { ...ctx, integrals: 0 }))).join(' ')
    const bottom = den.map((n, i) => (i === 0 ? diffWord(n, ctx) : atomWords(n, den, i, { ...ctx, integrals: 0 }))).join(' ')
    const operator = num.length === 1
    return `${top} by ${bottom}${operator && next ? ' of' : ''}`
  }
  const top = texNodes(num, { ...ctx })
  const bottom = texNodes(den, { ...ctx })
  const cTop = complex(num)
  const cBottom = complex(den)
  let s = cTop ? `${top}, all over ${bottom}` : `${top} over ${bottom}`
  if ((cBottom || den.length > 1) && next && !isRelOrBin(next) && !isClose(next) && !(next.base.k === 'ch' && /[,;:]/.test(next.base.v))) s += ', times'
  return s
}
function diffWord(n: Node, ctx: Ctx): string {
  const w = n.base.k === 'sym' ? 'partial' : 'd'
  const sup = n.sup ? ` ${supWords(n, n.sup, ctx, false)}` : ''
  return w + sup
}

function envWords(name: string, rows: Node[][][], ctx: Ctx): string {
  const cells = rows.map((r) => r.map((c) => texNodes(c, ctx)).filter((c) => c !== ''))
  const env = name.replace(/\*$/, '')
  if (/matrix$|^array$/.test(env)) {
    const det = env === 'vmatrix' || env === 'Vmatrix'
    const pre = det ? 'the determinant of the matrix' : 'the matrix'
    if (cells.every((r) => r.length === 1) && cells.length > 1) return `${det ? 'the determinant of the column' : 'the column vector'} ${cells.map((r) => r[0]).join(', ')}`
    if (cells.length === 1) return `${det ? pre + ' with row' : 'the row vector'} ${cells[0].join(', ')}`
    return `${pre} with rows ${cells.map((r) => r.join(', ')).map((r, i) => (i === cells.length - 1 && i > 0 ? `and ${r}` : r)).join('; ')}`
  }
  if (env === 'cases') return cells.map((r) => (r.length > 1 ? `${r[0]}, ${/^(if|when|for|otherwise)\b/.test(r[1]) ? '' : 'if '}${r.slice(1).join(' ')}` : r[0])).join('; ')
  return cells.map((r) => r.join(' ')).join('; ')
}

/** Speak a KaTeX string. Never throws; unknown commands are reduced to their names. */
export function texToSpeech(tex: string): string {
  if (!tex || !tex.trim()) return ''
  try {
    const p = new TexParser(tokenize(tex))
    const nodes: Node[] = []
    while (p.i < p.toks.length) {
      nodes.push(...p.seq())
      if (p.peek()?.t === '}') p.i++
    }
    return finish(texNodes(nodes, { sub: false, integrals: 0 }))
  } catch {
    return finish(tex.replace(/\\[A-Za-z]+/g, ' ').replace(/[{}^_\\$&]/g, ' '))
  }
}

// ————————————————————————————————————————— plain text → speech

const supMap: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-',
  '⁼': '=', '⁽': '(', '⁾': ')', ⁿ: 'n', ⁱ: 'i', ᵃ: 'a', ᵇ: 'b', ᶜ: 'c', ᵈ: 'd', ᵉ: 'e', ᶠ: 'f', ᵍ: 'g', ʰ: 'h', ʲ: 'j',
  ᵏ: 'k', ˡ: 'l', ᵐ: 'm', ᵒ: 'o', ᵖ: 'p', ʳ: 'r', ˢ: 's', ᵗ: 't', ᵘ: 'u', ᵛ: 'v', ʷ: 'w', ˣ: 'x', ʸ: 'y', ᶻ: 'z',
  ᴬ: 'A', ᴮ: 'B', ᴰ: 'D', ᴱ: 'E', ᴳ: 'G', ᴴ: 'H', ᴵ: 'I', ᴶ: 'J', ᴷ: 'K', ᴸ: 'L', ᴹ: 'M', ᴺ: 'N', ᴼ: 'O', ᴾ: 'P',
  ᴿ: 'R', ᵀ: 'T', ᵁ: 'U', ⱽ: 'V', ᵂ: 'W', ᵝ: 'β', ᵞ: 'γ', ᵟ: 'δ', ᶿ: 'θ', ᵠ: 'φ', ᵡ: 'χ',
}
const subMap: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-',
  '₌': '=', '₍': '(', '₎': ')', ₐ: 'a', ₑ: 'e', ₒ: 'o', ₓ: 'x', ₕ: 'h', ᵢ: 'i', ⱼ: 'j', ₖ: 'k', ₗ: 'l', ₘ: 'm',
  ₙ: 'n', ₚ: 'p', ᵣ: 'r', ₛ: 's', ₜ: 't', ᵤ: 'u', ᵥ: 'v', ᵦ: 'β', ᵧ: 'γ', ᵨ: 'ρ', ᵩ: 'φ', ᵪ: 'χ',
}
const supRe = new RegExp(`[${Object.keys(supMap).join('')}]+`, 'g')
const subRe = new RegExp(`[${Object.keys(subMap).join('')}]+`, 'g')

const LET = 'A-Za-z\\u0370-\\u03FF'
const GREEK = '\\u0370-\\u03FF'

/** Index of the bracket closing the one at `open`, or -1. */
function matchClose(s: string, open: number): number {
  const o = s[open]
  const c = o === '(' ? ')' : o === '[' ? ']' : o === '{' ? '}' : ''
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === o) depth++
    else if (s[i] === c && --depth === 0) return i
  }
  return -1
}

const hasOp = (s: string) => /(\s[+\-−=<>≤≥≈±·×/]\s|[+−=≤≥≈±]|\b(plus|minus|equals|over)\b)/.test(s.trim().replace(/^[−-]/, ''))

/** Replace ^{…}/_{…} markers that remain on simple bases with words. */
function markers(s: string): string {
  let out = ''
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if ((c === '^' || c === '_') && s[i + 1] === '{') {
      const end = matchClose(s, i + 1)
      if (end < 0) {
        out += ' '
        i++
        continue
      }
      const content = s.slice(i + 2, end)
      const baseM = /([A-Za-z0-9\u0370-\u03FF′″']+|\))\s*$/.exec(out)
      const base = baseM?.[1] ?? ''
      if (c === '_') out += ' ' + plainSub(content) + ' '
      else out += ' ' + plainSup(content, base) + ' '
      i = end + 1
      continue
    }
    out += c
    i++
  }
  return out
}
function plainSub(content: string): string {
  const parts = content
    .replace(/([A-Za-z\u0370-\u03FF])0(?!\d)/g, '$1 0naught')
    .split(/([+\-−=,]|\s+)/)
    .filter((p) => p && !/^\s+$/.test(p))
  return parts
    .map((p) => {
      if (p === '0naught') return 'naught'
      if (p === '+') return 'plus'
      if (p === '-' || p === '−') return 'minus'
      if (p === '=') return 'equals'
      if (p === ',') return ','
      if (/^\d+$/.test(p)) return p === '0' && parts.length === 1 ? 'naught' : numberWord(p)
      if (/^[A-Za-z]{3,}$/.test(p)) return p
      // y0 → y naught; 2n → two n; PQ → P Q
      return p
        .replace(/(\d+)/g, ' $1 ')
        .trim()
        .split(/\s+/)
        .map((q) => (/^\d+$/.test(q) ? numberWord(q) : q.length > 1 && !englishShort.has(q) ? q.split('').join(' ') : q))
        .join(' ')
    })
    .join(' ')
    .replace(/ ,/g, ',')
}
function plainSup(content: string, base: string): string {
  const c = content.trim()
  if (c === '2') return 'squared'
  if (c === '3') return 'cubed'
  if (c === '*') return 'star'
  if (c === '+') return 'from above'
  if (c === '-' || c === '−') return 'from below'
  if (c === '-1' || c === '−1') return /^[A-Zfgh]$/.test(base) ? 'inverse' : 'to the power minus one'
  if (c === 'T' && /^[A-Z]$/.test(base)) return 'transpose'
  return `to the power ${inline(c, true)}`
}

/** Plain-text maths fragment → words (used for marker contents). */
function inline(s: string, splitLetters = false): string {
  let t = s.replace(/([A-Za-z\d])-(?=[A-Za-z\d])/g, '$1 − ')
  t = slashes(t)
  t = markers(t)
  t = symbols(t)
  if (splitLetters) t = t.replace(/\b([a-z]{2,3})\b/g, (w) => (englishShort.has(w) ? w : w.split('').join(' ')))
  return t.replace(/\s+/g, ' ').trim()
}

/** Simple fractions a/b on tokens (markers allowed). */
function slashes(s: string): string {
  const operand = `(?:√?[−-]?[${LET}0-9.′″']+(?:[_^]\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\})*)`
  const re = new RegExp(`(${operand})\\s?/\\s?(${operand})`, 'g')
  let prev = ''
  let t = s
  // Repeat for chains such as a/b/c.
  for (let k = 0; k < 3 && prev !== t; k++) {
    prev = t
    t = t.replace(re, (m, a: string, b: string) => {
      if (/^\d+$/.test(a) && /^\d+$/.test(b)) return commonFraction(a, b) ?? `${a} over ${b}`
      if (/^[A-Za-z]{3,}$/.test(a) && /^[A-Za-z]{3,}$/.test(b) && a !== 'the' && b !== 'the') return `${a} or ${b}`
      return `${a} over ${b}`
    })
  }
  return t
}

function symbols(s: string): string {
  let t = s
  t = t.replace(/∇\s*·/g, ' the divergence of ').replace(/∇\s*×/g, ' the curl of ').replace(/∇²/g, ' the laplacian of ')
  t = t.replace(/∇(?=\s*[A-Za-z\u0370-\u03FF(])/g, ' the gradient of ').replace(/∇/g, ' del ')
  // × between numbers without spaces is a dimension (2×2 matrix).
  t = t.replace(/(\d)×(\d)/g, '$1 by $2').replace(/\b([a-z])×([a-z])\b/g, '$1 by $2')
  t = t.replace(/(\S+)\s*×\s*(\S+)/g, (m, a: string, b: string) => {
    const single = (w: string) => /^[A-Za-z\u0370-\u03FF]$|^[A-Za-z][_^]|hat$|^\(?[A-Z][a-z\u0370-\u03FF]?$/.test(w.replace(/[()]/g, ''))
    return `${a} ${single(a) && single(b) ? 'cross' : 'times'} ${b}`
  })
  t = t.replace(/×/g, ' times ')
  t = t.replace(/\(\s*·\s*\)/g, ' ').replace(/·/g, ' times ').replace(/∙|⋅/g, ' times ')
  t = t.replace(/±/g, ' plus or minus ').replace(/∓/g, ' minus or plus ')
  t = t.replace(/≈|≃|≅/g, ' is approximately ').replace(/≤|⩽/g, ' is less than or equal to ').replace(/≥|⩾/g, ' is greater than or equal to ')
  t = t.replace(/≠/g, ' is not equal to ').replace(/≡/g, ' is identical to ').replace(/≪/g, ' is much less than ').replace(/≫/g, ' is much greater than ')
  t = t.replace(/⇒|⟹/g, ', so ').replace(/⇔|⟺/g, ' if and only if ').replace(/⇐/g, ', because ')
  t = t.replace(/→\s*(?=[−-]?\d+(?:\.\d+)?(?![A-Za-z\d.])|∞|[+−-]?\s*∞)/g, ' approaches ').replace(/→|⟶/g, ' goes to ')
  t = t.replace(/←|⟵/g, ' becomes ').replace(/↔|⟷/g, ' corresponds to ').replace(/↦|⟼/g, ' maps to ')
  t = t.replace(/∝/g, ' is proportional to ').replace(/∉/g, ' is not in ').replace(/∈/g, ' is in ').replace(/∩/g, ' intersect ').replace(/∪/g, ' union ')
  t = t.replace(/∘/g, ' composed with ').replace(/⟂|⊥/g, ' is perpendicular to ').replace(/∥/g, ' is parallel to ')
  t = t.replace(/∞/g, ' infinity ').replace(/∂/g, ' partial ').replace(/∅/g, ' the empty set ').replace(/∀/g, ' for all ').replace(/∃/g, ' there exists ')
  t = t.replace(/½/g, ' one half ').replace(/¼/g, ' one quarter ').replace(/¾/g, ' three quarters ').replace(/⅓/g, ' one third ').replace(/⅔/g, ' two thirds ')
  t = t.replace(/ℝ/g, ' R ').replace(/ℕ/g, ' N ').replace(/ℤ/g, ' Z ').replace(/ℚ/g, ' Q ').replace(/ℂ/g, ' C ').replace(/ℓ/g, ' l ').replace(/ħ/g, ' h bar ')
  t = t.replace(/[⌊⌈]/g, ' the floor of ').replace(/[⌋⌉⟨⟩]/g, ' ')
  t = t.replace(/°/g, ' degrees ').replace(/%/g, ' percent ').replace(/‰/g, ' per mille ')
  t = t.replace(/([A-Za-z\d)\u0370-\u03FF])√/g, '$1 times √').replace(/√/g, ' the square root of ').replace(/∛/g, ' the cube root of ')
  t = t.replace(/∑/g, ' the sum of ').replace(/∏/g, ' the product of ')
  t = t.replace(/(^|[\s(=,[;:])[−-](?=\s*[\d.]|\s*[A-Za-z\u0370-\u03FF(√∞])/g, '$1 minus ')
  t = t.replace(/\s[−-]\s/g, ' minus ').replace(/−/g, ' minus ')
  t = t.replace(/\+/g, ' plus ')
  t = t.replace(/\s*=\s*/g, ' equals ').replace(/\s*<\s*/g, ' is less than ').replace(/\s*>\s*/g, ' is greater than ')
  t = t.replace(/(\d|\b[a-z])!(?=\s|$|[,.;)])/g, '$1 factorial')
  t = t.replace(/([A-Za-z\u0370-\u03FF])\*/g, '$1 star').replace(/\s\*\s/g, ' times ')
  t = t.replace(/\s~\s/g, ' is distributed as ').replace(/~(?=\s*\d)/g, ' about ')
  // primes
  t = t.replace(/‴/g, ' triple prime ').replace(/″|''/g, ' double prime ').replace(/′/g, ' prime ')
  t = t.replace(new RegExp(`(^|[^A-Za-z])([A-Za-z]{1,2}|[${GREEK}])'(?![A-Za-z])`, 'g'), '$1$2 prime')
  // Greek
  t = t.replace(/[\u0370-\u03FF]/g, (g) => (greekChars[g] ? ` ${greekChars[g]} ` : ' '))
  return t
}

const SENT_FN = Object.keys(fnWords).filter((k) => !['rank', 'div', 'curl', 'grad', 'proj', 'arg', 'sgn', 'Re', 'Im', 'gcd'].includes(k))
// Letters that mostly name functions before a parenthesis in prose.
const fnLetters = new Set(['f', 'g', 'h', 'F', 'G', 'H', 'P', 'N', 'B', 'C', 'E', 'K', 'Q', 'R', 'S', 'T', 'V', 'W', 'Φ', 'φ', 'ψ', 'Ψ', 's', 'x', 'y', 'z', 'r', 'q'])

/** Parentheses and brackets: √(…), sin(…), f(x), (…)², (…)/… , 2(…). Innermost first. */
function groups(s: string): string {
  let t = s
  for (let guard = 0; guard < 200; guard++) {
    // Find an innermost opening bracket.
    let open = -1
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '(' || t[i] === '[') open = i
      else if ((t[i] === ')' || t[i] === ']') && open >= 0) break
    }
    if (open < 0) break
    const close = matchClose(t, open)
    if (close < 0) {
      t = t.slice(0, open) + ' ' + t.slice(open + 1)
      continue
    }
    const inner = t.slice(open + 1, close).trim()
    const before = t.slice(0, open)
    let after = t.slice(close + 1)
    const square = t[open] === '['
    const cx = hasOp(inner)
    const continues = /^\s*[^\s.,;:!?)\]]/.test(after) && !/^\s*(?:[=<>≤≥≈≠→⇒]|\bis\b|\bequals\b)/.test(after)
    let rep: string | undefined
    let cut = before.length
    // (…)^{…}
    let supTail = ''
    if (after.startsWith('^{')) {
      const e = matchClose(after, 1)
      if (e > 0) {
        supTail = after.slice(2, e)
        after = after.slice(e + 1)
      }
    }
    const fnM = new RegExp(`(?:^|[^A-Za-z])(${SENT_FN.join('|')})(\\^\\{[^{}]*\\})?\\s?$`).exec(before)
    const letterM = new RegExp(`(?:^|[^A-Za-z])([A-Za-z]|[${GREEK}])((?:′|″|'|_\\{[^{}]*\\})*)$`).exec(before)
    if (before.endsWith('√')) {
      cut = open - 1
      rep = `${/[A-Za-z\d)\u0370-\u03FF]$/.test(before.slice(0, -1)) ? ' times' : ''} the square root of ${inner}${cx && continues ? ',' : ''} `
    } else if (fnM) {
      cut = before.length - (fnM[1].length + (fnM[2]?.length ?? 0) + (fnM[0].endsWith(' ') ? 1 : 0))
      const sq = fnM[2] ? ' ' + plainSup(fnM[2].slice(2, -1), '') : ''
      rep = ` ${fnWords[fnM[1]]}${sq} of ${inner}${cx && continues ? ',' : ''} `
    } else if (letterM && !square && letterM[1] === 'C' && /^[^,]+,[^,]+$/.test(inner) && !letterM[2]) {
      const [n, k] = inner.split(',')
      cut = before.length - 1
      rep = ` ${n.trim()} choose ${k.trim()} `
    } else if (letterM && !square && letterM[1] === 'O' && !letterM[2]) {
      cut = before.length - 1
      rep = ` order ${inner}${cx && continues ? ',' : ''} `
    } else if (letterM && square && letterM[1] === 'E' && !letterM[2]) {
      cut = before.length - 1
      rep = ` the expected value of ${inner}${cx && continues ? ',' : ''} `
    } else if (letterM && !square && letterM[1] === 'P' && !letterM[2] && /[=<>≤≥∈]|\|/.test(inner)) {
      cut = before.length - 1
      rep = ` the probability that ${inner}${continues ? ',' : ''} `
    } else if (letterM && !square) {
      const simpleArg = !cx
      const name = letterM[1]
      const primed = /′|″|'/.test(letterM[2])
      if (simpleArg || fnLetters.has(name) || primed) rep = ` of ${inner}${cx && continues ? ',' : ''} `
      else rep = ` times ${inner}${cx && continues ? ',' : ''} `
    } else if (/\)(?:′|″|')+$/.test(before)) {
      // (f∘g)′(x)
      rep = ` of ${inner}${cx && continues ? ',' : ''} `
    } else if (/(\d|\)|\]|\||⦅|⦆)$/.test(before)) {
      // 2(1 − p), (2)(1.5), |a|(…)
      rep = ` times ${inner}${cx && continues ? ',' : ''} `
    } else if (/\/\s*$/.test(before)) {
      // a/(b + c)
      cut = before.replace(/\/\s*$/, '').length
      rep = ` over ${inner}${continues ? ',' : ''} `
    }
    if (rep === undefined) {
      // A plain group: drop the brackets when maths follows it, keep them as a pause otherwise.
      if (supTail) rep = ` ${inner}, all ${plainSup(supTail, ')')}${continues ? ',' : ''} `
      else if (/^\s*\//.test(after)) {
        after = after.replace(/^\s*\/\s*/, '')
        rep = ` ${inner}, over `
      } else if (inner.includes(',') || prose(inner)) rep = ` ⦅${inner}⦆ `
      else rep = ` ${inner}${continues && cx ? ',' : ''} `
    } else if (supTail) rep = rep.replace(/,?\s*$/, '') + `, all ${plainSup(supTail, ')')}${continues ? ',' : ''} `
    else if (/^\s*\//.test(after)) {
      after = after.replace(/^\s*\/\s*/, '')
      rep = rep.replace(/,?\s*$/, '') + ', over '
    }
    // (a)(b): the left group is resolved first, so mark the product now.
    if (/^[(\[]/.test(after) && !rep.includes('⦅') && !/over\s*$/.test(rep)) rep = rep.replace(/,?\s*$/, '') + ' times '
    t = t.slice(0, cut) + rep + after
  }
  return t.replace(/⦅/g, '(').replace(/⦆/g, ')')
}

/** True for an English aside such as "here h is negative" (keep its brackets as a pause). */
function prose(inner: string): boolean {
  const words = inner.match(/[A-Za-z]{4,}/g) ?? []
  return words.some((w) => !fnWords[w] && !/^(the|of)$/.test(w))
}

/** |…| and ‖…‖ pairs. */
function bars(s: string): string {
  let t = s.replace(/\[([^[\]|]+)\|([^[\]|]+)\]/g, ' the augmented matrix $1 bar $2 ')
  t = t.replace(/‖([^‖]+)‖/g, (m, x: string) => ` the norm of ${x.trim()},`)
  let out = ''
  let i = 0
  while (i < t.length) {
    if (t[i] === '|') {
      const j = t.indexOf('|', i + 1)
      if (j > i + 1) {
        const inner = t.slice(i + 1, j).trim()
        const vector = /^([abcuvwrFEBp]|[A-Z][a-z])$/.test(inner) || /^∇/.test(inner) || /^(?:A|a)?[a-z] [+−-] [a-z]$|^A[a-z] [−-] A[a-z]$/.test(inner)
        const segment = /^[A-Z]{2}(?:_\{\d+\})?$/.test(inner)
        const lead = segment ? 'the length of' : vector ? 'the magnitude of' : 'the absolute value of'
        const prev = out.trimEnd().slice(-1)
        const lastWord = /([A-Za-z]+)\s*$/.exec(out)?.[1] ?? ''
        const fnBefore = !!fnWords[lastWord] || /^(of|the|and|or|is|are|by|to|at|in|on|with|for|from|log|base|than|sum)$/.test(lastWord) || lastWord.length > 3
        const times = /[A-Za-z\d)\u0370-\u03FF}]$/.test(out) && !fnBefore ? ' times' : ''
        void prev
        let tail = t.slice(j + 1)
        let sup = ''
        if (tail.startsWith('^{')) {
          const e = matchClose(tail, 1)
          if (e > 0) {
            sup = ', ' + plainSup(tail.slice(2, e), ')')
            tail = tail.slice(e + 1)
          }
        }
        const more = /^\s*[^\s.,;:!?)\]=<>≤≥≈]/.test(tail) && !/^\s*(is|equals)\b/.test(tail)
        out += `${times} ${lead} ${inner}${sup}${(inner.includes(' ') || sup) && more ? ',' : ''} `
        t = out + tail
        i = out.length
        continue
      }
      out += ' '
      i++
      continue
    }
    out += t[i]
    i++
  }
  return out
}

function bigOperators(s: string): string {
  let t = s
  const bound = (b: string) => b.replace(/^\{|\}$/g, '')
  // lim_{h→0}, lim(Δt→0)
  t = t.replace(/\blim_\{([^{}]*)\}\s*/g, (m, b: string) => ` the limit as ${b.replace(/→/g, ' approaches ')} of `)
  t = t.replace(/\blim\s?\(([^()]*→[^()]*)\)\s*/g, (m, b: string) => ` the limit as ${b.replace(/→/g, ' approaches ')} of `)
  t = t.replace(/\blim\b(?!_)/g, ' the limit of ')
  // Integrals with optional bounds; mark the differential.
  const intNames: Record<string, string> = { '∫': 'the integral', '∬': 'the double integral', '∭': 'the triple integral', '∮': 'the closed integral', '∯': 'the closed surface integral' }
  t = t.replace(/([∫∬∭∮∯])\^(\{[^{}]*\})_(\{[^{}]*\})/g, '$1_$3^$2')
  t = t.replace(/([∫∬∭∮∯])(?:_(\{(?:[^{}]|\{[^{}]*\})*\}))?(?:\^(\{(?:[^{}]|\{[^{}]*\})*\}))?\s*/g, (m, op: string, lo?: string, hi?: string) => {
    const name = intNames[op]
    const from = lo ? inline(bound(lo)) : ''
    const to = hi ? inline(bound(hi)) : ''
    return ` ${name}${from && to ? ` from ${from} to ${to}` : from ? ` over ${from}` : ''} of ⟪INT⟫`
  })
  // Differential after an integral: " dx" → ", d x" (first one following each integral).
  for (let guard = 0; guard < 10 && t.includes('⟪INT⟫'); guard++) {
    const k = t.indexOf('⟪INT⟫')
    const rest = t.slice(k + 5)
    const m = new RegExp(`(\\s?)\\bd([A-Za-z${GREEK}])(?![A-Za-z])`).exec(rest)
    if (m && m.index < 80) {
      const fixed = rest.slice(0, m.index).replace(/\s+$/, '') + `, d ${m[2]}` + rest.slice(m.index + m[0].length)
      t = t.slice(0, k) + fixed
    } else t = t.slice(0, k) + rest
  }
  // Σ as an operator; Σ as a symbol (covariance matrix) stays "sigma".
  t = t.replace(/Σ(?:_(\{[^{}]*\}))?(?:\^(\{[^{}]*\}))?(?=\s*[A-Za-z\d(\u0370-\u03FF√½])/g, (m, lo?: string, hi?: string) => {
    const from = lo ? inline(bound(lo).replace(/=/g, ' = ')) : ''
    const to = hi ? inline(bound(hi)) : ''
    const sub = (x: string) => x.replace(/\b(\d+)\b/g, (d) => numberWord(d))
    return ` the sum${from && to ? ` from ${sub(from)} to ${sub(to)}` : from ? ` over ${sub(from)}` : ''} of `
  })
  return t
}

function units_(s: string): string {
  let t = s
  for (const u of units) {
    const re = new RegExp(`(\\d(?:[\\d.]*\\d)?)\\s?${u.re}(?![A-Za-z\\d])`, 'g')
    t = t.replace(re, (m, n: string) => `${n} ${n === '1' ? u.one : u.many}`)
  }
  t = t.replace(/(\d)\s?°(?!\s?[CF]\b)/g, (m, d: string, off: number, all: string) => {
    const num = /[\d.]+$/.exec(all.slice(0, off + 1))?.[0]
    return `${d} ${num === '1' ? 'degree' : 'degrees'}`
  })
  t = t.replace(/(\d)\s?°C\b/g, '$1 degrees Celsius').replace(/(\d)\s?%/g, '$1 percent')
  return t
}

function derivatives(s: string): string {
  const v = `[A-Za-z${GREEK}]`
  const sq = (x?: string) => (x ? (x === '^{2}' ? ' squared' : ` ${plainSup(x.slice(2, -1), 'd')}`) : '')
  // d²s/dt², dy/dx, ∂f/∂x, ∂²f/∂x²
  return s.replace(new RegExp(`(?<![A-Za-z])([d∂])(\\^\\{\\d\\})?(${v})?\\s?/\\s?([d∂])(${v})(\\^\\{\\d\\})?(?![A-Za-z])`, 'g'), (m, d1: string, p1: string | undefined, f: string | undefined, d2: string, x: string, p2: string | undefined, off: number, all: string) => {
    const w1 = d1 === '∂' ? 'partial' : 'd'
    const w2 = d2 === '∂' ? 'partial' : 'd'
    const top = `${w1}${sq(p1)}${f ? ' ' + f : ''}`
    const rest = all.slice(off + m.length)
    const operator = !f && /^\s?[(A-Za-z\u0370-\u03FF\d[]/.test(rest)
    return ` ${top} by ${w2} ${x}${sq(p2)}${operator ? ' of' : ''} `
  })
}

function matrices(s: string): string {
  let t = s.replace(/\[\[([^[\]]*(?:\],\s*\[[^[\]]*)*)\]\]/g, (m, body: string) => {
    const rows = body.split(/\],\s*\[/).map((r) => r.trim())
    return ` the matrix with rows ${rows.map((r, i) => (i === rows.length - 1 ? `and ${r}` : r)).join('; ')} `
  })
  t = t.replace(/\[([^[\]]*;[^[\]]*)\]/g, (m, body: string) => {
    const rows = body.split(';').map((r) => r.trim())
    return ` the matrix with rows ${rows.map((r, i) => (i === rows.length - 1 ? `and ${r}` : r)).join('; ')} `
  })
  return t
}

const nextTokenRe = /^\s?([A-Za-z]+|[\u0370-\u03FF]|[\d|√_^]|[−-]\d)/
function functionWords(s: string): string {
  // Function names applied without parentheses: "sin θ", "cos²θ", "det A", "tr A", "log₂ n".
  let t = s.replace(/\blog_\{(\w+)\}\s?/g, (m, b: string) => ` log base ${b} of `)
  const re = new RegExp(`(?<![A-Za-z{])(${SENT_FN.join('|')})(\\^\\{[^{}]*\\})?(?![A-Za-z])(?!\\s?base)`, 'g')
  t = t.replace(re, (m, fn: string, sup: string | undefined, off: number, all: string) => {
    const rest = all.slice(off + m.length)
    const p = sup ? ' ' + plainSup(sup.slice(2, -1), '') : ''
    // Applied when a maths token follows: a single letter, a Greek letter, a number, |, √, a marker.
    const next = nextTokenRe.exec(rest)?.[1] ?? ''
    const token = next.length === 1 || /^[\u0370-\u03FF\d|√_^]/.test(next) || /^[−-]\d/.test(next) || (next.length <= 3 && /^[a-z]+$/.test(next) && !englishShort.has(next) && !/^(has|and|are|was)$/.test(next)) || (/^[A-Z]$/.test(next[0] ?? '') && next.length <= 2)
    if (fn === 'det' || fn === 'tr') return ` ${fnWords[fn]}${p}${token && !/^[−-]/.test(next) ? ' of' : ''} `
    if (!token) return m
    return ` ${fnWords[fn]}${p} of `
  })
  t = t.replace(/\bVar\b(?=\s?[A-Z])/g, ' the variance of ')
  return t
}

const abbreviations: [RegExp, string][] = [
  [/\be\.\s?g\.(?=\s|,|$)/gi, 'for example'],
  [/\bi\.\s?e\.(?=\s|,|$)/gi, 'that is'],
  [/\betc\.(?=\s*$)/g, 'and so on.'],
  [/\betc\.?/g, 'and so on'],
  [/\bcf\./g, 'compare'],
  [/\bapprox\./g, 'approximately'],
  [/\bw\.r\.t\./g, 'with respect to'],
  [/\bvs\.?(?=\s|$|[,;])/g, 'versus'],
  [/\bFig\.(?=\s)/g, 'Figure'],
  [/\bEq\.(?=\s)/g, 'Equation'],
  [/\biff\b/g, 'if and only if'],
  [/\bs\.t\./g, 'such that'],
]

/** Speak a plain sentence that may contain unicode mathematics, inline TeX and units. */
export function textToSpeech(text: string): string {
  if (!text || !text.trim()) return ''
  let t = text.normalize('NFC')
  // Inline TeX runs.
  t = t.replace(/\$\$([^$]+)\$\$|\$([^$]+)\$/g, (m, a?: string, b?: string) => ` ${texToSpeech(a ?? b ?? '')} `)
  t = t.replace(/\\\((.+?)\\\)|\\\[(.+?)\\\]/g, (m, a?: string, b?: string) => ` ${texToSpeech(a ?? b ?? '')} `)
  // Leftover TeX commands written straight into prose (\frac, \sqrt…).
  if (/\\[A-Za-z]+\s*[{\\]|\\(frac|sqrt|cdot|times|theta|pi|alpha|Delta)\b/.test(t)) t = t.replace(/(?:[^\s,.;]*\\[A-Za-z]+[^\s,.;]*)+/g, (m) => ` ${texToSpeech(m)} `)
  // Typography.
  t = t.replace(/[\u00A0\u2007\u202F\u2009\u200A]/g, ' ').replace(/[\u200B-\u200D\uFEFF]/g, '')
  t = t.replace(/[‘’‛`´]/g, "'").replace(/[“”„]/g, '"').replace(/…/g, '...')
  t = t.replace(/(\d)\s?[–—]\s?(\d)/g, '$1 to $2').replace(/\s[—–]\s|—/g, ', ').replace(/–/g, ' ').replace(/‐|‑/g, '-')
  for (const [re, w] of abbreviations) t = t.replace(re, w)
  t = t.replace(/ {2,}[→⟶] {2,}/g, ', then ').replace(/\(\s*·\s*\)/g, ' ')
  t = t.replace(/, \.\.\., /g, ', up to ').replace(/,\s*\.\.\.\s*,\s*/g, ', up to ').replace(/\s[+−-]\s\.\.\./g, ', and so on')
  // Scientific notation.
  t = t.replace(/(\d(?:\.\d+)?)[eE]([−+-]?\d+)\b/g, (m, a: string, e: string) => `${a} times 10 to the power ${e.replace(/^\+/, '').replace(/^[−-]/, 'minus ')}`)
  t = t.replace(/(\d)\s?[×·]\s?10([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (m, a: string, e: string) => `${a} times 10^{${e.split('').map((c) => supMap[c]).join('')}}`)
  // Accents: î, ĵ, x̄, ŷ …
  t = t.normalize('NFD').replace(/([A-Za-z\u0131\u0237])\u0302/g, (m, l: string) => ` ${l === '\u0131' ? 'i' : l === '\u0237' ? 'j' : l} hat `).replace(/([A-Za-z])\u0304/g, ' $1 bar ').replace(/([A-Za-z])\u0307/g, ' $1 dot ').replace(/([A-Za-z])\u0308/g, (m, l: string) => (/[aeiouyAEIOUY]/.test(l) ? m : ` ${l} double dot `)).normalize('NFC')
  // Unicode super/subscripts → markers.
  t = t.replace(supRe, (m) => `^{${m.split('').map((c) => supMap[c]).join('')}}`).replace(subRe, (m) => `_{${m.split('').map((c) => subMap[c]).join('')}}`)
  t = t.replace(/\^\{([^{}]*)\}\^\{([^{}]*)\}/g, '^{$1$2}').replace(/_\{([−-])\}([\u0370-\u03FF\w])/g, '_{$1$2}')
  // ASCII ^x / _x / ^(…)
  t = t.replace(/\^\(/g, () => '^⦃').replace(/\^⦃([^()]*(?:\([^()]*\)[^()]*)*)\)/g, '^{$1}').replace(/\^⦃/g, '^(')
  t = t.replace(/\^([−-]?[A-Za-z0-9\u0370-\u03FF.]+)/g, (m, x: string) => `^{${x.replace(/\.$/, '')}}${x.endsWith('.') ? '.' : ''}`)
  t = t.replace(/_([A-Za-z0-9\u0370-\u03FF]+)/g, '_{$1}')
  t = t.replace(/(\}|[A-Za-z\u0370-\u03FF])\*(?![A-Za-z\d(])/g, '$1^{*}')
  t = t.replace(/\blog_\{(\d+)\}/g, ' log base $1 ').replace(/ℝ\^\{(\w+)\}/g, ' R $1 ')
  t = derivatives(t)
  t = units_(t)
  t = matrices(t)
  t = bars(t)
  t = bigOperators(t)
  t = groups(t)
  t = functionWords(t)
  t = slashes(t)
  // Leftover slashes between longer expressions.
  t = t.replace(/\s\/\s/g, ' over ').replace(/(\S)\/(\S)/g, '$1 over $2')
  t = markers(t)
  t = symbols(t)
  // Number glued to letters: 2xh → 2 x h, 4ac → 4 a c (not 2D, 3rd, RK4).
  t = t.replace(/\b(\d+(?:\.\d+)?)([A-Za-z]{1,3})\b/g, (m, n: string, l: string) => (/^(st|nd|rd|th|D|G|s)$/.test(l) ? m : `${n} ${l.split('').join(' ')}`))
  // Short letter clusters inside maths: "ad minus bc" → "a d minus b c".
  t = t.replace(/\s+/g, ' ').replace(/(?<![A-Za-z])d([xyzt])(?![A-Za-z])/g, 'd $1')
  t = splitClusters(t)
  return finish(t)
}

const OPW = 'equals|plus|minus|times|over|cross|dot|squared|cubed|inverse|transpose|prime|than|to the power'
const acronyms = new Set(['ODE', 'PDE', 'RK', 'RREF', 'SHM', 'LHS', 'RHS', 'FPS', 'CPU', 'GPU', 'USA', 'UK', 'US', 'TV', 'OK', 'ID', 'AI', 'PI', 'SE', 'KE', 'PE', 'AGM', 'CLT', 'LLN', 'FTC'])
const capitalWords = new Set(['An', 'As', 'At', 'Be', 'By', 'Do', 'Go', 'He', 'If', 'In', 'Is', 'It', 'Me', 'My', 'No', 'Of', 'On', 'Or', 'So', 'To', 'Up', 'Us', 'We', 'Am', 'Oh', 'Ok'])
/** Letter clusters next to spoken operators are products of variables: "ad minus bc" → "a d minus b c". */
function splitClusters(s: string): string {
  const re = new RegExp(`(?<=\\b(?:${OPW}) |^)([A-Za-z]{2,3})(?= (?:${OPW})\\b|[,.;:]|$)|(?<=\\b(?:${OPW}) )([A-Za-z]{2,3})\\b|(?<![A-Za-z'])([A-Za-z]{2,3})(?= (?:${OPW})\\b)`, 'g')
  return s.replace(re, (m: string, _a: string, _b: string, _c: string, off: number, all: string) => {
    if (englishShort.has(m.toLowerCase()) || acronyms.has(m) || capitalWords.has(m)) return m
    if (/^[A-Z][a-z]{2}$/.test(m)) return m
    // Whole-sentence words such as "hex" are not products.
    if (all.trim() === m) return m
    return m.split('').join(' ')
  })
}

/** Final pass shared by both converters: plain ASCII (diacritics kept), tidy spacing and punctuation. */
function finish(s: string): string {
  let t = s
  t = t.replace(/[\u0370-\u03FF]/g, (g) => (greekChars[g] ? ` ${greekChars[g]} ` : ' '))
  t = t.replace(/[{}]/g, ' ').replace(/\^/g, ' to the power ').replace(/_/g, ' ').replace(/\\/g, ' ').replace(/\$/g, ' ')
  t = t.replace(/#/g, ' number ').replace(/&/g, ' and ').replace(/\|/g, ' ').replace(/~/g, ' ').replace(/`/g, "'").replace(/[⟪⟫]|INT/g, (m) => (m === 'INT' ? m : ' '))
  t = t.replace(/⟪INT⟫/g, ' ')
  // Anything else outside ASCII that is not a Latin letter with a diacritic.
  t = t.replace(/[^\x20-\x7E\n]/gu, (c) => (/\p{Script=Latin}/u.test(c) && /\p{L}/u.test(c) ? c : greekChars[c] ? ` ${greekChars[c]} ` : ' '))
  t = t.replace(/\s+/g, ' ')
  t = t.replace(/\s+([,.;:!?)\]])/g, '$1').replace(/([([])\s+/g, '$1')
  t = t.replace(/\(\s*\)|\[\s*\]/g, '')
  t = t.replace(/,(\s*,)+/g, ',').replace(/,\s*([.;:!?])/g, '$1').replace(/;\s*([.,;:!?])/g, ';').replace(/([(\[])\s*,\s*/g, '$1')
  t = t.replace(/\b(of|by|the|over|times|plus|minus|equals|so)\s*,/g, '$1').replace(/^\s*[,;]\s*/, '').replace(/,\s*$/, '')
  t = t.replace(/\b(of|equals|plus|minus|times) (equals|is)\b/g, '$2').replace(/([:;]),/g, '$1').replace(/\b(order|times|of) \1\b/g, '$1')
  t = t.replace(/\b(is|are) is approximately\b/g, '$1 approximately').replace(/\bis is\b/g, 'is')
  t = t.replace(/\bof of\b/g, 'of').replace(/\bthe the\b/g, 'the').replace(/\bminus minus\b/g, 'minus minus')
  t = t.replace(/ +/g, ' ').trim()
  return t
}

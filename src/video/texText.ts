// Readable Unicode for a KaTeX formula: the fallback when a formula cannot be rasterized
// (Safari taints canvases that draw SVG <foreignObject>), e.g. "v_x = v_0\cos\theta" → "vₓ = v₀ cos θ".

const symbols: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', sigma: 'σ', varsigma: 'ς',
  tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐',
  Leftrightarrow: '⇔', iff: '⇔', implies: '⇒', mapsto: '↦', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈',
  sim: '∼', simeq: '≃', equiv: '≡', propto: '∝', infty: '∞', partial: '∂', nabla: '∇', int: '∫', iint: '∬', oint: '∮', sum: '∑',
  prod: '∏', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃', emptyset: '∅',
  circ: '∘', degree: '°', prime: '′', ldots: '…', cdots: '⋯', dots: '…', vdots: '⋮', ddots: '⋱', perp: '⊥', parallel: '∥',
  angle: '∠', triangle: '△', star: '⋆', ast: '∗', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
  vert: '|', Vert: '‖', mid: '|', lvert: '|', rvert: '|', lVert: '‖', rVert: '‖', imath: 'ı', jmath: 'ȷ', ell: 'ℓ', hbar: 'ℏ',
  Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', cdotp: '·', colon: ':', setminus: '∖', wedge: '∧', vee: '∨', neg: '¬', lnot: '¬', oplus: '⊕',
  otimes: '⊗', dagger: '†', checkmark: '✓', quad: ' ', qquad: ' ', enspace: ' ', thinspace: ' ', space: ' ', displaystyle: '',
  textstyle: '', scriptstyle: '', limits: '', nolimits: '', middle: '', bigl: '', bigr: '', Bigl: '', Bigr: '', big: '', Big: '',
  bigg: '', Bigg: '', biggl: '', biggr: '', left: '', right: '', lbrace: '{', rbrace: '}', backslash: '\\', '%': '%',
}
const functions = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'arg', 'deg', 'dim', 'ker', 'gcd', 'Pr', 'tr', 'sgn'])
const textLike = new Set(['text', 'textrm', 'textit', 'textbf', 'textsf', 'texttt', 'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathtt', 'mathcal', 'boldsymbol', 'bm', 'operatorname', 'mbox', 'hbox', 'mathnormal', 'pmb'])
const blackboard: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' }
const sup: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼',
  '(': '⁽', ')': '⁾', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ',
  o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ', T: 'ᵀ', '′': '′', '∘': '°', '°': '°', '*': '*',
}
const sub: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌',
  '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ',
  u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
}
const accents: Record<string, string> = { vec: '\u20d7', hat: '\u0302', widehat: '\u0302', dot: '\u0307', ddot: '\u0308', bar: '\u0304', overline: '\u0305', tilde: '\u0303', widetilde: '\u0303' }
const arrows = new Set(['to', 'rightarrow', 'leftarrow', 'Rightarrow', 'Leftarrow', 'Leftrightarrow', 'iff', 'implies', 'mapsto'])

/** "(a + b)" or "(a + b)²": one outer pair of parentheses around everything (superscripts may follow). */
function parenthesized(x: string): boolean {
  if (!x.startsWith('(')) return false
  let depth = 0
  for (let i = 0; i < x.length; i++) {
    if (x[i] === '(') depth++
    else if (x[i] === ')' && --depth === 0) return /^[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ⁺⁻′]*$/.test(x.slice(i + 1))
  }
  return false
}

function script(text: string, map: Record<string, string>, mark: string): string {
  const chars = [...text]
  if (chars.length && chars.every((c) => c in map)) return chars.map((c) => map[c]).join('')
  if (/^[\p{L}\p{N}′]+$/u.test(text)) return mark + text
  return `${mark}(${text})`
}

class Parser {
  i = 0
  constructor(private s: string) {}
  private skipSpace() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++
  }
  private command(): string {
    // at '\\'
    const m = /^\\([a-zA-Z]+\*?|.)/.exec(this.s.slice(this.i))
    if (!m) {
      this.i++
      return ''
    }
    this.i += m[0].length
    return m[1]
  }
  private group(): string {
    // at '{' – returns the raw inner text
    let depth = 0
    const start = this.i
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i]
      if (c === '\\') {
        this.i++
        continue
      }
      if (c === '{') depth++
      else if (c === '}' && --depth === 0) {
        this.i++
        return this.s.slice(start + 1, this.i - 1)
      }
    }
    return this.s.slice(start + 1)
  }
  /** Raw text of the next argument (a group, a command or one character). */
  private arg(): string {
    this.skipSpace()
    const c = this.s[this.i]
    if (c === undefined) return ''
    if (c === '{') return this.group()
    if (c === '\\') return '\\' + this.command()
    this.i++
    return c
  }
  private optional(): string | null {
    this.skipSpace()
    if (this.s[this.i] !== '[') return null
    const end = this.s.indexOf(']', this.i)
    if (end < 0) return null
    const v = this.s.slice(this.i + 1, end)
    this.i = end + 1
    return v
  }
  private env(name: string): string {
    const endTag = `\\end{${name}}`
    let depth = 0,
      j = this.i
    const begin = `\\begin{${name}}`
    for (; j < this.s.length; j++) {
      if (this.s.startsWith(begin, j)) depth++
      else if (this.s.startsWith(endTag, j)) {
        if (depth === 0) break
        depth--
      }
    }
    let body = this.s.slice(this.i, j)
    this.i = Math.min(this.s.length, j + endTag.length)
    if (name === 'array') body = body.replace(/^\s*\{[^}]*\}/, '')
    const rows = body
      .split(/\\\\(?:\[[^\]]*\])?/)
      .map((r) => r.replace(/\\hline/g, '').trim())
      .filter(Boolean)
      .map((r) =>
        r
          .split('&')
          .map((c) => texFallbackText(c))
          .filter((c, k, all) => c || k < all.length - 1)
          .join(' '),
      )
    if (name === 'cases') return '{ ' + rows.join('; ')
    if (name.startsWith('align') || name === 'gathered') return rows.join('; ')
    const inner = rows.join('; ')
    if (name === 'vmatrix') return `|${inner}|`
    if (name === 'Vmatrix') return `‖${inner}‖`
    return `[${inner}]`
  }
  run(): string {
    let out = ''
    const s = this.s
    while (this.i < s.length) {
      const c = s[this.i]
      if (c === '\\') {
        const name = this.command()
        if (name === ',' || name === ';' || name === ':' || name === ' ' || name === '>') out += ' '
        else if (name === '!') out += ''
        else if (name === '\\') out += '; '
        else if (name === '{' || name === '}' || name === '%' || name === '$' || name === '#' || name === '&' || name === '_') out += name
        else if (name === '|') out += '‖'
        else if (name === 'textcolor' || name === 'colorbox') {
          this.arg()
          out += texFallbackText(this.arg())
        } else if (name === 'color') this.arg()
        else if (textLike.has(name)) out += texFallbackText(this.arg())
        else if (name === 'mathbb') {
          const a = this.arg()
          out += blackboard[a] ?? a
        } else if (name === 'frac' || name === 'tfrac' || name === 'dfrac' || name === 'cfrac') {
          const a = texFallbackText(this.arg()),
            b = texFallbackText(this.arg())
          const wrap = (x: string) => ([...x].length > 1 && /[\s+\-−=·×/]/.test(x) && !parenthesized(x) ? `(${x})` : x)
          out += `${wrap(a)}/${wrap(b)}`
        } else if (name === 'sqrt') {
          const n = this.optional()
          const x = texFallbackText(this.arg())
          out += (n ? script(texFallbackText(n), sup, '') : '') + `√(${x})`
        } else if (name in accents) {
          const x = texFallbackText(this.arg())
          if (name === 'hat' && (x === 'ı' || x === 'i')) out += 'î'
          else if (name === 'hat' && (x === 'ȷ' || x === 'j')) out += 'ĵ'
          else if (name === 'hat' && x === 'k') out += 'k̂'
          else out += x + accents[name]
        } else if (name === 'begin') {
          out += this.env(this.arg())
        } else if (name === 'end') this.arg()
        else if (name === 'left' || name === 'right') {
          this.skipSpace()
          if (s[this.i] === '.') this.i++
        } else if (functions.has(name)) out += (/[\p{L}\p{N}′)]$/u.test(out) ? ' ' : '') + name + ' '
        else if (arrows.has(name)) out += ` ${symbols[name]} `
        else if (name in symbols) out += symbols[name]
        else if (name === 'not') {
          const next = this.arg()
          out += next === '=' ? '≠' : next + '\u0338'
        } else out += name
      } else if (c === '^' || c === '_') {
        this.i++
        const raw = this.arg()
        const text = raw === '\\circ' ? '°' : raw === '\\prime' ? '′' : texFallbackText(raw)
        out += c === '^' ? (text === '°' ? '°' : script(text, sup, '^')) : script(text, sub, '_')
      } else if (c === '{') out += texFallbackText(this.group())
      else if (c === '}') this.i++
      else if (c === '~') (out += ' '), this.i++
      else if (c === '&') (out += ' '), this.i++
      else if (c === "'") (out += '′'), this.i++
      else if (c === '-') (out += '−'), this.i++
      else (out += c), this.i++
    }
    return out
  }
}

/** Readable Unicode rendering of a KaTeX formula. */
export function texFallbackText(tex: string): string {
  return new Parser(tex)
    .run()
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,;])/g, '$1')
    .replace(/\s+([_^])/g, '$1')
    .replace(/\b(sin|cos|tan|cot|sec|csc|log|ln|exp|sinh|cosh|tanh|det) \(/g, '$1(')
    .trim()
}

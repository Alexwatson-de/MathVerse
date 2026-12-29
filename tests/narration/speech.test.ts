// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { concepts } from '../../src/concepts/registry'
import { defaults } from '../../src/concepts/types'
import { texToSpeech, textToSpeech } from '../../src/narration/speech'

const tex: [string, string][] = [
  [String.raw`\frac{a}{b}`, 'a over b'],
  [String.raw`\frac12`, 'one half'],
  [String.raw`\tfrac12 g t^2`, 'one half g t squared'],
  [String.raw`\frac{2}{3}`, 'two thirds'],
  [String.raw`x^2`, 'x squared'],
  [String.raw`x^3`, 'x cubed'],
  [String.raw`x^{n}`, 'x to the power n'],
  [String.raw`A^{-1}`, 'A inverse'],
  [String.raw`f^{-1}(x)`, 'f inverse of x'],
  [String.raw`x^{-1}`, 'x to the power minus one'],
  [String.raw`v_0`, 'v naught'],
  [String.raw`x_1`, 'x one'],
  [String.raw`v_{y0}`, 'v y naught'],
  [String.raw`v_x`, 'v x'],
  [String.raw`t_{top}`, 't top'],
  [String.raw`\sqrt{x+1}`, 'the square root of x plus 1'],
  [String.raw`\sqrt[3]{x}`, 'the cube root of x'],
  [String.raw`\sin\theta`, 'sine of theta'],
  [String.raw`\cos(x)`, 'cosine of x'],
  [String.raw`\sin^2\theta + \cos^2\theta = 1`, 'sine squared of theta plus cosine squared of theta equals 1'],
  [String.raw`\ln x`, 'the natural log of x'],
  [String.raw`\lim_{h\to 0}\frac{f(x+h)-f(x)}{h}`, 'the limit as h approaches zero of f of x plus h, minus f of x, all over h'],
  [String.raw`\int_a^b f(x)\,dx`, 'the integral from a to b of f of x, d x'],
  [String.raw`\int_0^1 x^2\,dx = \tfrac13`, 'the integral from zero to one of x squared, d x equals one third'],
  [String.raw`\sum_{i=1}^{n} x_i`, 'the sum from i equals one to n of x i'],
  [String.raw`\lim_{n\to\infty} a_n`, 'the limit as n approaches infinity of a n'],
  [String.raw`\textcolor{#fff}{x} + \color{red} y`, 'x plus y'],
  [String.raw`\text{area} = 2`, 'area equals 2'],
  [String.raw`\left(x+1\right)^2`, 'x plus 1, all squared'],
  [String.raw`a\cdot b`, 'a times b'],
  [String.raw`\mathbf a\cdot\mathbf b`, 'vector a dot vector b'],
  [String.raw`\mathbf a\times\mathbf b`, 'vector a cross vector b'],
  [String.raw`\pm 3`, 'plus or minus 3'],
  [String.raw`x\approx 2`, 'x is approximately 2'],
  [String.raw`x\le 2`, 'x is less than or equal to 2'],
  [String.raw`x\ge 2`, 'x is greater than or equal to 2'],
  [String.raw`x\ne 2`, 'x is not equal to 2'],
  [String.raw`x < 2`, 'x is less than 2'],
  [String.raw`h\to 0`, 'h approaches 0'],
  [String.raw`x \Rightarrow y`, 'x, so y'],
  [String.raw`\infty`, 'infinity'],
  [String.raw`\theta + \Delta x + \omega + \lambda`, 'theta plus delta x plus omega plus lambda'],
  [String.raw`f'(x)`, 'f prime of x'],
  [String.raw`f''(x)`, 'f double prime of x'],
  [String.raw`g(x)`, 'g of x'],
  [String.raw`f(x+h)`, 'f of x plus h'],
  [String.raw`\vec{v}`, 'vector v'],
  [String.raw`\mathbf{v}`, 'vector v'],
  [String.raw`\hat{u}`, 'u hat'],
  [String.raw`|x|`, 'the absolute value of x'],
  [String.raw`|\mathbf v|`, 'the magnitude of vector v'],
  [String.raw`\det A`, 'the determinant of A'],
  [String.raw`|\det A|`, 'the absolute value of the determinant of A'],
  [String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}`, 'the matrix with rows 1, 2; and 3, 4'],
  [String.raw`\begin{bmatrix}x\\y\end{bmatrix}`, 'the column vector x, y'],
  [String.raw`a\quad b`, 'a, b'],
  [String.raw`-3`, 'minus 3'],
  [String.raw`v = 3.2\,\text{m/s}`, 'v equals 3.2 meters per second'],
  [String.raw`a = 9.81\,\text{m/s}^2`, 'a equals 9.81 meters per second squared'],
  [String.raw`\frac{dy}{dx}`, 'd y by d x'],
  [String.raw`\frac{d^2 s}{dt^2}`, 'd squared s by d t squared'],
  [String.raw`\frac{d}{dx}\left[x^2\right] = 2x`, 'd by d x of x squared equals 2 x'],
  [String.raw`\frac{\partial f}{\partial x}`, 'partial f by partial x'],
  [String.raw`\binom{n}{k}`, 'n choose k'],
  [String.raw`e^{i\pi}+1=0`, 'e to the power i pi plus 1 equals 0'],
  [String.raw`\nabla f`, 'the gradient of f'],
  [String.raw`\nabla\cdot\mathbf F`, 'the divergence of F'],
  [String.raw`\nabla\times\mathbf F`, 'the curl of F'],
  [String.raw`90^\circ`, '90 degrees'],
  [String.raw`v_x = v_0\cos\theta`, 'v x equals v naught cosine of theta'],
  [String.raw`(f\circ g)'(x)`, 'f composed with g, prime of x'],
  [String.raw`A = P\,D\,P^{-1}`, 'A equals P D P inverse'],
]

const text: [string, string][] = [
  ['x² + 2x − 3', 'x squared plus 2 x minus 3'],
  ['x³', 'x cubed'],
  ['A⁻¹', 'A inverse'],
  ['v₀ = 18 m/s', 'v naught equals 18 meters per second'],
  ['vₓ and v_y', 'v x and v y'],
  ['v_y0 = 14.18 m/s', 'v y naught equals 14.18 meters per second'],
  ['x₁ + x₂', 'x one plus x two'],
  ['f(x) = x²', 'f of x equals x squared'],
  ['f(x + h)', 'f of x plus h'],
  ['g(x)', 'g of x'],
  ['f′(x) = 2x', 'f prime of x equals 2 x'],
  ['f″(x) = 6x', 'f double prime of x equals 6 x'],
  ['dy/dx = −x/y', 'd y by d x equals minus x over y'],
  ['Δy/Δx', 'delta y over delta x'],
  ['|v| = 3', 'the magnitude of v equals 3'],
  ['|x − 2| < δ', 'the absolute value of x minus 2 is less than delta'],
  ['g = 9.81 m/s²', 'g equals 9.81 meters per second squared'],
  ['ω = 1.2 rad/s', 'omega equals 1.2 radians per second'],
  ['α = 0.9 rad/s²', 'alpha equals 0.9 radians per second squared'],
  ['m = 1 kg', 'm equals 1 kilogram'],
  ['F = 6.4 N', 'F equals 6.4 newtons'],
  ['E = 1.28 J', 'E equals 1.28 joules'],
  ['P = 40 W', 'P equals 40 watts'],
  ['f = 50 Hz', 'f equals 50 hertz'],
  ['t = 2.5 s', 't equals 2.5 seconds'],
  ['d = 3 cm and 2 km', 'd equals 3 centimeters and 2 kilometers'],
  ['45% of 90°', '45 percent of 90 degrees'],
  ['θ = 52°', 'theta equals 52 degrees'],
  ['e.g. the slope, i.e. the rate', 'for example the slope, that is the rate'],
  ['speed vs time', 'speed versus time'],
  ['The value $\\frac{1}{2}mv^2$ is energy.', 'The value one half m v squared is energy.'],
  ['so \\(x^2\\) grows', 'so x squared grows'],
  ['√(b² − 4ac)', 'the square root of b squared minus 4 a c'],
  ['½ g t²', 'one half g t squared'],
  ['x ≈ 2.5, y ≤ 3, z ≥ 1, w ≠ 0', 'x is approximately 2.5, y is less than or equal to 3, z is greater than or equal to 1, w is not equal to 0'],
  ['As h → 0 the slope settles.', 'As h approaches 0 the slope settles.'],
  ['a ⇒ b', 'a, so b'],
  ['∞', 'infinity'],
  ['x ± 1', 'x plus or minus 1'],
  ['2 × 3 · 4', '2 times 3 times 4'],
  ['A 2×2 matrix', 'A 2 by 2 matrix'],
  ['∫ₐᵇ f(x) dx', 'the integral from a to b of f of x, d x'],
  ['Σ f(xᵢ)Δx', 'the sum of f of x i delta x'],
  ['∂f/∂x', 'partial f by partial x'],
  ['∇f', 'the gradient of f'],
  ['v ∝ 1/r', 'v is proportional to 1 over r'],
  ['¼ turn', 'one quarter turn'],
  ["Newton's law: F = ma.", "Newton's law: F equals m a."],
  ['sin θ / cos θ', 'sine of theta over cosine of theta'],
  ['tan²θ + 1 = sec²θ', 'tangent squared of theta plus 1 equals secant squared of theta'],
  ['(x + 1)²', 'x plus 1, all squared'],
  ['C(10, k)', '10 choose k'],
  ['P(X = k) = 1/6', 'the probability that X equals k equals one sixth'],
  ['3.55e-15', '3.55 times 10 to the power minus 15'],
  ['λ = v/f', 'lambda equals v over f'],
  ['The ball lands after 2.45 s at 31.2 m!', 'The ball lands after 2.45 seconds at 31.2 meters!'],
  ['det A = 2.5', 'the determinant of A equals 2.5'],
  ['x̄ ± 1.96σ/√n', 'x bar plus or minus 1.96 sigma over the square root of n'],
  ['î + ĵ', 'i hat plus j hat'],
  ['The temperature is −3.', 'The temperature is minus 3.'],
  ['ad − bc', 'a d minus b c'],
  ['Hello,   world  !', 'Hello, world!'],
  ['The derivative of x squared is two x.', 'The derivative of x squared is two x.'],
  ['(x, f(x))', '(x, f of x)'],
  ['x = 1 (the positive root)', 'x equals 1 (the positive root)'],
  ['s(t) = t³/3 − 2t²', 's of t equals t cubed over 3 minus 2 t squared'],
  ['lim_{h→0} [f(x+h) − f(x)]/h', 'the limit as h approaches 0 of f of x plus h, minus f of x, over h'],
  ['T = 2π√(L/g)', 'T equals 2 pi times the square root of L over g'],
  ['Café Möbius “quotes” — dashes…', 'Café Möbius "quotes", dashes...'],
]

describe('texToSpeech', () => {
  it.each(tex)('%s', (input, expected) => {
    expect(texToSpeech(input)).toBe(expected)
  })
  it('never throws and returns ASCII for garbage', () => {
    for (const g of ['\\', '{', '}}}', '^^__', '\\frac{', '\\begin{bmatrix}', '$$', '\\unknowncmd{x}', '\\sqrt', 'x_{', '|||']) {
      const s = texToSpeech(g)
      expect(s).not.toMatch(/[\\{}^_$]/)
    }
  })
})

describe('textToSpeech', () => {
  it.each(text)('%s', (input, expected) => {
    expect(textToSpeech(input)).toBe(expected)
  })
  it('handles empty input', () => {
    expect(textToSpeech('')).toBe('')
    expect(textToSpeech('   ')).toBe('')
  })
})

// Characters a TTS engine must never see: TeX/code syntax, and any non-ASCII symbol.
const forbidden = /[\\{}^_$]/
const allowedNonAscii = /\p{Script=Latin}/u
function badChars(s: string): string[] {
  return [...s].filter((c) => c.charCodeAt(0) > 126 && !(allowedNonAscii.test(c) && /\p{L}/u.test(c)))
}
const leaks = (s: string) => (s.match(/\bundefined\b|\bNaN\b/g) ?? []).length

describe('every concept stage speaks cleanly', () => {
  const texts: string[] = []
  const texes: string[] = []
  for (const c of concepts) {
    texes.push(c.formula)
    for (const s of c.model(defaults(c)).stages) {
      texts.push(s.simple, s.math, s.advanced)
      if (s.tex) texes.push(s.tex)
    }
  }
  it('collects the corpus', () => {
    expect(concepts.length).toBeGreaterThan(20)
    expect(texts.length).toBeGreaterThan(300)
  })
  it('prose: no TeX, symbols or leaked values', () => {
    const failures: string[] = []
    for (const t of texts) {
      const s = textToSpeech(t)
      // "undefined" may be a real word in the source ("f(2) is undefined"); the converter must not add any.
      if (forbidden.test(s) || badChars(s).length || leaks(s) > leaks(t) || !s.trim()) failures.push(`${t}\n  -> ${s}`)
    }
    expect(failures).toEqual([])
  })
  it('formulas: no TeX, symbols or leaked values', () => {
    const failures: string[] = []
    for (const t of texes) {
      const s = texToSpeech(t)
      if (forbidden.test(s) || badChars(s).length || leaks(s) > leaks(t) || !s.trim()) failures.push(`${t}\n  -> ${s}`)
    }
    expect(failures).toEqual([])
  })
})

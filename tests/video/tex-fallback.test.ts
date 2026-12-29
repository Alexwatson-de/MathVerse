import { describe, expect, it } from 'vitest'
import { texFallbackText } from '../../src/video/texText'

const table: [string, string][] = [
  ['v_x = v_0\\cos\\theta', 'vₓ = v₀ cos θ'],
  ['\\frac{a}{b}', 'a/b'],
  ['\\sqrt{x}', '√(x)'],
  ['x^2', 'x²'],
  ['\\textcolor{#63b4ff}{v_x = v_0\\cos\\theta}', 'vₓ = v₀ cos θ'],
  ['R = 32.7\\,\\text{m}', 'R = 32.7 m'],
  ['\\begin{bmatrix} 1 & 0 & 0 \\\\ 0 & 2 & 0 \\\\ 0 & 0 & 1 \\end{bmatrix}', '[1 0 0; 0 2 0; 0 0 1]'],
  ['\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '[a b; c d]'],
  ['\\theta_0 = 52^\\circ', 'θ₀ = 52°'],
  ['v_{y0} = v_0\\sin\\theta', 'v_y0 = v₀ sin θ'],
  ['\\textcolor{#ffb369}{v_y = v_0\\sin\\theta - g t}\\qquad v_x = \\text{constant}', 'v_y = v₀ sin θ − g t vₓ = constant'],
  ['y_{max} = h_0 + \\frac{(v_0\\sin\\theta)^2}{2g}', 'yₘₐₓ = h₀ + (v₀ sin θ)²/2g'],
  ["f'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}", 'f′(x)=lim_(h → 0)(f(x+h)−f(x))/h'],
  ['T_0 = 2\\pi\\sqrt{\\frac{L}{g}}', 'T₀ = 2π√(L/g)'],
  ['\\ddot\\theta = -\\frac{g}{L}\\sin\\theta', 'θ̈ = −g/L sin θ'],
  ['E = \\tfrac12 mL^2\\dot\\theta^2', 'E = 1/2 mL²θ̇²'],
  ['\\vec r(t) = \\left(x(t),\\ y(t)\\right)', 'r⃗(t) = (x(t), y(t))'],
  ['\\hat\\imath + \\hat\\jmath', 'î + ĵ'],
  ['\\sum_{i=1}^{n} f(x_i)\\,\\Delta x', '∑ᵢ₌₁ⁿ f(xᵢ) Δ x'],
  ['a \\cdot b \\times c \\le d \\approx e', 'a · b × c ≤ d ≈ e'],
  ['\\sqrt[3]{8} = 2', '³√(8) = 2'],
  ['e^{-x^2}', 'e^(−x²)'],
]

describe('texFallbackText', () => {
  for (const [tex, text] of table) it(tex, () => expect(texFallbackText(tex)).toBe(text))
  it('never leaves backslashes or braces from common formulas', () => {
    for (const [tex] of table) expect(texFallbackText(tex)).not.toMatch(/[\\{}]/)
  })
})

import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import type { Concept, Readout, Values } from '../types'
import { fmt } from '../types'
import { blend2, eig2, len2, mul2, texMat2, texNum, txtMat2, txtNum, txtVec, type Eigen2, type Mat2, type Vec2 } from './la'
import { Arrows, LA, S, arcPoints, clipSquare, colorMix, plate } from './draw'

export const PRESETS_EIG = ['Custom', 'Symmetric [[2,1],[1,2]]', 'Shear (repeated λ)', 'Rotation-scaling (complex λ)', 'Uniform scaling (every vector)', 'Negative eigenvalue'] as const
export const RING = 24
export const R0 = 1.5 // ring radius (vectors of length 1.5)
export const K_POWER = 7
const W = 4.2
const Z = 0.12 // arrow height above the floor
const PANEL_Y = W + 0.9 // polynomial panel (math y)
const PANEL_Z0 = 0.35,
  PANEL_Z1 = 3.6

export function presetMatrixEig(v: Values): { A: Mat2; name: string } {
  switch (v.preset) {
    case 1:
      return { A: [2, 1, 1, 2], name: 'Symmetric' }
    case 2:
      return { A: [1, 1, 0, 1], name: 'Shear' }
    case 3:
      return { A: [1, -1, 1, 1], name: 'Rotation-scaling' }
    case 4:
      return { A: [1.5, 0, 0, 1.5], name: 'Uniform scaling' }
    case 5:
      return { A: [0.5, 1.5, 1, 0], name: 'Negative eigenvalue' }
    default:
      return { A: [v.a, v.b, v.c, v.d], name: 'Custom' }
  }
}
/** Angle (rad) between the lines spanned by p and q, in [0, π/2]; 0 when either vanishes. */
export function lineAngle(p: Vec2, q: Vec2) {
  if (len2(p) * len2(q) < 1e-12) return 0
  // atan2(|p × q|, |p · q|) stays accurate near 0 (acos loses ~1e-8 there).
  return Math.atan2(Math.abs(p[0] * q[1] - p[1] * q[0]), Math.abs(p[0] * q[0] + p[1] * q[1]))
}
/** Normalised power iterates A^k v / |A^k v|, stopping if the vector is annihilated. */
export function powerIterates(A: Mat2, v0: Vec2, k = K_POWER) {
  const dirs: Vec2[] = [[v0[0] / len2(v0), v0[1] / len2(v0)]]
  const growth: number[] = []
  for (let i = 0; i < k; i++) {
    const w = mul2(A, dirs[i])
    const l = len2(w)
    if (l < 1e-9) break
    growth.push(l)
    dirs.push([w[0] / l, w[1] / l])
  }
  return { dirs, growth }
}
/** Direction displayed with its largest component scaled to ±1. */
const pretty = (v: Vec2) => {
  const m = Math.abs(v[0]) > Math.abs(v[1]) ? v[0] : v[1]
  return txtVec([v[0] / m, v[1] / m], 3)
}
export function eigenText(e: Eigen2) {
  if (e.kind === 'complex') return { values: `${txtNum(e.re)} ± ${txtNum(e.im)}i`, vectors: 'no real eigenvectors' }
  if (e.kind === 'scalar') return { values: `${txtNum(e.values[0])} (repeated)`, vectors: 'every non-zero vector' }
  if (e.kind === 'repeated') return { values: `${txtNum(e.values[0])} (repeated)`, vectors: `only the line ∥ ${pretty(e.vectors[0])}` }
  return { values: `λ₁ = ${txtNum(e.values[0])}, λ₂ = ${txtNum(e.values[1])}`, vectors: `v₁ ∥ ${pretty(e.vectors[0])}, v₂ ∥ ${pretty(e.vectors[1])}` }
}

export type EigenData = {
  A: Mat2
  M: Mat2
  u: number
  e: Eigen2
  ring: number
  ringOn: boolean
  lines: number
  probe: number
  panel: number
  curve: number
  power: number
  powerDir: Vec2 | null
  powerK: number
  dirs: Vec2[]
  phi: number
}

export function eigenModel(values: Values) {
  const { A, name } = presetMatrixEig(values)
  const e = eig2(A)
  const { tr, det, disc } = e
  const txt = eigenText(e)
  const phi = (values.phi * Math.PI) / 180
  const v0: Vec2 = [Math.cos(phi), Math.sin(phi)]
  const { dirs, growth } = powerIterates(A, v0)
  const dominant = e.kind === 'distinct' && Math.abs(Math.abs(e.values[0]) - Math.abs(e.values[1])) > 1e-9 ? e.vectors[0] : e.kind === 'repeated' ? e.vectors[0] : null
  const Y = `\\textcolor{${LA.yellow}}`,
    T = `\\textcolor{${LA.teal}}`,
    Am = `\\textcolor{${LA.amber}}`
  const poly = `\\lambda^2 - ${texNum(tr)}\\,\\lambda + ${texNum(det)}`.replace('- -', '+ ').replace('+ -', '- ')
  const polyTxt = `λ² − (${txtNum(tr)})λ + (${txtNum(det)})`
  const kindLine =
    e.kind === 'distinct'
      ? `Two real eigenvalues λ₁ = ${txtNum(e.values[0])} and λ₂ = ${txtNum(e.values[1])}, each with its own line of eigenvectors.`
      : e.kind === 'repeated'
        ? `One repeated eigenvalue λ = ${txtNum(e.values[0])} but only one line of eigenvectors: the matrix is defective (not diagonalizable).`
        : e.kind === 'scalar'
          ? `A = ${txtNum(e.values[0])}·I: every non-zero vector is an eigenvector with λ = ${txtNum(e.values[0])}.`
          : `The eigenvalues are complex, ${txtNum(e.re)} ± ${txtNum(e.im)}i: A rotates every direction, so no real vector keeps its line.`
  const stages = sequence([
    {
      id: 'ring',
      label: 'A ring of vectors',
      duration: 3,
      simple: 'Twenty-four arrows of equal length point in every direction around the origin, like the spokes of a wheel. The faint copies stay behind as a reference.',
      math: `Vectors vᵢ = 1.5·(cos φᵢ, sin φᵢ), φᵢ = i·15°. The matrix is A = ${txtMat2(A)} (${name}).`,
      advanced: 'A unit circle samples every direction in the plane; how a matrix distorts it (into an ellipse) reveals its geometry. We look for directions that the matrix does not turn.',
      tex: `\\mathbf v_i = 1.5\\begin{bmatrix}\\cos\\varphi_i\\\\ \\sin\\varphi_i\\end{bmatrix}`,
    },
    {
      id: 'transform',
      label: 'Apply the matrix',
      duration: 6,
      simple: 'Now the matrix acts on every arrow at once. Most arrows both stretch and swing to a new direction; the ring of tips becomes an ellipse. Warm-coloured arrows are the ones that hardly turned.',
      math: 'Each arrow goes from vᵢ to M(t)vᵢ with M(t) = (1 − t)I + tA. The colour shows the angle between the original line and the new one.',
      advanced: 'The tips trace the image of the circle, an ellipse whose semi-axes are 1.5 times the singular values of A. Eigen-directions and singular directions coincide only for symmetric (normal) matrices.',
      tex: `\\mathbf v_i \\;\\longmapsto\\; M(${Am}{t})\\,\\mathbf v_i`,
    },
    {
      id: 'lines',
      label: e.kind === 'complex' ? 'No direction survives' : 'Eigenvectors keep their line',
      duration: 5,
      simple:
        e.kind === 'complex'
          ? 'Every arrow was turned off its original line — none stays on its own line. This matrix has a rotation built in, so it has no real eigenvectors.'
          : e.kind === 'scalar'
            ? 'Every arrow stayed exactly on its own line: this matrix only scales, so every vector is an eigenvector.'
            : 'The glowing lines are special: an arrow lying on one of them stays on that same line after the transformation. These are the eigenvectors. The violet probe shows a typical arrow being turned off its line.',
      math: kindLine,
      advanced: 'Av = λv means v ≠ 0 is only scaled. For real 2×2 matrices the number of real eigen-lines is 2 (distinct roots), 1 (defective repeated root), all lines (A = λI) or 0 (complex pair).',
      tex: `A\\mathbf v = ${Y}{\\lambda}\\,\\mathbf v`,
    },
    {
      id: 'stretch',
      label: e.kind === 'complex' ? 'Rotation and scaling' : 'Stretched by λ',
      duration: 5,
      simple:
        e.kind === 'complex'
          ? `Replaying the motion: every arrow turns by about ${fmt((Math.atan2(e.im, e.re) * 180) / Math.PI, 1)}° (on average) and grows by about ${fmt(Math.sqrt(Math.max(0, det)), 3)}. No arrow can be just stretched.`
          : 'Replaying the motion with only the eigenvectors: they slide along their lines, growing, shrinking or flipping by exactly λ. A negative λ reverses the arrow but keeps the line.',
      math:
        e.kind === 'complex'
          ? `|λ| = √det = ${fmt(Math.sqrt(Math.max(0, det)), 4)} and arg λ = ${fmt((Math.atan2(e.im, e.re) * 180) / Math.PI, 2)}°: in a suitable basis A is a rotation by arg λ followed by scaling by |λ|.`
          : `Along v₁ lengths are multiplied by ${txtNum(e.values[0])}${e.values.length > 1 ? `, along v₂ by ${txtNum(e.values[1])}` : ''}. During the blend M(t)v = (1 − t + tλ)v, so the arrow never leaves its line.`,
      advanced:
        e.kind === 'complex'
          ? 'Writing λ = re ± i·im with eigenvector u ± iw, A acts on the real basis (u, w) as [[re, im], [−im, re]] — a rotation-scaling block.'
          : 'If the eigenvectors form a basis, A = PDP⁻¹ with D = diag(λ₁, λ₂): in eigen-coordinates the matrix is just independent stretching along each axis.',
      tex: e.kind === 'complex' ? `\\lambda = ${Am}{r}\\,e^{\\pm i\\theta},\\; r = \\sqrt{\\det A}` : `A\\,${Y}{\\mathbf v_1} = ${Y}{\\lambda_1}\\mathbf v_1,\\quad A\\,${T}{\\mathbf v_2} = ${T}{\\lambda_2}\\mathbf v_2`,
    },
    {
      id: 'polynomial',
      label: 'Characteristic polynomial',
      duration: 5.5,
      view: 'panel',
      simple: 'Where do the eigenvalues come from? The curve on the glass panel is p(λ). Its crossings with the axis are exactly the stretch factors λ. If the curve never touches the axis there are no real eigenvalues.',
      math: `p(λ) = det(A − λI) = λ² − (tr A)λ + det A = ${polyTxt}; discriminant tr² − 4 det = ${txtNum(disc, 4)}.`,
      advanced: 'Av = λv has a non-zero solution iff A − λI is singular, i.e. det(A − λI) = 0. The roots are λ = (tr ± √(tr² − 4 det))/2; their sum is tr A and their product is det A.',
      tex: `p(\\lambda) = \\det(A - \\lambda I) = \\lambda^2 - ${Am}{\\operatorname{tr}A}\\,\\lambda + ${Am}{\\det A}`,
    },
    {
      id: 'power',
      label: 'Repeated application Aᵏv',
      duration: 8,
      view: 'default',
      simple:
        dominant && e.kind === 'distinct'
          ? 'Apply the matrix again and again to one arrow (shown at a fixed length). Each step pulls it closer to the yellow line of the biggest stretch: repeated application finds the dominant eigenvector.'
          : e.kind === 'complex'
            ? 'Apply the matrix again and again to one arrow: it keeps rotating and never settles, because no direction is preserved.'
            : e.kind === 'scalar'
              ? 'Apply the matrix again and again: the arrow never turns, because every direction is an eigen-direction.'
              : 'Apply the matrix again and again to one arrow (shown at a fixed length): it creeps toward the eigen-line.',
      math: `vₖ₊₁ = A vₖ / |A vₖ|, starting at angle ${txtNum(values.phi)}°. ${dominant && e.kind === 'distinct' ? `The error angle shrinks roughly by |λ₂/λ₁| = ${fmt(Math.abs(e.values[1] / e.values[0]), 3)} per step.` : e.kind === 'repeated' ? 'With a repeated defective eigenvalue the convergence is slow (the error decays like 1/k).' : 'No dominant real eigenvalue, so there is no limit direction.'}`,
      advanced:
        'Power iteration: write v₀ = c₁v₁ + c₂v₂; then Aᵏv₀ = c₁λ₁ᵏv₁ + c₂λ₂ᵏv₂ = λ₁ᵏ(c₁v₁ + c₂(λ₂/λ₁)ᵏv₂). If |λ₁| > |λ₂| and c₁ ≠ 0 the direction tends to ±v₁ (alternating sign when λ₁ < 0), and |Avₖ| → |λ₁|.',
      tex: `\\mathbf v_{k+1} = \\frac{A\\mathbf v_k}{\\lVert A\\mathbf v_k\\rVert}\\;\\to\\; ${Y}{\\pm\\mathbf v_1}`,
    },
    {
      id: 'summary',
      label: 'What eigenvectors tell us',
      duration: 4,
      simple: 'Eigenvectors are the natural axes of a transformation: along them the matrix is pure stretching. Everything else is a mix of those stretches.',
      math: `A = ${txtMat2(A)}: ${txt.values}; ${txt.vectors}.`,
      advanced: 'Applications: long-term behaviour of Aᵏ (Markov chains, population models), principal axes of quadratic forms (symmetric A has orthogonal eigenvectors), stability of linear ODEs x′ = Ax, vibration modes and PageRank.',
      tex: `A = P\\,\\begin{bmatrix}${Y}{\\lambda_1} & 0\\\\ 0 & ${T}{\\lambda_2}\\end{bmatrix} P^{-1}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const P0 = St.power.start + 1
  const step = 0.85
  const uAt = (t: number) => {
    if (t < St.transform.start) return 0
    if (t < St.stretch.start) return ease.inOut(phase(t, St.transform.start + 0.4, St.transform.end - 0.8))
    if (t < St.polynomial.start) {
      const s = St.stretch.start
      return 1 - ease.inOut(phase(t, s, s + 0.7)) + ease.inOut(phase(t, s + 1, s + 4.2))
    }
    return 1
  }
  return {
    duration: St.summary.end,
    stages,
    at(t: number) {
      const u = uAt(t)
      const M = blend2(A, u)
      const vp: Vec2 = [R0 * Math.cos(phi), R0 * Math.sin(phi)]
      const Mvp = mul2(M, vp)
      const turn = (Math.atan2(vp[0] * Mvp[1] - vp[1] * Mvp[0], vp[0] * Mvp[0] + vp[1] * Mvp[1]) * 180) / Math.PI
      const inPower = t >= St.power.start && t < St.summary.start
      const kf = Math.max(0, Math.min(dirs.length - 1, (t - P0) / step))
      const k = Math.floor(kf)
      const values: Readout[] = [
        { label: 'Matrix A', value: txtMat2(A), kind: 'model' },
        { label: 'tr A', value: tr, kind: 'exact', digits: 4 },
        { label: 'det A', value: det, kind: 'exact', digits: 4 },
        { label: 'tr² − 4 det', value: disc, kind: 'exact', digits: 4, emphasis: t >= St.polynomial.start && t < St.power.start },
        { label: 'p(λ)', value: polyTxt, kind: 'exact' },
        { label: 'Eigenvalues', value: txt.values, kind: 'exact', emphasis: t >= St.lines.start && t < St.polynomial.start },
        ...(e.kind === 'distinct' || e.kind === 'repeated' ? e.vectors.map((v, i) => ({ label: `v${e.vectors.length > 1 ? ['₁', '₂'][i] : ''} direction`, value: pretty(v), kind: 'exact' as const })) : [{ label: 'Eigenvectors', value: e.kind === 'scalar' ? 'every vector' : 'none real', kind: 'exact' as const }]),
        { label: 'Blend t', value: u, kind: 'model', digits: 3 },
        { label: 'Probe turn angle', value: turn, unit: '°', kind: 'exact', digits: 2 },
      ]
      if (inPower) {
        const d = dirs[Math.min(k, dirs.length - 1)]
        values.push(
          { label: 'Iteration k', value: Math.min(k, dirs.length - 1), kind: 'model' },
          { label: 'Angle to v₁ line', value: dominant ? (lineAngle(d, dominant) * 180) / Math.PI : '— (no dominant line)', unit: dominant ? '°' : undefined, kind: 'numerical', digits: 3, emphasis: true },
          { label: '|A vₖ| (→ |λ₁|)', value: growth[Math.min(k, growth.length - 1)] ?? 0, kind: 'numerical', digits: 4 },
        )
      }
      let tex: string, note: string
      if (t < St.transform.start) {
        tex = `A = ${texMat2(A)}`
        note = `24 vectors of length 1.5, one every 15°. Matrix: ${name}.`
      } else if (t < St.lines.start) {
        tex = `M(${texNum(+u.toFixed(2))}) = ${texMat2(M.map((x) => +x.toFixed(3)) as Mat2)}`
        note = u < 1 ? `t = ${fmt(u, 2)}: arrows stretch and turn; the violet probe has turned ${fmt(turn, 1)}° so far.` : `Done: the ring became an ellipse. The probe turned by ${fmt(turn, 1)}°.`
      } else if (t < St.stretch.start) {
        tex = e.kind === 'complex' ? `\\text{tr}^2 - 4\\det = ${texNum(disc, 3)} < 0` : e.kind === 'scalar' ? `A = ${texNum(e.values[0])}\\,I` : `A\\mathbf v_1 = ${texNum(e.values[0])}\\,\\mathbf v_1${e.values.length > 1 ? `,\\quad A\\mathbf v_2 = ${texNum(e.values[1])}\\,\\mathbf v_2` : ''}`
        note = e.kind === 'complex' ? 'No arrow stayed on its own line: no real eigenvectors.' : e.kind === 'scalar' ? 'Every arrow stayed on its line (all colours warm).' : `Arrows on the glowing line${e.vectors.length > 1 ? 's' : ''} stay on ${e.vectors.length > 1 ? 'them' : 'it'}; the probe was turned by ${fmt(turn, 1)}°.`
      } else if (t < St.polynomial.start) {
        tex = e.kind === 'complex' ? `\\lambda = ${texNum(e.re, 3)} \\pm ${texNum(e.im, 3)}\\,i` : `M(t)\\mathbf v_1 = (1 - t + t\\lambda_1)\\,\\mathbf v_1 = ${texNum(+(1 - u + u * e.values[0]).toFixed(3), 3)}\\,\\mathbf v_1`
        note = e.kind === 'complex' ? 'Replaying: every arrow rotates as it scales.' : `Replaying: eigenvectors only change length (factor ${fmt(1 - u + u * e.values[0], 3)} along v₁ now).`
      } else if (t < St.power.start) {
        const r = Math.sqrt(Math.abs(disc))
        tex = e.kind === 'complex' ? `\\lambda = \\frac{${texNum(tr)} \\pm \\sqrt{${texNum(disc, 3)}}}{2} = ${texNum(e.re, 3)} \\pm ${texNum(e.im, 3)}i` : `\\lambda = \\frac{${texNum(tr)} \\pm \\sqrt{${texNum(disc, 3)}}}{2} = ${e.values.map((x) => texNum(x, 3)).join(',\\ ')}${e.values.length === 1 ? '\\ (\\text{double})' : ''}`
        note = e.kind === 'complex' ? `The parabola stays above the axis (minimum ${fmt(det - (tr * tr) / 4, 3)} > 0): no real roots, so no real eigenvalues.` : `Roots of p: ${e.values.map((x) => fmt(x, 4)).join(' and ')}${r < 1e-9 ? ' (the parabola just touches the axis)' : ''}.`
      } else if (t < St.summary.start) {
        tex = `\\mathbf v_{${Math.min(k, dirs.length - 1)}} = \\frac{A^{${Math.min(k, dirs.length - 1)}}\\mathbf v_0}{\\lVert A^{${Math.min(k, dirs.length - 1)}}\\mathbf v_0\\rVert}`
        const d = dirs[Math.min(k, dirs.length - 1)]
        note = dominant ? `Step ${Math.min(k, dirs.length - 1)}: ${fmt((lineAngle(d, dominant) * 180) / Math.PI, 2)}° from the dominant eigen-line.` : e.kind === 'complex' ? `Step ${Math.min(k, dirs.length - 1)}: still turning — complex eigenvalues give no limit direction.` : `Step ${Math.min(k, dirs.length - 1)}.`
      } else {
        tex = `p(\\lambda) = ${poly}`
        note = `${txt.values}; ${txt.vectors}.`
      }
      let powerDir: Vec2 | null = null
      if (inPower && t >= P0) {
        const a = dirs[k],
          b = dirs[Math.min(k + 1, dirs.length - 1)]
        const s = ease.inOut(Math.min(1, (kf - k) / 0.8))
        const a0 = Math.atan2(a[1], a[0])
        let da = Math.atan2(b[1], b[0]) - a0
        while (da > Math.PI) da -= 2 * Math.PI
        while (da < -Math.PI) da += 2 * Math.PI
        powerDir = [Math.cos(a0 + da * s), Math.sin(a0 + da * s)]
      } else if (inPower) powerDir = dirs[0]
      const data: EigenData = {
        A,
        M,
        u,
        e,
        ring: ease.out(phase(t, 0.2, 1.6)),
        ringOn: !(t >= St.stretch.start && t < St.polynomial.start) && !inPower,
        lines: t >= St.lines.start ? ease.out(phase(t, St.lines.start, St.lines.start + 1)) : 0,
        probe: t >= St.transform.start && !inPower ? 1 : 0,
        panel: t >= St.polynomial.start ? ease.out(phase(t, St.polynomial.start, St.polynomial.start + 1)) * (1 - ease.inOut(phase(t, St.power.start, St.power.start + 0.8))) : 0,
        curve: t >= St.polynomial.start ? ease.inOut(phase(t, St.polynomial.start + 0.5, St.polynomial.start + 3)) : 0,
        power: inPower ? ease.out(phase(t, St.power.start, P0)) : 0,
        powerDir,
        powerK: inPower ? kf : 0,
        dirs,
        phi,
      }
      return { values, tex, note, data }
    },
  }
}

export const eigenvectors: Concept<EigenData> = {
  id: 'eigenvectors',
  title: 'Eigenvectors and eigenvalues',
  category: 'Linear Algebra',
  difficulty: 'Intermediate',
  dimension: '2D in 3D',
  kind: 'Transformation',
  objective: 'Find the directions a matrix does not turn, see their stretch factors λ as roots of the characteristic polynomial, and watch repeated application converge to the dominant eigenvector.',
  summary: 'A ring of 24 instanced arrows is transformed by a 2×2 matrix; arrows that stay on their line glow, the characteristic polynomial is drawn on a glass panel, and power iteration homes in on the dominant eigen-line.',
  formula: 'A\\mathbf v = \\lambda\\mathbf v,\\qquad \\det(A - \\lambda I) = \\lambda^2 - (\\operatorname{tr}A)\\lambda + \\det A = 0',
  expected: [
    'Arrows on an eigen-line stay on it for every t, with length factor 1 − t + tλ.',
    'The roots of the plotted p(λ) are the eigenvalues; complex cases show a parabola that misses the axis.',
    'Av = λv holds for the reported eigenpairs (including repeated and defective cases).',
    'Power iterates approach the dominant eigen-line when |λ₁| > |λ₂|.',
  ],
  related: ['matrix-2d', 'matrix-3d', 'linear-systems'],
  keywords: [
    'eigen',
    'eigenvector',
    'eigenvectors',
    'eigenvalue',
    'eigenvalues',
    'characteristic polynomial',
    'trace',
    'determinant',
    'power iteration',
    'power method',
    'dominant eigenvector',
    'diagonalization',
    'stretch',
    'invariant direction',
    'complex eigenvalues',
    'repeated eigenvalue',
    'defective matrix',
    'spectral',
  ],
  params: [
    { key: 'preset', label: 'Matrix', min: 0, max: PRESETS_EIG.length - 1, step: 1, value: 0, options: [...PRESETS_EIG], group: 'Matrix' },
    { key: 'a', label: 'a (row 1, col 1)', min: -3, max: 3, step: 0.1, value: 2, group: 'Custom entries' },
    { key: 'b', label: 'b (row 1, col 2)', min: -3, max: 3, step: 0.1, value: 1, group: 'Custom entries' },
    { key: 'c', label: 'c (row 2, col 1)', min: -3, max: 3, step: 0.1, value: 0.5, group: 'Custom entries' },
    { key: 'd', label: 'd (row 2, col 2)', min: -3, max: 3, step: 0.1, value: 1.5, group: 'Custom entries' },
    { key: 'phi', label: 'Probe / start direction', min: 0, max: 359, step: 1, value: 100, unit: '°', group: 'Probe' },
  ],
  views: {
    default: { position: [0.3, 8.4, 8.4], target: [0, 0, 0.1] },
    panel: { position: [0.3, 2.9, 7.4], target: [0, 1.5, -2.6] },
    top: { position: [0, 12.5, 0.5], target: [0, 0, 0.1] },
  },
  environment: { ground: -0.16, radius: 6 },
  model: eigenModel,
  scene(kit) {
    const v3 = (x: number, y: number, z = Z) => S([x, y, z])
    plate(kit, W)
    for (let i = -4; i <= 4; i++) {
      kit.line(LA.ghost, 1, { opacity: 0.55 }).set([v3(i, -W, 0.004), v3(i, W, 0.004)])
      kit.line(LA.ghost, 1, { opacity: 0.55 }).set([v3(-W, i, 0.004), v3(W, i, 0.004)])
    }
    const circle = kit.line('#8792a8', 1.4, { dashed: true, opacity: 0.8 })
    circle.set(Array.from({ length: 97 }, (_, i) => v3(R0 * Math.cos((i / 96) * 2 * Math.PI), R0 * Math.sin((i / 96) * 2 * Math.PI), 0.01)))
    const ellipse = kit.line(LA.violet, 2.4)

    const ghosts = new Arrows(kit, kit.mat.glow('#6f7b93', 0.4), RING, 0.016, 0.12)
    const ring = new Arrows(kit, kit.mat.plastic('#ffffff', 0.35), RING, 0.032, 0.2)
    ring.shafts.name = 'ringShafts'
    ring.heads.name = 'ringHeads'
    const tips = Array.from({ length: RING }, (_, i) => {
      const o = kit.add(new THREE.Object3D())
      o.name = 'ringTip' + i
      return o
    })
    const lineCols = [LA.yellow, LA.teal]
    const eLines = lineCols.map((c) => kit.rod(kit.mat.glow(c, 0.75), 0.022))
    const eArrows = lineCols.map((c, i) => {
      const a = kit.arrow(kit.mat.plastic(c, 0.25), { radius: 0.06, head: 0.3 })
      a.group.name = 'eigenArrow' + (i + 1)
      return a
    })
    const eTips = [0, 1].map((i) => {
      const o = kit.add(new THREE.Object3D())
      o.name = 'eigenTip' + (i + 1)
      return o
    })
    const eLabels = [0, 1].map(() => kit.label('', { kind: 'value' }))

    const probeGhost = kit.arrow(kit.mat.glow(LA.violet, 0.4), { radius: 0.04, head: 0.24 })
    const probe = kit.arrow(kit.mat.plastic(LA.violet, 0.25), { radius: 0.05, head: 0.28 })
    probe.group.name = 'probe'
    const probeArc = kit.line(LA.violet, 3)
    const probeLabel = kit.label('', { kind: 'value' })

    // Characteristic polynomial on a standing glass panel behind the floor.
    const panelMat = kit.mat.fresh('#9db8ff', { transparent: true, opacity: 0, roughness: 0.06, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false })
    const panel = kit.mesh(new THREE.PlaneGeometry(2 * W + 0.4, PANEL_Z1 - PANEL_Z0 + 0.5), panelMat)
    panel.position.copy(S([0, PANEL_Y + 0.02, (PANEL_Z0 + PANEL_Z1) / 2]))
    panel.castShadow = false
    const frameMat = kit.mat.metal('#59606c', 0.4)
    const posts = [-W - 0.2, W + 0.2].map((x) => {
      const p = kit.box(0.08, PANEL_Z1 + 0.25, 0.08, frameMat)
      p.position.copy(S([x, PANEL_Y + 0.02, (PANEL_Z1 + 0.25) / 2]))
      return p
    })
    const lamAxis = kit.line('#c9d2df', 1.6)
    const curve = kit.line(LA.amber, 3.5)
    const roots = [0, 1].map((i) => {
      const s = kit.sphere(0.1, kit.mat.plastic(lineCols[i], 0.2))
      s.name = 'root' + (i + 1)
      return s
    })
    const rootLabels = [0, 1].map(() => kit.label('', { kind: 'value' }))
    const panelTitle = kit.label('p(λ) = det(A − λI)', { kind: 'note' })
    const tickLabels = [0, 1, 2].map(() => kit.label('', { kind: 'axis' }))

    // Power iteration.
    const iterates = new Arrows(kit, kit.mat.plastic('#ffffff', 0.4), K_POWER + 1, 0.028, 0.18)
    const current = kit.arrow(kit.mat.plastic('#ffffff', 0.2), { radius: 0.06, head: 0.3 })
    current.group.name = 'powerArrow'
    const powerLabel = kit.label('', { kind: 'value' })

    const c = new THREE.Color()
    const warm = new THREE.Color('#ffe7a3'),
      cold = new THREE.Color('#4d5d7d')
    let cur = { M: [1, 0, 0, 1] as Mat2 }
    kit.inspect(probe.group, () => ({ name: 'Probe vector', lines: [`M(t)v = ${txtVec(mul2(cur.M, [R0, 0]), 3)} for v = (1.5, 0)`, 'Most vectors are turned off their line.'] }))

    return {
      update({ data }, _v, opts) {
        const { M, e } = data
        cur = { M }
        // Ring of vectors, coloured by how far each turned off its own line.
        ghosts.begin()
        ring.begin()
        const g = data.ring
        for (let i = 0; i < RING; i++) {
          const a = (i * 2 * Math.PI) / RING
          const v: Vec2 = [R0 * Math.cos(a), R0 * Math.sin(a)]
          const w = mul2(M, v)
          tips[i].position.copy(v3(w[0], w[1]))
          if (g > 0) ghosts.push(v3(0, 0, 0.05), v3(v[0] * g, v[1] * g, 0.05), c.set('#6f7b93'))
          if (g > 0 && data.ringOn) {
            const k = Math.min(1, lineAngle(v, w) / 0.42)
            ring.push(v3(0, 0), v3(w[0] * g, w[1] * g), c.copy(warm).lerp(cold, k))
          }
        }
        ghosts.end()
        ring.end()
        ellipse.set(data.ringOn && data.u > 0 ? Array.from({ length: 97 }, (_, i) => {
          const a = (i / 96) * 2 * Math.PI
          const w = mul2(M, [R0 * Math.cos(a), R0 * Math.sin(a)])
          return v3(w[0], w[1], 0.02)
        }) : [])
        circle.line.visible = opts.helpers

        // Eigen-lines and eigenvectors.
        const vecs = e.kind === 'complex' || e.kind === 'scalar' ? [] : e.vectors
        for (let i = 0; i < 2; i++) {
          const ev = vecs[i]
          const on = !!ev && data.lines > 0
          eLines[i].mesh.visible = on
          eArrows[i].group.visible = on
          eLabels[i].show(on && data.lines > 0.6)
          eTips[i].visible = !!ev
          if (!ev) continue
          const seg = clipSquare([-20 * ev[0], -20 * ev[1]], [20 * ev[0], 20 * ev[1]], W)!
          eLines[i].set(v3(seg[0][0], seg[0][1], 0.03), v3(seg[1][0], seg[1][1], 0.03), 0.022 * data.lines)
          const w = mul2(M, [R0 * ev[0], R0 * ev[1]])
          eTips[i].position.copy(v3(w[0], w[1], Z + 0.02))
          if (on) eArrows[i].set(v3(0, 0, Z + 0.02), v3(w[0], w[1], Z + 0.02))
          const lam = e.values[i]
          const f = 1 - data.u + data.u * lam
          eLabels[i].set(`λ${i ? '₂' : '₁'} = ${txtNum(lam)}  (×${fmt(f, 2)})`).at(v3(w[0] + 0.35 * Math.sign(w[0] || 1), w[1] + 0.3, Z + 0.25))
        }

        // Probe with its turning angle.
        const vp: Vec2 = [R0 * Math.cos(data.phi), R0 * Math.sin(data.phi)]
        const mp = mul2(M, vp)
        const showP = data.probe > 0 && data.ringOn
        probe.group.visible = probeGhost.group.visible = showP
        if (showP) {
          probeGhost.set(v3(0, 0, Z + 0.04), v3(vp[0], vp[1], Z + 0.04))
          probe.set(v3(0, 0, Z + 0.05), v3(mp[0], mp[1], Z + 0.05))
          const a0 = data.phi
          let da = Math.atan2(mp[1], mp[0]) - a0
          while (da > Math.PI) da -= 2 * Math.PI
          while (da < -Math.PI) da += 2 * Math.PI
          const r = Math.min(1.1, 0.55 * Math.max(0.6, len2(mp)))
          probeArc.set(len2(mp) > 1e-6 && Math.abs(da) > 0.01 ? arcPoints([0, 0, Z + 0.05], [1, 0, 0], [0, 1, 0], r, a0, a0 + da, 28).map((p) => S(p)) : [])
          probeLabel.set(`turned ${fmt((da * 180) / Math.PI, 1)}°`).at(v3(mp[0] * 1.12, mp[1] * 1.12 - 0.25, Z + 0.3)).show(data.u > 0.05 && len2(mp) > 0.1)
        } else {
          probeArc.set([])
          probeLabel.show(false)
        }

        // Characteristic polynomial panel.
        const showPanel = data.panel > 0
        panel.visible = showPanel
        panelMat.opacity = 0.14 * data.panel
        for (const p of posts) p.visible = showPanel
        const center = e.tr / 2
        const half = Math.max(2.2, Math.sqrt(Math.abs(e.disc)) / 2 + 1.3)
        const lx = (l: number) => ((l - center) / half) * (W - 0.3)
        // p ranges over [−disc/4, half² − disc/4] on the plotted interval; the axis p = 0 is always included.
        const lo = Math.min(-e.disc / 4, 0) - 0.15,
          hi = Math.max(half * half - e.disc / 4, 0)
        const pz = (l: number) => PANEL_Z0 + ((l * l - e.tr * l + e.det - lo) / (hi - lo)) * (PANEL_Z1 - PANEL_Z0)
        const zAx = pz(center) - (-e.disc / 4 - 0) * ((PANEL_Z1 - PANEL_Z0) / (hi - lo))
        lamAxis.set(showPanel ? [S([-W, PANEL_Y, zAx]), S([W, PANEL_Y, zAx])] : [])
        const n = 120
        const pts: THREE.Vector3[] = []
        for (let i = 0; i <= n * data.curve; i++) {
          const l = center - half + (2 * half * i) / n
          pts.push(S([lx(l), PANEL_Y - 0.01, Math.max(PANEL_Z0 - 0.2, Math.min(PANEL_Z1 + 0.2, pz(l)))]))
        }
        curve.set(showPanel ? pts : [])
        panelTitle.at(S([0, PANEL_Y, PANEL_Z1 + 0.32])).show(data.panel > 0.6)
        const ticks = [center - half * 0.8, center, center + half * 0.8].map((x) => Math.round(x * 2) / 2 + 0)
        tickLabels.forEach((lab, i) => lab.set(fmt(ticks[i], 2)).at(S([lx(ticks[i]), PANEL_Y, zAx - 0.28])).show(data.panel > 0.6))
        const real = e.kind === 'complex' ? [] : e.values
        for (let i = 0; i < 2; i++) {
          const l = real[i]
          const on = showPanel && l !== undefined && data.curve > 0.98
          roots[i].visible = on
          rootLabels[i].show(on)
          if (l === undefined) continue
          roots[i].position.copy(S([lx(l), PANEL_Y - 0.02, zAx]))
          rootLabels[i].set(`λ${real.length > 1 ? (i ? '₂' : '₁') : ''} = ${txtNum(l)}`).at(S([lx(l), PANEL_Y, zAx + (i ? -0.45 : 0.45)]))
        }
        if (e.kind === 'complex') {
          rootLabels[0].set(`no real root: λ = ${txtNum(e.re)} ± ${txtNum(e.im)}i`).at(S([lx(center), PANEL_Y, pz(center) + 0.4])).show(showPanel && data.curve > 0.98)
        }

        // Power iteration: fixed-length iterates converging to the dominant line.
        iterates.begin()
        const showPow = data.power > 0 && !!data.powerDir
        if (showPow) {
          const upto = Math.min(data.dirs.length - 1, Math.floor(data.powerK))
          for (let k = 0; k <= upto; k++) {
            const d = data.dirs[k]
            iterates.push(v3(0, 0, Z + 0.01), v3(2 * d[0], 2 * d[1], Z + 0.01), c.set('#5d6b88').lerp(new THREE.Color('#c9d2df'), k / K_POWER))
          }
        }
        iterates.end()
        current.group.visible = showPow
        if (showPow && data.powerDir) {
          const d = data.powerDir
          current.set(v3(0, 0, Z + 0.03), v3(2.2 * d[0] * data.power, 2.2 * d[1] * data.power, Z + 0.03))
          powerLabel.set(`v${['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈'][Math.min(8, Math.floor(data.powerK))]}`).at(v3(2.5 * d[0], 2.5 * d[1], Z + 0.3)).show(data.power > 0.6)
        } else powerLabel.show(false)
      },
    }
  },
}

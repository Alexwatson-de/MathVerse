import * as THREE from 'three'
import { ease, keyframes, phase, random, sequence, stageIndex } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Kit } from '../../visualization/kit'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { bivariatePdf, erf, gaussian, integrate1, normalPdf, normalProb, PhiInv, SQRT2 } from './lib/stats'

export type NormalData = {
  mu: number
  sigma: number
  rho: number
  sy: number
  rise: number
  K2: number
  K1: number
  wall: number
  bands: [number, number, number]
  shade: number
  sa: number
  sb: number
  cis: number
  samples: { mean: number; lo: number; hi: number; covers: boolean }[]
  mu0: number
  dim: number
}

export const LEVELS = [0.9, 0.95, 0.99]
const WALL_Z = -4.9
const X0 = -5.2,
  X1 = 5.2
export const SAMPLE_N = 25
export const SAMPLES = 20

/** Exact central probabilities P(|Z| < k) = erf(k/√2). */
export const sigmaArea = (k: number) => erf(k / SQRT2)

export function normalModel(values: Values) {
  const mu0 = values.mu,
    s0 = values.sigma,
    sy = values.sigmaY,
    rho0 = values.rho
  const level = LEVELS[values.level | 0] ?? 0.95
  const zStar = PhiInv(1 - (1 - level) / 2)
  const a = Math.min(values.a, values.b),
    b = Math.max(values.a, values.b)
  const stages = sequence([
    {
      id: 'mountain',
      label: 'The bivariate normal mountain',
      duration: 5,
      simple: 'Two measurements that vary together, such as height and arm span, pile up around their average like a smooth mountain. The higher the surface, the more likely values near that point are.',
      math: `f(x, y) is the bivariate normal density with means (μ, 0), deviations σx = σ = ${fmt(s0, 2)}, σy = ${fmt(sy, 2)}. Total volume under the surface is 1.`,
      advanced: 'f(x,y) = exp(−Q/2) / (2πσxσy√(1−ρ²)) with Q = [u² − 2ρuv + v²]/(1 − ρ²), u = (x − μx)/σx, v = (y − μy)/σy. It is the joint density of two jointly Gaussian variables with covariance matrix Σ = [[σx², ρσxσy], [ρσxσy, σy²]].',
      tex: `f(x,y) = \\textcolor{${palette.teal}}{\\frac{1}{2\\pi\\sigma_x\\sigma_y\\sqrt{1-\\rho^2}}}\\,e^{-Q/2}`,
    },
    {
      id: 'correlation',
      label: 'Correlation tilts the mountain',
      duration: 6,
      view: 'top',
      simple: `Now the two measurements become linked (correlation ρ = ${fmt(rho0, 2)}). The mountain stretches into a ridge along a diagonal; the rings show equal-height contours.`,
      math: `Contours f = const are the ellipses Q = k² (k = 1, 2 drawn). With ρ ${rho0 >= 0 ? '>' : '<'} 0 they tilt toward the ${rho0 >= 0 ? 'rising' : 'falling'} diagonal; the peak height 1/(2πσxσy√(1 − ρ²)) grows as |ρ| increases.`,
      advanced: 'The ellipse axes are the eigenvectors of Σ, with half-lengths k√λᵢ. The fraction of probability inside the k-ellipse is 1 − e^{−k²/2} (39.3 % for k = 1, 86.5 % for k = 2), different from the one-dimensional 68–95 rule.',
      tex: `Q = \\frac{u^2 - 2\\textcolor{${palette.amber}}{\\rho} uv + v^2}{1-\\textcolor{${palette.amber}}{\\rho}^2}`,
    },
    {
      id: 'marginal',
      label: 'The bell curve on the wall',
      duration: 5,
      view: 'wall',
      simple: 'Squash the mountain flat against the back wall, adding up everything along each line from front to back. What remains is the familiar bell curve for x alone.',
      math: `Integrating out y gives the marginal density f_X(x) = ∫ f(x, y) dy = N(μ, σ²): a normal curve with mean μ = ${fmt(mu0, 2)} and standard deviation σ = ${fmt(s0, 2)}, whatever ρ is.`,
      advanced: 'Marginals of a multivariate normal are normal; the parameters are read off the corresponding entries of the mean vector and covariance matrix. The extruded profile on the wall is that 1D density, drawn at its own vertical scale.',
      tex: `f_X(x) = \\int f(x,y)\\,dy = \\textcolor{${palette.blue}}{\\frac{1}{\\sigma\\sqrt{2\\pi}}e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}}`,
    },
    {
      id: 'bands',
      label: 'The 68–95–99.7 rule',
      duration: 6,
      view: 'wall',
      simple: 'About 68 % of values fall within one standard deviation of the mean, about 95 % within two, and almost all (99.7 %) within three.',
      math: 'P(|X − μ| < kσ) = erf(k/√2): 0.682689 (k = 1), 0.954500 (k = 2), 0.997300 (k = 3), evaluated exactly with the error function.',
      advanced: 'These areas do not depend on μ or σ: standardizing Z = (X − μ)/σ maps every normal to N(0, 1). The error function is computed here by its Maclaurin series (|x| < 3) and a continued fraction for the tail, accurate to about 1e−14.',
      tex: `P(|X-\\mu| < k\\sigma) = \\textcolor{${palette.teal}}{\\operatorname{erf}\\!\\left(\\tfrac{k}{\\sqrt2}\\right)}`,
    },
    {
      id: 'shape',
      label: 'Changing μ and σ',
      duration: 8,
      view: 'wall',
      simple: 'Shrinking σ makes the bell tall and narrow; growing σ makes it low and wide. Changing μ only slides it. The area under the curve always stays exactly 1.',
      math: 'The peak height is 1/(σ√(2π)) and the width scales with σ, so height × width stays constant. μ shifts the curve without changing its shape. The readout integrates the curve numerically to confirm the area is 1.',
      advanced: 'Substituting z = (x − μ)/σ turns ∫ φ((x − μ)/σ)/σ dx into ∫ φ(z) dz = 1 (Gaussian integral ∫ e^{−z²/2} dz = √(2π)). The mountain follows the same μ and σ, since the wall curve is its x-marginal.',
      tex: `\\textcolor{${palette.amber}}{\\text{peak}} = \\frac{1}{\\textcolor{${palette.amber}}{\\sigma}\\sqrt{2\\pi}},\\qquad \\int_{-\\infty}^{\\infty} f(x)\\,dx = 1`,
    },
    {
      id: 'interval',
      label: 'Probability of an interval',
      duration: 5,
      view: 'wall',
      simple: `The shaded slice is the probability that x lands between ${fmt(a, 2)} and ${fmt(b, 2)}: the shaded area out of a total area of 1.`,
      math: `P(a ≤ X ≤ b) = Φ((b − μ)/σ) − Φ((a − μ)/σ) with Φ(z) = ½[1 + erf(z/√2)]; here ${fmt(normalProb(a, b, mu0, s0), 6)}.`,
      advanced: 'For a continuous distribution P(X = c) = 0, so it does not matter whether the endpoints are included. In the far tails the computation uses erfc directly to avoid cancellation.',
      tex: `P(a\\le X\\le b) = \\textcolor{${palette.amber}}{\\Phi\\!\\left(\\tfrac{b-\\mu}{\\sigma}\\right) - \\Phi\\!\\left(\\tfrac{a-\\mu}{\\sigma}\\right)}`,
    },
    {
      id: 'confidence',
      label: 'Confidence intervals',
      duration: 8,
      view: 'wall',
      simple: `Take ${SAMPLES} samples of ${SAMPLE_N} measurements each and build an interval around each sample’s average. About ${fmt(level * 100, 0)} % of such intervals catch the true mean (teal); the rest miss it (red).`,
      math: `Each interval is x̄ ± z*·σ/√n with z* = ${fmt(zStar, 4)} (the ${fmt(level * 100, 0)} % central quantile), σ known and n = ${SAMPLE_N}. The amber band shows the central ${fmt(level * 100, 0)} % of the population.`,
      advanced: `"${fmt(level * 100, 0)} % confidence" describes the procedure: over repeated samples, P(μ ∈ [x̄ ± z*σ/√n]) = ${fmt(level, 2)}. A single computed interval either contains μ or not. Samples are Box–Muller draws from the seeded generator (seed ${values.seed | 0}), so the count of misses is reproducible.`,
      tex: `\\bar x \\pm \\textcolor{${palette.amber}}{z^*}\\frac{\\sigma}{\\sqrt n},\\quad z^* = \\Phi^{-1}\\!\\left(1-\\tfrac{\\alpha}{2}\\right)`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const sh = S.shape
  const muKeys: [number, number][] = [
    [sh.start, mu0],
    [sh.start + 1.6, mu0],
    [sh.start + 3.4, Math.min(2.2, mu0 + 1)],
    [sh.start + 5.4, Math.max(-2.2, mu0 - 1)],
    [sh.end - 0.4, mu0],
  ]
  const sKeys: [number, number][] = [
    [sh.start, s0],
    [sh.start + 1.6, Math.max(0.45, 0.6 * s0)],
    [sh.start + 3.4, Math.max(0.45, 0.6 * s0)],
    [sh.start + 5.4, 1.5 * s0],
    [sh.end - 0.4, s0],
  ]
  const muAt = (t: number) => keyframes(muKeys, t)
  const sigmaAt = (t: number) => keyframes(sKeys, t)
  const rhoAt = (t: number) => (t < S.correlation.start ? 0 : rho0 * ease.inOut(phase(t, S.correlation.start + 0.6, S.correlation.start + 3.6)))
  const sMin = Math.min(...sKeys.map((k) => k[1]))
  const fMax = 1 / (2 * Math.PI * sMin * sy * Math.sqrt(1 - rho0 * rho0))
  const K2 = Math.min(9, 3 / fMax)
  const K1 = Math.min(4, 3.4 / normalPdf(0, 0, sMin))
  // Confidence-interval samples (σ known), from one seeded stream.
  const rnd = random((values.seed | 0) * 97 + 5)
  const samples = Array.from({ length: SAMPLES }, () => {
    let sum = 0
    for (let i = 0; i < SAMPLE_N; i++) sum += mu0 + s0 * gaussian(rnd)
    const mean = sum / SAMPLE_N
    const half = (zStar * s0) / Math.sqrt(SAMPLE_N)
    return { mean, lo: mean - half, hi: mean + half, covers: mean - half <= mu0 && mu0 <= mean + half }
  })
  const ci = S.confidence
  const cisAt = (t: number) => Math.max(0, Math.min(SAMPLES, Math.floor((t - ci.start - 0.8) / 0.3) + 1))
  const ts: number[] = []
  for (let i = 0; i <= 200; i++) ts.push((S.confidence.end * i) / 200)
  return {
    duration: S.confidence.end,
    stages,
    charts: [
      {
        title: 'Shape changes, area stays 1',
        xLabel: 't (s)',
        series: [
          { label: 'σ(t)', color: palette.amber, points: ts.map((t) => [t, sigmaAt(t)] as [number, number]) },
          { label: 'peak 1/(σ√2π)', color: palette.teal, points: ts.map((t) => [t, normalPdf(0, 0, sigmaAt(t))] as [number, number]) },
          { label: 'area', color: palette.violet, points: ts.map((t) => [t, 1] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const mu = muAt(t),
        sigma = sigmaAt(t),
        rho = rhoAt(t)
      const stage = stages[stageIndex(stages, t)].id
      const area = integrate1((x) => normalPdf(x, mu, sigma), mu - 12 * sigma, mu + 12 * sigma, 24, 10)
      const pAB = normalProb(a, b, mu, sigma)
      const shown = cisAt(t)
      const covered = samples.slice(0, shown).filter((s) => s.covers).length
      // Shaded interval: [a, b], morphing to the central confidence band in the last stage.
      const k = ease.inOut(phase(t, ci.start, ci.start + 1.2))
      const sa = a + (mu - zStar * sigma - a) * k,
        sb = b + (mu + zStar * sigma - b) * k
      const values: Readout[] = [
        { label: 'Mean μ', value: mu, kind: 'model', digits: 3 },
        { label: 'Standard deviation σ', value: sigma, kind: 'model', digits: 3 },
        { label: 'Peak height 1/(σ√2π)', value: normalPdf(mu, mu, sigma), kind: 'exact', digits: 5, emphasis: stage === 'shape' },
        { label: 'Area under curve ∫f dx', value: area, kind: 'numerical', digits: 8, emphasis: stage === 'shape' },
        { label: 'P(|X−μ| < σ) = erf(1/√2)', value: sigmaArea(1), kind: 'exact', digits: 6, emphasis: stage === 'bands' },
        { label: 'P(|X−μ| < 2σ)', value: sigmaArea(2), kind: 'exact', digits: 6 },
        { label: 'P(|X−μ| < 3σ)', value: sigmaArea(3), kind: 'exact', digits: 6 },
        { label: `P(${fmt(a, 2)} ≤ X ≤ ${fmt(b, 2)})`, value: pAB, kind: 'exact', digits: 6, emphasis: stage === 'interval' },
        { label: 'z-scores of a, b', value: `${fmt((a - mu) / sigma, 3)}, ${fmt((b - mu) / sigma, 3)}`, kind: 'exact' },
        { label: 'Correlation ρ', value: rho, kind: 'model', digits: 3 },
        { label: 'Peak f(μx, μy)', value: bivariatePdf(mu, 0, mu, 0, sigma, sy, rho), kind: 'exact', digits: 5 },
        { label: 'Cov(X, Y) = ρσxσy', value: rho * sigma * sy, kind: 'exact', digits: 4 },
      ]
      if (stage === 'confidence')
        values.push(
          { label: `z* for ${fmt(level * 100, 0)} %`, value: zStar, kind: 'numerical', digits: 5 },
          { label: 'Intervals containing μ', value: `${covered} of ${shown}`, kind: 'simulation', emphasis: true },
          { label: 'Nominal coverage', value: level, kind: 'exact', digits: 2 },
        )
      let tex = `f(x) = \\frac{1}{${tn(sigma, 3)}\\sqrt{2\\pi}}e^{-\\frac{(x-${tn(mu, 2)})^2}{2(${tn(sigma, 3)})^2}}`
      let note = 'Bivariate normal density: height = probability density.'
      if (stage === 'correlation') {
        tex = `\\rho = ${tn(rho, 3)},\\quad f_{\\max} = \\frac{1}{2\\pi\\sigma_x\\sigma_y\\sqrt{1-\\rho^2}} = ${tn(bivariatePdf(mu, 0, mu, 0, sigma, sy, rho), 4)}`
        note = `Correlation ρ = ${fmt(rho, 2)}: the contour ellipses ${Math.abs(rho) < 0.02 ? 'are aligned with the axes' : 'tilt along the ' + (rho > 0 ? 'rising' : 'falling') + ' diagonal'}.`
      } else if (stage === 'marginal') note = `The wall shows the x-marginal: N(${fmt(mu, 2)}, ${fmt(sigma, 2)}²).`
      else if (stage === 'bands') {
        tex = `68.27\\%,\\ 95.45\\%,\\ 99.73\\% = \\operatorname{erf}(1/\\sqrt2),\\ \\operatorname{erf}(2/\\sqrt2),\\ \\operatorname{erf}(3/\\sqrt2)`
        note = 'Teal: within 1σ (68.27 %). Blue: 1σ–2σ, bringing the total to 95.45 %. Violet: 2σ–3σ, total 99.73 %.'
      } else if (stage === 'shape') {
        note = `σ = ${fmt(sigma, 3)}: peak ${fmt(normalPdf(0, 0, sigma), 4)}, area ${fmt(area, 6)}. ${sigma < s0 - 0.01 ? 'Narrower and taller.' : sigma > s0 + 0.01 ? 'Wider and flatter.' : 'Back to the starting shape.'}`
      } else if (stage === 'interval') {
        tex = `\\Phi\\!\\left(\\tfrac{${tn(b, 2)}-${tn(mu, 2)}}{${tn(sigma, 2)}}\\right)-\\Phi\\!\\left(\\tfrac{${tn(a, 2)}-${tn(mu, 2)}}{${tn(sigma, 2)}}\\right) = ${tn(pAB, 5)}`
        note = `P(${fmt(a, 2)} ≤ X ≤ ${fmt(b, 2)}) = ${fmt(pAB, 5)}: about ${fmt(pAB * 100, 1)} % of all values.`
      } else if (stage === 'confidence') {
        tex = `\\bar x \\pm ${tn(zStar, 3)}\\cdot\\frac{${tn(s0, 2)}}{\\sqrt{${SAMPLE_N}}} = \\bar x \\pm ${tn((zStar * s0) / Math.sqrt(SAMPLE_N), 3)}`
        note = shown ? `${covered} of ${shown} intervals contain the true mean μ = ${fmt(mu0, 2)} (nominal ${fmt(level * 100, 0)} %).` : `Amber: the central ${fmt(level * 100, 0)} % of the population, μ ± z*σ.`
      }
      const bandT = S.bands.start
      const data: NormalData = {
        mu,
        sigma,
        rho,
        sy,
        rise: ease.out(phase(t, 0.2, 3)),
        K2,
        K1,
        wall: ease.out(phase(t, S.marginal.start + 0.3, S.marginal.start + 2.5)),
        bands: [ease.inOut(phase(t, bandT + 0.4, bandT + 1.8)), ease.inOut(phase(t, bandT + 2, bandT + 3.4)), ease.inOut(phase(t, bandT + 3.6, bandT + 5))],
        shade: ease.out(phase(t, S.interval.start, S.interval.start + 1)),
        sa,
        sb,
        cis: shown,
        samples,
        mu0,
        dim: ease.inOut(phase(t, S.interval.start, S.interval.start + 1)),
      }
      return { values, tex, note, data }
    },
  }
}

/** Solid extruded 1D profile y = f(x) on [x0, x1] between depths zb..zf (non-indexed, updatable). */
function profile(kit: Kit, segments: number, material: THREE.Material, parent: THREE.Object3D) {
  const verts = segments * 18 + 12
  const geom = kit.track(new THREE.BufferGeometry())
  const pos = new Float32Array(verts * 3)
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const mesh = kit.mesh(geom, material, parent)
  let last = ''
  /** `fk` identifies f; the geometry is rebuilt only when the range or f changes (same result either way). */
  const set = (x0: number, x1: number, f: (x: number) => number, zb: number, zf: number, fk: string) => {
    if (!(x1 > x0 + 1e-6)) {
      mesh.visible = false
      return
    }
    mesh.visible = true
    const key = `${x0}|${x1}|${zb}|${zf}|${fk}`
    if (key === last) return
    last = key
    let o = 0
    const put = (x: number, y: number, z: number) => {
      pos[o++] = x
      pos[o++] = y
      pos[o++] = z
    }
    const quad = (a: number[], b: number[], c: number[], d: number[]) => {
      put(a[0], a[1], a[2]), put(b[0], b[1], b[2]), put(c[0], c[1], c[2])
      put(a[0], a[1], a[2]), put(c[0], c[1], c[2]), put(d[0], d[1], d[2])
    }
    for (let i = 0; i < segments; i++) {
      const xa = x0 + ((x1 - x0) * i) / segments,
        xb = x0 + ((x1 - x0) * (i + 1)) / segments
      const ya = Math.max(0.002, f(xa)),
        yb = Math.max(0.002, f(xb))
      quad([xa, 0, zf], [xb, 0, zf], [xb, yb, zf], [xa, ya, zf]) // front
      quad([xb, 0, zb], [xa, 0, zb], [xa, ya, zb], [xb, yb, zb]) // back
      quad([xa, ya, zf], [xb, yb, zf], [xb, yb, zb], [xa, ya, zb]) // top skin
    }
    const y0 = Math.max(0.002, f(x0)),
      y1 = Math.max(0.002, f(x1))
    quad([x0, 0, zb], [x0, 0, zf], [x0, y0, zf], [x0, y0, zb])
    quad([x1, 0, zf], [x1, 0, zb], [x1, y1, zb], [x1, y1, zf])
    geom.attributes.position.needsUpdate = true
    geom.computeVertexNormals()
    geom.computeBoundingSphere()
  }
  return { mesh, set }
}

export const normalDistribution: Concept<NormalData> = {
  id: 'normal-distribution',
  title: 'The normal distribution: mountain and bell curve',
  category: 'Probability and Statistics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Transformation',
  objective: 'Read the bivariate normal density as a 3D mountain, see the bell curve as its marginal, and connect areas under the curve to probabilities and confidence intervals.',
  summary: 'A bivariate normal surface with correlation contours stands in front of a wall carrying the solid 1D bell curve, its ±1σ/±2σ/±3σ bands, a shaded interval and seeded confidence intervals.',
  formula: 'f(x)=\\frac{1}{\\sigma\\sqrt{2\\pi}}e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}},\\qquad P(|X-\\mu|<k\\sigma)=\\operatorname{erf}(k/\\sqrt2)',
  expected: [
    'The ±1σ, ±2σ, ±3σ areas are 68.27 %, 95.45 %, 99.73 % (erf).',
    'The curve’s area stays 1 while μ and σ change; the peak height is 1/(σ√2π).',
    'P(a ≤ X ≤ b) = Φ((b − μ)/σ) − Φ((a − μ)/σ).',
    'About the nominal fraction of confidence intervals contain μ.',
  ],
  related: ['galton-board', 'dice-experiment'],
  keywords: ['normal distribution', 'bell curve', 'gaussian', 'standard deviation', 'mean', 'variance', 'bivariate normal', 'correlation', 'erf', 'error function', '68 95 99.7', 'empirical rule', 'z-score', 'confidence interval', 'probability', 'statistics', 'marginal'],
  params: [
    { key: 'mu', label: 'Mean μ', min: -1.5, max: 1.5, step: 0.05, value: 0, group: 'Bell curve' },
    { key: 'sigma', label: 'Standard deviation σ', min: 0.5, max: 1.5, step: 0.05, value: 1, group: 'Bell curve' },
    { key: 'a', label: 'Interval start a', min: -4, max: 4, step: 0.05, value: -0.5, group: 'Interval' },
    { key: 'b', label: 'Interval end b', min: -4, max: 4, step: 0.05, value: 1.5, group: 'Interval' },
    { key: 'level', label: 'Confidence level', min: 0, max: 2, step: 1, value: 1, options: ['90 %', '95 %', '99 %'], group: 'Interval' },
    { key: 'sigmaY', label: 'σ of y', min: 0.6, max: 1.6, step: 0.05, value: 0.9, group: 'Bivariate' },
    { key: 'rho', label: 'Correlation ρ', min: -0.85, max: 0.85, step: 0.05, value: 0.5, group: 'Bivariate' },
    { key: 'seed', label: 'Sample seed', min: 1, max: 999, step: 1, value: 11, group: 'Bivariate' },
  ],
  views: {
    default: { position: [7.2, 6.0, 9.4], target: [0, 1.0, -1.4] },
    top: { position: [0.01, 12.5, 2.6], target: [0, 0, -0.6] },
    wall: { position: [0.3, 7.3, 6.6], target: [0, 1.7, -4.3] },
  },
  environment: { ground: 0, radius: 7 },
  model: normalModel,
  scene(kit, values) {
    const world = kit.add(new THREE.Group())
    // Mountain: bivariate density surface, recomputed only when its parameters change.
    let key = ''
    let ringKey = ''
    let cur = { mu: 0, sigma: 1, rho: 0, sy: values.sigmaY, h: 0 }
    const surf = kit.surface(
      (u, v) => [u, 0.02 + cur.h * bivariatePdf(u, v, cur.mu, 0, cur.sigma, cur.sy, cur.rho), -v],
      { u: [-4, 4], v: [-4, 4], grid: 1, gridCoord: (u, v) => [u, v] },
      world,
    )
    surf.mesh.name = 'mountain'
    kit.inspect(surf.mesh, () => ({ name: 'Bivariate normal density', lines: [`μ = (${fmt(cur.mu, 2)}, 0)`, `σx = ${fmt(cur.sigma, 2)}, σy = ${fmt(cur.sy, 2)}, ρ = ${fmt(cur.rho, 2)}`, 'Volume under the surface = 1'] }))
    const base = kit.box(8.3, 0.06, 8.3, kit.mat.matte('#1b212b', 0.9), world)
    base.position.y = -0.03
    const floorRings = [kit.line(palette.white, 1.4, { dashed: true, opacity: 0.6, parent: world }), kit.line(palette.white, 1.4, { dashed: true, opacity: 0.45, parent: world })]
    const surfRings = [kit.line(palette.amber, 2.2, { parent: world }), kit.line(palette.amber, 2.2, { parent: world })]
    const axes = kit.axes({ x: [-4.4, 4.6], y: [-4.4, 4.4], z: [0, 3.4], math: true, names: ['x', 'y', 'f'] })

    // Back wall with the 1D profile and its bands.
    const wall = kit.box(X1 - X0 + 0.6, 5.4, 0.12, kit.mat.matte('#202833', 0.85), world)
    wall.position.set(0, 2.7, WALL_Z - 0.16)
    const tickLabels = Array.from({ length: 11 }, (_, i) => kit.label(String(i - 5), { kind: 'axis', parent: world }).at(new THREE.Vector3(i - 5, -0.05, WALL_Z + 0.4)))
    const axisRod = kit.rod(kit.mat.matte('#8c96a8', 0.6), 0.012, world)
    axisRod.set(new THREE.Vector3(X0, 0.005, WALL_Z + 0.12), new THREE.Vector3(X1, 0.005, WALL_Z + 0.12))
    const mk = (color: string, opts: THREE.MeshPhysicalMaterialParameters = {}) => kit.mat.fresh(color, { roughness: 0.35, clearcoat: 0.5, ...opts })
    const zb = WALL_Z - 0.08
    const seg = kit.high ? 1 : 0.6
    const baseCurve = profile(kit, Math.round(140 * seg), mk('#4a5568', { roughness: 0.6 }), world)
    baseCurve.mesh.name = 'bellCurve'
    const bandMats = [mk(palette.teal, { transparent: true }), mk(palette.blue, { transparent: true }), mk(palette.violet, { transparent: true })]
    const side = Math.round(36 * seg)
    const band = [profile(kit, Math.round(70 * seg), bandMats[0], world), profile(kit, side, bandMats[1], world), profile(kit, side, bandMats[1], world), profile(kit, side, bandMats[2], world), profile(kit, side, bandMats[2], world)]
    band.forEach((b, i) => (b.mesh.name = 'band' + i))
    const shadeMat = mk(palette.amber, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.25, transparent: true })
    const shade = profile(kit, Math.round(100 * seg), shadeMat, world)
    shade.mesh.name = 'shade'
    const meanRod = kit.rod(kit.mat.glow(palette.white, 0.9), 0.014, world)
    const bandLabels = [0, 1, 2].map(() => kit.label('', { kind: 'value', parent: world }))
    const shadeLabel = kit.label('', { kind: 'value', parent: world })
    const curveLabel = kit.label('', { kind: 'note', parent: world })
    const aLabel = kit.label('a', { kind: 'label', parent: world }),
      bLabel = kit.label('b', { kind: 'label', parent: world })
    // Confidence intervals: instanced rods and sample means.
    const ciRods = kit.instanced('cylinder', kit.mat.fresh('#ffffff', { roughness: 0.3, emissive: new THREE.Color('#222222') }), SAMPLES, world)
    ciRods.name = 'confidenceIntervals'
    const ciDots = kit.instanced('sphere', kit.mat.plastic('#eef1f6', 0.25), SAMPLES, world)
    const col = new THREE.Color()
    const m4 = new THREE.Matrix4()
    const zq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
    const one = new THREE.Quaternion()
    const v = new THREE.Vector3(),
      s = new THREE.Vector3()
    const muLine = kit.line(palette.white, 1.6, { dashed: true, parent: world, opacity: 0.8 })

    const ellipse = (mu: number, sx: number, sy: number, rho: number, k: number, y: (x: number, yy: number) => number) => {
      const pts: THREE.Vector3[] = []
      const l21 = rho * sy,
        l22 = sy * Math.sqrt(1 - rho * rho)
      for (let i = 0; i <= 96; i++) {
        const th = (2 * Math.PI * i) / 96
        const c = k * Math.cos(th),
          d = k * Math.sin(th)
        const x = mu + sx * c,
          yy = l21 * c + l22 * d
        if (Math.abs(x) > 4.05 || Math.abs(yy) > 4.05) continue
        pts.push(new THREE.Vector3(x, y(x, yy), -yy))
      }
      return pts
    }

    return {
      update({ data }, vals, opts) {
        const h = data.K2 * data.rise
        const k2 = [data.mu, data.sigma, data.rho, data.sy, h].map((x) => x.toFixed(5)).join('|')
        if (k2 !== key) {
          key = k2
          cur = { mu: data.mu, sigma: data.sigma, rho: data.rho, sy: data.sy, h }
          surf.set()
        }
        surf.mesh.visible = data.rise > 0
        axes.visible = opts.helpers
        const fpk = bivariatePdf(data.mu, 0, data.mu, 0, data.sigma, data.sy, data.rho)
        const rk = `${k2}|${opts.helpers}|${data.rise > 0.5}`
        if (rk !== ringKey) {
          ringKey = rk
          for (const [i, k] of [1, 2].entries()) {
            floorRings[i].set(data.rise > 0.5 && opts.helpers ? ellipse(data.mu, data.sigma, data.sy, data.rho, k, () => 0.015) : [])
            const hk = 0.02 + h * fpk * Math.exp((-k * k) / 2) + 0.01
            surfRings[i].set(data.rise > 0.5 ? ellipse(data.mu, data.sigma, data.sy, data.rho, k, () => hk) : [])
          }
        }

        // Wall profile and bands.
        const f = (x: number) => data.K1 * data.wall * normalPdf(x, data.mu, data.sigma)
        const fk = `${data.K1 * data.wall}|${data.mu}|${data.sigma}`
        const clip = (x: number) => Math.min(X1, Math.max(X0, x))
        baseCurve.set(X0, X1, f, zb, WALL_Z + 0.04, fk)
        baseCurve.mesh.visible = data.wall > 0
        const { mu, sigma } = data
        const [b1, b2, b3] = data.bands
        const dim = 1 - 0.55 * data.dim
        bandMats.forEach((m) => (m.opacity = dim))
        const zf = WALL_Z + 0.12
        band[0].set(clip(mu - sigma * b1), clip(mu + sigma * b1), f, zb, zf, fk)
        band[1].set(clip(mu - sigma - sigma * b2), clip(mu - sigma), f, zb, zf, fk)
        band[2].set(clip(mu + sigma), clip(mu + sigma + sigma * b2), f, zb, zf, fk)
        band[3].set(clip(mu - 2 * sigma - sigma * b3), clip(mu - 2 * sigma), f, zb, zf, fk)
        band[4].set(clip(mu + 2 * sigma), clip(mu + 2 * sigma + sigma * b3), f, zb, zf, fk)
        band[0].mesh.visible = band[0].mesh.visible && b1 > 0
        band[1].mesh.visible = band[1].mesh.visible && b2 > 0
        band[2].mesh.visible = band[2].mesh.visible && b2 > 0
        band[3].mesh.visible = band[3].mesh.visible && b3 > 0
        band[4].mesh.visible = band[4].mesh.visible && b3 > 0
        const peak = f(mu)
        const pct = ['68.27 %', '95.45 %', '99.73 %']
        // One legend chip under the wall axis (below the tick numbers), growing as each band appears:
        // it never covers the thin tail bands, the equation overlay or the viewport edge.
        const parts = pct.filter((_, i) => data.bands[i] > 0.6).map((p, i) => `±${i + 1}σ ${p}`)
        bandLabels[0]
          .show(parts.length > 0 && data.dim < 0.5)
          .set(parts.join('  ·  '))
          .at(new THREE.Vector3(mu, -0.62, WALL_Z + 0.45))
        bandLabels[1].show(false)
        bandLabels[2].show(false)
        meanRod.mesh.visible = data.wall > 0.3
        meanRod.set(new THREE.Vector3(mu, 0, zf + 0.03), new THREE.Vector3(mu, peak + 0.25, zf + 0.03))
        curveLabel.show(data.wall > 0.8 && data.cis === 0).set(`N(${fmt(mu, 2)}, ${fmt(sigma, 2)}²)`).at(new THREE.Vector3(mu, peak + 0.55, zf))

        // Shaded interval (morphs into the central confidence band in the last stage).
        shadeMat.opacity = data.shade
        shade.set(clip(data.sa), clip(data.sb), f, zb - 0.01, zf + 0.06, fk)
        shade.mesh.visible = shade.mesh.visible && data.shade > 0
        const pAB = normalProb(data.sa, data.sb, mu, sigma)
        shadeLabel
          .show(data.shade > 0.5)
          .set(`P = ${fmt(pAB, 4)}`)
          .at(new THREE.Vector3((clip(data.sa) + clip(data.sb)) / 2, Math.max(f((clip(data.sa) + clip(data.sb)) / 2) * 0.4, 0.3), zf + 0.2))
        aLabel.show(data.shade > 0.5 && data.cis === 0).at(new THREE.Vector3(clip(data.sa), -0.25, zf + 0.15))
        bLabel.show(data.shade > 0.5 && data.cis === 0).at(new THREE.Vector3(clip(data.sb), -0.25, zf + 0.15))

        // Confidence intervals stacked above the curve.
        const y0 = data.K1 * normalPdf(0, 0, data.sigma) + 0.45
        data.samples.forEach((smp, i) => {
          if (i >= data.cis) {
            ciRods.setMatrixAt(i, m4.makeScale(0, 0, 0))
            ciDots.setMatrixAt(i, m4.makeScale(0, 0, 0))
            return
          }
          const y = y0 + i * 0.16
          ciRods.setMatrixAt(i, m4.compose(v.set((smp.lo + smp.hi) / 2, y, zf + 0.05), zq, s.set(0.022, smp.hi - smp.lo, 0.022)))
          ciRods.setColorAt(i, col.set(smp.covers ? palette.teal : palette.red))
          ciDots.setMatrixAt(i, m4.compose(v.set(smp.mean, y, zf + 0.05), one, s.setScalar(0.045)))
        })
        ciRods.count = ciDots.count = SAMPLES
        ciRods.instanceMatrix.needsUpdate = ciDots.instanceMatrix.needsUpdate = true
        if (ciRods.instanceColor) ciRods.instanceColor.needsUpdate = true
        ciRods.visible = ciDots.visible = data.cis > 0
        muLine.set(data.cis > 0 ? [new THREE.Vector3(data.mu0, 0, zf + 0.04), new THREE.Vector3(data.mu0, y0 + SAMPLES * 0.16, zf + 0.04)] : [])
        tickLabels.forEach((l) => l.show(data.wall > 0.3))
        void vals
      },
    }
  },
}

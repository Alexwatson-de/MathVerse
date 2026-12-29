import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { fringePathDifferences, hyperbola, mod, rippleAmplitude, TAU, twoSourceAmplitude } from '../../simulations/waves'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { ramp, ribbons } from './shared'

/** Tank extent in cm (math x, y); sources sit on y = 0 at x = ∓d/2. */
export const TANK = { x0: -6, x1: 6, y0: -1.5, y1: 8.5 }
export const R0 = 0.6
const FLOOR = -0.88
const PROBE_R = 5.5

export type InterferenceData = {
  d: number
  lambda: number
  k: number
  omega: number
  v: number
  A: number
  /** Phase of source 2 relative to source 1 (rad, current). */
  phi: number
  /** Oscillation time (s since S₁ started) and front times of each source. */
  tw: number
  front1: number
  front2: number
  lines: number
  probe: { x: number; y: number } | null
  probeShow: number
}

/** Surface height z(x, y) of the two-source ripple field (math cm), with tapered wave fronts. */
export function rippleHeight(d: InterferenceData, x: number, y: number) {
  return rippleGradient(d, x, y)[0]
}
const grad: [number, number, number] = [0, 0, 0]
/**
 * Height and its exact gradient [z, ∂z/∂x, ∂z/∂y] (used for analytic surface normals).
 * Each source contributes g(r)·A/√(r + r₀)·sin(kr − ωt + φᵢ), with g the smoothstep front taper.
 */
export function rippleGradient(d: InterferenceData, x: number, y: number, out = grad) {
  out[0] = out[1] = out[2] = 0
  const taper = 0.6 * d.lambda
  for (let i = 0; i < 2; i++) {
    const sx = i ? d.d / 2 : -d.d / 2
    const dx = x - sx
    const r = Math.hypot(dx, y)
    const p = (d.v * (i ? d.front2 : d.front1) - r) / taper
    if (p <= 0) continue
    const q = Math.min(1, p)
    const g = q * q * (3 - 2 * q),
      dg = p < 1 ? (-6 * q * (1 - q)) / taper : 0 // dg/dr
    const a = rippleAmplitude(d.A, r, R0),
      da = -a / (2 * (r + R0))
    const ph = d.k * r - d.omega * d.tw + (i ? d.phi : 0)
    const s = Math.sin(ph),
      c = Math.cos(ph)
    out[0] += g * a * s
    const dr = dg * a * s + g * da * s + g * a * d.k * c
    if (r > 1e-9) {
      out[1] += (dr * dx) / r
      out[2] += (dr * y) / r
    }
  }
  return out
}
/** Steady-state amplitude at (x, y): |A₁ + A₂e^{iδ}|, δ = k(r₂ − r₁) + φ. */
export function steadyAmplitude(A: number, dd: number, k: number, phi: number, x: number, y: number) {
  const r1 = Math.hypot(x + dd / 2, y),
    r2 = Math.hypot(x - dd / 2, y)
  return twoSourceAmplitude(rippleAmplitude(A, r1, R0), rippleAmplitude(A, r2, R0), k * (r2 - r1) + phi)
}
export const probeAt = (deg: number) => ({ x: PROBE_R * Math.cos((deg * Math.PI) / 180), y: PROBE_R * Math.sin((deg * Math.PI) / 180) })

export function interferenceModel(v: Values) {
  const d = v.d,
    lambda = v.lambda,
    f = v.f,
    A = v.A
  const k = TAU / lambda,
    omega = TAU * f,
    c = f * lambda
  const phi0 = (v.phi * Math.PI) / 180
  const stages = sequence([
    {
      id: 'tank',
      label: 'A ripple tank',
      duration: 2.5,
      simple: 'A shallow tank of still water with two small dippers. When a dipper bobs, it sends out circular ripples.',
      math: `Sources S₁ and S₂ sit ${fmt(d, 2)} cm apart. Both will oscillate at f = ${fmt(f, 2)} Hz (shown in slow motion), making ripples of wavelength λ = ${fmt(lambda, 2)} cm.`,
      advanced: 'Model: small-amplitude linear surface waves, so ripples from different sources simply add (superposition). Real ripple tanks run at 10–30 Hz; the time scale here is slowed, which leaves every spatial relation unchanged.',
      tex: `\\textcolor{${palette.teal}}{z(x,y,t)} = 0`,
    },
    {
      id: 'one',
      label: 'One source: circular waves',
      duration: 4,
      simple: 'S₁ starts bobbing. Rings spread out at a steady speed and get weaker as they spread over larger circles.',
      math: `z₁ = A/√(r₁ + r₀) · sin(kr₁ − ωt), with r₁ the distance from S₁. The front moves at v = fλ = ${fmt(c, 3)} cm/s.`,
      advanced: 'In two dimensions the energy of a ring spreads over a circumference 2πr, so the energy density falls as 1/r and the amplitude as 1/√r. The small r₀ = 0.6 cm regularises the source (a real dipper has finite size).',
      tex: `z_1 = \\frac{A}{\\sqrt{r_1+r_0}}\\sin(\\textcolor{${palette.rose}}{k r_1} - \\omega t)`,
    },
    {
      id: 'two',
      label: 'Second coherent source',
      duration: 5,
      simple: 'S₂ joins in, locked to the same rhythm. Where its rings cross those of S₁ the water starts to form a pattern.',
      math: `z = z₁ + z₂, z₂ = A/√(r₂ + r₀) · sin(kr₂ − ωt + φ) with phase difference φ = ${fmt(v.phi, 0)}°.`,
      advanced: 'Coherent means a fixed phase relation between the sources. Without it (independent dippers) the pattern would drift and wash out on average.',
      tex: `z = \\textcolor{${palette.rose}}{z_1} + \\textcolor{${palette.blue}}{z_2}`,
    },
    {
      id: 'pattern',
      label: 'Interference pattern',
      duration: 6,
      view: 'top',
      simple: 'Some directions churn strongly (crest meets crest) while others stay almost calm (crest meets trough). The amber lines on the floor mark strong motion, the violet lines calm water.',
      math: 'At a point the two waves differ in phase by δ = k(r₂ − r₁) + φ. Antinodal (amber) lines: δ = 2πm. Nodal (violet) lines: δ = (2m + 1)π. Each is a curve of constant path difference r₂ − r₁: a hyperbola with foci at the sources.',
      advanced: 'The resulting amplitude is |A₁ + A₂e^{iδ}| = √(A₁² + A₂² + 2A₁A₂ cos δ). Because A₁ ≠ A₂ away from the bisector, nodal lines are quiet but not perfectly still.',
      tex: `\\delta = k(\\textcolor{${palette.blue}}{r_2}-\\textcolor{${palette.rose}}{r_1}) + \\varphi \\;=\\; \\textcolor{${palette.amber}}{2\\pi m}\\ \\text{or}\\ \\textcolor{${palette.violet}}{(2m+1)\\pi}`,
    },
    {
      id: 'path',
      label: 'Path difference at a probe',
      duration: 7,
      view: 'probe',
      simple: 'A floating probe slides along an arc. Its bobbing grows and fades as the extra distance to one source changes by half a wavelength.',
      math: `Δr = r₂ − r₁. With φ = ${fmt(v.phi, 0)}°: constructive when Δr = mλ − φλ/2π, destructive when Δr = (m + ½)λ − φλ/2π. The amber bar shows the probe's amplitude.`,
      advanced: 'Far from the sources (r ≫ d) Δr ≈ d sin θ, so the antinodal directions satisfy d sin θ = mλ − φλ/2π. The number of antinodal lines is the number of such m with |Δr| < d.',
      tex: `\\Delta r = r_2 - r_1,\\qquad A_{res} = \\left|A_1 + A_2 e^{i(k\\Delta r + \\varphi)}\\right|`,
    },
    {
      id: 'phase',
      label: 'Changing the phase difference',
      duration: 5.5,
      simple: 'Now S₂ is slowly shifted ahead in its cycle. The whole pattern swings sideways, and after a full cycle it is back where it started.',
      math: 'Lines satisfy k(r₂ − r₁) = 2πm − φ: increasing φ by 2π moves every line onto its neighbour. With φ = π the centre line becomes nodal.',
      advanced: 'This is the principle of a phased array (radar, ultrasound, 5G antennas): adjusting relative phases steers the directions of constructive interference without moving the sources.',
      tex: `k(r_2-r_1) = 2\\pi m - \\textcolor{${palette.amber}}{\\varphi(t)}`,
    },
    {
      id: 'summary',
      label: 'Hyperbolic fringes',
      duration: 3.5,
      view: 'default',
      simple: 'Two coherent sources always make this family of curved calm and lively lines. Closer sources or longer waves give fewer, wider fringes.',
      math: `Here d/λ = ${fmt(d / lambda, 2)}, so there are ${fringePathDifferences(d, lambda, phi0, 'antinodal').length} antinodal and ${fringePathDifferences(d, lambda, phi0, 'nodal').length} nodal lines.`,
      advanced: "Young's double-slit experiment with light is the same mathematics with λ ≈ 500 nm; the fringe spacing on a far screen at distance D is λD/d.",
      tex: `d\\sin\\theta_m \\approx m\\lambda - \\frac{\\varphi}{2\\pi}\\lambda`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const pathAngle = (t: number) => {
    if (t < S.path.start) return v.probe
    if (t < S.path.end - 1.2) return 160 - 140 * ease.inOut(phase(t, S.path.start + 0.5, S.path.end - 1.2))
    if (t < S.path.end) return 20 + (v.probe - 20) * ease.inOut(phase(t, S.path.end - 1.2, S.path.end))
    return v.probe
  }
  const phiAt = (t: number) => phi0 + TAU * ease.inOut(phase(t, S.phase.start + 0.5, S.phase.end - 0.8))
  const arc = Array.from({ length: 161 }, (_, i) => {
    const deg = 10 + i
    const p = probeAt(deg)
    return [deg, steadyAmplitude(A, d, k, phi0, p.x, p.y)] as [number, number]
  })
  const duration = S.summary.end
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Steady amplitude along the probe arc (r = 5.5 cm)',
        unit: 'cm',
        xLabel: 'angle (°)',
        x: pathAngle,
        series: [
          { label: 'A_res', color: palette.amber, points: arc },
          { label: 'A₁ + A₂', color: palette.steel, points: arc.map(([deg]) => [deg, (() => { const p = probeAt(deg); return rippleAmplitude(A, Math.hypot(p.x + d / 2, p.y), R0) + rippleAmplitude(A, Math.hypot(p.x - d / 2, p.y), R0) })()] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const phi = phiAt(t)
      const tw = Math.max(0, t - S.one.start)
      const showProbe = t >= S.path.start
      const deg = pathAngle(t)
      const p = probeAt(deg)
      const r1 = Math.hypot(p.x + d / 2, p.y),
        r2 = Math.hypot(p.x - d / 2, p.y)
      const A1 = rippleAmplitude(A, r1, R0),
        A2 = rippleAmplitude(A, r2, R0)
      const dr = r2 - r1
      const delta = k * dr + phi
      const res = twoSourceAmplitude(A1, A2, delta)
      const dm = mod(delta + Math.PI, TAU) - Math.PI // δ wrapped to (−π, π]
      const constructive = Math.abs(dm) < 0.25,
        destructive = Math.abs(Math.abs(dm) - Math.PI) < 0.25
      const values: Readout[] = [
        { label: 'Wavelength λ', value: lambda, unit: 'cm', kind: 'model', digits: 2 },
        { label: 'Wave speed v = fλ', value: c, unit: 'cm/s', kind: 'exact', digits: 3 },
        { label: 'Source separation d', value: d, unit: 'cm', kind: 'model', digits: 2 },
        { label: 'Phase difference φ', value: mod((phi * 180) / Math.PI, 360), unit: '°', kind: 'model', digits: 1 },
        { label: 'Antinodal lines', value: fringePathDifferences(d, lambda, phi, 'antinodal').length, kind: 'exact' },
        { label: 'Nodal lines', value: fringePathDifferences(d, lambda, phi, 'nodal').length, kind: 'exact' },
      ]
      if (lambda < d) values.push({ label: 'First-order far-field angle asin(λ/d)', value: (Math.asin(lambda / d) * 180) / Math.PI, unit: '°', kind: 'exact', digits: 2 })
      let tex = `z = \\frac{A}{\\sqrt{r_1+r_0}}\\sin(kr_1-\\omega t) + \\frac{A}{\\sqrt{r_2+r_0}}\\sin(kr_2-\\omega t+${tn(mod(phi, TAU), 2)})`
      let note = ''
      if (showProbe) {
        values.push(
          { label: 'r₁ (to S₁)', value: r1, unit: 'cm', kind: 'exact', digits: 3 },
          { label: 'r₂ (to S₂)', value: r2, unit: 'cm', kind: 'exact', digits: 3 },
          { label: 'Path difference Δr = r₂ − r₁', value: dr, unit: 'cm', kind: 'exact', digits: 3 },
          { label: 'Δr / λ', value: dr / lambda, kind: 'exact', digits: 3, emphasis: constructive || destructive },
          { label: 'Phase difference δ (wrapped)', value: (dm * 180) / Math.PI, unit: '°', kind: 'exact', digits: 1 },
          { label: 'Resultant amplitude', value: res, unit: 'cm', kind: 'exact', digits: 4, emphasis: constructive || destructive },
          { label: 'A₁ + A₂ (max) / |A₁ − A₂| (min)', value: `${fmt(A1 + A2, 3)} / ${fmt(Math.abs(A1 - A2), 3)}`, unit: 'cm', kind: 'exact' },
        )
        tex = `\\Delta r = ${tn(r2, 3)} - ${tn(r1, 3)} = ${tn(dr / lambda, 3)}\\lambda,\\quad A_{res} = |${tn(A1, 3)} + ${tn(A2, 3)}e^{i(${tn(dm, 2)})}| = ${tn(res, 3)}`
        note = constructive
          ? `Constructive: Δr = ${fmt(dr / lambda, 2)}λ (plus φ) puts crest on crest; the probe bobs with ${fmt(res, 3)} cm ≈ A₁ + A₂.`
          : destructive
            ? `Destructive: the waves arrive half a cycle apart; amplitude only ${fmt(res, 3)} cm ≈ |A₁ − A₂|.`
            : `Probe at ${fmt(deg, 0)}°: Δr = ${fmt(dr, 2)} cm, δ = ${fmt((dm * 180) / Math.PI, 0)}°, amplitude ${fmt(res, 3)} cm.`
      } else if (t < S.one.start) note = `Still water. λ = ${fmt(lambda, 2)} cm, d = ${fmt(d, 2)} cm.`
      else if (t < S.two.start) note = `S₁ only: the front has spread ${fmt(c * tw, 2)} cm; amplitude falls as 1/√r.`
      else if (t < S.pattern.start) note = 'S₂ starts in lock-step. Where the two sets of rings overlap, they add.'
      else note = `${values[4].value} antinodal (amber) and ${values[5].value} nodal (violet) hyperbolae for d/λ = ${fmt(d / lambda, 2)}.`
      if (t >= S.phase.start && t < S.phase.end) note = `φ = ${fmt(mod((phi * 180) / Math.PI, 360), 0)}°: the fringes swing as the phase of S₂ advances.`
      const data: InterferenceData = {
        d,
        lambda,
        k,
        omega,
        v: c,
        A,
        phi,
        tw,
        front1: Math.max(0, t - S.one.start),
        front2: Math.max(0, t - S.two.start),
        lines: ease.out(phase(t, S.pattern.start + 0.3, S.pattern.start + 1.5)),
        probe: showProbe ? p : null,
        probeShow: ease.out(phase(t, S.path.start, S.path.start + 0.6)),
      }
      return { values, tex, note, data }
    },
  }
}

export const interference: Concept<InterferenceData> = {
  id: 'interference',
  title: 'Two-source interference in a ripple tank',
  category: 'Waves and Oscillations',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'Watch circular ripples from two coherent sources superpose into calm nodal and lively antinodal hyperbolae, and relate them to path difference and phase.',
  summary: 'A 3D water surface z = Σ A/√(r + r₀) sin(kr − ωt + φ) driven by two bobbing posts. Floor lines mark constant path difference; a probe reports Δr and the resulting amplitude.',
  formula: 'z = \\sum_{i=1}^{2}\\frac{A}{\\sqrt{r_i+r_0}}\\sin(k r_i - \\omega t + \\varphi_i)',
  expected: [
    'Points with path difference 0 (and φ = 0) oscillate with amplitude A₁ + A₂; points with Δr = λ/2 with |A₁ − A₂|.',
    'Amber floor lines are hyperbolae r₂ − r₁ = mλ − φλ/2π; violet lines are shifted by λ/2.',
    'Changing φ by 360° moves every fringe onto its neighbour and back to the same pattern.',
  ],
  related: ['superposition-beats', 'standing-waves', 'transverse-longitudinal'],
  keywords: ['interference', 'ripple tank', 'two source', 'double slit', 'young', 'constructive', 'destructive', 'path difference', 'nodal line', 'antinodal', 'coherent', 'superposition', 'water waves', 'hyperbola', 'phase difference', 'phased array'],
  params: [
    { key: 'd', label: 'Source separation d', min: 1, max: 6, step: 0.1, value: 3, unit: 'cm', group: 'Sources' },
    { key: 'lambda', label: 'Wavelength λ', min: 0.6, max: 2.5, step: 0.05, value: 1.2, unit: 'cm', group: 'Sources' },
    { key: 'phi', label: 'Phase difference φ (S₂ ahead)', min: 0, max: 360, step: 15, value: 0, unit: '°', group: 'Sources' },
    { key: 'f', label: 'Frequency (slow motion)', min: 0.8, max: 2.5, step: 0.05, value: 1.5, unit: 'Hz', group: 'Sources' },
    { key: 'A', label: 'Ripple amplitude A', min: 0.15, max: 0.6, step: 0.01, value: 0.4, unit: 'cm·√cm', group: 'Display' },
    { key: 'probe', label: 'Probe angle', min: 20, max: 160, step: 1, value: 70, unit: '°', group: 'Display' },
  ],
  views: {
    default: { position: [0, 9.2, 8.8], target: [0, -0.5, -3.1] },
    top: { position: [0, 15.5, -2.4], target: [0, -0.5, -3.3] },
    probe: { position: [6.2, 6.4, 5.4], target: [0.8, -0.4, -3.2] },
    low: { position: [9.6, 2.4, 2.6], target: [0, -0.3, -3.4] },
  },
  environment: { ground: -1.08, radius: 8 },
  model: interferenceModel,
  scene(kit, values) {
    const high = kit.high
    const M = (x: number, y: number, z: number) => kit.m(x, y, z)
    // Tank: floor, glass walls and rim
    const cx = (TANK.x0 + TANK.x1) / 2,
      cy = (TANK.y0 + TANK.y1) / 2,
      W = TANK.x1 - TANK.x0,
      H = TANK.y1 - TANK.y0
    const floor = kit.box(W + 0.4, 0.16, H + 0.4, kit.mat.matte('#132430', 0.9))
    floor.position.copy(M(cx, cy, -0.98))
    const glass = kit.mat.glass('#bfe8ff', 0.1)
    const rim = kit.mat.metal('#8d97a6', 0.3)
    for (const [x, y, w, h] of [
      [cx, TANK.y0 - 0.1, W + 0.4, 0.06],
      [cx, TANK.y1 + 0.1, W + 0.4, 0.06],
      [TANK.x0 - 0.1, cy, 0.06, H + 0.4],
      [TANK.x1 + 0.1, cy, 0.06, H + 0.4],
    ] as const) {
      const wall = kit.box(w, 1.3, h, glass)
      wall.position.copy(M(x, y, -0.3))
      wall.castShadow = false
      const top = kit.box(w + 0.04, 0.06, h + 0.04, rim)
      top.position.copy(M(x, y, 0.36))
    }
    // Water surface (vertex colours by height, coordinate grid every 2 cm). kit.surface builds
    // the mesh, index, grid coordinates and material once; each frame then rewrites heights,
    // exact normals (from the analytic gradient) and colours in place, which keeps the
    // per-frame cost low without changing the geometry layout.
    let current: InterferenceData | null = null
    // Troughs deep blue, rest level teal, crests pale aqua.
    const stops = ['#0a2f6b', '#0f6f8c', '#18a7a6', '#7fe8d6']
    const NU = high ? 168 : 72,
      NV = high ? 140 : 60
    const surf = kit.surface(
      // Math (x, y, z) → scene (x, z, −y), as kit.m, without allocating per vertex.
      (u, v) => [u, current ? rippleHeight(current, u, v) : 0, -v],
      {
        u: [TANK.x0, TANK.x1],
        v: [TANK.y0, TANK.y1],
        nu: NU,
        nv: NV,
        opacity: 0.74,
        grid: 0.5,
        color: (_x, y) => ramp(stops, 0.5 + 0.5 * (y / (values.A * 0.9))),
      },
    )
    surf.mesh.name = 'water'
    surf.mesh.castShadow = false
    surf.mesh.frustumCulled = false
    // A wet but not mirror-like surface: environment reflections would otherwise wash out the colours.
    surf.material.roughness = 0.34
    surf.material.metalness = 0
    surf.material.envMapIntensity = 0.45
    const water = surf.mesh.geometry
    const wPos = water.attributes.position.array as Float32Array
    const wNor = water.attributes.normal.array as Float32Array
    const wCol = water.attributes.color.array as Float32Array
    const wc = new THREE.Color()
    const writeWater = (d: InterferenceData) => {
      const g: [number, number, number] = [0, 0, 0]
      for (let j = 0; j <= NV; j++) {
        const y = TANK.y0 + ((TANK.y1 - TANK.y0) * j) / NV
        for (let i = 0; i <= NU; i++) {
          const k = j * (NU + 1) + i
          const x = TANK.x0 + ((TANK.x1 - TANK.x0) * i) / NU
          rippleGradient(d, x, y, g)
          wPos[k * 3 + 1] = g[0]
          // Height field y_s = z(x, −z_s): normal ∝ (−∂z/∂x, 1, ∂z/∂y).
          const inv = 1 / Math.hypot(g[1], 1, g[2])
          wNor[k * 3] = -g[1] * inv
          wNor[k * 3 + 1] = inv
          wNor[k * 3 + 2] = g[2] * inv
          ramp(stops, 0.5 + 0.5 * (g[0] / (d.A * 0.9)), wc)
          wCol[k * 3] = wc.r
          wCol[k * 3 + 1] = wc.g
          wCol[k * 3 + 2] = wc.b
        }
      }
      water.attributes.position.needsUpdate = true
      water.attributes.normal.needsUpdate = true
      water.attributes.color.needsUpdate = true
    }

    // Sources: dippers on vertical rods sliding through a rail
    const railY = -0.55
    const rail = kit.rod(kit.mat.metal('#b8c1cd', 0.22), 0.05)
    rail.set(M(TANK.x0 - 0.1, railY, 2.3), M(TANK.x1 + 0.1, railY, 2.3))
    const sources = [palette.rose, palette.blue].map((color, i) => {
      const g = kit.add(new THREE.Group())
      g.name = 'source' + (i + 1)
      const rod = kit.mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 18), kit.mat.metal('#c3cbd6', 0.2), g)
      rod.position.y = 1.2
      const tip = kit.mesh(new THREE.SphereGeometry(0.16, 24, 16), kit.mat.plastic(color, 0.2), g)
      tip.position.y = 0
      const band = kit.mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 20), kit.mat.plastic(color, 0.3), g)
      band.position.y = 1.9
      const arm = kit.rod(kit.mat.metal('#8d97a6', 0.3), 0.035, g)
      arm.set(new THREE.Vector3(0, 2.3, 0), new THREE.Vector3(0, 2.3, -railY))
      return { g, label: kit.label(i ? 'S₂' : 'S₁', { kind: 'value' }) }
    })

    // Floor fringe lines
    const antiMat = kit.mat.own(new THREE.MeshBasicMaterial({ color: palette.amber, side: THREE.DoubleSide, transparent: true, opacity: 0.9, toneMapped: false }))
    const nodalMat = kit.mat.own(new THREE.MeshBasicMaterial({ color: palette.violet, side: THREE.DoubleSide, transparent: true, opacity: 0.9, toneMapped: false }))
    const anti = ribbons(kit, antiMat, 2600)
    const nodal = ribbons(kit, nodalMat, 2600)
    anti.mesh.name = 'antinodalLines'
    nodal.mesh.name = 'nodalLines'
    const mLabels = Array.from({ length: 7 }, () => kit.label('', { kind: 'value' }))
    const nodalLabel = kit.label('nodal (calm)', { kind: 'value' })

    // Probe buoy
    const buoy = kit.sphere(0.17, kit.mat.plastic('#f4f6fb', 0.2))
    buoy.name = 'probe'
    const ampBar = kit.rod(kit.mat.glow(palette.amber, 0.85), 0.03)
    const pole = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.7 })
    const r1Line = kit.line(palette.rose, 2.2)
    const r2Line = kit.line(palette.blue, 2.2)
    const r1Label = kit.label('', { kind: 'value' })
    const r2Label = kit.label('', { kind: 'value' })
    const probeLabel = kit.label('', { kind: 'value' })
    kit.inspect(buoy, () => ({ name: 'Probe', lines: current?.probe ? [`(${fmt(current.probe.x, 2)}, ${fmt(current.probe.y, 2)}) cm`, 'Amplitude bar = steady-state amplitude'] : [] }))

    const fringeLines = (d: InterferenceData, kind: 'antinodal' | 'nodal') =>
      fringePathDifferences(d.d, d.lambda, d.phi, kind).map((cc) => ({ c: cc, pts: hyperbola(d.d, cc, TANK.y1, high ? 64 : 40).filter(([x]) => x >= TANK.x0 && x <= TANK.x1) }))

    return {
      update({ data }, _values, opts) {
        current = data
        writeWater(data)
        sources.forEach((s, i) => {
          const x = (i ? 1 : -1) * (data.d / 2)
          // Dipper displacement follows the source's own oscillation once it has started.
          const started = i ? data.front2 > 0 : data.front1 > 0
          const bob = started ? 0.14 * Math.sin(-data.omega * data.tw + (i ? data.phi : 0)) : 0
          s.g.position.copy(M(x, 0, 0.05 + bob))
          s.label.at(M(x + (i ? 0.45 : -0.45), 0, 1.5))
        })

        const on = data.lines > 0
        anti.mesh.visible = nodal.mesh.visible = on
        antiMat.opacity = nodalMat.opacity = 0.9 * data.lines
        const A = on ? fringeLines(data, 'antinodal') : []
        const N = on ? fringeLines(data, 'nodal') : []
        anti.set(
          A.map((l) => l.pts.map(([x, y]) => M(x, y, FLOOR))),
          0.075,
        )
        nodal.set(
          N.map((l) => l.pts.map(([x, y]) => M(x, y, FLOOR))),
          0.055,
        )
        anti.mesh.visible = on && A.length > 0
        nodal.mesh.visible = on && N.length > 0
        // Label antinodal lines by order m (Δr = mλ − φλ/2π) at their far ends.
        const shift = (-data.phi / TAU) * data.lambda
        mLabels.forEach((lab, i) => {
          const line = A[i]
          const show = on && data.lines > 0.6 && !!line && line.pts.length > 1 && opts.helpers
          lab.show(show)
          if (!show) return
          const m = Math.round((line.c - shift) / data.lambda)
          const [x, y] = line.pts[line.pts.length - 1]
          lab.set(`m = ${m}`).at(M(x, Math.min(y, TANK.y1) + 0.35, FLOOR + 0.1))
        })
        const nl = N[Math.floor(N.length / 2)]
        nodalLabel.show(on && data.lines > 0.6 && !!nl && nl.pts.length > 1)
        if (nl && nl.pts.length > 1) {
          const [x, y] = nl.pts[Math.floor(nl.pts.length * 0.62)]
          nodalLabel.at(M(x, y, FLOOR + 0.2))
        }

        const P = data.probe
        const showP = !!P && data.probeShow > 0
        buoy.visible = ampBar.mesh.visible = showP
        r1Label.show(showP)
        r2Label.show(showP)
        probeLabel.show(showP)
        if (showP && P) {
          const z = rippleHeight(data, P.x, P.y)
          buoy.position.copy(M(P.x, P.y, z + 0.05))
          buoy.scale.setScalar(0.17 * Math.max(0.001, data.probeShow))
          const amp = steadyAmplitude(data.A, data.d, data.k, data.phi, P.x, P.y)
          ampBar.set(M(P.x + 0.32, P.y, -amp), M(P.x + 0.32, P.y, amp))
          const s1 = M(-data.d / 2, 0, 0.08),
            s2 = M(data.d / 2, 0, 0.08)
          const pp = M(P.x, P.y, 0.08)
          r1Line.set([s1, pp])
          r2Line.set([s2, pp])
          const r1 = Math.hypot(P.x + data.d / 2, P.y),
            r2 = Math.hypot(P.x - data.d / 2, P.y)
          r1Label.set(`r₁ ${fmt(r1, 2)}`).at(s1.clone().lerp(pp, 0.45).add(new THREE.Vector3(-0.3, 0.25, 0)))
          r2Label.set(`r₂ ${fmt(r2, 2)}`).at(s2.clone().lerp(pp, 0.45).add(new THREE.Vector3(0.3, 0.25, 0)))
          probeLabel.set(`Δr = ${fmt((r2 - r1) / data.lambda, 2)}λ · amp ${fmt(amp, 2)}`).at(M(P.x * 0.75, P.y + 0.4, 1.1))
          pole.set(opts.helpers ? [M(P.x, P.y, FLOOR), M(P.x, P.y, z)] : [])
        } else {
          r1Line.set([])
          r2Line.set([])
          pole.set([])
        }
      },
    }
  },
}

import * as THREE from 'three'
import { clamp01, ease, phase, sequence } from '../../animations/timeline'
import { heat } from '../../visualization/kit'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { BOX, curl, det3, divergence, fieldPresets, sampleAt, seedPoints, streamline, trajectory, type Mat3, type Trajectory, type Vec3 } from './lib/fields'
import { arrowGeometry, arrowMatrix, hidden, rodMatrix, toScene } from './lib/scene'

export { fieldPresets }

export type VectorFieldData = {
  field: number
  arrows: number
  stream: number
  particle: number
  trail: number
  tau: number
  p: Vec3
  D: Mat3
  parcel: number
  paddle: number
  paddleAngle: number
  axis: Vec3
  probe: number
  traj: Trajectory
}

const PARCEL = 0.36 // side of the released fluid cube (math units)
export const paddleAxes = ['z-axis', 'x-axis', 'y-axis', 'Along curl F'] as const
const unitAxes: Vec3[] = [
  [0, 0, 1],
  [1, 0, 0],
  [0, 1, 0],
]
const v3 = (a: Vec3, d = 2) => `(${fmt(a[0], d)}, ${fmt(a[1], d)}, ${fmt(a[2], d)})`
const t3 = (a: Vec3, d = 2) => `(${tn(a[0], d)},\\ ${tn(a[1], d)},\\ ${tn(a[2], d)})`

/** Paddle axis at a point: fixed axis or the local curl direction. */
export function paddleAxis(mode: number, c: Vec3): Vec3 {
  if (mode < 3) return unitAxes[mode]
  const m = Math.hypot(...c)
  return m < 1e-9 ? [0, 0, 1] : [c[0] / m, c[1] / m, c[2] / m]
}

export function vectorFieldModel(values: Values) {
  const field = fieldPresets[values.field] ?? fieldPresets[0]
  const start: Vec3 = [values.px, values.py, values.pz]
  const traj = trajectory(field, start)
  const mode = values.paddle | 0
  // Paddle angle: ½ n̂·∫curl dτ (fixed axis, from the RK4-integrated curl) or ½∫|curl| dτ (axis following the curl).
  const spinCum: number[] = [0]
  for (let i = 1; i < traj.samples.length; i++) {
    const a = traj.samples[i - 1],
      b = traj.samples[i]
    if (mode < 3) spinCum.push(0.5 * (b.curlInt[0] * unitAxes[mode][0] + b.curlInt[1] * unitAxes[mode][1] + b.curlInt[2] * unitAxes[mode][2]))
    else spinCum.push(spinCum[i - 1] + 0.25 * (Math.hypot(...curl(field.J(...a.p))) + Math.hypot(...curl(field.J(...b.p)))) * (b.tau - a.tau))
  }
  const spinAt = (tau: number) => {
    const n = traj.samples.length - 1
    const h = traj.tauEnd / n
    const f = h > 0 ? Math.min(n, Math.max(0, tau / h)) : 0
    const i = Math.min(n - 1, Math.floor(f))
    return spinCum[i] + (spinCum[i + 1] - spinCum[i]) * (f - i)
  }
  const stages = sequence([
    {
      id: 'field',
      label: 'A field of arrows',
      duration: 4.5,
      simple: 'A vector field attaches an arrow to every point of space, like the wind at every spot in a room. Long, warm-coloured arrows mean strong flow; short, blue ones mean weak flow.',
      math: `Preset: ${field.name}. Each arrow is drawn at a lattice point with direction F and (unless normalized) length proportional to |F|; colour encodes |F| on a blue → red ramp.`,
      advanced: `This field models ${field.physical}. A vector field is a map F: ℝ³ → ℝ³; we only sample it on a finite lattice, so features smaller than the lattice spacing are not visible in the arrows.`,
      tex: `\\textcolor{${palette.teal}}{\\mathbf F(x,y,z)} = ${field.tex}`,
    },
    {
      id: 'streamlines',
      label: 'Streamlines',
      duration: 4.5,
      simple: 'Streamlines are curves that follow the arrows everywhere. If you dropped a speck of dust into a steady flow, it would travel along one of these curves.',
      math: 'A streamline r(s) solves dr/ds = F(r)/|F(r)|: its tangent is parallel to F at every point. They are traced from fixed seed points in both directions with fourth-order Runge–Kutta.',
      advanced: 'For a steady (time-independent) field, streamlines, particle paths and streaklines coincide. Streamlines never cross except at stagnation points where F = 0, because the direction field is unique wherever F ≠ 0 (Picard–Lindelöf).',
      tex: `\\frac{d\\mathbf r}{ds} = \\textcolor{${palette.violet}}{\\frac{\\mathbf F(\\mathbf r)}{|\\mathbf F(\\mathbf r)|}}`,
    },
    {
      id: 'release',
      label: 'Release a test particle',
      duration: 8,
      simple: 'A glowing particle is released and carried by the flow. Its speed at each moment equals the length of the arrow where it is, and its trail shows the path so far.',
      math: `dr/dτ = F(r), r(0) = ${v3(start)}. The path was integrated once with RK4 (Δτ = 0.005) and is replayed here: the trail is recomputed from τ, never accumulated frame by frame.`,
      advanced: `Flow time τ is mapped linearly onto the stage (one uniform slow-motion factor), so the particle speed in the scene stays proportional to |F|. ${traj.stagnant ? 'This start point is a stagnation point (F = 0), so the particle stays put.' : traj.exited ? `The particle leaves the box at τ = ${fmt(traj.tauEnd, 3)}.` : `The path is shown up to τ = ${fmt(traj.tauEnd, 2)}.`}`,
      tex: `\\frac{d\\mathbf r}{d\\tau} = \\textcolor{${palette.amber}}{\\mathbf F(\\mathbf r)},\\quad \\mathbf r(0) = ${t3(start)}`,
    },
    {
      id: 'divergence',
      label: 'Divergence: spreading out',
      duration: 8,
      view: 'probe',
      simple: 'Now a small cube of fluid rides with the particle. If the flow spreads out (positive divergence) the cube swells; if it converges (negative) the cube shrinks; if divergence is zero it may twist and stretch but keeps its volume.',
      math: `div F = ∂F₁/∂x + ∂F₂/∂y + ∂F₃/∂z = ${field.divTex.replace(/\\/g, '')}. The parcel's volume obeys dV/dτ = (div F)·V, so V/V₀ = exp(∫ div F dτ). A fresh cube is released every ${fmt(traj.window, 2)} time units.`,
      advanced: 'The cube corners move with the deformation gradient D = ∂r(τ)/∂r(0), integrated alongside the path from dD/dτ = J(r)·D (J the Jacobian of F). Liouville\u2019s formula gives det D = exp(∫ tr J dτ) = exp(∫ div F dτ), which the readouts compare. Equivalently, div F is the outward flux per unit volume of an infinitesimal box (Gauss).',
      tex: `\\nabla\\cdot\\mathbf F = \\textcolor{${palette.teal}}{\\tfrac{\\partial F_1}{\\partial x}+\\tfrac{\\partial F_2}{\\partial y}+\\tfrac{\\partial F_3}{\\partial z}} = \\frac{1}{V}\\frac{dV}{d\\tau}`,
    },
    {
      id: 'curl',
      label: 'Curl: local spinning',
      duration: 8,
      view: 'probe',
      simple: 'A tiny paddle wheel carried by the flow spins if the fluid on one side moves faster than on the other. The spin rate measures the curl. Even straight, parallel flow (shear) can turn a paddle.',
      math: `curl F = (∂F₃/∂y − ∂F₂/∂z, ∂F₁/∂z − ∂F₃/∂x, ∂F₂/∂x − ∂F₁/∂y). A paddle with axis n̂ turns at angular velocity ω = ½ (curl F)·n̂; its angle is ½∫(curl F)·n̂ dτ along the path. Axis: ${paddleAxes[mode]}.`,
      advanced: 'The antisymmetric part of the Jacobian, W = ½(J − Jᵀ), is the local rigid rotation of the fluid; its axial vector is ω = ½ curl F (the vorticity is curl F). Stokes\u2019 theorem makes this precise: the circulation around a small loop of area A with normal n̂ is ≈ (curl F · n̂) A.',
      tex: `\\omega = \\tfrac12\\,\\textcolor{${palette.rose}}{(\\nabla\\times\\mathbf F)}\\cdot\\hat{\\mathbf n}`,
    },
    {
      id: 'summary',
      label: 'Div and curl in the big theorems',
      duration: 5,
      simple: 'Divergence says how much fluid is created or destroyed at a point; curl says how much it swirls. Together they describe the local behaviour of any smooth flow.',
      math: 'Gauss: the flux out of a closed surface equals the integral of div F inside. Stokes: the circulation around a closed curve equals the flux of curl F through any surface it bounds.',
      advanced: 'Helmholtz decomposition: a smooth field decaying at infinity is the sum of a curl-free part (−∇φ, determined by div F) and a divergence-free part (∇×A, determined by curl F). For the linear presets div and curl are constant; the ABC and Gaussian-bump fields show them varying along the path.',
      tex: `\\oint_S \\mathbf F\\cdot d\\mathbf S = \\iiint_V \\textcolor{${palette.teal}}{\\nabla\\cdot\\mathbf F}\\,dV,\\qquad \\oint_C \\mathbf F\\cdot d\\mathbf r = \\iint_S \\textcolor{${palette.rose}}{(\\nabla\\times\\mathbf F)}\\cdot d\\mathbf S`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const flowStages = [S.release, S.divergence, S.curl, S.summary]
  /** Flow time: each flow stage replays the path at one uniform rate. */
  const tauAt = (t: number) => {
    for (let i = flowStages.length - 1; i >= 0; i--) {
      const s = flowStages[i]
      if (t >= s.start) {
        const lead = 0.4,
          tail = 0.9
        return traj.tauEnd * clamp01((t - s.start - lead) / Math.max(0.1, s.end - s.start - lead - tail))
      }
    }
    return 0
  }
  const chartPts = (f: (s: (typeof traj.samples)[number]) => number) => {
    const n = traj.samples.length - 1
    const out: [number, number][] = []
    for (let k = 0; k <= 120; k++) {
      const s = traj.samples[Math.round((n * k) / 120)]
      out.push([s.tau, f(s)])
    }
    return out
  }
  return {
    duration: S.summary.end,
    stages,
    charts: [
      {
        title: 'Along the particle path',
        xLabel: 'τ',
        x: tauAt,
        series: [
          { label: '|F|', color: palette.teal, points: chartPts((s) => Math.hypot(...field.F(...s.p))) },
          { label: 'div F', color: palette.amber, points: chartPts((s) => divergence(field.J(...s.p))) },
          {
            label: '½ curl·n̂',
            color: palette.rose,
            points: chartPts((s) => {
              const c = curl(field.J(...s.p))
              const a = paddleAxis(mode, c)
              return 0.5 * (c[0] * a[0] + c[1] * a[1] + c[2] * a[2])
            }),
          },
        ],
      },
    ],
    at(t: number) {
      const tau = tauAt(t)
      const s = sampleAt(traj, tau)
      const p = s.p
      const F = field.F(...p)
      const J = field.J(...p)
      const div = divergence(J)
      const c = curl(J)
      const axis = paddleAxis(mode, c)
      const cn = c[0] * axis[0] + c[1] * axis[1] + c[2] * axis[2]
      const vol = det3(s.D)
      const inFlow = t >= S.release.start
      const stage = t >= S.summary.start ? 'summary' : t >= S.curl.start ? 'curl' : t >= S.divergence.start ? 'divergence' : t >= S.release.start ? 'release' : t >= S.streamlines.start ? 'streamlines' : 'field'
      const age = tau - s.win * traj.window
      const lastWin = Math.max(0, Math.round(traj.tauEnd / Math.max(1e-12, traj.window)) - 1)
      const parcelFade = traj.window > 1e-9 ? clamp01(age / (traj.window * 0.06)) * (s.win >= lastWin ? 1 : clamp01((traj.window - age) / (traj.window * 0.06))) : 1
      const values: Readout[] = [
        { label: 'Field', value: field.name, kind: 'model' },
        { label: 'Flow time τ', value: tau, kind: 'model', digits: 3 },
        { label: 'Position r', value: v3(p, 3), kind: 'simulation' },
        { label: 'F(r)', value: v3(F, 3), kind: 'exact' },
        { label: '|F|', value: Math.hypot(...F), kind: 'exact', digits: 4 },
        { label: 'div F', value: div, kind: 'exact', digits: 4, emphasis: stage === 'divergence' },
        { label: 'curl F', value: v3(c, 3), kind: 'exact', emphasis: stage === 'curl' },
        { label: 'curl F · n̂', value: cn, kind: 'exact', digits: 4 },
        { label: 'Paddle ω', value: cn / 2, unit: 'rad/τ', kind: 'exact', digits: 4, emphasis: stage === 'curl' },
        { label: 'V/V₀ = det D', value: vol, kind: 'simulation', digits: 5 },
        { label: 'e^∫div F dτ', value: Math.exp(s.divInt), kind: 'simulation', digits: 5 },
        { label: 'Paddle angle', value: (spinAt(tau) * 180) / Math.PI, unit: '°', kind: 'simulation', digits: 1 },
      ]
      let tex = `\\mathbf F${t3(p)} = ${t3(F)}`
      let note = `F = ${field.name}. Arrow colour and length show |F|; ${values[4].value === 0 ? 'the start point is a stagnation point.' : 'brighter arrows are stronger flow.'}`
      if (stage === 'streamlines') note = 'Streamlines are traced from fixed seed points: each curve is tangent to the field arrows wherever it goes.'
      if (stage === 'release') {
        tex = `\\mathbf r(${tn(tau, 2)}) = ${t3(p)},\\quad \\frac{d\\mathbf r}{d\\tau} = ${t3(F)}`
        note = traj.stagnant ? 'F = 0 at the release point, so the particle does not move: a stagnation point.' : tau >= traj.tauEnd - 1e-9 && traj.exited ? `The particle left the box at τ = ${fmt(traj.tauEnd, 3)}; its whole path is shown.` : `Particle speed |F| = ${fmt(Math.hypot(...F), 3)}: it moves fastest where the arrows are longest.`
      }
      if (stage === 'divergence') {
        tex = `\\nabla\\cdot\\mathbf F = ${field.divTex} = ${tn(div, 3)},\\quad \\tfrac{V}{V_0} = e^{\\int\\nabla\\cdot\\mathbf F\\,d\\tau} = ${tn(Math.exp(s.divInt), 3)}`
        note = Math.abs(div) < 1e-9 ? `div F = 0: the cube may rotate or stretch but its volume stays ${fmt(vol, 4)} × the original.` : div > 0 ? `div F = ${fmt(div, 3)} > 0: fluid spreads out, the cube swells (volume × ${fmt(vol, 3)} since it was released).` : `div F = ${fmt(div, 3)} < 0: fluid converges, the cube shrinks (volume × ${fmt(vol, 3)}).`
      }
      if (stage === 'curl') {
        tex = `\\nabla\\times\\mathbf F = ${t3(c)},\\quad \\omega = \\tfrac12(\\nabla\\times\\mathbf F)\\cdot\\hat{\\mathbf n} = ${tn(cn / 2, 3)}`
        note = Math.abs(cn) < 1e-9 ? `curl F · n̂ = 0: the paddle does not turn about ${paddleAxes[mode]}.` : `The paddle turns ${cn > 0 ? 'counter-clockwise' : 'clockwise'} (seen from the tip of n̂) at ω = ${fmt(cn / 2, 3)} rad per unit time.`
      }
      if (stage === 'summary') {
        tex = `\\nabla\\cdot\\mathbf F = ${tn(div, 3)},\\qquad \\nabla\\times\\mathbf F = ${t3(c)}`
        note = `Here div F = ${fmt(div, 3)} (volume change) and |curl F| = ${fmt(Math.hypot(...c), 3)} (spin): the cube's volume and the paddle's rotation report them.`
      }
      const data: VectorFieldData = {
        field: fieldPresets.indexOf(field),
        arrows: ease.out(phase(t, 0.2, 3.4)),
        stream: ease.inOut(phase(t, S.streamlines.start, S.streamlines.end - 0.6)),
        particle: inFlow ? ease.out(phase(t, S.release.start, S.release.start + 0.4)) : 0,
        trail: traj.arc > 1e-9 ? Math.min(1, s.arc / traj.arc) : 0,
        tau,
        p,
        D: s.D,
        parcel: t >= S.divergence.start && stage !== 'curl' ? parcelFade * ease.out(phase(t, S.divergence.start, S.divergence.start + 0.4)) : 0,
        paddle: t >= S.curl.start ? ease.out(phase(t, S.curl.start, S.curl.start + 0.4)) : 0,
        paddleAngle: spinAt(tau),
        axis,
        probe: stage === 'divergence' || stage === 'curl' || stage === 'summary' ? 1 : 0,
        traj,
      }
      return { values, tex, note, data }
    },
  }
}

export const vectorField: Concept<VectorFieldData> = {
  id: 'vector-field',
  title: 'Vector fields, divergence and curl',
  category: 'Multivariable Mathematics',
  difficulty: 'Advanced',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'Read a 3D vector field from its arrows and streamlines, follow a particle through it, and see divergence as volume change and curl as spin.',
  summary: 'Instanced field arrows fill a box; streamlines and an RK4 particle path follow the flow while a deforming fluid cube and a paddle wheel measure divergence and curl.',
  formula: '\\nabla\\cdot\\mathbf F = \\partial_x F_1+\\partial_y F_2+\\partial_z F_3,\\quad \\nabla\\times\\mathbf F = \\left(\\partial_y F_3-\\partial_z F_2,\\ \\partial_z F_1-\\partial_x F_3,\\ \\partial_x F_2-\\partial_y F_1\\right)',
  expected: [
    'Every arrow points along F at its lattice point; streamlines and the particle path are tangent to F.',
    'The fluid cube volume equals exp(∫ div F dτ) along the path (constant for zero divergence).',
    'The paddle turns at ½ (curl F)·n̂; it does not turn in curl-free fields (source, sink, saddle, Gaussian bump).',
  ],
  related: ['surface-flux', 'gradient', 'derivative'],
  keywords: ['vector field', 'curl', 'divergence', 'flow', 'streamline', 'flux', 'vorticity', 'paddle wheel', 'source', 'sink', 'saddle', 'shear', 'rotation', 'fluid', 'runge kutta', 'gauss', 'stokes', 'beltrami'],
  params: [
    { key: 'field', label: 'Field preset', min: 0, max: fieldPresets.length - 1, step: 1, value: 0, options: fieldPresets.map((f) => f.name), group: 'Field' },
    { key: 'normalize', label: 'Arrow length', min: 0, max: 1, step: 1, value: 0, options: ['Proportional to |F|', 'Normalized (direction only)'], group: 'Field' },
    { key: 'density', label: 'Arrow lattice', min: 0, max: 2, step: 1, value: 1, options: ['Coarse', 'Medium', 'Fine'], group: 'Field' },
    { key: 'seeds', label: 'Streamlines', min: 0, max: 16, step: 1, value: 9, group: 'Field' },
    { key: 'px', label: 'Release x', min: -2.2, max: 2.2, step: 0.05, value: 0.6, group: 'Particle' },
    { key: 'py', label: 'Release y', min: -2.2, max: 2.2, step: 0.05, value: 0.35, group: 'Particle' },
    { key: 'pz', label: 'Release z', min: -1.5, max: 1.5, step: 0.05, value: -1.2, group: 'Particle' },
    { key: 'paddle', label: 'Paddle axis n̂', min: 0, max: 3, step: 1, value: 0, options: [...paddleAxes], group: 'Particle' },
  ],
  views: {
    default: { position: [6.6, 4.4, 8.2], target: [0, -0.15, 0] },
    probe: { position: [4.4, 2.6, 5.2], target: [0, -0.4, 0] },
    top: { position: [0.01, 10.5, 1.2], target: [0, 0, 0] },
    side: { position: [9.5, 0.6, 0.01], target: [0, 0, 0] },
  },
  environment: { ground: -BOX[2] - 0.45, radius: 6 },
  rebuild: ['field', 'density', 'seeds'],
  model: vectorFieldModel,
  scene(kit, values) {
    const field = fieldPresets[values.field] ?? fieldPresets[0]
    const P = (x: number, y: number, z: number) => kit.m(x, y, z)
    const world = kit.add(new THREE.Group())

    // Box volume: metal edges and a faint glass floor.
    const corners: Vec3[] = []
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push([sx * BOX[0], sy * BOX[1], sz * BOX[2]])
    const edgeMat = kit.mat.metal('#7d8796', 0.35)
    for (let i = 0; i < 8; i++)
      for (let j = i + 1; j < 8; j++) {
        const d = corners[i].filter((x, k) => x !== corners[j][k]).length
        if (d === 1) kit.rod(edgeMat, 0.012, world).set(P(...corners[i]), P(...corners[j]))
      }
    const floor = kit.mesh(new THREE.PlaneGeometry(BOX[0] * 2, BOX[1] * 2), kit.mat.glass('#5d7fa8', 0.1), world)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -BOX[2] - 0.002
    floor.castShadow = false
    const axes = kit.axes({ x: [-BOX[0] - 0.3, BOX[0] + 0.5], y: [-BOX[1] - 0.3, BOX[1] + 0.5], z: [-BOX[2] - 0.2, BOX[2] + 0.6], math: true, radius: 0.012 })

    // Instanced arrow lattice.
    const dens = Math.min(values.density | 0, kit.high ? 2 : 1)
    const [nx, nz] = [
      [5, 3],
      [7, 4],
      [9, 5],
    ][dens]
    const lattice: { p: Vec3; F: Vec3; m: number; r: number }[] = []
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nx; j++)
        for (let k = 0; k < nz; k++) {
          const p: Vec3 = [-BOX[0] + ((i + 0.5) * 2 * BOX[0]) / nx, -BOX[1] + ((j + 0.5) * 2 * BOX[1]) / nx, -BOX[2] + ((k + 0.5) * 2 * BOX[2]) / nz]
          const F = field.F(...p)
          lattice.push({ p, F, m: Math.hypot(...F), r: Math.hypot(...p) })
        }
    const spacing = Math.min((2 * BOX[0]) / nx, (2 * BOX[2]) / nz)
    const mMax = Math.max(1e-9, ...lattice.map((l) => l.m))
    const rMax = Math.max(...lattice.map((l) => l.r))
    const arrowMat = kit.mat.fresh('#ffffff', { roughness: 0.32, clearcoat: 0.5, metalness: 0.05 })
    const arrows = kit.instanced(arrowGeometry(kit, kit.high ? 10 : 6), arrowMat, lattice.length, world)
    arrows.name = 'fieldArrows'
    const col = new THREE.Color()
    lattice.forEach((l, i) => arrows.setColorAt(i, heat(0.08 + 0.92 * (l.m / mMax), col)))
    arrows.count = lattice.length
    kit.inspect(arrows, () => ({ name: 'Field arrows', lines: [`${lattice.length} lattice points`, `max |F| on lattice = ${fmt(mMax, 3)}`, 'colour: blue weak → red strong'] }))

    // Streamlines (rebuilt with the field / seed count only).
    const streamMat = kit.mat.fresh(palette.violet, { emissive: new THREE.Color(palette.violet), emissiveIntensity: 0.35, roughness: 0.4, transparent: true, opacity: 0.85 })
    const streams = seedPoints(values.seeds | 0, field)
      .map((s) => streamline(field, s))
      .filter((pts) => pts.length > 3)
      .map((pts) => {
        const step = Math.max(1, Math.floor(pts.length / (kit.high ? 160 : 80)))
        const sel = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((q) => P(...q))
        const tube = kit.tube(sel, 0.016, streamMat, world)
        tube.mesh.castShadow = false
        return tube
      })

    // Particle, halo, light and draggable release marker.
    const particle = kit.sphere(0.085, kit.mat.glow('#fff3c4'), world)
    particle.name = 'particle'
    const haloMat = kit.mat.own(new THREE.MeshBasicMaterial({ color: palette.amber, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
    const halo = kit.sphere(0.2, haloMat, world)
    halo.castShadow = false
    const light = kit.add(new THREE.PointLight('#ffd9a0', kit.high ? 3 : 1.5, 3.2, 1.6), world)
    const marker = kit.mesh(new THREE.TorusGeometry(0.13, 0.022, 10, 36), kit.mat.plastic(palette.amber, 0.3), world)
    marker.name = 'releaseMarker'
    marker.rotation.x = -Math.PI / 2
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -values.pz)
    const r2 = (x: number) => Math.round(x * 20) / 20
    let cur = values
    kit.draggable(marker, { plane, move: (q) => (kit.setParam('px', r2(Math.max(-2.2, Math.min(2.2, q.x)))), kit.setParam('py', r2(Math.max(-2.2, Math.min(2.2, -q.z))))) })
    kit.inspect(marker, () => ({ name: 'Release point', lines: [`r(0) = ${v3([cur.px, cur.py, cur.pz])}`, 'Drag horizontally (paused) to move it.'] }))
    const trailMat = kit.mat.fresh(palette.amber, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.55, roughness: 0.3 })
    const dummy = [P(0, 0, 0), P(0, 0, 0.001)]
    const trail = kit.tube(dummy, 0.03, trailMat, world)
    trail.mesh.name = 'trail'
    trail.mesh.castShadow = false
    let trailKey = ''

    // Fluid parcel: a cube deformed by D (36 flat-shaded vertices) with glowing edges.
    const parcelGeom = kit.track(new THREE.BufferGeometry())
    parcelGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3))
    const parcelMat = kit.mat.fresh(palette.teal, { transparent: true, opacity: 0.32, roughness: 0.15, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide, emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.15 })
    const parcel = kit.mesh(parcelGeom, parcelMat, world)
    parcel.name = 'parcel'
    parcel.castShadow = false
    const parcelEdgeMat = kit.mat.fresh(palette.teal, { emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.8, transparent: true })
    const parcelEdges = Array.from({ length: 12 }, () => kit.rod(parcelEdgeMat, 0.008, world))
    const cube: Vec3[] = []
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) cube.push([sx, sy, sz])
    const faces = [
      [0, 1, 3, 2],
      [4, 6, 7, 5],
      [0, 4, 5, 1],
      [2, 3, 7, 6],
      [0, 2, 6, 4],
      [1, 5, 7, 3],
    ]
    const cubeEdges: [number, number][] = []
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (cube[i].filter((x, k) => x !== cube[j][k]).length === 1) cubeEdges.push([i, j])

    // Paddle wheel.
    const paddle = kit.add(new THREE.Group(), world)
    paddle.name = 'paddle'
    const spinner = kit.add(new THREE.Group(), paddle)
    spinner.name = 'paddleSpinner'
    kit.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 12), kit.mat.metal('#d6dbe3', 0.25), paddle)
    kit.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 18), kit.mat.metal('#8d97a6', 0.3), spinner)
    for (let k = 0; k < 4; k++) {
      const blade = kit.box(0.16, 0.2, 0.014, kit.mat.plastic(k === 0 ? palette.amber : '#e8edf5', 0.35), spinner)
      const a = (k * Math.PI) / 2
      blade.position.set(Math.cos(a) * 0.105, 0, -Math.sin(a) * 0.105)
      blade.rotation.y = a
    }
    const tip = kit.mesh(new THREE.ConeGeometry(0.028, 0.07, 14), kit.mat.plastic(palette.rose, 0.3), paddle)
    tip.position.y = 0.34

    const pLabel = kit.label('', { kind: 'value', parent: world })
    const dLabel = kit.label('', { kind: 'value', parent: world })
    const cLabel = kit.label('', { kind: 'value', parent: world })

    const m4 = new THREE.Matrix4()
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      dir = new THREE.Vector3()
    const pos = parcelGeom.attributes.position as THREE.BufferAttribute
    const cornerS = Array.from({ length: 8 }, () => new THREE.Vector3())
    const Yv = new THREE.Vector3(0, 1, 0)
    const qa = new THREE.Quaternion(),
      qb = new THREE.Quaternion()

    return {
      update({ data }, v, opts) {
        cur = v
        axes.visible = opts.helpers
        // Trail geometry follows the precomputed path; rebuilt only when the path changes.
        if (data.traj.key !== trailKey) {
          trailKey = data.traj.key
          const smp = data.traj.samples
          const step = Math.max(1, Math.floor(smp.length / (kit.high ? 320 : 160)))
          const pts = smp.filter((_, i) => i % step === 0 || i === smp.length - 1).map((s) => P(...s.p))
          trail.set(data.traj.arc > 1e-6 ? pts : dummy)
        }
        const p = data.p
        toScene(c, ...p)
        // Arrows: grow in from the centre; shrink near the probe so it stays readable.
        const norm = v.normalize === 1
        lattice.forEach((l, i) => {
          const k = clamp01((data.arrows - (0.5 * l.r) / rMax) / 0.5)
          const near = data.probe ? Math.min(1, Math.max(0.3, Math.hypot(l.p[0] - p[0], l.p[1] - p[1], l.p[2] - p[2]) / 1.1)) : 1
          const len = (norm ? 0.72 * spacing : 0.92 * spacing * (l.m / mMax)) * k * near
          if (len < 1e-4 || l.m < 1e-9) return arrows.setMatrixAt(i, hidden)
          dir.set(l.F[0], l.F[2], -l.F[1]).normalize()
          toScene(a, ...l.p).addScaledVector(dir, -len / 2)
          b.copy(a).addScaledVector(dir, len)
          arrows.setMatrixAt(i, arrowMatrix(m4, a, b, spacing * 0.075 * (norm ? 1 : 0.55 + 0.45 * (l.m / mMax)) * Math.max(0.4, near)))
        })
        arrows.instanceMatrix.needsUpdate = true
        for (const s of streams) s.reveal(data.stream)
        streamMat.opacity = data.probe ? 0.4 : data.particle > 0 ? 0.6 : 0.85

        const show = data.particle > 0
        particle.visible = halo.visible = light.visible = show
        particle.position.copy(c)
        particle.scale.setScalar(0.085 * Math.max(0.001, data.particle))
        halo.position.copy(c)
        halo.scale.setScalar(0.2 * Math.max(0.001, data.particle))
        light.position.copy(c)
        toScene(a, v.px, v.py, v.pz)
        marker.position.copy(a)
        plane.constant = -a.y
        marker.visible = data.particle > 0 || data.stream > 0
        trail.reveal(show ? data.trail : 0)
        trail.mesh.visible = show && data.traj.arc > 1e-6 && data.trail > 0
        const F = fieldPresets[data.field].F(...p)
        pLabel.show(show && data.probe === 0).set(`|F| = ${fmt(Math.hypot(...F), 2)}`).at(c.clone().add(new THREE.Vector3(0, 0.32, 0)))

        // Parcel: corners p + s0·D·c.
        const showParcel = data.parcel > 0.001
        parcel.visible = showParcel
        parcelMat.opacity = 0.32 * data.parcel
        parcelEdgeMat.opacity = data.parcel
        const D = data.D
        cube.forEach((q, i) => {
          const x = D[0] * q[0] + D[1] * q[1] + D[2] * q[2],
            y = D[3] * q[0] + D[4] * q[1] + D[5] * q[2],
            z = D[6] * q[0] + D[7] * q[1] + D[8] * q[2]
          toScene(cornerS[i], p[0] + PARCEL * x, p[1] + PARCEL * y, p[2] + PARCEL * z)
        })
        let o = 0
        for (const f of faces)
          for (const idx of [f[0], f[1], f[2], f[0], f[2], f[3]]) {
            pos.setXYZ(o++, cornerS[idx].x, cornerS[idx].y, cornerS[idx].z)
          }
        pos.needsUpdate = true
        parcelGeom.computeVertexNormals()
        parcelGeom.computeBoundingSphere()
        cubeEdges.forEach(([i, j], k) => {
          parcelEdges[k].set(cornerS[i], cornerS[j])
          parcelEdges[k].mesh.visible = showParcel && parcelEdges[k].mesh.visible
        })
        const J = fieldPresets[data.field].J(...p)
        dLabel
          .show(showParcel && data.paddle === 0)
          .set(`div F = ${fmt(divergence(J), 2)} · V/V₀ = ${fmt(det3(D), 2)}`)
          .at(c.clone().add(new THREE.Vector3(0, 0.55, 0)))

        // Paddle: axis n̂ in scene coordinates, spin angle from the model.
        paddle.visible = data.paddle > 0.001
        paddle.position.copy(c)
        paddle.scale.setScalar(1.7 * Math.max(0.001, data.paddle))
        dir.set(data.axis[0], data.axis[2], -data.axis[1]).normalize()
        qa.setFromUnitVectors(Yv, dir)
        paddle.quaternion.copy(qa)
        spinner.quaternion.copy(qb.setFromAxisAngle(Yv, data.paddleAngle))
        const cv = curl(J)
        cLabel
          .show(paddle.visible)
          .set(`ω = ½ curl·n̂ = ${fmt(0.5 * (cv[0] * data.axis[0] + cv[1] * data.axis[1] + cv[2] * data.axis[2]), 2)}`)
          .at(c.clone().add(new THREE.Vector3(0, data.parcel > 0.001 ? -0.5 : 0.55, 0)))
      },
      dispose() {
        light.dispose()
      },
    }
  },
}

// Re-exported for tests.
export { trajectory, sampleAt, streamline, curl, divergence, det3 }

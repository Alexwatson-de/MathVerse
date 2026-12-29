import * as THREE from 'three'
import { ease, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { alongLine, field, fieldLines, norm, potential, seedDirections, trajectory, type Charge, type FieldLine, type Trajectory, type Vec } from '../../simulations/electrostatics'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { arrowGeometry, fade, fadeable, finish, place, placeAlong, ramp } from './shared'

export const configs = ['Dipole', 'Two like charges', 'Single charge', 'Quadrupole']
/** Height of the charge plane above the floor (scene units). */
export const H0 = 2.5
export const BOX = { x: 6, y: 4.6, z: 2.35 }
export const TEST_Q = 0.2
const RELEASE_R = 0.7
const TILT = (35 * Math.PI) / 180

export function charges(config: number, Q: number, d: number): Charge[] {
  const h = d / 2
  if (config === 1)
    return [
      { q: Q, p: [-h, 0, 0] },
      { q: Q, p: [h, 0, 0] },
    ]
  if (config === 2) return [{ q: Q, p: [0, 0, 0] }]
  if (config === 3)
    return [
      { q: Q, p: [h, h, 0] },
      { q: -Q, p: [-h, h, 0] },
      { q: Q, p: [-h, -h, 0] },
      { q: -Q, p: [h, -h, 0] },
    ]
  return [
    { q: Q, p: [-h, 0, 0] },
    { q: -Q, p: [h, 0, 0] },
  ]
}
export const insideBox = (p: Vec) => Math.abs(p[0]) <= BOX.x && Math.abs(p[1]) <= BOX.y && Math.abs(p[2]) <= BOX.z
/** Release point: near the first charge with the test charge's sign (else the first charge), tilted out of the plane. */
/**
 * Release point: RELEASE_R from the first charge with the test charge's sign (else the first charge).
 * The angle is measured in the charge plane from the direction toward the configuration centre
 * (so + and − test charges behave symmetrically), and the point is tilted out of the plane by TILT.
 */
export function releasePoint(cs: Charge[], qt: number, deg: number): Vec {
  const ref = cs.find((c) => Math.sign(c.q) === Math.sign(qt)) ?? cs[0]
  const r = Math.hypot(ref.p[0], ref.p[1])
  const ux = r > 1e-9 ? -ref.p[0] / r : 1,
    uy = r > 1e-9 ? -ref.p[1] / r : 0
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a),
    s = Math.sin(a)
  // In-plane direction rotated by a from u; its perpendicular part is tilted out of the plane.
  const px = -uy,
    py = ux
  return [ref.p[0] + RELEASE_R * (c * ux + s * Math.cos(TILT) * px), ref.p[1] + RELEASE_R * (c * uy + s * Math.cos(TILT) * py), ref.p[2] + RELEASE_R * s * Math.sin(TILT)]
}
/** Longest simulated test-charge flight (s). */
export const FLIGHT = 9

export type ElectricData = {
  config: number
  charges: Charge[]
  lines: FieldLine[]
  traj: Trajectory
  /** Cumulative arc length of the trajectory samples (for the trail reveal). */
  trajArc: number[]
  qt: number
  tTest: number
  t: number
  show: { charges: number; vectors: number; lines: number; potential: number; rise: number; test: number }
  key: string
}

export function electricModel(v: Values) {
  const cs = charges(v.config, v.Q, v.d)
  const qt = v.sign ? -TEST_Q : TEST_Q
  const m = v.mass
  const lines = fieldLines(cs, seedDirections(true), { inside: insideBox })
  const ending = lines.filter((l) => l.end === 'negative').length
  const r0 = releasePoint(cs, qt, v.release)
  // Integrate until a collision or until the charge leaves the visible box (bound ≈ box half-width).
  const traj = trajectory(cs, qt, m, r0, [0, 0, 0], FLIGHT, { collide: 0.3, bound: BOX.x })
  const testDuration = Math.min(10, Math.max(5.5, traj.endTime + 3))
  const name = configs[v.config] ?? configs[0]
  const stages = sequence([
    {
      id: 'charges',
      label: 'Point charges',
      duration: 3,
      simple: `${name}: glossy red spheres carry positive charge, blue spheres negative. Every charge pushes or pulls on every other charge.`,
      math: `Charges ${cs.map((c) => (c.q > 0 ? '+' : '−') + fmt(Math.abs(c.q), 2)).join(', ')} at separation d = ${fmt(v.d, 2)}. Units with Coulomb's constant k = 1 (k = 1/(4πε₀) absorbed into the charge unit).`,
      advanced: 'Electrostatics: charges at rest, so only the electric field matters. Point charges are idealisations; outside a uniformly charged sphere the field is exactly that of a point charge at its centre.',
      tex: `\\vec F = k\\frac{\\textcolor{${palette.rose}}{q_1}\\textcolor{${palette.blue}}{q_2}}{r^2}\\hat r,\\qquad k = 1`,
    },
    {
      id: 'vectors',
      label: 'The field as arrows',
      duration: 5,
      simple: 'At every point in space we can ask: which way would a small positive charge be pushed, and how hard? The arrows answer that question.',
      math: 'E(r) = Σ qᵢ (r − rᵢ)/|r − rᵢ|³ (superposition of Coulomb fields). Arrow direction = E/|E|; arrow length grows with |E| (compressed, since |E| ∝ 1/r² spans a huge range).',
      advanced: 'The field is a vector field defined everywhere except at the charges. Superposition holds because Maxwell’s equations are linear in the sources.',
      tex: `\\vec E(\\vec r) = \\sum_i \\frac{\\textcolor{${palette.amber}}{q_i}(\\vec r - \\vec r_i)}{|\\vec r - \\vec r_i|^3}`,
    },
    {
      id: 'lines',
      label: 'Field lines (traced numerically)',
      duration: 7,
      view: 'oblique',
      simple: 'Follow the arrows from each positive charge and you draw field lines. They leave positive charges and end on negative ones (or run off to infinity). Glowing dots show the direction.',
      math: `Each line solves dr/ds = E/|E| with fourth-order Runge–Kutta (step 0.03) from ${seedDirections(true).length} seeds around every positive charge, in full 3D. ${lines.length} lines traced; ${ending} end on a negative charge.`,
      advanced: 'Line density is proportional to |E| (Gauss’s law: the number of lines leaving a charge is proportional to q). Lines never cross, because E has a unique direction at every non-null point. Tracing stops at negative charges, field nulls or the edge of the box.',
      tex: `\\frac{d\\vec r}{ds} = \\frac{\\vec E(\\vec r)}{|\\vec E(\\vec r)|}\\quad\\text{(RK4)}`,
    },
    {
      id: 'potential',
      label: 'Potential landscape',
      duration: 6,
      simple: 'The coloured sheet through the charges shows the electric potential V: hills at positive charges, valleys at negative ones. The field points downhill, across the contour bands.',
      math: 'V(r) = Σ qᵢ/|r − rᵢ| (clipped for display near the charges). E = −∇V, so field lines cross equipotential bands at right angles.',
      advanced: 'The potential is a scalar field, which is why superposition is simply addition of numbers. Equipotential surfaces in 3D are closed shells around each charge; the sheet shows their cut through the charge plane.',
      tex: `\\textcolor{${palette.teal}}{V} = \\sum_i \\frac{q_i}{|\\vec r-\\vec r_i|},\\qquad \\vec E = -\\nabla \\textcolor{${palette.teal}}{V}`,
    },
    {
      id: 'test',
      label: 'Releasing a test charge',
      duration: testDuration,
      view: 'test',
      simple: `A small ${qt > 0 ? 'positive' : 'negative'} test charge is released from rest. The force F = qE (arrow) accelerates it. It speeds up as it falls through the potential, but it does not simply slide along a field line: it has inertia.`,
      math: `m r″ = q E(r) with q = ${qt > 0 ? '+' : '−'}${TEST_Q}, m = ${fmt(m, 2)}, integrated with adaptive RK4. Energy check: ½mv² + qV(r) stays constant.`,
      advanced: 'The test charge is assumed small enough not to disturb the source charges. A massive particle follows field lines only in the overdamped limit; in vacuum its path curves away from the lines whenever they bend. Radiation and relativity are neglected.',
      tex: `m\\ddot{\\vec r} = \\textcolor{${palette.rose}}{q\\vec E(\\vec r)},\\qquad \\tfrac12 m v^2 + qV = \\text{const}`,
    },
    {
      id: 'summary',
      label: 'Field, potential, force',
      duration: 4,
      view: 'default',
      simple: 'Charges create a field; the field tells other charges how to move; the potential is the landscape they roll through.',
      math: 'E = Σ k qᵢ r̂ᵢ/rᵢ², V = Σ k qᵢ/rᵢ, F = qE, W = −qΔV.',
      advanced: 'In SI units k = 8.99 × 10⁹ N·m²/C². Field lines and equipotentials are the two complementary pictures of the same field.',
      tex: `\\vec F = q\\vec E = -q\\nabla V`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const release = S.test.start + 0.8
  const trajArc = [0]
  for (let i = 1; i < traj.samples.length; i++) {
    const a = traj.samples[i - 1].p,
      b = traj.samples[i].p
    trajArc.push(trajArc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
  }
  const E0 = traj.energy(r0, [0, 0, 0]).total
  const tTest = (t: number) => Math.max(0, t - release)
  const key = `${v.config}|${v.Q}|${v.d}|${v.sign}|${v.mass}|${v.release}`
  const duration = S.summary.end
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Test-charge energy (simulation)',
        xLabel: 't (s)',
        x: tTest,
        series: [
          { label: 'kinetic ½mv²', color: palette.teal, points: traj.samples.filter((_, i) => i % 4 === 0).map((s) => [s.t, traj.energy(s.p, s.v).kinetic] as [number, number]) },
          { label: 'potential qV', color: palette.violet, points: traj.samples.filter((_, i) => i % 4 === 0).map((s) => [s.t, traj.energy(s.p, s.v).potential] as [number, number]) },
          { label: 'total', color: palette.amber, points: traj.samples.filter((_, i) => i % 4 === 0).map((s) => [s.t, traj.energy(s.p, s.v).total] as [number, number]) },
        ],
      },
      {
        title: `Potential V along the line y = ${fmt(cs[0].p[1], 2)} through the charges (exact)`,
        xLabel: 'x',
        x: (t: number) => traj.at(tTest(t)).p[0],
        series: [{ label: `V(x, ${fmt(cs[0].p[1], 2)}, 0)`, color: palette.teal, points: sample((x) => Math.max(-6, Math.min(6, potential(cs, [x, cs[0].p[1], 0]))), -5.5, 5.5, 400) }],
      },
    ],
    at(t: number) {
      const s = traj.at(tTest(t))
      const p = s.p
      const E = field(cs, p)
      const V = potential(cs, p)
      const en = traj.energy(p, s.v)
      const moving = t >= release
      const values: Readout[] = [
        { label: 'Units', value: 'k = 1 (Coulomb constant)', kind: 'model' },
        { label: 'Configuration', value: name, kind: 'model' },
        { label: 'Field lines traced (RK4)', value: lines.length, kind: 'simulation' },
        { label: 'Lines ending on −q', value: ending, kind: 'simulation' },
        { label: moving ? '|E| at test charge' : '|E| at release point', value: norm(E), kind: 'exact', digits: 4 },
        { label: moving ? 'V at test charge' : 'V at release point', value: V, kind: 'exact', digits: 4 },
        { label: '|F| = |q|·|E|', value: Math.abs(qt) * norm(E), kind: 'exact', digits: 4 },
      ]
      if (t >= S.test.start) {
        const status = traj.end === 'collision' && s.t >= traj.endTime ? 'collided with a charge' : traj.end === 'escaped' && s.t >= traj.endTime ? 'left the region' : moving ? 'moving' : 'at rest'
        values.push(
          { label: 'Test charge q, m', value: `${qt > 0 ? '+' : '−'}${TEST_Q}, ${fmt(m, 2)}`, kind: 'model' },
          { label: 'Speed |v|', value: norm(s.v), kind: 'simulation', digits: 4 },
          { label: 'Kinetic energy ½mv²', value: en.kinetic, kind: 'simulation', digits: 5 },
          { label: 'Potential energy qV', value: en.potential, kind: 'simulation', digits: 5 },
          { label: 'Total energy', value: en.total, kind: 'simulation', digits: 6 },
          { label: 'Energy drift |ΔE/E₀|', value: Math.abs((en.total - E0) / (Math.abs(E0) || 1)), kind: 'simulation', digits: 2 },
          { label: 'Status', value: status, kind: 'simulation' },
        )
      }
      let tex = `|\\vec E| = ${tn(norm(E), 3)},\\quad V = ${tn(V, 3)}\\quad (k=1)`
      if (moving) tex = `\\tfrac12 m v^2 + qV = ${tn(en.kinetic, 4)} + (${tn(en.potential, 4)}) = ${tn(en.total, 4)}`
      let note: string
      if (t < S.vectors.start) note = `${name}: ${cs.length} charge${cs.length > 1 ? 's' : ''}, total charge ${fmt(cs.reduce((a, c) => a + c.q, 0), 2)}.`
      else if (t < S.lines.start) note = 'Arrows point the way a positive test charge would be pushed; longer arrows mean a stronger field.'
      else if (t < S.potential.start) note = `${lines.length} lines leave the positive charge${cs.filter((c) => c.q > 0).length > 1 ? 's' : ''}; ${ending} end on negative charges, the rest leave the box.`
      else if (t < S.test.start) note = 'Red hills = high potential, blue valleys = low. Bands are equipotentials; field lines cross them at right angles.'
      else if (!moving) note = `Test charge (${qt > 0 ? '+' : '−'}) at rest. Force ${fmt(Math.abs(qt) * norm(E), 3)} points ${qt > 0 ? 'along' : 'against'} E.`
      else if (s.t >= traj.endTime && traj.end === 'collision') note = `The test charge reached a charge after ${fmt(traj.endTime, 2)} s with speed ${fmt(norm(s.v), 3)}; energy conserved to ${fmt(Math.abs((en.total - E0) / (Math.abs(E0) || 1)), 1)}.`
      else note = `Speed ${fmt(norm(s.v), 3)}: kinetic energy ${fmt(en.kinetic, 4)} gained = −qΔV = ${fmt(E0 - en.potential, 4)}.`
      const data: ElectricData = {
        config: v.config,
        charges: cs,
        lines,
        traj,
        trajArc,
        qt,
        tTest: tTest(t),
        t,
        show: {
          charges: ease.out(phase(t, 0, 0.8)),
          vectors: ease.out(phase(t, S.vectors.start, S.vectors.start + 1)) * (1 - 0.75 * ease.inOut(phase(t, S.lines.start + 1, S.lines.start + 2.5))) * (t >= S.potential.start ? 0 : 1),
          lines: ease.inOut(phase(t, S.lines.start + 0.3, S.lines.start + 3.5)),
          potential: ease.out(phase(t, S.potential.start, S.potential.start + 1)),
          rise: ease.inOut(phase(t, S.potential.start + 0.8, S.potential.start + 2.6)) * (1 - ease.inOut(phase(t, S.potential.end - 1.6, S.potential.end))),
          test: ease.out(phase(t, S.test.start, S.test.start + 0.6)),
        },
        key,
      }
      return { values, tex, note, data }
    },
  }
}

export const electricField: Concept<ElectricData> = {
  id: 'electric-field',
  title: 'Electric field of point charges',
  category: 'Electromagnetism',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'See the electric field of point charges as arrows, RK4-traced 3D field lines and a potential landscape, then watch a test charge accelerate through it with energy conserved.',
  summary: 'Glossy charges (dipole, like pair, single or quadrupole) with Coulomb-superposition field vectors, numerically traced field lines, a potential sheet with equipotential bands and a test charge integrated with RK4.',
  formula: '\\vec E = \\sum_i \\frac{k q_i(\\vec r-\\vec r_i)}{|\\vec r-\\vec r_i|^3},\\quad V = \\sum_i \\frac{k q_i}{|\\vec r-\\vec r_i|},\\quad k = 1',
  expected: [
    'Field-line tubes are tangent to E at every sampled point; lines start on + charges and end on − charges or the box edge.',
    'Readouts of |E| and V equal the Coulomb superposition sums at the probe.',
    'The test charge keeps ½mv² + qV constant (to integration accuracy).',
  ],
  related: ['magnetic-field', 'interference'],
  keywords: ['electric field', 'field lines', 'charge', 'charges', 'point charge', 'dipole', 'quadrupole', 'coulomb', 'electric potential', 'equipotential', 'voltage', 'test charge', 'electrostatics', 'gauss'],
  params: [
    { key: 'config', label: 'Charge configuration', min: 0, max: 3, step: 1, value: 0, options: configs, group: 'Charges' },
    { key: 'Q', label: 'Charge magnitude q', min: 0.5, max: 2, step: 0.05, value: 1, unit: 'k=1 units', group: 'Charges' },
    { key: 'd', label: 'Separation d', min: 1.6, max: 4, step: 0.05, value: 2.6, group: 'Charges' },
    { key: 'sign', label: 'Test charge sign', min: 0, max: 1, step: 1, value: 0, options: ['Positive', 'Negative'], group: 'Test charge' },
    { key: 'mass', label: 'Test charge mass m', min: 0.05, max: 1, step: 0.01, value: 0.4, group: 'Test charge' },
    { key: 'release', label: 'Release angle (0° = toward the centre)', min: 0, max: 180, step: 5, value: 25, unit: '°', group: 'Test charge' },
  ],
  views: {
    default: { position: [0.6, 8.4, 9.6], target: [0, 2.1, -0.2] },
    oblique: { position: [-7.2, 6.4, 7.4], target: [0, 2.3, 0] },
    test: { position: [2.4, 7.2, 7.8], target: [0, 2.4, -0.3] },
    top: { position: [0, 13.5, 0.6], target: [0, 2.5, 0] },
  },
  environment: { ground: 0, radius: 7.5 },
  model: electricModel,
  scene(kit) {
    const high = kit.high
    const M = (p: Vec | [number, number, number]) => kit.m(p[0], p[1], p[2] + H0)
    const plus = kit.mat.plastic('#ff4d5e', 0.14)
    const minus = kit.mat.plastic('#3d7bff', 0.14)
    const halo = (c: string) => kit.mat.fresh(c, { transparent: true, opacity: 0.16, roughness: 0.1, emissive: new THREE.Color(c), emissiveIntensity: 0.6, depthWrite: false })
    const haloP = halo('#ff6b78'),
      haloM = halo('#5b8cff')
    const chargeObjs = Array.from({ length: 4 }, (_, i) => {
      const s = kit.sphere(0.27, plus)
      s.name = 'charge' + i
      const h = kit.sphere(0.4, haloP)
      h.castShadow = false
      const lab = kit.label('', { kind: 'value' })
      const stem = kit.rod(kit.mat.metal('#6c7584', 0.35), 0.02)
      return { s, h, lab, stem }
    })

    // Field vectors on the charge plane (instanced arrows)
    const step = high ? 0.75 : 1.0
    const grid: [number, number][] = []
    for (let x = -5.25; x <= 5.26; x += step) for (let y = -3.75; y <= 3.76; y += step) grid.push([x, y])
    const arrowMat = kit.mat.fresh('#ffffff', { transparent: true, opacity: 1, roughness: 0.4 })
    const arrows = kit.instanced(arrowGeometry(0.035, 0.1, 0.3), arrowMat, grid.length)
    arrows.name = 'fieldVectors'
    arrows.castShadow = false

    // Field-line tubes (rebuilt only when the traced lines change), direction cones and flow dots
    const linesMat = fadeable(kit, '#ffcf70', { roughness: 0.35, emissive: new THREE.Color('#ff9f3a'), emissiveIntensity: 0.18 })
    const capacity = 60
    const tubes = Array.from({ length: capacity }, (_, i) => {
      const tb = kit.tube([kit.v(0, 0, 0), kit.v(0.01, 0, 0)], high ? 0.017 : 0.02, linesMat)
      tb.mesh.name = 'fieldLine' + i
      tb.mesh.castShadow = false
      return tb
    })
    const cones = kit.instanced(new THREE.ConeGeometry(0.06, 0.18, 12), kit.mat.plastic('#ffb347', 0.3), capacity * 2)
    cones.name = 'lineArrows'
    const dots = kit.instanced(new THREE.SphereGeometry(1, 10, 8), kit.mat.glow('#fff4cf'), capacity * 2)
    dots.name = 'flowDots'
    dots.castShadow = false

    // Potential sheet (clipped V, coloured with equipotential bands)
    const sheet = kit.add(new THREE.Group())
    sheet.position.y = H0
    let cur: ElectricData | null = null
    const Vc = () => 1.1 * Math.max(...(cur?.charges ?? [{ q: 1 }]).map((c) => Math.abs(c.q)))
    const Vclip = (x: number, y: number) => {
      if (!cur) return 0
      const V = potential(cur.charges, [x, y, 0])
      const c = Vc()
      return Math.max(-c, Math.min(c, V))
    }
    const colour = new THREE.Color()
    const WHITE = new THREE.Color('#ffffff')
    const surf = kit.surface(
      (u, w) => {
        const h = (Vclip(u, w) / Vc()) * 1.25
        return [u, h, -w]
      },
      {
        u: [-5.6, 5.6],
        v: [-4.1, 4.1],
        nu: high ? 120 : 64,
        nv: high ? 90 : 48,
        opacity: 0.62,
        grid: 0,
        color: (x, _y, z) => {
          const V = Vclip(x, -z)
          const k = V / Vc()
          ramp(['#2f6bff', '#1e2a3d', '#ff4d5e'], 0.5 + 0.5 * k, colour)
          // Equipotential bands every Vc/5: a smooth periodic brightening (no hard per-vertex steps).
          const band = 0.5 + 0.5 * Math.cos((2 * Math.PI * V) / (Vc() / 5))
          colour.lerp(WHITE, 0.32 * band ** 6)
          return colour
        },
      },
      sheet,
    )
    surf.mesh.name = 'potentialSheet'
    surf.mesh.castShadow = false

    // Test charge, its trail and force/velocity arrows
    const testMat = kit.mat.plastic('#ffd3dc', 0.18)
    const testMatN = kit.mat.plastic('#cfe0ff', 0.18)
    const test = kit.sphere(0.12, testMat)
    test.name = 'testCharge'
    const testLab = kit.label('', { kind: 'value' })
    const trail = kit.tube([kit.v(0, 0, 0), kit.v(0.01, 0, 0)], 0.025, kit.mat.plastic(palette.teal, 0.3))
    trail.mesh.name = 'trail'
    const force = kit.arrow(palette.rose, { radius: 0.035, head: 0.2 })
    force.group.name = 'force'
    const vel = kit.arrow(palette.teal, { radius: 0.028, head: 0.16 })
    const fLab = kit.label('F = qE', { kind: 'value' })

    let linesKey = ''
    let trailKey = ''
    let shownLines = 0
    const col = new THREE.Color()
    const decimate = (pts: Vec[], every: number) => pts.filter((_, i) => i % every === 0 || i === pts.length - 1)
    kit.inspect(test, () => ({ name: 'Test charge', lines: cur ? [`q = ${cur.qt}`, 'Integrated with adaptive RK4', 'Its own field is neglected (test-charge approximation)'] : [] }))

    return {
      update({ data }, _values, opts) {
        cur = data
        const { show } = data
        // Charges
        chargeObjs.forEach((o, i) => {
          const c = data.charges[i]
          const on = !!c && show.charges > 0
          o.s.visible = o.h.visible = on
          o.lab.show(on)
          o.stem.mesh.visible = false
          if (!on || !c) return
          const pos = M(c.p)
          const r = 0.22 + 0.06 * Math.abs(c.q)
          o.s.material = c.q > 0 ? plus : minus
          o.h.material = c.q > 0 ? haloP : haloM
          o.s.position.copy(pos)
          o.s.scale.setScalar(r * Math.max(0.001, show.charges))
          o.h.position.copy(pos)
          o.h.scale.setScalar(r * 1.55 * Math.max(0.001, show.charges))
          o.lab.set(`${c.q > 0 ? '+' : '−'}${fmt(Math.abs(c.q), 2)}`).at(pos.clone().add(new THREE.Vector3(0, 0.6, 0)))
          o.stem.set(new THREE.Vector3(pos.x, 0, pos.z), new THREE.Vector3(pos.x, pos.y - r, pos.z))
          o.stem.mesh.visible = opts.helpers
        })

        // Field vectors
        const vOn = show.vectors > 0
        arrows.visible = vOn
        arrowMat.opacity = Math.min(1, show.vectors)
        let n = 0
        if (vOn)
          for (const [x, y] of grid) {
            if (data.charges.some((c) => Math.hypot(x - c.p[0], y - c.p[1]) < 0.5)) continue
            const E = field(data.charges, [x, y, 0])
            const mag = norm(E)
            const len = (0.16 + 0.42 * Math.tanh(mag / 0.6)) * Math.min(1, show.vectors * 1.5)
            const dir = new THREE.Vector3(E[0], E[2], -E[1])
            placeAlong(arrows, n, M([x, y, 0]).sub(dir.clone().normalize().multiplyScalar(len / 2)), dir, len)
            arrows.setColorAt(n, ramp(['#4f7cff', '#4ce7c2', '#ffd166', '#ff6b6b'], Math.min(1, Math.log10(1 + mag * 4) / 1.2), col))
            n++
          }
        finish(arrows, n)

        // Field lines: geometry rebuilt only when the traced set changes.
        const every = high ? 1 : 2
        const visibleLines = data.lines.filter((_, i) => i % every === 0).slice(0, capacity)
        if (linesKey !== data.key) {
          linesKey = data.key
          shownLines = visibleLines.length
          tubes.forEach((tb, i) => {
            const l = visibleLines[i]
            if (l && l.points.length > 1) tb.set(decimate(l.points, 3).map(M))
          })
        }
        fade(tubes[0].mesh, linesMat, show.lines > 0 ? 1 - 0.55 * show.rise : 0)
        tubes.forEach((tb, i) => {
          const on = i < shownLines && show.lines > 0 && visibleLines[i]?.points.length > 1
          tb.mesh.visible = on
          if (on) tb.reveal(show.lines)
        })
        let nc = 0,
          nd = 0
        if (show.lines > 0.98)
          visibleLines.forEach((l, i) => {
            if (l.length < 0.6) return
            for (const f of [0.35, 0.75]) {
              if (l.length * f < 0.3) continue
              const a = alongLine(l, l.length * f)
              placeAlong(cones, nc++, M(a.p), new THREE.Vector3(a.t[0], a.t[2], -a.t[1]), 1, 1)
            }
            if (opts.helpers)
              for (let j = 0; j < 2; j++) {
                const s = (((data.t * 0.8 + j * 0.5 * l.length + i * 0.37) % l.length) + l.length) % l.length
                place(dots, nd++, M(alongLine(l, s).p), 0.035)
              }
          })
        finish(cones, nc)
        finish(dots, nd)

        // Potential sheet
        sheet.visible = show.potential > 0
        if (sheet.visible) {
          surf.material.opacity = 0.62 * show.potential
          if (surf.mesh.userData.key !== data.key) {
            surf.mesh.userData.key = data.key
            surf.set()
          }
          sheet.scale.y = Math.max(0.002, show.rise)
        }

        // Test charge
        const tOn = show.test > 0
        test.visible = tOn
        testLab.show(tOn)
        force.group.visible = vel.group.visible = tOn
        fLab.show(tOn)
        trail.mesh.visible = tOn && data.tTest > 0
        if (tOn) {
          const s = data.traj.at(data.tTest)
          const pos = M(s.p)
          test.material = data.qt > 0 ? testMat : testMatN
          test.position.copy(pos)
          test.scale.setScalar(0.12 * Math.max(0.001, show.test))
          testLab.set(data.qt > 0 ? '+q' : '−q').at(pos.clone().add(new THREE.Vector3(0, 0.35, 0)))
          const E = field(data.charges, s.p)
          const F = new THREE.Vector3(E[0], E[2], -E[1]).multiplyScalar(data.qt)
          const fl = Math.min(1.4, 0.3 + 2.2 * Math.tanh(F.length() / 0.4))
          force.set(pos, pos.clone().add(F.clone().normalize().multiplyScalar(fl)))
          fLab.at(pos.clone().add(F.clone().normalize().multiplyScalar(fl + 0.25)))
          const vv = new THREE.Vector3(s.v[0], s.v[2], -s.v[1])
          const fast = vv.length() > 0.02
          vel.set(pos, pos.clone().add(vv.multiplyScalar(0.35)))
          vel.group.visible = fast
          if (trailKey !== data.key) {
            trailKey = data.key
            const pts = data.traj.samples.filter((_, i) => i % 3 === 0 || i === data.traj.samples.length - 1).map((q) => M(q.p))
            if (pts.length > 1) trail.set(pts)
          }
          // Reveal the trail up to the current arc length.
          const total = data.trajArc[data.trajArc.length - 1] || 1
          const idx = Math.min(data.traj.samples.length - 1, Math.max(0, Math.floor(data.tTest / data.traj.dt)))
          trail.reveal(data.trajArc[idx] / total)
        }
      },
    }
  },
}

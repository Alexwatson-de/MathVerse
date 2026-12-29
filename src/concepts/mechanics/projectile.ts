import * as THREE from 'three'
import { ease, phase, sample, sequence, type StageText } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { projectile, type Projectile } from '../../simulations/projectile'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'

export const LEAD = 1 // seconds of setup before launch
/** Timeline seconds per physical second: flight is shown at half speed so each phase can be read. */
export const SLOW = 2
const HOLD = 1.6 // seconds after the last landing

export type ProjectileData = { tau: number; a: Projectile; b: Projectile | null; h0: number; g: number; scale: number; v0max: number; setup: number }

export function projectileModel(v: Values) {
  const g = v.g,
    h0 = v.h0
  const a = projectile(v.v0, v.angle, h0, g)
  const b = v.compare ? projectile(v.v0b, v.angleb, h0, g) : null
  const end = Math.max(a.flight, b?.flight ?? 0)
  const extent = Math.max(a.range, b?.range ?? 0, a.apexHeight * 1.7, (b?.apexHeight ?? 0) * 1.7, 6)
  const scale = 9 / extent
  const apex = a.apexTime > 0.2
  const texts: (StageText & { duration: number })[] = [
    {
      id: 'setup',
      label: 'Launch conditions',
      duration: LEAD,
      simple: 'The launcher fires the ball at a chosen speed and angle. The arrow splits that speed into a sideways part and an upward part.',
      math: `v₀ = ${fmt(v.v0, 2)} m/s at θ = ${fmt(v.angle, 1)}°: vₓ = v₀ cos θ = ${fmt(a.vx, 3)} m/s, v_y = v₀ sin θ = ${fmt(a.vy0, 3)} m/s.`,
      advanced: 'Model assumptions: no air resistance, constant gravitational field, flat ground, point mass. Horizontal and vertical motions are independent. The flight is replayed at half speed; every time shown is real (physical) time.',
      tex: `\\textcolor{${palette.blue}}{v_x = v_0\\cos\\theta}\\qquad \\textcolor{${palette.amber}}{v_{y0} = v_0\\sin\\theta}`,
    },
    {
      id: 'rise',
      label: 'Rising',
      duration: apex ? SLOW * Math.max(0, a.apexTime - 0.15) : 0,
      simple: 'Gravity pulls down all the time. Going up, it slows the upward motion; the sideways speed does not change.',
      math: `v_y(t) = v_y0 − g t decreases by ${fmt(g, 2)} m/s every second, while vₓ stays ${fmt(a.vx, 3)} m/s.`,
      advanced: 'With a = (0, −g), integrating once gives v(t) = (vₓ, v_y0 − g t); integrating again gives the parabolic position.',
      tex: `\\textcolor{${palette.amber}}{v_y = v_0\\sin\\theta - g t}`,
    },
    {
      id: 'apex',
      label: 'Highest point',
      duration: apex ? SLOW * Math.min(0.3, a.apexTime) : 0,
      simple: 'At the top the ball stops going up for an instant. Its vertical velocity is exactly zero, but it is still moving sideways.',
      math: `v_y = 0 at t = v₀ sin θ / g = ${fmt(a.apexTime, 3)} s. Height = h₀ + v_y0²/(2g) = ${fmt(a.apexHeight, 3)} m.`,
      advanced: 'The apex is where dy/dt = 0; acceleration is still −g there, which is why the motion reverses.',
      tex: `\\textcolor{${palette.amber}}{v_y = 0} \\;\\Rightarrow\\; t_{top} = \\frac{v_0\\sin\\theta}{g},\\; y_{max} = h_0 + \\frac{(v_0\\sin\\theta)^2}{2g}`,
    },
    {
      id: 'fall',
      label: 'Falling',
      duration: SLOW * Math.max(0, a.flight - (apex ? a.apexTime + 0.15 : 0)),
      simple: 'After the top, gravity speeds the ball up on the way down. The path is a parabola.',
      math: 'y(t) = h₀ + v₀ sin θ · t − ½ g t². x(t) = v₀ cos θ · t, so y is a quadratic in x.',
      advanced: 'Eliminating t: y = h₀ + x tan θ − g x² / (2 v₀² cos² θ). This is why every drag-free trajectory is a parabola.',
      tex: `y(t) = h_0 + v_0\\sin\\theta\\, t - \\tfrac12 \\textcolor{${palette.rose}}{g} t^2`,
    },
    {
      id: 'landing',
      label: 'Range and impact',
      duration: SLOW * (end - a.flight) + HOLD,
      simple: 'The ball lands. How far it travelled depends on speed, angle, height and gravity.',
      math: `Flight time T = (v_y0 + √(v_y0² + 2 g h₀))/g = ${fmt(a.flight, 3)} s. Range R = vₓ T = ${fmt(a.range, 3)} m.`,
      advanced: 'From ground level (h₀ = 0) the range is v₀² sin 2θ / g, maximised at 45°. From a height the best angle is below 45°.',
      tex: `R = v_0\\cos\\theta \\cdot \\frac{v_0\\sin\\theta + \\sqrt{(v_0\\sin\\theta)^2 + 2 g h_0}}{g}`,
    },
  ]
  const stages = sequence(texts.map((s) => ({ ...s, start: 0 }))).filter((s) => s.end > s.start)
  const duration = LEAD + SLOW * end + HOLD
  const tau = (t: number) => Math.min(Math.max(0, t - LEAD) / SLOW, end)
  return {
    duration,
    stages: stages.map((s, i) => (i === stages.length - 1 ? { ...s, end: duration } : s)),
    charts: [
      {
        title: 'Position vs time',
        unit: 'm',
        xLabel: 't (s)',
        x: tau,
        series: [
          { label: 'x(t)', color: palette.blue, points: sample((t) => a.at(t).x, 0, end, 120) },
          { label: 'y(t)', color: palette.amber, points: sample((t) => a.at(t).y, 0, end, 120) },
        ],
      },
      {
        title: 'Velocity vs time',
        unit: 'm/s',
        xLabel: 't (s)',
        x: tau,
        series: [
          { label: 'vₓ', color: palette.blue, points: sample(() => a.vx, 0, end, 2) },
          { label: 'v_y', color: palette.amber, points: sample((t) => a.at(t).vy, 0, a.flight, 60) },
          ...(b ? [{ label: 'v_y (B)', color: palette.violet, points: sample((t) => b.at(t).vy, 0, b.flight, 60) }] : []),
        ],
      },
    ],
    at(t: number) {
      const s = tau(t)
      const pa = a.at(s)
      const flying = t > LEAD && s < a.flight
      const atApex = apex && Math.abs(s - a.apexTime) < 0.15
      const values: Readout[] = [
        { label: 't', value: s, unit: 's', kind: 'exact', digits: 3 },
        { label: 'x', value: pa.x, unit: 'm', kind: 'exact', digits: 3 },
        { label: 'y', value: pa.y, unit: 'm', kind: 'exact', digits: 3, emphasis: atApex },
        { label: 'vₓ', value: pa.vx, unit: 'm/s', kind: 'exact', digits: 3 },
        { label: 'v_y', value: pa.vy, unit: 'm/s', kind: 'exact', digits: 3, emphasis: atApex },
        { label: 'speed |v|', value: Math.hypot(pa.vx, pa.vy), unit: 'm/s', kind: 'exact', digits: 3 },
        { label: 'a_y', value: -g, unit: 'm/s²', kind: 'model' },
        { label: 'Max height', value: a.apexHeight, unit: 'm', kind: 'exact', digits: 3 },
        { label: 'Range R', value: a.range, unit: 'm', kind: 'exact', digits: 3, emphasis: s >= a.flight },
        { label: 'Flight time T', value: a.flight, unit: 's', kind: 'exact', digits: 3 },
      ]
      if (b) {
        const pb = b.at(s)
        values.push(
          { label: 'B: x, y', value: `${fmt(pb.x, 2)}, ${fmt(pb.y, 2)}`, unit: 'm', kind: 'exact' },
          { label: 'B: range', value: b.range, unit: 'm', kind: 'exact', digits: 3 },
        )
      }
      const tex = atApex
        ? `v_y = ${tn(a.vy0)} - ${tn(g)}(${tn(s, 3)}) \\approx 0,\\quad y = ${tn(pa.y, 3)}\\,\\text{m}`
        : `y = ${tn(h0)} + ${tn(a.vy0)}(${tn(s, 3)}) - \\tfrac12(${tn(g)})(${tn(s, 3)})^2 = ${tn(pa.y, 3)}\\,\\text{m}`
      const note =
        t <= LEAD
          ? `Ready: v₀ = ${fmt(v.v0, 2)} m/s at ${fmt(v.angle, 1)}° from ${fmt(h0, 1)} m.`
          : atApex
            ? `Highest point: vertical velocity is zero; height ${fmt(a.apexHeight, 3)} m at t = ${fmt(a.apexTime, 3)} s.`
            : flying
              ? `${pa.vy > 0 ? 'Rising' : 'Falling'}: v_y = ${fmt(pa.vy, 2)} m/s, horizontal velocity unchanged at ${fmt(pa.vx, 2)} m/s.`
              : `Landed after ${fmt(a.flight, 3)} s at ${fmt(a.range, 3)} m, impact speed ${fmt(a.impactSpeed, 3)} m/s.${b ? ` Launch B: ${fmt(b.range, 3)} m.` : ''}`
      return { values, tex, note, data: { tau: s, a, b, h0, g, scale, v0max: Math.max(v.v0, b ? v.v0b : 0), setup: ease.out(phase(t, 0, LEAD)) } }
    },
  }
}

export const projectileConcept: Concept<ProjectileData> = {
  id: 'projectile',
  title: 'Projectile motion',
  category: 'Classical Mechanics',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'Connect a ball flying through space to the kinematic equations, and compare two launches.',
  summary: 'Two launchers fire side by side. Velocity components, gravity, trajectory and live position/velocity graphs follow the drag-free equations.',
  formula: '\\vec r(t) = \\left(v_0\\cos\\theta\\, t,\\; h_0 + v_0\\sin\\theta\\, t - \\tfrac12 g t^2\\right)',
  expected: [
    'The ball position equals (v₀ cos θ · t, h₀ + v₀ sin θ · t − ½ g t²) at every timeline position.',
    'The horizontal velocity arrow keeps a constant length; the vertical arrow shrinks to zero at the apex and reverses.',
    'Landing occurs at the analytic flight time and range.',
  ],
  related: ['pendulum', 'derivative'],
  keywords: ['projectile', 'ball', 'throw', 'launch', 'cannon', 'trajectory', 'parabola', 'kinematics', 'gravity', 'range', 'free fall'],
  params: [
    { key: 'v0', label: 'Launch speed', min: 2, max: 40, step: 0.5, value: 18, unit: 'm/s', group: 'Launch A' },
    { key: 'angle', label: 'Launch angle', min: 0, max: 89, step: 1, value: 52, unit: '°', group: 'Launch A' },
    { key: 'h0', label: 'Starting height', min: 0, max: 30, step: 0.5, value: 2, unit: 'm', group: 'Environment' },
    { key: 'g', label: 'Gravity (Earth 9.81, Mars 3.71, Moon 1.62)', min: 1.6, max: 25, step: 0.01, value: 9.81, unit: 'm/s²', group: 'Environment' },
    { key: 'compare', label: 'Compare with launch B', min: 0, max: 1, step: 1, value: 1, options: ['Off', 'On'], group: 'Launch B' },
    { key: 'v0b', label: 'Launch B speed', min: 2, max: 40, step: 0.5, value: 18, unit: 'm/s', group: 'Launch B' },
    { key: 'angleb', label: 'Launch B angle', min: 0, max: 89, step: 1, value: 30, unit: '°', group: 'Launch B' },
  ],
  views: {
    default: { position: [4.6, 3.2, 14.5], target: [4.6, 2.2, 0] },
    oblique: { position: [-4.5, 5.5, 11], target: [4.8, 1.8, 0] },
    top: { position: [4.6, 17, 0.6], target: [4.6, 0, 0] },
    behind: { position: [-6.5, 2.6, 0.2], target: [4, 2, 0] },
  },
  environment: { ground: 0, radius: 9 },
  model: projectileModel,
  scene(kit) {
    const world = kit.add(new THREE.Group())
    const field = kit.mesh(new THREE.PlaneGeometry(1, 1), kit.mat.matte('#1b2a22', 0.95), world)
    field.rotation.x = -Math.PI / 2
    field.castShadow = false
    const ticks: { mark: THREE.Mesh; label: ReturnType<typeof kit.label> }[] = []
    for (let i = 0; i < 12; i++) {
      const mark = kit.box(0.04, 0.012, 1.8, kit.mat.matte('#c9d2df', 0.7), world)
      ticks.push({ mark, label: kit.label('', { kind: 'axis', parent: world }) })
    }
    type Lane = {
      z: number
      color: string
      tower: THREE.Mesh
      barrel: THREE.Group
      ball: THREE.Mesh
      path: ReturnType<typeof kit.line>
      ghost: ReturnType<typeof kit.line>
      vx: ReturnType<typeof kit.arrow>
      vy: ReturnType<typeof kit.arrow>
      v: ReturnType<typeof kit.arrow>
      grav: ReturnType<typeof kit.arrow>
      apex: THREE.Mesh
      apexLabel: ReturnType<typeof kit.label>
      ring: THREE.Mesh
      label: ReturnType<typeof kit.label>
      speed: ReturnType<typeof kit.label>
    }
    const lane = (z: number, color: string, name: string): Lane => {
      const tower = kit.box(1, 1, 1, kit.mat.metal('#5b6574', 0.45), world)
      const barrel = kit.add(new THREE.Group(), world)
      const tube = kit.mesh(new THREE.CylinderGeometry(0.11, 0.14, 1, 24), kit.mat.metal('#2c333d', 0.32), barrel)
      tube.rotation.z = -Math.PI / 2
      tube.position.x = 0.5
      const hub = kit.mesh(new THREE.SphereGeometry(0.2, 24, 16), kit.mat.metal('#3a434f', 0.3), barrel)
      hub.position.set(0, 0, 0)
      const ball = kit.sphere(1, kit.mat.plastic(color, 0.22), world)
      ball.name = 'ball' + name
      const ring = kit.mesh(new THREE.TorusGeometry(1, 0.08, 10, 48), kit.mat.glow(color, 0.85), world)
      ring.rotation.x = -Math.PI / 2
      const lane: Lane = {
        z,
        color,
        tower,
        barrel,
        ball,
        ring,
        path: kit.line(color, 3, { parent: world }),
        ghost: kit.line(color, 1.4, { dashed: true, opacity: 0.55, parent: world }),
        vx: kit.arrow(palette.blue, { radius: 0.03, head: 0.22 }),
        vy: kit.arrow(palette.amber, { radius: 0.03, head: 0.22 }),
        v: kit.arrow(palette.white, { radius: 0.035, head: 0.26 }),
        grav: kit.arrow(palette.rose, { radius: 0.025, head: 0.2 }),
        apex: kit.sphere(1, kit.mat.glow(color, 0.9), world),
        apexLabel: kit.label('', { kind: 'value', parent: world }),
        label: kit.label(name, { kind: 'value' }),
        speed: kit.label('', { kind: 'value' }),
      }
      kit.inspect(ball, () => ({ name: `Ball ${name}`, lines: [`position (${fmt(last.p.x, 2)}, ${fmt(last.p.y, 2)}) m`, `velocity (${fmt(last.p.vx, 2)}, ${fmt(last.p.vy, 2)}) m/s`, 'Mass does not affect a drag-free trajectory.'] }))
      return lane
    }
    let last = { p: { x: 0, y: 0, vx: 0, vy: 0 } }
    const A = lane(0.7, palette.rose, 'A'),
      B = lane(-0.7, palette.blue, 'B')

    const place = (L: Lane, sim: Projectile | null, d: ProjectileData, show: boolean) => {
      const parts = [L.tower, L.barrel, L.ball, L.ring, L.apex, L.vx.group, L.vy.group, L.v.group, L.grav.group, L.path.line, L.ghost.line, L.label.object, L.speed.object, L.apexLabel.object]
      for (const o of parts) o.visible = show
      if (!sim || !show) return
      const s = d.scale
      const W = (x: number, y: number) => new THREE.Vector3(x * s, y * s, L.z)
      const p = sim.at(d.tau)
      if (L === A) last = { p }
      L.tower.visible = d.h0 > 0
      L.tower.scale.set(0.7, d.h0 * s, 0.7)
      L.tower.position.set(-0.05, (d.h0 * s) / 2, L.z)
      L.barrel.position.copy(W(0, d.h0)).add(new THREE.Vector3(0, 0.02, 0))
      L.barrel.rotation.z = sim.theta
      L.barrel.scale.setScalar(0.9 + 0.1 * d.setup)
      const r = 0.17
      L.ball.scale.setScalar(r)
      const pos = W(p.x, p.y).add(new THREE.Vector3(0, r, 0))
      L.ball.position.copy(pos)
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 80; i++) {
        const q = sim.at((d.tau * i) / 80)
        pts.push(W(q.x, q.y).add(new THREE.Vector3(0, r, 0)))
      }
      L.path.set(d.tau > 0 ? pts : [])
      L.ghost.set(
        Array.from({ length: 81 }, (_, i) => {
          const q = sim.at((sim.flight * i) / 80)
          return W(q.x, q.y).add(new THREE.Vector3(0, r, 0))
        }),
      )
      L.ghost.line.visible = show && helpers
      const k = 2.2 / d.v0max // world units per m/s
      const flying = d.tau < sim.flight
      const vy = flying ? p.vy : 0
      const vx = flying ? p.vx : 0
      L.vx.set(pos, pos.clone().add(new THREE.Vector3(vx * k, 0, 0)))
      L.vy.set(pos, pos.clone().add(new THREE.Vector3(0, vy * k, 0)))
      L.v.set(pos, pos.clone().add(new THREE.Vector3(vx * k, vy * k, 0)))
      L.grav.group.visible = show && flying
      L.grav.set(pos, pos.clone().add(new THREE.Vector3(0, -0.85, 0)))
      L.speed.set(flying ? `${fmt(Math.hypot(p.vx, p.vy), 1)} m/s` : `R = ${fmt(sim.range, 2)} m`).at(pos.clone().add(new THREE.Vector3(vx * k + 0.25, vy * k + 0.3, 0)))
      L.label.at(W(0, d.h0).add(new THREE.Vector3(-0.5, 0.45, 0)))
      const passed = sim.apexTime > 0.2 && d.tau >= sim.apexTime
      L.apex.visible = show && passed
      L.apex.scale.setScalar(0.07)
      L.apex.position.copy(W(sim.vx * sim.apexTime, sim.apexHeight).add(new THREE.Vector3(0, r, 0)))
      L.apexLabel.object.visible = show && passed
      L.apexLabel.set(`max ${fmt(sim.apexHeight, 2)} m`).at(L.apex.position.clone().add(new THREE.Vector3(0, 0.38, 0)))
      L.ring.visible = show && !flying
      L.ring.scale.setScalar(0.32)
      L.ring.position.copy(W(sim.range, 0).add(new THREE.Vector3(0, 0.01, 0)))
    }
    let helpers = true
    return {
      update({ data }, _v, opts) {
        helpers = opts.helpers
        const s = data.scale
        const extent = 9 / s
        field.scale.set(11, 3.2, 1)
        field.position.set(4.5, 0.001, 0)
        const step = [1, 2, 5, 10, 20, 25, 50, 100].find((x) => extent / x <= 10) ?? 100
        ticks.forEach(({ mark, label }, i) => {
          const x = i * step * s
          const show = x <= 10.2
          mark.visible = label.object.visible = show
          mark.position.set(x, 0.006, 0)
          label.set(`${i * step} m`).at(new THREE.Vector3(x, 0.02, 1.25))
        })
        place(A, data.a, data, true)
        place(B, data.b, data, !!data.b)
      },
    }
  },
}

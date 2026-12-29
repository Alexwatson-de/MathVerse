import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { conical, whirl, type Vec } from '../../simulations/circular-motion'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { arc, C, labelled, speedText, timeMap } from './common'

const PER_REV = 4.2 // timeline seconds per revolution before the cut
const FALL_SCREEN = 3.6

export type CircularData = {
  s: number
  r: number
  h: number
  drop: number
  phase: number
  p: Vec
  v: Vec
  a: Vec
  state: 'circle' | 'flight' | 'landed'
  since: number
  cutP: Vec
  cutV: Vec
  landing: Vec
  flight: number
  ghost: Vec
  path: Vec[]
  tension: number
  m: number
  g: number
  kv: number
  ka: number
  kf: number
  ballR: number
  snap: number
  slack: number
  tau: number
}

export function circularModel(v: Values) {
  const omega = v.omega,
    r = v.r,
    h = v.h,
    g = v.g
  const con = conical(r, omega, g, v.m)
  const cutRad = (v.cut * Math.PI) / 180
  const tCut = (v.revs * 2 * Math.PI + cutRad) / omega
  const motion = whirl({ r, omega, h, g, tCut })
  const T = con.period
  const rCirc = T / PER_REV
  const rFall = motion.flight / FALL_SCREEN
  const ramp = 0.45 * T
  const rate = (tau: number) => {
    if (tau < tCut - ramp) return rCirc
    if (tau < tCut) return rCirc + (rFall - rCirc) * ease.smooth((tau - (tCut - ramp)) / ramp)
    return rFall
  }
  const pre = timeMap(tCut + motion.flight, rate)
  const hold = Math.max(3.5, 20.5 - pre.duration)
  const tauEnd = tCut + motion.flight + hold * rFall
  const map = timeMap(tauEnd, rate)
  const duration = map.duration
  const P = map.t(tCut)
  const land = map.t(tCut + motion.flight)
  const landDist = Math.hypot(motion.landing[0], motion.landing[2])
  const s = Math.min(1.25, 3.1 / Math.max(landDist, 0.5), 3.5 / (h + con.drop + 0.25))
  const vImpact = motion.impactSpeed
  const phiDeg = v.cut
  const b0 = 2.6,
    preStages = Math.max(1.5, P - 1.6 - b0)
  const b = [b0, b0 + preStages * 0.33, b0 + preStages * 0.66, P - 1.6, P + 0.9, land, duration]
  for (let i = 1; i < b.length; i++) b[i] = Math.max(b[i], b[i - 1] + 0.3)
  b[b.length - 1] = Math.max(b[b.length - 1], duration)
  const texts = [
    {
      id: 'setup',
      label: 'A ball whirled on a string',
      simple: `A ${fmt(v.m, 2)} kg ball is swung on a string so that it travels round a horizontal circle of radius ${fmt(r, 2)} m, ${fmt(h, 2)} m above the floor, once every ${fmt(T, 3)} s.`,
      math: `Uniform circular motion: angle φ = ωt with ω = ${fmt(omega, 3)} rad/s, position (r cos φ, h, −r sin φ). Period T = 2π/ω = ${fmt(T, 4)} s, frequency f = ${fmt(1 / T, 4)} Hz.`,
      advanced: `Assumptions: point mass, light inextensible string, no air drag, uniform gravity g = ${fmt(g, 2)} m/s². The swivel on top of the post turns at the same ω, so the string sweeps a cone (a conical pendulum). Playback is ${speedText(rCirc)} so each revolution is easy to follow.`,
      tex: `\\textcolor{${palette.teal}}{\\phi = \\omega t},\\quad T = \\frac{2\\pi}{\\omega} = ${tn(T, 3)}\\,\\text{s}`,
      view: 'default',
    },
    {
      id: 'velocity',
      label: 'Velocity is tangent to the circle',
      simple: 'The ball’s velocity always points along the circle, at right angles to the string. Its speed never changes, but its direction does all the time.',
      math: `v = ωr = ${fmt(omega, 3)} × ${fmt(r, 3)} = ${fmt(con.v, 4)} m/s; v = ωr(−sin φ, 0, −cos φ) is perpendicular to the radius vector (r·v = 0).`,
      advanced: 'Differentiating the position r(t) = r(cos ωt, −sin ωt) gives v = ωr(−sin ωt, −cos ωt): same length ωr at every instant, rotated 90° ahead of the radius.',
      tex: `\\textcolor{${C.velocity}}{\\vec v = \\frac{d\\vec r}{dt}},\\quad |\\vec v| = \\omega r = ${tn(con.v, 3)}\\,\\text{m/s}`,
      view: 'top',
    },
    {
      id: 'acceleration',
      label: 'Centripetal acceleration v²/r',
      simple: 'Changing direction is a kind of acceleration. It points from the ball straight at the centre of the circle.',
      math: `a = dv/dt = −ω² r (cos φ, 0, −sin φ): length v²/r = ω²r = ${fmt(con.ac, 4)} m/s², always toward the centre.`,
      advanced: `In time dt the velocity turns through angle ω dt, so |dv| = v ω dt and a = vω = v²/r. Doubling the speed at the same radius quadruples the acceleration; here a_c = ${fmt(con.ac / g, 3)} g.`,
      tex: `\\textcolor{${C.centripetal}}{a_c = \\frac{v^2}{r} = \\omega^2 r = ${tn(con.ac, 2)}\\,\\text{m/s}^2}`,
      view: 'top',
    },
    {
      id: 'tension',
      label: 'The string supplies the force',
      simple: 'Something must pull the ball toward the centre: the string. It also has to hold the ball up, so it slopes down from the swivel.',
      math: `T sin α = m v²/r and T cos α = m g give tan α = v²/(rg) and T = mω²ℓ = ${fmt(con.tension, 4)} N. String length ℓ = ${fmt(con.length, 3)} m, angle from vertical α = ${fmt((con.angle * 180) / Math.PI, 2)}°, swivel ${fmt(con.drop, 3)} m above the circle (Δ = g/ω²).`,
      advanced: 'The horizontal tension component is the centripetal force; it does no work because it is perpendicular to the velocity, so the speed stays constant. The string can never be exactly horizontal: that would need infinite tension.',
      tex: `\\textcolor{${palette.rose}}{T}\\sin\\alpha = \\frac{mv^2}{r},\\quad \\textcolor{${palette.rose}}{T}\\cos\\alpha = mg`,
      view: 'side',
    },
    {
      id: 'cut',
      label: 'Cut the string',
      simple: `At φ = ${fmt(phiDeg, 0)}° the string is cut at the ball. With nothing pulling it inward, the ball does not fly outward along the radius: it carries on along the tangent.`,
      math: `At the cut the force toward the centre vanishes, so the horizontal velocity stays v = ${fmt(con.v, 4)} m/s along the tangent at φ = ${fmt(phiDeg, 0)}°. Shown in slow motion.`,
      advanced: 'Newton’s first law in the horizontal plane: no horizontal force ⇒ constant horizontal velocity. The “outward” sensation in a rotating frame is the centrifugal pseudo-force; in the inertial frame there is no outward force at all.',
      tex: `\\textcolor{${C.velocity}}{\\vec v(t_{cut}) = \\omega r\\,\\hat t},\\quad \\hat t \\perp \\hat r`,
      view: 'top',
    },
    {
      id: 'flight',
      label: 'Straight line + projectile fall',
      simple: 'Seen from above, the ball travels in a straight line along the tangent. Seen from the side, gravity makes it fall in a parabola.',
      math: `x_h = v t along the tangent, y = h − ½ g t². It lands after t_f = √(2h/g) = ${fmt(motion.flight, 4)} s, ${fmt(motion.travel, 3)} m along the tangent.`,
      advanced: 'Horizontal and vertical motions are independent: the floor shadow moves along the straight tangent line at constant speed while the height follows the free-fall parabola. Air drag would curve the shadow line slightly and shorten the range.',
      tex: `y = h - \\tfrac12 \\textcolor{${C.gravity}}{g} t^2,\\quad t_f = \\sqrt{\\frac{2h}{g}} = ${tn(motion.flight, 3)}\\,\\text{s}`,
      view: 'default',
    },
    {
      id: 'landing',
      label: 'Landing point',
      simple: `The ball lands ${fmt(landDist, 2)} m from the post, exactly on the tangent line drawn at the cut point.`,
      math: `Landing point = cut point + v t_f along the tangent: distance from the axis √(r² + (v t_f)²) = ${fmt(landDist, 4)} m; impact speed √(v² + (g t_f)²) = ${fmt(vImpact, 4)} m/s.`,
      advanced: 'The ball is assumed to stop where it lands (no bounce or roll). Changing the cut angle rotates the whole straight-line path about the axis; changing ω changes both the speed and the string angle.',
      tex: `\\textcolor{${palette.teal}}{d = \\sqrt{r^2 + (v\\,t_f)^2}} = ${tn(landDist, 3)}\\,\\text{m}`,
      view: 'top',
    },
  ]
  const stages = sequence(texts.map((x, i) => ({ ...x, duration: (i === 0 ? b[0] : b[i] - b[i - 1]) })))
  const total = stages[stages.length - 1].end
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const sampleTau = (f: (tau: number) => number): [number, number][] => Array.from({ length: 301 }, (_, i) => [(tauEnd * i) / 300, f((tauEnd * i) / 300)])
  const speed = (vv: Vec) => Math.hypot(vv[0], vv[1], vv[2])
  return {
    duration: total,
    stages,
    charts: [
      {
        title: 'Height and horizontal distance from the axis',
        unit: 'm',
        xLabel: 't (s)',
        x: (t: number) => map.tau(t),
        series: [
          { label: 'height y', color: palette.amber, points: sampleTau((t) => motion.at(t).p[1]) },
          { label: 'distance from axis', color: palette.teal, points: sampleTau((t) => Math.hypot(motion.at(t).p[0], motion.at(t).p[2])) },
        ],
      },
      {
        title: 'Speed and centripetal acceleration',
        unit: 'm/s, m/s²',
        xLabel: 't (s)',
        x: (t: number) => map.tau(t),
        series: [
          { label: '|v|', color: C.velocity, points: sampleTau((t) => speed(motion.at(t).v)) },
          { label: 'a toward axis', color: C.centripetal, points: sampleTau((t) => (motion.at(t).state === 'circle' ? con.ac : 0)) },
        ],
      },
    ],
    at(t: number) {
      const tau = map.tau(t)
      const q = motion.at(tau)
      const circle = q.state === 'circle'
      const landed = q.state === 'landed'
      const atCut = Math.abs(tau - tCut) < 0.06 * T + 0.02
      const values: Readout[] = [
        { label: 't', value: tau, unit: 's', kind: 'model', digits: 3 },
        { label: 'φ', value: ((((q.phase * 180) / Math.PI) % 360) + 360) % 360, unit: '°', kind: 'exact', digits: 1, emphasis: atCut },
        { label: 'speed |v|', value: speed(q.v), unit: 'm/s', kind: 'exact', digits: 4, emphasis: atCut },
        { label: 'a_c = v²/r (toward centre)', value: circle ? con.ac : 0, unit: 'm/s²', kind: 'exact', digits: 4 },
        { label: 'Period T = 2π/ω', value: T, unit: 's', kind: 'exact', digits: 4 },
        { label: 'String tension T = mω²ℓ', value: circle ? con.tension : 0, unit: 'N', kind: 'exact', digits: 4 },
        { label: 'Centripetal force mv²/r', value: v.m * con.ac, unit: 'N', kind: 'exact', digits: 4 },
        { label: 'String angle from vertical', value: (con.angle * 180) / Math.PI, unit: '°', kind: 'exact', digits: 2 },
        { label: 'Height y', value: q.p[1], unit: 'm', kind: 'exact', digits: 4 },
      ]
      if (!circle)
        values.push(
          { label: 'Time since cut', value: Math.min(q.since, motion.flight), unit: 's', kind: 'exact', digits: 4 },
          { label: 'Distance along tangent', value: con.v * Math.min(q.since, motion.flight), unit: 'm', kind: 'exact', digits: 4 },
          { label: 'Flight time √(2h/g)', value: motion.flight, unit: 's', kind: 'exact', digits: 4, emphasis: landed && q.since - motion.flight < 0.4 * rFall * 3 },
          { label: 'Landing distance from axis', value: landDist, unit: 'm', kind: 'exact', digits: 4, emphasis: landed },
        )
      values.push({ label: 'ω, r, m', value: `${fmt(omega, 2)} rad/s, ${fmt(r, 2)} m, ${fmt(v.m, 2)} kg`, kind: 'model' })
      let tex: string
      if (circle && t < S.tension.start) tex = `a_c = \\frac{v^2}{r} = \\frac{(${tn(con.v, 3)})^2}{${tn(r, 2)}} = ${tn(con.ac, 3)}\\,\\text{m/s}^2`
      else if (circle) tex = `T = m\\omega^2\\ell = (${tn(v.m, 2)})(${tn(omega, 2)})^2(${tn(con.length, 3)}) = ${tn(con.tension, 3)}\\,\\text{N}`
      else if (!landed) tex = `y = ${tn(h, 2)} - \\tfrac12(${tn(g, 2)})(${tn(q.since, 3)})^2 = ${tn(q.p[1], 3)}\\,\\text{m}`
      else tex = `d = \\sqrt{${tn(r, 2)}^2 + (${tn(con.v, 3)}\\cdot ${tn(motion.flight, 3)})^2} = ${tn(landDist, 3)}\\,\\text{m}`
      let note: string
      if (atCut && tau >= tCut - 0.02) note = `String cut at φ = ${fmt(phiDeg, 0)}°: the ball leaves along the tangent at ${fmt(con.v, 3)} m/s — not outward along the radius.`
      else if (circle && t < S.velocity.start) note = `Whirling at ω = ${fmt(omega, 2)} rad/s on r = ${fmt(r, 2)} m, ${fmt(h, 2)} m above the floor (${speedText(rate(tau))}).`
      else if (circle && t < S.acceleration.start) note = `Velocity is tangent: |v| = ωr = ${fmt(con.v, 3)} m/s, constant in size, always turning.`
      else if (circle && t < S.tension.start) note = `Centripetal acceleration v²/r = ${fmt(con.ac, 3)} m/s² points from the ball to the centre.`
      else if (circle && t < S.cut.start) note = `Tension ${fmt(con.tension, 3)} N: its horizontal part m v²/r = ${fmt(v.m * con.ac, 3)} N bends the path, its vertical part balances mg = ${fmt(v.m * g, 3)} N.`
      else if (circle) note = `About to cut the string at φ = ${fmt(phiDeg, 0)}° (${speedText(rate(tau))}).`
      else if (!landed) note = `Free flight: horizontal velocity ${fmt(con.v, 3)} m/s along the tangent, falling ${fmt(g * q.since, 3)} m/s, height ${fmt(q.p[1], 3)} m.`
      else note = `Landed after ${fmt(motion.flight, 3)} s, ${fmt(motion.travel, 3)} m along the tangent and ${fmt(landDist, 3)} m from the post.`
      const path: Vec[] = []
      if (!circle) {
        const n = 40
        const end = Math.min(q.since, motion.flight)
        for (let i = 0; i <= n; i++) path.push(motion.at(tCut + (end * i) / n).p)
      }
      const gp = omega * tau
      const data: CircularData = {
        s,
        r,
        h,
        drop: con.drop,
        phase: omega * tau,
        p: q.p,
        v: q.v,
        a: q.a,
        state: q.state,
        since: q.since,
        cutP: motion.cut.p,
        cutV: motion.cut.v,
        landing: motion.landing,
        flight: motion.flight,
        ghost: [r * Math.cos(gp), h, -r * Math.sin(gp)],
        path,
        tension: con.tension,
        m: v.m,
        g,
        kv: 0.95 / vImpact,
        ka: 0.85 / Math.max(con.ac, g),
        kf: 0.8 / Math.max(con.tension, v.m * g),
        ballR: 0.06 + 0.04 * Math.cbrt(v.m),
        snap: circle ? 0 : 1 - phase(q.since, 0, 0.25 * T),
        slack: circle ? 0 : ease.inOut(phase(q.since, 0, Math.max(0.35, 0.6 * T))),
        tau,
      }
      return { values, tex, note, data }
    },
  }
}

export const circularConcept: Concept<CircularData> = {
  id: 'circular-motion',
  title: 'Circular motion: v²/r, tension and the tangential release',
  category: 'Classical Mechanics',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Simulation',
  objective: 'See why uniform circular motion needs an inward acceleration v²/r, what supplies it, and what happens when that force is removed.',
  summary: 'A ball whirls on a string from a swivel post in a horizontal circle. Velocity and centripetal-acceleration vectors, the string tension and its components are drawn; then the string is cut and the ball flies off along the tangent and falls as a projectile.',
  formula: 'a_c = \\frac{v^2}{r} = \\omega^2 r,\\qquad T\\sin\\alpha = \\frac{mv^2}{r}',
  expected: [
    'The ball stays on the circle of radius r at height h before the cut; v is tangent and has constant length ωr.',
    'The centripetal arrow points from the ball to the centre with length ∝ v²/r.',
    'After the cut the horizontal velocity is unchanged and tangent to the circle at the cut point; the floor shadow moves on the straight tangent line.',
    'The ball lands after √(2h/g) at distance √(r² + (v t_f)²) from the axis.',
  ],
  related: ['rotational-motion', 'projectile', 'pendulum'],
  keywords: [
    'circular motion',
    'uniform circular motion',
    'centripetal',
    'centripetal acceleration',
    'centripetal force',
    'centrifugal',
    'ball on a string',
    'string cut',
    'tangent',
    'tangential velocity',
    'whirl',
    'sling',
    'conical pendulum',
    'tension',
    'angular velocity',
    'period',
    'orbit',
  ],
  params: [
    { key: 'r', label: 'Circle radius r', min: 0.4, max: 1.6, step: 0.05, value: 0.9, unit: 'm', group: 'Motion' },
    { key: 'omega', label: 'Angular speed ω', min: 3, max: 9, step: 0.05, value: 4.5, unit: 'rad/s', group: 'Motion' },
    { key: 'm', label: 'Ball mass', min: 0.05, max: 2, step: 0.05, value: 0.25, unit: 'kg', group: 'Motion' },
    { key: 'h', label: 'Height of the circle', min: 0.6, max: 2.4, step: 0.05, value: 1.4, unit: 'm', group: 'Motion' },
    { key: 'cut', label: 'Cut angle φ', min: 0, max: 355, step: 5, value: 60, unit: '°', group: 'Release' },
    { key: 'revs', label: 'Full revolutions before the cut', min: 2, max: 6, step: 1, value: 3, group: 'Release' },
    { key: 'g', label: 'Gravity', min: 1.6, max: 25, step: 0.01, value: 9.81, unit: 'm/s²', group: 'Release' },
  ],
  views: {
    default: { position: [3.1, 2.9, 5.2], target: [0.3, 1.0, -0.3] },
    top: { position: [0.3, 8.2, 1.4], target: [0.3, 0.4, -0.3] },
    side: { position: [0.6, 1.9, 6.6], target: [0.2, 1.3, 0] },
  },
  environment: { ground: 0, radius: 6 },
  model: circularModel,
  scene(kit) {
    const steel = kit.mat.metal(C.steel, 0.22)
    const dark = kit.mat.metal(C.darkSteel, 0.42)
    const base = kit.mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.08, 40), kit.mat.metal('#2b313a', 0.5))
    base.position.y = 0.04
    const motor = kit.mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 28), kit.mat.plastic('#36404e', 0.45))
    motor.position.y = 0.22
    const pole = kit.rod(steel, 0.03)
    const swivel = kit.add(new THREE.Group())
    const swivelBody = kit.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 24), dark, swivel)
    swivelBody.position.y = 0
    const swivelEye = kit.mesh(new THREE.TorusGeometry(0.03, 0.009, 8, 20), kit.mat.metal('#e3e7ec', 0.15), swivel)
    swivelEye.position.set(0.07, -0.02, 0)
    const hubRing = kit.mesh(new THREE.TorusGeometry(0.06, 0.012, 10, 32), kit.mat.glow(palette.violet, 0.9))
    hubRing.rotation.x = Math.PI / 2
    const string = kit.rod(kit.mat.matte('#efe7d0', 0.8), 0.007)
    string.mesh.name = 'string'
    const ball = kit.sphere(1, kit.mat.plastic(palette.rose, 0.25))
    ball.name = 'ball'
    const ghost = kit.sphere(1, kit.mat.glass(palette.rose, 0.22))
    ghost.name = 'ghostBall'
    const flash = kit.mesh(new THREE.TorusGeometry(1, 0.06, 8, 32), kit.mat.glow(palette.amber, 0.9))
    const circle = kit.line(palette.steel, 1.4, { dashed: true, opacity: 0.75 })
    const floorCircle = kit.line(palette.steel, 1.1, { dashed: true, opacity: 0.45 })
    const radius = kit.line(palette.violet, 1.2, { dashed: true, opacity: 0.7 })
    const tangent = kit.line(palette.amber, 1.5, { dashed: true, opacity: 0.85 })
    const shadowLine = kit.line(palette.amber, 1.2, { dashed: true, opacity: 0.5 })
    const flightPath = kit.line(palette.rose, 3)
    const landRing = kit.mesh(new THREE.TorusGeometry(1, 0.06, 8, 40), kit.mat.glow(palette.rose, 0.9))
    landRing.rotation.x = -Math.PI / 2
    landRing.name = 'landing'
    const landLine = kit.line(palette.teal, 1.3, { dashed: true, opacity: 0.8 })
    const landLabel = kit.label('', { kind: 'value' })
    const shadow = kit.mesh(new THREE.CircleGeometry(1, 28), kit.mat.fresh('#000000', { transparent: true, opacity: 0.35, depthWrite: false }))
    shadow.rotation.x = -Math.PI / 2
    shadow.castShadow = false
    const vA = labelled(kit, C.velocity, 'v')
    const aA = labelled(kit, C.centripetal, 'a_c = v²/r')
    const tA = labelled(kit, palette.rose, 'T')
    const wA = labelled(kit, palette.red, 'mg')
    const gA = labelled(kit, C.gravity, 'g')
    vA.arrow.group.name = 'velocityArrow'
    aA.arrow.group.name = 'centripetalArrow'
    const tH = kit.line(palette.rose, 1.2, { dashed: true, opacity: 0.8 })
    const cutLabel = kit.label('', { kind: 'note' })
    let last: CircularData | null = null
    kit.inspect(ball, () => ({ name: 'Ball', lines: last ? [`m = ${fmt(last.m, 2)} kg`, `position (${fmt(last.p[0], 3)}, ${fmt(last.p[1], 3)}, ${fmt(last.p[2], 3)}) m`, `speed ${fmt(Math.hypot(...last.v), 3)} m/s`] : [] }))
    const V = (p: Vec, s: number) => new THREE.Vector3(p[0] * s, p[1] * s, p[2] * s)

    return {
      update({ data }, _values, opts) {
        last = data
        const s = data.s
        const helpers = opts.helpers
        const H = (data.h + data.drop) * s
        const pivot = new THREE.Vector3(0, H, 0)
        pole.set(new THREE.Vector3(0, 0.36, 0), new THREE.Vector3(0, H + 0.05, 0))
        swivel.position.copy(pivot)
        swivel.rotation.set(0, data.phase, 0)
        hubRing.position.set(0, data.h * s, 0)
        const pos = V(data.p, s)
        ball.scale.setScalar(data.ballR)
        ball.position.copy(pos)
        shadow.scale.setScalar(data.ballR * (1 + 0.15 * pos.y))
        shadow.position.set(pos.x, 0.004, pos.z)
        const circlePts = arc(new THREE.Vector3(0, data.h * s, 0), data.r * s, 0, Math.PI * 2, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), 96)
        circle.set(helpers ? circlePts : [])
        floorCircle.set(helpers ? circlePts.map((p) => new THREE.Vector3(p.x, 0.006, p.z)) : [])
        const onCircle = data.state === 'circle'
        // String: taut to the ball while whirling; after the cut it goes slack and swings down from the swivel.
        if (onCircle) string.set(pivot, pos)
        else {
          const dirCone = new THREE.Vector3(Math.cos(data.phase) * data.r, -data.drop, -Math.sin(data.phase) * data.r).normalize()
          const dir = dirCone.lerp(new THREE.Vector3(0, -1, 0), data.slack).normalize()
          const len = Math.hypot(data.r, data.drop) * s
          string.set(pivot, pivot.clone().addScaledVector(dir, Math.min(len, H - 0.4)))
        }
        radius.set(helpers && onCircle ? [new THREE.Vector3(0, data.h * s, 0), pos] : [])
        // Ghost: where the ball would be if the string had held.
        ghost.visible = !onCircle && helpers
        ghost.scale.setScalar(data.ballR)
        ghost.position.copy(V(data.ghost, s))
        flash.visible = data.snap > 0
        flash.scale.setScalar(data.ballR * (1.4 + 2.2 * (1 - data.snap)))
        flash.position.copy(V(data.cutP, s))
        flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(data.cutV[0], 0, data.cutV[2]).normalize())
        // Tangent at the cut point (straight line the ball would follow without gravity) and its floor shadow.
        const cp = V(data.cutP, s)
        const dirT = new THREE.Vector3(data.cutV[0], 0, data.cutV[2]).normalize()
        const reach = Math.hypot(data.cutV[0], data.cutV[2]) * data.flight * s * 1.18
        tangent.set(helpers && !onCircle ? [cp, cp.clone().addScaledVector(dirT, reach)] : [])
        shadowLine.set(helpers && !onCircle ? [new THREE.Vector3(cp.x, 0.008, cp.z), new THREE.Vector3(cp.x, 0.008, cp.z).addScaledVector(dirT, reach)] : [])
        flightPath.set(data.path.length > 1 ? data.path.map((p) => V(p, s)) : [])
        cutLabel.set(`cut at φ = ${fmt((((Math.atan2(-data.cutP[2], data.cutP[0]) * 180) / Math.PI) % 360 + 360) % 360, 0)}°`).show(!onCircle).at(cp.clone().add(new THREE.Vector3(0, 0.32, 0)))
        const landed = data.state === 'landed'
        landRing.visible = landed
        landRing.scale.setScalar(0.2)
        const lp = V(data.landing, s)
        landRing.position.set(lp.x, 0.01, lp.z)
        landLine.set(landed && helpers ? [new THREE.Vector3(0, 0.012, 0), new THREE.Vector3(lp.x, 0.012, lp.z)] : [])
        landLabel
          .set(`${fmt(Math.hypot(data.landing[0], data.landing[2]), 2)} m from the axis`)
          .show(landed)
          .at(new THREE.Vector3(lp.x * 0.5, 0.25, lp.z * 0.5))
        // Vectors at the ball.
        const vel = new THREE.Vector3(...data.v)
        vA.set(pos, pos.clone().addScaledVector(vel, data.kv), !landed, new THREE.Vector3(0, 0.14, 0))
        const toCenter = new THREE.Vector3(-pos.x, 0, -pos.z).normalize()
        aA.set(pos, pos.clone().addScaledVector(toCenter, Math.hypot(...data.a) * data.ka), onCircle, new THREE.Vector3(0, -0.14, 0))
        const toPivot = pivot.clone().sub(pos).normalize()
        tA.set(pos, pos.clone().addScaledVector(toPivot, data.tension * data.kf), onCircle && helpers, new THREE.Vector3(0.1, 0.1, 0))
        wA.set(pos, pos.clone().add(new THREE.Vector3(0, -data.m * data.g * data.kf, 0)), onCircle && helpers, new THREE.Vector3(0.12, -0.05, 0))
        const tip = pos.clone().addScaledVector(toPivot, data.tension * data.kf)
        tH.set(onCircle && helpers ? [pos, new THREE.Vector3(tip.x, pos.y, tip.z), tip] : [])
        gA.set(pos, pos.clone().add(new THREE.Vector3(0, -data.g * data.ka, 0)), data.state === 'flight', new THREE.Vector3(0.12, -0.05, 0))
      },
    }
  },
}

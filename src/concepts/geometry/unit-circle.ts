import * as THREE from 'three'
import { ease, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { Dyn, S, glassy } from './draw'
import type { P } from './math3'

/** Scene units per unit of length (the circle has radius 1 in its own units). */
export const U = 1.35
/** Height of the circle's centre above the floor (math z). */
export const ZC = U + 0.5
/** Depth per radian along the time axis (math +y). */
export const PITCH = 0.42
export const TURNS = 2
export const WALL_X = U + 1.0
export const FLOOR_Z = 0.02
/** Largest |tan θ| drawn as a segment on x = 1 (the line continues off the drawn range). */
export const TAN_CLIP = 2.6

/** Scene-independent positions (math coordinates) of everything the circle generates. */
export const circlePoint = (theta: number): P => [U * Math.cos(theta), 0, ZC + U * Math.sin(theta)]
export const helixPoint = (theta: number): P => [U * Math.cos(theta), PITCH * theta, ZC + U * Math.sin(theta)]
export const sineWallPoint = (theta: number): P => [WALL_X, PITCH * theta, ZC + U * Math.sin(theta)]
export const cosFloorPoint = (theta: number): P => [U * Math.cos(theta), PITCH * theta, FLOOR_Z]
/** Ribbon of length r (= 1) wrapped onto the circle by an angle w (0 ≤ w ≤ 1), as points along its length. */
export function ribbon(w: number, n = 40): P[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n // arc length along the ribbon, in radius units
    if (s <= w) return circlePoint(s)
    const [x, , z] = circlePoint(w)
    const tx = -Math.sin(w),
      tz = Math.cos(w)
    return [x + U * (s - w) * tx, 0, z + U * (s - w) * tz] as P
  })
}

export type UCData = {
  theta: number
  omega: number
  show: number
  proj: number
  helix: number
  tangent: number
  wrap: number
  arcs: number
  identity: number
}

export function unitCircleModel(v: Values) {
  const omega = v.omega
  const turn = (2 * Math.PI) / omega
  const stages = sequence([
    {
      id: 'circle',
      label: 'The unit circle',
      duration: 4,
      simple: 'A circle of radius 1 stands upright. A point P will travel around it; the angle θ is measured from the positive x-axis, counter-clockwise.',
      math: 'Points of the unit circle satisfy x² + z² = 1 (here the circle is drawn in the vertical x–z plane, with z as the "y" of the usual picture).',
      advanced: 'Defining cos and sin as the coordinates of a point on the unit circle extends them from acute angles to every real angle, with period 2π.',
      tex: `\\textcolor{${palette.white}}{x^2 + y^2 = 1}`,
    },
    {
      id: 'projections',
      label: 'Cosine and sine are shadows',
      duration: turn,
      simple: 'As P goes around once, drop it onto the axes. Its horizontal shadow is cos θ (blue), its height is sin θ (pink).',
      math: `P = (cos θ, sin θ). With angular speed ω = ${fmt(omega, 2)} rad/s, θ = ωt and one turn takes T = 2π/ω = ${fmt(turn, 3)} s.`,
      advanced: 'The signs follow the quadrant: cos θ < 0 for P left of the vertical axis, sin θ < 0 below the horizontal axis. Both are bounded by ±1 because the radius is 1.',
      tex: `P = (\\textcolor{${palette.blue}}{\\cos\\theta},\\ \\textcolor{${palette.rose}}{\\sin\\theta}),\\quad \\theta = \\omega t`,
    },
    {
      id: 'wave',
      label: 'The circle generates the wave',
      duration: 2 * turn,
      view: 'wave',
      simple: 'Now let time push P backwards along a third axis while it turns. It draws a spiral (helix). Seen from the side, the spiral is a sine wave; seen from above, a cosine wave.',
      math: 'Helix (cos θ, kθ, sin θ). Its shadow on the side wall is (θ, sin θ): the sine graph. Its shadow on the floor is (cos θ, θ): the cosine graph.',
      advanced: 'This is uniform circular motion viewed edge-on: each coordinate is simple harmonic motion. Cosine is the sine wave shifted by a quarter turn: cos θ = sin(θ + π/2).',
      tex: `\\textcolor{${palette.amber}}{(\\cos\\theta,\\ k\\theta,\\ \\sin\\theta)} \\to (\\theta,\\ \\textcolor{${palette.rose}}{\\sin\\theta})`,
    },
    {
      id: 'tangent',
      label: 'Tangent on the line x = 1',
      duration: 6.5,
      view: 'front',
      simple: 'Extend the radius until it hits the vertical line x = 1. The height where it hits is tan θ. Near a quarter turn the line almost never meets it, so tan θ shoots off to infinity.',
      math: 'Similar triangles: tan θ / 1 = sin θ / cos θ. At θ = π/2 (and 3π/2) cos θ = 0, so tan θ is undefined: vertical asymptotes.',
      advanced: 'tan has period π, not 2π: the extended radius line through P and through the opposite point −P meets x = 1 at the same height. Its derivative is sec²θ = 1 + tan²θ.',
      tex: `\\textcolor{${palette.amber}}{\\tan\\theta} = \\frac{\\textcolor{${palette.rose}}{\\sin\\theta}}{\\textcolor{${palette.blue}}{\\cos\\theta}}`,
    },
    {
      id: 'radian',
      label: 'One radian',
      duration: 7,
      view: 'front',
      simple: 'Take a flexible ribbon exactly one radius long and wrap it around the circle. The angle it covers is one radian (about 57.3°). Just over six ribbons fit all the way round.',
      math: 'Arc length s = r θ, so θ = s / r. One radian is the angle whose arc equals the radius; a full turn is 2π ≈ 6.283 radians.',
      advanced: 'Radian measure makes calculus clean: d/dθ sin θ = cos θ only when θ is in radians, because sin θ / θ → 1 as θ → 0 for arc-length-based angles.',
      tex: `\\theta = \\frac{s}{r},\\quad \\textcolor{${palette.lime}}{1\\ \\text{rad}} = \\frac{180^\\circ}{\\pi} \\approx 57.296^\\circ`,
    },
    {
      id: 'identity',
      label: 'sin² θ + cos² θ = 1',
      duration: 6.5,
      view: 'front',
      simple: 'The shadows and the radius form a right triangle with hypotenuse 1. Build squares on its sides: the two small squares always add up to the big one.',
      math: 'Pythagoras on the triangle with legs |cos θ|, |sin θ| and hypotenuse 1: cos²θ + sin²θ = 1 for every θ.',
      advanced: 'Dividing by cos²θ gives 1 + tan²θ = sec²θ. The identity is the equation of the circle itself; it holds for complex θ too (cos z = (e^{iz} + e^{−iz})/2).',
      tex: `\\textcolor{${palette.blue}}{\\cos^2\\theta} + \\textcolor{${palette.rose}}{\\sin^2\\theta} = \\textcolor{${palette.amber}}{1}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const thetaAt = (t: number) => {
    if (t < St.projections.start) return 0
    if (t < St.wave.start) return omega * (t - St.projections.start)
    if (t < St.tangent.start) return omega * (t - St.wave.start)
    if (t < St.radian.start) return 2 * Math.PI * phase(t, St.tangent.start + 0.3, St.tangent.end - 0.3)
    if (t < St.identity.start) return ease.inOut(phase(t, St.radian.start + 0.4, St.radian.start + 3)) * 1
    return Math.PI / 6 + 2 * Math.PI * ease.inOut(phase(t, St.identity.start + 1.2, St.identity.end - 0.3))
  }
  return {
    duration: St.identity.end,
    stages,
    charts: [
      {
        title: 'sin θ and cos θ',
        xLabel: 'θ (rad)',
        x: (t: number) => thetaAt(t) % (2 * Math.PI),
        series: [
          { label: 'sin θ', color: palette.rose, points: sample(Math.sin, 0, 2 * Math.PI, 120) },
          { label: 'cos θ', color: palette.blue, points: sample(Math.cos, 0, 2 * Math.PI, 120) },
        ],
      },
    ],
    at(t: number) {
      const theta = thetaAt(t)
      const c = Math.cos(theta),
        s = Math.sin(theta)
      const inTan = t >= St.tangent.start && t < St.radian.start
      const inRad = t >= St.radian.start && t < St.identity.start
      const data: UCData = {
        theta,
        omega,
        show: ease.out(phase(t, 0, 1.5)),
        proj: t >= St.projections.start ? ease.out(phase(t, St.projections.start, St.projections.start + 0.8)) : 0,
        // The helix and its shadows belong to the wave stage; later stages focus on the circle.
        helix: t < St.wave.start || t >= St.tangent.start ? 0 : theta / (2 * Math.PI * TURNS),
        tangent: inTan ? ease.out(phase(t, St.tangent.start, St.tangent.start + 0.6)) : 0,
        wrap: inRad ? ease.inOut(phase(t, St.radian.start + 0.4, St.radian.start + 3)) : 0,
        arcs: inRad ? phase(t, St.radian.start + 3.6, St.radian.end - 0.4) : 0,
        identity: t >= St.identity.start ? ease.out(phase(t, St.identity.start, St.identity.start + 1)) : 0,
      }
      const tanUndefined = Math.abs(c) < 1e-12
      const values: Readout[] = [
        { label: 'θ', value: theta, unit: 'rad', kind: 'exact', digits: 4 },
        { label: 'θ in degrees', value: (theta * 180) / Math.PI, unit: '°', kind: 'exact', digits: 2 },
        { label: 'cos θ', value: c, kind: 'exact', digits: 4 },
        { label: 'sin θ', value: s, kind: 'exact', digits: 4 },
      ]
      if (t >= St.projections.start && t < St.tangent.start)
        values.push({ label: 'Angular speed ω', value: omega, unit: 'rad/s', kind: 'model', digits: 2 }, { label: 'Period T = 2π/ω', value: turn, unit: 's', kind: 'exact', digits: 4 })
      if (inTan) values.push({ label: 'tan θ', value: tanUndefined ? 'undefined' : Math.tan(theta), kind: 'exact', digits: 4, emphasis: Math.abs(c) < 0.15 })
      if (inRad) values.push({ label: 'Arc length s = rθ', value: theta, kind: 'exact', digits: 4 }, { label: '1 rad in degrees', value: 180 / Math.PI, unit: '°', kind: 'exact', digits: 4, emphasis: data.wrap >= 1 }, { label: 'Radians in a full turn', value: 2 * Math.PI, kind: 'exact', digits: 4 })
      if (t >= St.identity.start) values.push({ label: 'cos²θ', value: c * c, kind: 'exact', digits: 4 }, { label: 'sin²θ', value: s * s, kind: 'exact', digits: 4 }, { label: 'cos²θ + sin²θ', value: c * c + s * s, kind: 'exact', digits: 6, emphasis: true })
      let tex = `(\\cos ${tn(theta, 2)},\\ \\sin ${tn(theta, 2)}) = (${tn(c, 3)},\\ ${tn(s, 3)})`
      let note = t < St.projections.start ? 'Radius 1, centre O. P starts at (1, 0), θ = 0.' : `θ = ${fmt(theta, 3)} rad: cos θ = ${fmt(c, 3)}, sin θ = ${fmt(s, 3)}.`
      if (t >= St.wave.start && t < St.tangent.start) note = `Helix after ${fmt(theta / (2 * Math.PI), 2)} turns: the side wall shows sin θ = ${fmt(s, 3)}, the floor cos θ = ${fmt(c, 3)}.`
      if (inTan) {
        tex = tanUndefined ? `\\tan\\theta = \\frac{${tn(s, 3)}}{0}\\ \\text{undefined}` : `\\tan ${tn(theta, 2)} = \\frac{${tn(s, 3)}}{${tn(c, 3)}} = ${tn(Math.tan(theta), 3)}`
        note = Math.abs(c) < 0.15 ? `θ ≈ ${Math.abs(theta - Math.PI / 2) < Math.abs(theta - (3 * Math.PI) / 2) ? 'π/2' : '3π/2'}: cos θ → 0 and |tan θ| → ∞ (vertical asymptote).` : `tan θ = ${fmt(Math.tan(theta), 3)}: the height where the extended radius meets x = 1.`
      }
      if (inRad) {
        tex = `s = r\\theta \\Rightarrow \\theta = \\frac{${tn(theta, 3)}}{1} = ${tn(theta, 3)}\\ \\text{rad} = ${tn((theta * 180) / Math.PI, 2)}^\\circ`
        note = data.arcs > 0 ? `${Math.min(6, Math.floor(data.arcs * 6.2832))} radius-lengths placed; a full turn needs 2π ≈ 6.283.` : 'A ribbon one radius long wraps onto the circle without stretching.'
      }
      if (t >= St.identity.start) {
        tex = `(${tn(c, 3)})^2 + (${tn(s, 3)})^2 = ${tn(c * c, 3)} + ${tn(s * s, 3)} = 1`
        note = 'The two leg squares always add up to the unit square on the radius.'
      }
      return { values, tex, note, data }
    },
  }
}

export const unitCircle: Concept<UCData> = {
  id: 'unit-circle',
  title: 'The unit circle and the sine wave',
  category: 'Trigonometry',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Construction',
  objective: 'See sine and cosine as the coordinates of a point turning on a unit circle, watch the circle generate the sine wave in 3D, and meet tangent, radians and sin² + cos² = 1.',
  summary: 'A point turns on an upright unit circle; its shadows give cos θ and sin θ. Moving along a time axis it draws a helix whose side shadow is the sine wave and floor shadow the cosine wave. Tangent on x = 1, a wrapping ribbon for one radian, and squares for the Pythagorean identity follow.',
  formula: '(\\cos\\theta,\\ \\sin\\theta),\\quad \\tan\\theta = \\frac{\\sin\\theta}{\\cos\\theta},\\quad \\sin^2\\theta + \\cos^2\\theta = 1',
  expected: [
    'The projections of P onto the axes have lengths cos θ and sin θ.',
    'The marker on the side wall is at height sin θ, the floor marker at cos θ, both at depth kθ.',
    'tan θ grows without bound as θ → π/2 and is undefined there.',
    'A ribbon of length r covers exactly one radian when wrapped.',
  ],
  related: ['pythagoras', 'conic-sections', 'completing-square'],
  keywords: ['unit circle', 'sine', 'cosine', 'tangent', 'sin', 'cos', 'tan', 'trigonometry', 'radian', 'angle', 'helix', 'wave', 'sine wave', 'periodic', 'angular speed', 'identity', 'pythagorean identity', 'circular motion'],
  params: [{ key: 'omega', label: 'Angular speed ω', min: 0.8, max: 2.4, step: 0.05, value: 1.2, unit: 'rad/s', group: 'Motion' }],
  views: {
    default: { position: [6.2, 4.4, 6.4], target: [0.6, 1.7, -2.2] },
    wave: { position: [8.4, 3.6, 3.4], target: [0.9, 1.6, -2.7] },
    front: { position: [0.6, ZC + 0.3, 7.2], target: [0.6, ZC, 0] },
  },
  environment: { ground: 0, radius: 6.5 },
  model: unitCircleModel,
  scene(kit) {
    const M = (p: P) => S(p)
    const depth = PITCH * 2 * Math.PI * TURNS
    // Axes through the centre: x (cos), vertical (sin) and the time axis.
    const axisMat = kit.mat.matte('#8c96a8', 0.6)
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(M([-U - 0.5, 0, ZC]), M([U + 0.65, 0, ZC]))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(M([0, 0, ZC - U - 0.4]), M([0, 0, ZC + U + 0.55]))
    const timeAxis = kit.line('#8c96a8', 1.2, { dashed: true, opacity: 0.8 })
    timeAxis.set([M([0, 0, ZC]), M([0, depth + 0.6, ZC])])
    kit.label('x', { kind: 'axis' }).at(M([U + 0.85, 0, ZC]))
    kit.label('y', { kind: 'axis' }).at(M([0, 0, ZC + U + 0.75]))
    const tLabel = kit.label('θ  (time) →', { kind: 'axis' }).at(M([0, depth + 0.9, ZC]))
    // The circle (ring + glass disc).
    const ring = kit.tube(Array.from({ length: 129 }, (_, i) => M(circlePoint((2 * Math.PI * i) / 128))), 0.022, kit.mat.plastic(palette.white, 0.25))
    ring.mesh.name = 'circle'
    const discMat = kit.mat.fresh(palette.blue, { transparent: true, opacity: 0.08, roughness: 0.05, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide })
    const disc = kit.mesh(new THREE.CircleGeometry(U, 96), discMat)
    disc.position.copy(M([0, 0, ZC]))
    disc.castShadow = false
    const P = kit.sphere(0.075, kit.mat.plastic(palette.amber, 0.2))
    P.name = 'P'
    const radius = kit.rod(kit.mat.plastic(palette.white, 0.3), 0.016)
    const cosBar = kit.rod(kit.mat.plastic(palette.blue, 0.3), 0.03)
    cosBar.mesh.name = 'cosBar'
    const sinBar = kit.rod(kit.mat.plastic(palette.rose, 0.3), 0.03)
    sinBar.mesh.name = 'sinBar'
    const dropY = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.8 })
    const arc = kit.line(palette.amber, 2.2)
    const pLabel = kit.label('P', { kind: 'value' })
    const cosLabel = kit.label('', { kind: 'value' })
    const sinLabel = kit.label('', { kind: 'value' })
    const thLabel = kit.label('', { kind: 'value' })
    // Helix and its two shadows.
    const N = kit.high ? 480 : 240
    const ths = Array.from({ length: N + 1 }, (_, i) => (2 * Math.PI * TURNS * i) / N)
    const helix = kit.tube(ths.map((t) => M(helixPoint(t))), 0.026, kit.mat.plastic(palette.amber, 0.25))
    helix.mesh.name = 'helix'
    const glowRose = kit.mat.fresh(palette.rose, { emissive: new THREE.Color(palette.rose), emissiveIntensity: 0.5 })
    const glowBlue = kit.mat.fresh(palette.blue, { emissive: new THREE.Color(palette.blue), emissiveIntensity: 0.5 })
    const sine = kit.tube(ths.map((t) => M(sineWallPoint(t))), 0.022, glowRose)
    sine.mesh.name = 'sineWave'
    const cosine = kit.tube(ths.map((t) => M(cosFloorPoint(t))), 0.02, glowBlue)
    cosine.mesh.name = 'cosineWave'
    const wallMat = kit.mat.fresh(palette.rose, { transparent: true, opacity: 0.07, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide })
    const wall = kit.mesh(new THREE.PlaneGeometry(depth + 0.8, 2 * U + 0.5), wallMat)
    wall.rotation.y = Math.PI / 2
    wall.position.copy(M([WALL_X, depth / 2, ZC]))
    wall.castShadow = false
    const wallAxis = kit.line(palette.rose, 1, { dashed: true, opacity: 0.6 })
    wallAxis.set([M([WALL_X, 0, ZC]), M([WALL_X, depth + 0.3, ZC])])
    const floorMat = kit.mat.fresh(palette.blue, { transparent: true, opacity: 0.08, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide })
    const floor = kit.mesh(new THREE.PlaneGeometry(2 * U + 0.5, depth + 0.8), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.copy(M([0, depth / 2, 0.006]))
    floor.castShadow = false
    const helixDot = kit.sphere(0.06, kit.mat.plastic(palette.amber, 0.2))
    helixDot.name = 'helixPoint'
    const sineDot = kit.sphere(0.06, kit.mat.glow(palette.rose))
    sineDot.name = 'sinePoint'
    const cosDot = kit.sphere(0.06, kit.mat.glow(palette.blue))
    cosDot.name = 'cosinePoint'
    const toWall = kit.line(palette.rose, 1.2, { dashed: true, opacity: 0.8 })
    const toFloor = kit.line(palette.blue, 1.2, { dashed: true, opacity: 0.8 })
    const sineLabel = kit.label('sin θ', { kind: 'note' }).at(M([WALL_X, depth + 0.35, ZC + U + 0.35]))
    const cosineLabel = kit.label('cos θ', { kind: 'note' }).at(M([U + 0.3, depth + 0.35, 0.05]))
    // Tangent construction.
    const tanLine = kit.line(palette.steel, 1.4, { opacity: 0.9 })
    const tanSeg = kit.rod(kit.mat.plastic(palette.amber, 0.25), 0.032)
    tanSeg.mesh.name = 'tanSegment'
    const extended = kit.line(palette.amber, 1.4, { dashed: true })
    const tanLabel = kit.label('', { kind: 'value' })
    const asymptote = kit.label('', { kind: 'note' })
    // Radian ribbon and arcs.
    const ribbonMat = kit.mat.fresh(palette.lime, { emissive: new THREE.Color(palette.lime), emissiveIntensity: 0.3 })
    const rib = kit.tube(ribbon(0).map(M), 0.04, ribbonMat)
    rib.mesh.name = 'ribbon'
    const radiusCopy = kit.rod(kit.mat.plastic(palette.lime, 0.3), 0.02)
    const arcs = Array.from({ length: 7 }, (_, i) => kit.line(i % 2 ? palette.teal : palette.lime, 5))
    const radLabel = kit.label('', { kind: 'value' })
    // Identity squares (thin slabs in the circle plane).
    const sq = new Dyn(kit, glassy(kit, 0.55), 40, true)
    sq.mesh.name = 'identitySquares'
    const sqLabels = [kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' }), kit.label('', { kind: 'value' })]

    return {
      update({ data }, _v, opts) {
        const th = data.theta
        const c = Math.cos(th),
          s = Math.sin(th)
        const p = circlePoint(th)
        const O: P = [0, 0, ZC]
        discMat.opacity = 0.08 * data.show
        P.position.copy(M(p))
        radius.set(M(O), M(p))
        pLabel.at(M([p[0] + 0.18 * c, 0, p[2] + 0.18 * s + 0.12]))
        const showProj = data.proj > 0 && data.identity <= 0 && data.wrap <= 0
        cosBar.mesh.visible = sinBar.mesh.visible = showProj
        cosLabel.show(showProj)
        sinLabel.show(showProj)
        if (showProj) {
          cosBar.set(M(O), M([U * c, 0, ZC]))
          sinBar.set(M([U * c, 0, ZC]), M(p))
          cosLabel.set(`cos θ = ${fmt(c, 3)}`).at(M([(U * c) / 2, 0, ZC - 0.22]))
          sinLabel.set(`sin θ = ${fmt(s, 3)}`).at(M([U * c + (c >= 0 ? 0.62 : -0.62), 0, ZC + (U * s) / 2]))
        }
        dropY.set(showProj && opts.helpers ? [M(p), M([0, 0, p[2]])] : [])
        const arcEnd = data.wrap > 0 ? 0 : th % (2 * Math.PI)
        arc.set(arcEnd > 0.01 ? Array.from({ length: 41 }, (_, i) => M([0.36 * U * Math.cos((arcEnd * i) / 40), 0, ZC + 0.36 * U * Math.sin((arcEnd * i) / 40)])) : [])
        // Fixed corner position: never collides with the moving cos / sin labels.
        thLabel.set(`θ = ${fmt(th, 2)} rad = ${fmt((th * 180) / Math.PI, 1)}°`).at(M([-U * 0.9, 0, ZC + U + 0.28])).show(th > 0.05 && data.identity <= 0 && data.wrap <= 0)

        // Helix, waves and markers.
        helix.reveal(data.helix)
        sine.reveal(data.helix)
        cosine.reveal(data.helix)
        const generating = data.helix > 0 && data.helix < 1
        helixDot.visible = sineDot.visible = cosDot.visible = generating
        sineLabel.show(data.helix > 0.15)
        cosineLabel.show(data.helix > 0.15)
        wall.visible = floor.visible = data.helix > 0
        wallAxis.line.visible = data.helix > 0 && opts.helpers
        tLabel.show(data.helix > 0)
        timeAxis.line.visible = data.helix > 0
        if (generating) {
          const h = helixPoint(th)
          helixDot.position.copy(M(h))
          sineDot.position.copy(M(sineWallPoint(th)))
          cosDot.position.copy(M(cosFloorPoint(th)))
          toWall.set(opts.helpers ? [M(h), M(sineWallPoint(th))] : [])
          toFloor.set(opts.helpers ? [M(h), M(cosFloorPoint(th))] : [])
        } else {
          toWall.set([])
          toFloor.set([])
        }

        // Tangent on x = 1: drawn up to TAN_CLIP above the centre and down to just above the floor.
        const showTan = data.tangent > 0
        const lo = -(ZC - 0.06) / U,
          hi = TAN_CLIP
        tanLine.set(showTan ? [M([U, 0, 0.03]), M([U, 0, ZC + hi * U])] : [])
        const tanv = Math.tan(th)
        const finite = Math.abs(c) > 1e-9
        const clipped = finite ? Math.max(lo, Math.min(hi, tanv)) : 0
        tanSeg.mesh.visible = showTan && finite
        tanLabel.show(showTan)
        asymptote.show(showTan && Math.abs(c) < 0.2)
        if (showTan) {
          if (finite) tanSeg.set(M([U, 0, ZC]), M([U, 0, ZC + U * clipped]))
          // Extended radius line through −P, O and P, up to x = 1 (or to the drawn range on the same line).
          const far: P = !finite ? [0, 0, ZC + Math.sign(s) * (s > 0 ? hi : -lo) * U] : Math.abs(tanv) < 1e-12 ? [U, 0, ZC] : [(U * clipped) / tanv, 0, ZC + U * clipped]
          extended.set([M([-U * c, 0, ZC - U * s]), M(far)])
          const clippedNow = finite && clipped !== tanv
          tanLabel.set(finite ? `tan θ = ${fmt(tanv, 3)}${clippedNow ? (tanv > 0 ? ' ↑' : ' ↓') : ''}` : 'tan θ undefined').at(M([U + 0.7, 0, ZC + U * clipped * 0.5]))
          asymptote.set(`|tan θ| → ∞ as cos θ → 0`).at(M([U + 0.95, 0, ZC + (tanv >= 0 ? hi * U + 0.25 : 0.35)]))
        } else extended.set([])

        // Radian ribbon.
        const showRib = data.wrap > 0 || data.arcs > 0
        rib.mesh.visible = showRib
        radiusCopy.mesh.visible = showRib
        if (showRib) {
          rib.set(ribbon(data.wrap).map((q) => M([q[0] * 1.012, q[1], ZC + (q[2] - ZC) * 1.012])))
          radiusCopy.set(M(O), M(circlePoint(data.wrap)))
        }
        const placedArcs = data.arcs * 2 * Math.PI
        arcs.forEach((l, i) => {
          const a0 = i,
            a1 = Math.min(i + 1, placedArcs)
          l.set(data.arcs > 0 && a1 > a0 ? Array.from({ length: 25 }, (_, j) => M([1.07 * U * Math.cos(a0 + ((a1 - a0) * j) / 24), 0, ZC + 1.07 * U * Math.sin(a0 + ((a1 - a0) * j) / 24)])) : [])
        })
        radLabel.set(data.arcs > 0 ? `${fmt(Math.min(placedArcs, 2 * Math.PI), 3)} rad of 2π` : '1 rad ≈ 57.3°').at(M([U * 0.55, 0, ZC + U * 0.42])).show(data.wrap > 0.98 || data.arcs > 0)

        // Identity squares on the right triangle O, (cos θ, 0), P.
        sq.begin()
        const showSq = data.identity > 0
        if (showSq) {
          const k = data.identity
          const F: P = [U * c, -0.01, ZC]
          const Pp: P = [p[0], -0.01, p[2]]
          const Oo: P = [0, -0.01, ZC]
          const down = s >= 0 ? -1 : 1 // cos² square on the side away from P
          const out = c >= 0 ? 1 : -1 // sin² square on the side away from O
          sq.color(palette.blue).quad(Oo, F, [F[0], -0.01, ZC + down * U * Math.abs(c) * k], [0, -0.01, ZC + down * U * Math.abs(c) * k])
          sq.color(palette.rose).quad(F, [F[0] + out * U * Math.abs(s) * k, -0.01, ZC], [F[0] + out * U * Math.abs(s) * k, -0.01, Pp[2]], Pp)
          // Unit square on the radius, outward from the triangle.
          const nx = -s * (c >= 0 ? 1 : 1),
            nz = c
          const sign = nx * (F[0] - Oo[0]) + nz * (F[2] - Oo[2]) > 0 ? -1 : 1
          const o: P = [sign * nx * U * k, 0, sign * nz * U * k]
          sq.color(palette.amber).quad(Oo, Pp, [Pp[0] + o[0], -0.012, Pp[2] + o[2]], [Oo[0] + o[0], -0.012, Oo[2] + o[2]])
          sqLabels[0].set(`cos²θ = ${fmt(c * c, 3)}`).at(M([(U * c) / 2, 0, ZC + (down * U * Math.abs(c)) / 2])).show(k > 0.8 && Math.abs(c) > 0.25)
          sqLabels[1].set(`sin²θ = ${fmt(s * s, 3)}`).at(M([U * c + (out * U * Math.abs(s)) / 2, 0, ZC + (U * s) / 2])).show(k > 0.8 && Math.abs(s) > 0.25)
          sqLabels[2].set('1').at(M([(p[0] + o[0]) / 2, 0, ZC + (U * s + o[2]) / 2])).show(k > 0.8)
        } else sqLabels.forEach((l) => l.show(false))
        sq.end()
      },
    }
  },
}

import * as THREE from 'three'
import { ease, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { wireField } from '../../simulations/electrostatics'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { finish, place } from './shared'

/** Scene units are centimetres; the wire runs along math z through the origin. */
export const WIRE_TOP = 6.2
const RINGS: [number, number][] = [
  [1.4, 1.6],
  [2.6, 1.6],
  [1.4, 3.3],
  [2.6, 3.3],
  [3.9, 3.3],
  [1.4, 5.0],
  [2.6, 5.0],
]

/** Total horizontal field (μT) at math (x, y) cm: wire field along φ̂ plus Earth's field along +y (north). */
export function compassField(I: number, earth: number, x: number, y: number) {
  const r = Math.hypot(x, y)
  const B = wireField(I, r / 100) * 1e6 // μT, signed by the current direction
  return { bx: (-B * y) / r + 0, by: (B * x) / r + earth, wire: B }
}
const smoothIntegral = (t: number, a: number, D: number) => {
  if (t <= a) return 0
  if (t >= a + D) return D / 2 + (t - a - D)
  const p = (t - a) / D
  return D * (p ** 3 - p ** 4 / 2)
}

export type MagneticData = {
  I: number
  earth: number
  /** Charge-flow coordinate ∫ I(t)/I₀ dt for the moving current dots. */
  flow: number
  probe: number | null
  show: { rings: number; hand: number; probe: number }
}

export function magneticModel(v: Values) {
  const I0 = v.I,
    earth = v.earth
  const stages = sequence([
    {
      id: 'wire',
      label: 'Compasses around a wire',
      duration: 3,
      simple: 'A long straight wire passes vertically through a table covered with small compass needles. With no current, every needle points north along the Earth’s magnetic field.',
      math: `Horizontal Earth field B_E = ${fmt(earth, 1)} μT toward north (+y). Each needle aligns with the total horizontal field at its position.`,
      advanced: 'A free compass needle is a small magnetic dipole; its stable equilibrium is along the local field. The needles shown are at equilibrium (their swinging and damping are not modelled).',
      tex: `\\vec B = \\textcolor{${palette.steel}}{\\vec B_E}`,
    },
    {
      id: 'current',
      label: 'Switching on the current',
      duration: 4.5,
      simple: `A current of ${fmt(I0, 1)} A starts to flow upward. The needles near the wire swing round to form circles around it.`,
      math: 'The wire field is B = μ₀I/(2πr), directed around the wire (azimuthal, φ̂). Needles follow B_total = B φ̂ + B_E ŷ.',
      advanced: 'Ampère’s law ∮B·dl = μ₀I around a circle of radius r gives B·2πr = μ₀I for a long straight wire by symmetry (Biot–Savart gives the same result).',
      tex: `B = \\frac{\\mu_0 \\textcolor{${palette.amber}}{I}}{2\\pi r}`,
    },
    {
      id: 'rings',
      label: 'Circular field lines',
      duration: 5,
      view: 'rings',
      simple: 'The magnetic field lines are circles around the wire. Grip the wire with your right hand, thumb along the current: your fingers curl the way the field goes.',
      math: 'For current along +z the field circulates counter-clockwise seen from above: B ∝ ẑ × r̂ = φ̂. Rings closer to the wire glow brighter (stronger field).',
      advanced: 'Magnetic field lines have no beginning or end (∇·B = 0): unlike electric field lines from charges, they close on themselves.',
      tex: `\\vec B = \\frac{\\mu_0 I}{2\\pi r}\\,\\textcolor{${palette.teal}}{\\hat\\varphi}\\quad(\\text{right-hand rule})`,
    },
    {
      id: 'distance',
      label: 'B falls off as 1/r',
      duration: 6,
      view: 'probe',
      simple: 'A field probe slides away from the wire. Double the distance and the field halves. Far away the Earth’s field wins and the needles point north again.',
      math: `B(r) = μ₀I/(2πr): at r = 2 cm, B = ${fmt(wireField(I0, 0.02) * 1e6, 1)} μT; at 8 cm, ${fmt(wireField(I0, 0.08) * 1e6, 1)} μT. Needles deflect by atan(B/B_E) where B ⟂ B_E.`,
      advanced: 'The 1/r law (rather than 1/r²) reflects the line-like source: the field of each element falls as 1/r², but integrating along an infinite wire adds one power of r.',
      tex: `B \\propto \\frac{1}{\\textcolor{${palette.amber}}{r}}`,
    },
    {
      id: 'reverse',
      label: 'Reversing the current',
      duration: 5,
      simple: 'The current is reversed. Every needle near the wire swings round, and the field circles the other way.',
      math: 'I → −I gives B → −B: the right-hand rule now points the thumb down and the fingers clockwise (seen from above).',
      advanced: 'The quasi-static field follows the current instantly here; for slowly varying currents the induced electric fields and radiation are negligible.',
      tex: `I \\to -I \\;\\Rightarrow\\; \\vec B \\to -\\vec B`,
    },
    {
      id: 'summary',
      label: 'Oersted’s discovery',
      duration: 3.5,
      view: 'default',
      simple: 'In 1820 Hans Christian Ørsted saw a compass twitch near a current: the first link between electricity and magnetism.',
      math: 'B = μ₀I/(2πr), μ₀ = 4π × 10⁻⁷ T·m/A.',
      advanced: 'Electromagnets, motors and current clamps all use the field circling a current-carrying conductor.',
      tex: `B = \\frac{\\mu_0 I}{2\\pi r},\\qquad \\mu_0 = 4\\pi\\times10^{-7}\\,\\text{T·m/A}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const a1 = S.current.start + 0.4,
    D1 = 2,
    a2 = S.reverse.start + 0.5,
    D2 = 2.6
  const g = (t: number) => ease.smooth(phase(t, a1, a1 + D1)) - 2 * ease.smooth(phase(t, a2, a2 + D2))
  const flow = (t: number) => smoothIntegral(t, a1, D1) - 2 * smoothIntegral(t, a2, D2)
  const probeR = (t: number) => (t < S.distance.start ? null : 1 + 7 * ease.inOut(phase(t, S.distance.start + 0.5, S.distance.end - 0.6)))
  const duration = S.summary.end
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Wire field B(r) = μ₀I/(2πr)',
        unit: 'μT',
        xLabel: 'r (cm)',
        x: (t: number) => probeR(t) ?? 1,
        series: [
          { label: 'B wire', color: palette.teal, points: sample((r) => wireField(I0, r / 100) * 1e6, 1, 9, 160) },
          { label: 'B Earth', color: palette.steel, points: [[1, earth], [9, earth]] as [number, number][] },
        ],
      },
      {
        title: 'Current I(t)',
        unit: 'A',
        xLabel: 't (s)',
        series: [{ label: 'I', color: palette.amber, points: sample((t) => I0 * g(t), 0, duration, 200) }],
      },
    ],
    at(t: number) {
      const I = I0 * g(t)
      const rp = probeR(t)
      const values: Readout[] = [
        { label: 'Current I', value: I, unit: 'A', kind: 'model', digits: 3 },
        { label: 'Earth field B_E (north)', value: earth, unit: 'μT', kind: 'model', digits: 1 },
        { label: 'μ₀', value: '4π × 10⁻⁷ T·m/A', kind: 'model' },
        { label: 'B at r = 2 cm', value: wireField(Math.abs(I), 0.02) * 1e6, unit: 'μT', kind: 'exact', digits: 2 },
      ]
      let tex = `B(2\\,\\text{cm}) = \\frac{4\\pi\\times10^{-7}\\cdot ${tn(Math.abs(I), 2)}}{2\\pi\\cdot 0.02} = ${tn(wireField(Math.abs(I), 0.02) * 1e6, 2)}\\,\\mu\\text{T}`
      let note: string
      if (rp !== null) {
        const B = wireField(Math.abs(I), rp / 100) * 1e6
        const f = compassField(I, earth, rp, 0)
        const dev = (Math.atan2(Math.abs(f.bx), f.by) * 180) / Math.PI
        values.push(
          { label: 'Probe distance r', value: rp, unit: 'cm', kind: 'model', digits: 2 },
          { label: 'B wire = μ₀I/(2πr)', value: B, unit: 'μT', kind: 'exact', digits: 3, emphasis: Math.abs(rp - 2) < 0.08 || Math.abs(rp - 4) < 0.08 || Math.abs(rp - 8) < 0.08 },
          { label: 'B·r (constant)', value: B * rp, unit: 'μT·cm', kind: 'exact', digits: 3 },
          { label: 'Needle deflection from north', value: dev, unit: '°', kind: 'exact', digits: 1 },
        )
        tex = `B(${tn(rp, 2)}\\,\\text{cm}) = \\frac{\\mu_0 (${tn(Math.abs(I), 2)})}{2\\pi(${tn(rp / 100, 4)})} = ${tn(B, 2)}\\,\\mu\\text{T}`
        note = `r = ${fmt(rp, 2)} cm: B = ${fmt(B, 2)} μT${B < earth ? ' — weaker than Earth’s field, so the needle points mostly north' : ''}.`
      } else if (t < S.current.start) note = `No current: all needles point north (B_E = ${fmt(earth, 1)} μT).`
      else note = `I = ${fmt(I, 2)} A upward: needles near the wire line up in circles.`
      if (t >= S.reverse.start && t < S.summary.start) note = `Current ${I > 0 ? 'still upward' : 'now downward'} (${fmt(I, 2)} A): the field circulates ${I > 0 ? 'counter-clockwise' : 'clockwise'} seen from above.`
      if (t >= S.summary.start) note = `B = μ₀I/(2πr): ${fmt(wireField(Math.abs(I), 0.02) * 1e6, 1)} μT at 2 cm.`
      return {
        values,
        tex,
        note,
        data: {
          I,
          earth,
          flow: I0 * flow(t),
          probe: rp,
          show: {
            rings: ease.out(phase(t, S.rings.start, S.rings.start + 1)),
            hand: t >= S.rings.start && t < S.distance.start ? ease.out(phase(t, S.rings.start + 0.6, S.rings.start + 1.6)) : t >= S.reverse.start + 2 && t < S.summary.start ? 1 : 0,
            probe: ease.out(phase(t, S.distance.start, S.distance.start + 0.6)),
          },
        },
      }
    },
  }
}

export const magneticField: Concept<MagneticData> = {
  id: 'magnetic-field',
  title: 'Magnetic field of a straight current',
  category: 'Electromagnetism',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'See the circular magnetic field around a current-carrying wire with compass needles, field rings and a probe, and verify B = μ₀I/(2πr) and the right-hand rule.',
  summary: 'A vertical wire through a table of compass needles. Switching on the current curls the needles into circles; rings show B; a probe traces the 1/r law; reversing the current flips everything.',
  formula: 'B = \\frac{\\mu_0 I}{2\\pi r}',
  expected: [
    'Needles point along B_wire φ̂ + B_E ŷ at their positions.',
    'The probe readout equals μ₀I/(2πr) and B·r is constant.',
    'Reversing I reverses the circulation of the rings and the needles.',
  ],
  related: ['electric-field'],
  keywords: ['magnetic', 'magnetic field', 'wire', 'current', 'compass', 'right hand rule', 'ampere', 'oersted', 'biot savart', 'electromagnetism', 'field lines', 'mu0'],
  params: [
    { key: 'I', label: 'Current I', min: 1, max: 20, step: 0.5, value: 8, unit: 'A', group: 'Wire' },
    { key: 'earth', label: 'Earth field (horizontal)', min: 0, max: 60, step: 1, value: 30, unit: 'μT', group: 'Environment' },
  ],
  views: {
    default: { position: [7.5, 9.5, 12.5], target: [0, 1.6, 0] },
    rings: { position: [6.5, 6.2, 8.4], target: [0, 3.2, 0] },
    probe: { position: [4.5, 7.5, 10], target: [3.8, 0.4, 0] },
    top: { position: [0, 17, 0.4], target: [0, 0, 0] },
  },
  environment: { ground: 0, radius: 9 },
  model: magneticModel,
  scene(kit) {
    const high = kit.high
    const M = (x: number, y: number, z: number) => kit.m(x, y, z)
    // Table
    const table = kit.mesh(new THREE.CylinderGeometry(9.2, 9.4, 0.25, high ? 96 : 48), kit.mat.matte('#1d2632', 0.85))
    table.position.y = -0.125
    const tableRim = kit.mesh(new THREE.TorusGeometry(9.3, 0.06, 10, high ? 128 : 64), kit.mat.metal('#8d97a6', 0.3))
    tableRim.rotation.x = Math.PI / 2
    // Wire
    const wire = kit.mesh(new THREE.CylinderGeometry(0.1, 0.1, WIRE_TOP + 0.6, 24), kit.mat.metal('#d08a4a', 0.28))
    wire.position.y = (WIRE_TOP - 0.6) / 2
    wire.name = 'wire'
    const dots = kit.instanced(new THREE.SphereGeometry(1, 10, 8), kit.mat.glow('#ffe7a3'), 24)
    dots.name = 'currentDots'
    dots.castShadow = false
    const iArrow = kit.arrow(palette.amber, { radius: 0.06, head: 0.4 })
    const iLabel = kit.label('', { kind: 'value' })
    // Earth-field indicator
    const north = kit.arrow(palette.steel, { radius: 0.05, head: 0.35 })
    // Earth-field indicator at the front-left edge of the table, pointing north (+y, away from the default camera).
    north.set(M(-6.2, -6.9, 0.7), M(-6.2, -4.7, 0.7))
    kit.label('north (Earth’s B)', { kind: 'label' }).at(M(-6.2, -7.5, 0.7))

    // Compass needles: red north half, white south half, metal pivot
    const radii = high ? [1.6, 2.8, 4.0, 5.2, 6.4, 7.6] : [2, 4, 6, 8]
    const counts = high ? [8, 12, 16, 20, 24, 28] : [8, 12, 16, 20]
    const spots: [number, number][] = []
    radii.forEach((r, i) => {
      for (let k = 0; k < counts[i]; k++) {
        const a = ((k + (i % 2) * 0.5) / counts[i]) * Math.PI * 2
        spots.push([r * Math.cos(a), r * Math.sin(a)])
      }
    })
    const half = (sign: number) => {
      const g = new THREE.ConeGeometry(0.12, 0.42, 4)
      g.rotateZ(-sign * (Math.PI / 2))
      g.translate(sign * 0.21, 0, 0)
      g.scale(1, 0.35, 1)
      return g
    }
    const northHalf = kit.instanced(half(1), kit.mat.plastic('#ff4d5e', 0.3), spots.length)
    const southHalf = kit.instanced(half(-1), kit.mat.plastic('#e8edf5', 0.3), spots.length)
    northHalf.name = 'needles'
    const pivots = kit.instanced(new THREE.CylinderGeometry(0.05, 0.08, 0.12, 10), kit.mat.metal('#9aa4b4', 0.3), spots.length)
    const caps = kit.instanced(new THREE.CylinderGeometry(0.34, 0.34, 0.02, high ? 24 : 14), kit.mat.glass('#c7d6ea', 0.2), spots.length)
    caps.castShadow = false

    // Field rings with direction cones
    const ringMats = RINGS.map(() => kit.mat.fresh(palette.teal, { transparent: true, opacity: 0.9, emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.6 }))
    const rings = RINGS.map(([r, z], i) => {
      const m = kit.mesh(new THREE.TorusGeometry(r, 0.025, 10, high ? 96 : 56), ringMats[i])
      m.rotation.x = Math.PI / 2
      m.position.y = z
      m.castShadow = false
      m.name = 'ring' + i
      return m
    })
    const cones = kit.instanced(new THREE.ConeGeometry(0.09, 0.26, 14), kit.mat.plastic(palette.teal, 0.3), RINGS.length * 4)
    cones.name = 'ringArrows'
    const bLabel = kit.label('', { kind: 'value' })

    // Right-hand rule: thumb along I, curled fingers along B
    const hand = kit.add(new THREE.Group())
    hand.position.y = 5.7
    const arcPts = Array.from({ length: 41 }, (_, i) => {
      const a = (-0.25 + (1.5 * Math.PI * i) / 40) as number
      return new THREE.Vector3(0.95 * Math.cos(a), 0.12 * Math.sin(i / 6), -0.95 * Math.sin(a))
    })
    kit.tube(arcPts, 0.045, kit.mat.plastic(palette.violet, 0.3), hand)
    const arcHead = kit.mesh(new THREE.ConeGeometry(0.12, 0.32, 18), kit.mat.plastic(palette.violet, 0.3), hand)
    const endA = -0.25 + 1.5 * Math.PI
    arcHead.position.set(0.95 * Math.cos(endA), 0.12 * Math.sin(40 / 6), -0.95 * Math.sin(endA))
    arcHead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-Math.sin(endA), 0, -Math.cos(endA)))
    const thumb = kit.arrow(palette.amber, { radius: 0.06, head: 0.36 })
    const handLabel = kit.label('', { kind: 'label' })

    // Field probe (Hall sensor) with B arrow
    const probe = kit.box(0.34, 0.2, 0.5, kit.mat.metal('#4a5260', 0.35))
    probe.name = 'probe'
    const probeTip = kit.sphere(0.07, kit.mat.glow(palette.amber))
    const bArrow = kit.arrow(palette.teal, { radius: 0.05, head: 0.3 })
    bArrow.group.name = 'probeField'
    const probeLabel = kit.label('', { kind: 'value' })
    const radial = kit.line(palette.steel, 1.3, { dashed: true, opacity: 0.8 })
    const q = new THREE.Quaternion()
    const Yax = new THREE.Vector3(0, 1, 0)
    let last: MagneticData | null = null
    kit.inspect(wire, () => ({ name: 'Wire', lines: last ? [`I = ${fmt(last.I, 2)} A`, `B(2 cm) = ${fmt(wireField(Math.abs(last.I), 0.02) * 1e6, 2)} μT`] : [] }))

    return {
      update({ data }, _values, opts) {
        last = data
        const { I, earth, show } = data
        // Needles
        spots.forEach(([x, y], i) => {
          const f = compassField(I, earth, x, y)
          const has = Math.hypot(f.bx, f.by) > 1e-9
          const ang = has ? Math.atan2(f.by, f.bx) : Math.PI / 2
          q.setFromAxisAngle(Yax, ang)
          const pos = M(x, y, 0.2)
          place(northHalf, i, pos, 1, q)
          place(southHalf, i, pos, 1, q)
          place(pivots, i, M(x, y, 0.08), 1)
          place(caps, i, M(x, y, 0.34), 1)
        })
        finish(northHalf, spots.length)
        finish(southHalf, spots.length)
        finish(pivots, spots.length)
        finish(caps, spots.length)

        // Current dots move along the wire with the conventional current.
        const n = 24
        const on = Math.abs(I) > 1e-3
        for (let i = 0; i < n; i++) {
          const z = ((((i / n) * (WIRE_TOP + 0.6) + data.flow * 0.12) % (WIRE_TOP + 0.6)) + (WIRE_TOP + 0.6)) % (WIRE_TOP + 0.6) - 0.6
          place(dots, i, M(0, 0, z), 0.05)
        }
        finish(dots, on ? n : 0)
        iLabel.show(on)
        const up = I >= 0
        iArrow.set(M(0.55, 0, up ? 4.4 : 6.0), M(0.55, 0, up ? 6.0 : 4.4))
        iArrow.group.visible = on
        iLabel.set(`I = ${fmt(Math.abs(I), 1)} A ${up ? '↑' : '↓'}`).at(M(1.4, 0, 5.2))

        // Rings
        const Bmax = wireField(Math.max(1e-6, Math.abs(I)), 0.014) * 1e6
        let nc = 0
        RINGS.forEach(([r, z], i) => {
          const B = wireField(Math.abs(I), r / 100) * 1e6
          rings[i].visible = show.rings > 0 && on
          ringMats[i].opacity = (0.25 + 0.7 * (B / Bmax)) * show.rings
          if (!rings[i].visible) return
          for (let j = 0; j < 4; j++) {
            const a = (j / 4) * Math.PI * 2 + i * 0.4
            const tang = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)).multiplyScalar(Math.sign(I) || 1)
            q.setFromUnitVectors(Yax, tang)
            place(cones, nc++, M(r * Math.cos(a), r * Math.sin(a), z), Math.max(0.001, show.rings), q)
          }
        })
        finish(cones, nc)
        bLabel.show(show.rings > 0.5 && on).set('B circles the wire').at(M(3.9, 0, 3.9))

        // Right-hand rule
        hand.visible = show.hand > 0 && on
        hand.scale.set(1, 1, up ? 1 : -1)
        thumb.set(M(0, 0, up ? 5.0 : 6.6), M(0, 0, up ? 6.6 : 5.0))
        thumb.group.visible = hand.visible
        handLabel.show(hand.visible).set(`right-hand rule: thumb ${up ? 'up' : 'down'} along I, fingers along B`).at(M(2.6, 0, 6.1))

        // Probe
        const P = data.probe
        const pOn = P !== null && show.probe > 0
        probe.visible = probeTip.visible = pOn
        probeLabel.show(pOn)
        if (pOn && P !== null) {
          probe.position.copy(M(P + 0.1, -0.45, 0.12))
          probeTip.position.copy(M(P, 0, 0.12))
          const B = wireField(Math.abs(I), P / 100) * 1e6
          const len = Math.min(3, 0.04 * B)
          const dir = M(0, Math.sign(I) || 1, 0).normalize()
          bArrow.set(M(P, 0, 0.5), M(P, 0, 0.5).add(dir.multiplyScalar(len)))
          probeLabel.set(`r = ${fmt(P, 1)} cm · B = ${fmt(B, 1)} μT`).at(M(P, -1.2, 1.0))
        }
        bArrow.group.visible = pOn && on
        radial.set(pOn && P !== null && opts.helpers ? [M(0, 0, 0.14), M(P, 0, 0.14)] : [])
      },
    }
  },
}

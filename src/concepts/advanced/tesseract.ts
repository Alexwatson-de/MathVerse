import * as THREE from 'three'
import { ease, keyframes, lerp, phase, sequence, stageIndex } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { CELLS, dist4, EDGES, FACES, PLANE_NAMES, PLANES, project, projectionScale, SLICE_NORMALS, sliceAt, vertices4, VERTICES, type Pose4, type V4 } from './lib/hypercube'
import { rodMatrix } from './lib/scene'

export type TesseractData = {
  pose: Pose4
  d: number
  c: number | null
  slice: number
  shift: number
  labels: { cubes: number }
}

const HALF_PI = Math.PI / 2
const Y0 = 2.45
const SCALE = 0.8
const EXHIBIT: [number, number, number] = [2.4, 2.45, 0]
const EXHIBIT_SCALE = 0.5
const SHIFT = 2.0

/** Name of a slice polytope from its vertex and face counts (family −1 = axis-aligned). */
export function sliceName(v: number, f: number, family: number) {
  if (v === 0) return 'nothing (the hyperplane misses the tesseract)'
  if (v === 4 && f === 4) return 'a tetrahedron'
  if (v === 6 && f === 8) return 'an octahedron'
  if (v === 8 && f === 6) return family === -1 ? 'a cube' : 'a box'
  if (v === 6 && f === 5) return 'a triangular prism'
  if (v === 12 && f === 8) return family === 1 ? 'a hexagonal prism' : 'a truncated tetrahedron'
  if (v < 4 || f < 4) return 'a degenerate (flat) section through a vertex, edge or face'
  return `a polyhedron with ${v} vertices and ${f} faces`
}

export function tesseractModel(values: Values) {
  const p1 = values.plane1 | 0,
    p2 = values.plane2 | 0
  const s1 = values.speed1,
    s2 = values.speed2,
    d0 = values.d
  const tn4 = SLICE_NORMALS[values.slice | 0] ?? SLICE_NORMALS[0]
  const family = values.slice | 0
  const h = tn4.n.reduce((a, x) => a + Math.abs(x), 0) / Math.hypot(...tn4.n)
  const stages = sequence([
    {
      id: 'square',
      label: 'Point → segment → square',
      duration: 5,
      simple: 'Start with a point. Drag it along one direction and it sweeps out a segment. Drag the segment along a new, perpendicular direction and it sweeps out a square.',
      math: 'Each extrusion doubles the vertices (1 → 2 → 4) and adds one edge per old vertex plus a copy of every old edge: a square has 4 vertices and 4 edges.',
      advanced: 'The n-cube is [−1, 1]ⁿ; its vertices are the sign vectors (±1, …, ±1). Extruding along a new axis takes the product with a segment: Qₙ₊₁ = Qₙ × [−1, 1].',
      tex: `\\textcolor{${palette.teal}}{[-1,1]^2}:\\quad V = 4,\\ E = 4`,
    },
    {
      id: 'cube',
      label: 'Square → cube',
      duration: 4,
      simple: 'Sweep the square along a third direction, out of its plane, and it traces a cube.',
      math: 'Cube: V = 2·4 = 8, E = 2·4 + 4 = 12, F = 2·1 + 4 = 6. The 4 new edges join each vertex to its copy.',
      advanced: 'In general Qₙ has 2ⁿ vertices and n·2ⁿ⁻¹ edges; the number of k-dimensional faces is C(n, k)·2ⁿ⁻ᵏ.',
      tex: `\\textcolor{${palette.teal}}{[-1,1]^3}:\\quad V = 8,\\ E = 12,\\ F = 6`,
    },
    {
      id: 'tesseract',
      label: 'Cube → tesseract (extrude along w)',
      duration: 5,
      simple: 'Now sweep the cube along a fourth direction, w, perpendicular to all three we know. We cannot point to it, so the picture uses perspective: the copy that is farther away in w looks smaller and sits inside.',
      math: 'Tesseract [−1,1]⁴: V = 2·8 = 16, E = 2·12 + 8 = 32, F = 2·6 + 12 = 24 squares, C = 2·1 + 6 = 8 cubic cells. Every edge has length 2.',
      advanced: 'What you see is the shadow of the 4D object: the 4D→3D perspective (x, y, z)·d/(d − w) shrinks the w = −1 cube and enlarges the w = +1 cube. Edge colours encode w (blue = negative, amber = positive). Euler: V − E + F − C = 16 − 32 + 24 − 8 = 0.',
      tex: `\\textcolor{${palette.amber}}{[-1,1]^4}:\\quad V=16,\\ E=32,\\ F=24,\\ C=8`,
    },
    {
      id: 'projection',
      label: 'Two projections, not a direct view',
      duration: 6,
      simple: 'We never see the 4D object itself. First it is projected into 3D (like a shadow), then your screen projects that 3D model into 2D. Moving the 4D eye farther away makes the two cubes more alike; moving it closer exaggerates them.',
      math: `4D → 3D: P(x, y, z, w) = (x, y, z)·d/(d − w) with the 4D eye at w = d (here d animates around ${fmt(d0, 2)}). 3D → 2D: the camera's ordinary perspective. Two projections, two losses of information.`,
      advanced: 'A projection cannot preserve lengths or angles: all 32 edges have length 2 in 4D, but their projected lengths differ. Straight lines stay straight (projective maps preserve collinearity), but parallelism and right angles do not survive. The cubes appear distorted into frusta for the same reason.',
      tex: `P(x,y,z,w) = \\frac{\\textcolor{${palette.amber}}{d}}{\\textcolor{${palette.amber}}{d} - w}\\,(x,\\,y,\\,z)`,
    },
    {
      id: 'rotate',
      label: `Rotation in the ${PLANE_NAMES[p1]}-plane`,
      duration: 8,
      simple: 'A 4D rotation turns the object in a plane that mixes an ordinary direction with w. In the shadow, the inner cube swells and slides outward while the outer one shrinks inward: the tesseract seems to turn inside out, although it is perfectly rigid in 4D.',
      math: `Rotation in the ${PLANE_NAMES[p1]}-plane by θ = ${fmt(s1, 2)}·t rad: the two coordinates mix as (a, b) → (a cos θ − b sin θ, a sin θ + b cos θ); the other two are untouched.`,
      advanced: 'In 4D, rotations fix a plane rather than an axis: an xw-rotation leaves the yz-plane pointwise fixed. 4D lengths are preserved exactly (every edge stays 2), so all the apparent deformation is created by the projection.',
      tex: `\\begin{pmatrix}a'\\\\ b'\\end{pmatrix} = \\begin{pmatrix}\\cos\\theta & -\\sin\\theta\\\\ \\sin\\theta & \\cos\\theta\\end{pmatrix}\\begin{pmatrix}a\\\\ b\\end{pmatrix},\\quad (a,b) = \\textcolor{${palette.amber}}{(${PLANE_NAMES[p1][0]},${PLANE_NAMES[p1][1]})}`,
    },
    {
      id: 'double',
      label: 'Double rotation',
      duration: 6,
      simple: `A second rotation in the ${PLANE_NAMES[p2]}-plane is added. In 4D two independent rotations can happen at once, something with no counterpart in 3D.`,
      math: `R = R_${PLANE_NAMES[p2]}(θ₂)·R_${PLANE_NAMES[p1]}(θ₁) with θ₂ = ${fmt(s2, 2)}·t. ${(PLANES[p1].some((x) => PLANES[p2].includes(x)) ? 'These planes share an axis, so the product is again a rotation in a single (tilted) plane.' : 'These planes are completely orthogonal, so the two rotations commute: a genuine double rotation.')}`,
      advanced: 'Every rotation of ℝ⁴ is a double rotation in two orthogonal planes (with angles α, β). When α = ±β it is isoclinic; isoclinic rotations give the Clifford parallels of the 3-sphere and the Hopf fibration.',
      tex: `R = \\textcolor{${palette.violet}}{R_{${PLANE_NAMES[p2]}}(\\theta_2)}\\,\\textcolor{${palette.amber}}{R_{${PLANE_NAMES[p1]}}(\\theta_1)}`,
    },
    {
      id: 'slice',
      label: 'Cross-section w = c',
      duration: 7,
      view: 'slice',
      simple: 'Instead of a shadow, take a slice: keep only the points with w equal to some number c. A 3D slice of a 4D object is something we can hold. For the upright tesseract, every slice is a full cube that appears at c = −1 and vanishes at c = +1.',
      math: 'Slice = {x ∈ [−1,1]⁴ : w = c} = [−1,1]³ × {c} for |c| ≤ 1: a cube of volume 8. Glowing dots mark where the hyperplane cuts the edges in the projection.',
      advanced: 'A Flatlander watching a cube pass through their plane sees a square appear, persist and vanish. Here we are the Flatlanders of 4D. The slice exhibit on the right is drawn in its own true 3D coordinates; the teal cells inside the projection are the same slice seen through the projection.',
      tex: `\\{\\,\\mathbf x \\in [-1,1]^4 : \\textcolor{${palette.teal}}{w = c}\\,\\} = [-1,1]^3`,
    },
    {
      id: 'tilted',
      label: 'Tilted slices: polyhedra',
      duration: 8,
      view: 'slice',
      simple: `Tilt the tesseract (${tn4.name.split(':')[0].toLowerCase()}) and slice again. Now the cross-sections change shape as c moves: ${values.slice === 0 ? 'a tetrahedron grows, gets its corners cut off, becomes an octahedron in the middle, and shrinks back to a tetrahedron' : values.slice === 1 ? 'triangular prisms grow into hexagonal prisms and back' : 'boxes grow wider and then narrower'}.`,
      math: `The hyperplane is n·x = c with n = ${tn4.name.split(': ')[1]}; c runs from −${fmt(h, 3)} to ${fmt(h, 3)}. Each face of the slice is the section of one of the 8 cubic cells.`,
      advanced: 'The slices of a convex polytope are convex polytopes; their combinatorial type changes only when the hyperplane passes a vertex. The vertex-first family (n ∝ (1,1,1,1)) passes 1, 4, 6, 4, 1 vertices at c = −2, −1, 0, 1, 2 (binomial coefficients), with the octahedron at c = 0. The volume readout is measured from the generated polyhedron.',
      tex: `\\{\\,\\mathbf x\\in[-1,1]^4 : \\textcolor{${palette.teal}}{\\hat{\\mathbf n}\\cdot\\mathbf x = c}\\,\\},\\quad \\hat{\\mathbf n} \\propto ${tn4.tex}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const sq = S.square.start,
    cu = S.cube.start,
    te = S.tesseract.start
  const extrude = (t: number): V4 => [ease.inOut(phase(t, sq + 0.6, sq + 2.1)), ease.inOut(phase(t, sq + 2.6, sq + 4.2)), ease.inOut(phase(t, cu + 0.4, cu + 2.9)), ease.inOut(phase(t, te + 0.5, te + 3.4))]
  const A1 = s1 * (S.slice.start - S.rotate.start)
  const A2 = s2 * (S.slice.start - S.double.start)
  const back = (t: number) => ease.inOut(phase(t, S.slice.start, S.slice.start + 1.3))
  const angle1 = (t: number) => (t < S.rotate.start ? 0 : t < S.slice.start ? s1 * (t - S.rotate.start) : lerp(A1, Math.round(A1 / HALF_PI) * HALF_PI, back(t)))
  const angle2 = (t: number) => (t < S.double.start ? 0 : t < S.slice.start ? s2 * (t - S.double.start) : lerp(A2, Math.round(A2 / HALF_PI) * HALF_PI, back(t)))
  const ps = S.projection.start
  const dAt = (t: number) =>
    keyframes(
      [
        [ps + 0.3, d0],
        [ps + 2.0, Math.min(8, d0 + 2.6)],
        [ps + 3.9, Math.max(2.5, d0 - 0.6)],
        [S.projection.end - 0.3, d0],
      ],
      t,
    )
  const sl = S.slice,
    ti = S.tilted
  const cAt = (t: number): number | null => {
    if (t < sl.start + 1.3) return null
    if (t < ti.start)
      return keyframes(
        [
          [sl.start + 1.4, -1.25],
          [sl.start + 3.4, 0],
          [sl.start + 4.4, 0],
          [sl.end - 0.4, 1.25],
        ],
        t,
      )
    // Sweep through the whole family, pausing at the centre section (c = 0).
    const mid = (ti.start + 2.2 + ti.end - 0.5) / 2
    return keyframes(
      [
        [ti.start, 1.25],
        [ti.start + 2.2, -h - 0.02],
        [mid - 0.5, 0],
        [mid + 0.5, 0],
        [ti.end - 0.5, h + 0.02],
      ],
      t,
      ease.smooth,
    )
  }
  const tiltK = (t: number) => ease.inOut(phase(t, ti.start, ti.start + 2))
  const poseAt = (t: number): Pose4 => ({ extrude: extrude(t), plane1: p1, angle1: angle1(t), plane2: p2, angle2: angle2(t), tiltN: tn4.n, tilt: tiltK(t) })
  const ts = Array.from({ length: 241 }, (_, i) => (S.tilted.end * i) / 240)
  return {
    duration: S.tilted.end,
    stages,
    charts: [
      {
        title: 'w-depth of the vertices',
        xLabel: 't (s)',
        series: [
          { label: 'max w', color: palette.amber, points: ts.map((t) => [t, Math.max(...vertices4(poseAt(t)).map((v) => v[3]))] as [number, number]) },
          { label: 'min w', color: palette.blue, points: ts.map((t) => [t, Math.min(...vertices4(poseAt(t)).map((v) => v[3]))] as [number, number]) },
          { label: 'slice c', color: palette.teal, points: ts.map((t) => [t, cAt(t) ?? NaN] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const pose = poseAt(t)
      const verts = vertices4(pose)
      const d = dAt(t)
      const c = cAt(t)
      const stage = stages[stageIndex(stages, t)].id
      const lens = EDGES.map(([a, b]) => dist4(verts[a], verts[b]))
      const ws = verts.map((v) => v[3])
      const wMin = Math.min(...ws),
        wMax = Math.max(...ws)
      const built = pose.extrude.every((e) => e > 0.999)
      const values: Readout[] = [
        { label: 'Vertices V', value: VERTICES.length, kind: 'exact' },
        { label: 'Edges E', value: EDGES.length, kind: 'exact' },
        { label: 'Square faces F', value: FACES.length, kind: 'exact' },
        { label: 'Cubic cells C', value: CELLS.length, kind: 'exact' },
        { label: 'V − E + F − C', value: VERTICES.length - EDGES.length + FACES.length - CELLS.length, kind: 'exact' },
        { label: `θ₁ (${PLANE_NAMES[p1]}-plane)`, value: (pose.angle1 * 180) / Math.PI, unit: '°', kind: 'model', digits: 1, emphasis: stage === 'rotate' },
        { label: `θ₂ (${PLANE_NAMES[p2]}-plane)`, value: (pose.angle2 * 180) / Math.PI, unit: '°', kind: 'model', digits: 1, emphasis: stage === 'double' },
        { label: '4D eye distance d', value: d, kind: 'model', digits: 2, emphasis: stage === 'projection' },
        { label: '4D edge lengths', value: built ? `${fmt(Math.min(...lens), 6)} … ${fmt(Math.max(...lens), 6)}` : 'building', kind: 'exact' },
        { label: 'w of vertices', value: `${fmt(wMin, 3)} … ${fmt(wMax, 3)}`, kind: 'exact' },
        { label: 'Scale d/(d−w)', value: `${fmt(projectionScale(wMin, d), 3)} … ${fmt(projectionScale(wMax, d), 3)}`, kind: 'exact' },
      ]
      let tex = `P(\\mathbf v) = \\frac{${tn(d, 2)}}{${tn(d, 2)} - w}\\,(x,y,z)`
      let note = 'A 3D model of a projection of a 4D object (then drawn on your 2D screen).'
      const n = pose.extrude.filter((e) => e > 0.999).length
      if (stage === 'square' || stage === 'cube') {
        note = ['A single point: a 0-cube.', 'Extruding the point gives a segment (1-cube).', 'Extruding the segment gives a square (2-cube).', 'Extruding the square gives a cube (3-cube).'][Math.min(3, n)]
        tex = `[-1,1]^{${Math.max(0, n)}}:\\ V = ${2 ** n}`
      } else if (stage === 'tesseract') {
        note = built ? 'Tesseract: 16 vertices, 32 edges, 24 squares, 8 cubes. The small cube is w = −1, the large one w = +1.' : 'The cube is being swept along w: its copy moves away from us in the fourth direction and shrinks in perspective.'
        tex = `\\text{inner } w=-1:\\ \\times${tn(projectionScale(-1, d), 3)},\\quad \\text{outer } w=+1:\\ \\times${tn(projectionScale(1, d), 3)}`
      } else if (stage === 'projection') {
        note = `4D eye at w = ${fmt(d, 2)}: the w = −1 cube is scaled by ${fmt(projectionScale(-1, d), 3)}, the w = +1 cube by ${fmt(projectionScale(1, d), 3)}.`
      } else if (stage === 'rotate' || stage === 'double') {
        tex = `\\theta_1 = ${tn((pose.angle1 * 180) / Math.PI, 1)}^\\circ${stage === 'double' ? `,\\ \\theta_2 = ${tn((pose.angle2 * 180) / Math.PI, 1)}^\\circ` : ''},\\quad |\\mathbf v_i - \\mathbf v_j| = 2`
        note = `Rotating in the ${PLANE_NAMES[p1]}-plane${stage === 'double' ? ` and the ${PLANE_NAMES[p2]}-plane` : ''}: every edge is still exactly 2 long in 4D; only the shadow distorts.`
      }
      if (c !== null) {
        const s = sliceAt(verts, c)
        values.push(
          { label: 'Slice level c', value: c, kind: 'model', digits: 3, emphasis: true },
          { label: 'Slice vertices / faces', value: `${s.points.length} / ${s.faces.length}`, kind: 'measured' },
          { label: 'Slice volume', value: s.volume, kind: 'measured', digits: 4 },
        )
        if (stage === 'slice') values.push({ label: 'Cube slice volume (|c| < 1)', value: Math.abs(c) < 1 ? 8 : 0, kind: 'exact' })
        tex = stage === 'slice' ? `w = ${tn(c, 3)}:\\ ${Math.abs(c) <= 1 ? '[-1,1]^3' : '\\varnothing'}` : `\\hat{\\mathbf n}\\cdot\\mathbf x = ${tn(c, 3)}`
        note = `Slice at c = ${fmt(c, 2)}: ${sliceName(s.points.length, s.faces.length, stage === 'slice' ? -1 : family)}${s.volume > 0 ? `, volume ${fmt(s.volume, 3)}` : ''}.`
      }
      const data: TesseractData = {
        pose,
        d,
        c,
        slice: ease.out(phase(t, S.slice.start + 0.6, S.slice.start + 1.6)),
        shift: ease.inOut(phase(t, S.slice.start, S.slice.start + 1.3)),
        labels: { cubes: stage === 'tesseract' || stage === 'projection' ? ease.out(phase(t, te + 3.2, te + 3.8)) : 0 },
      }
      return { values, tex, note, data }
    },
  }
}

export const tesseract: Concept<TesseractData> = {
  id: 'tesseract',
  title: 'The tesseract: a 4D hypercube',
  category: 'Advanced Mathematical Concepts',
  difficulty: 'Advanced',
  dimension: '4D projection',
  kind: 'Construction',
  objective: 'Build the 4D hypercube by repeated extrusion, rotate it in 4D planes, and understand its pictures as projections and cross-sections rather than direct views.',
  summary: 'A square becomes a cube and then a tesseract; 4D rotations seen through a 4D→3D perspective projection turn it apparently inside out, and hyperplane slices give cubes, tetrahedra and octahedra.',
  formula: 'P(x,y,z,w) = \\frac{d}{d-w}(x,y,z),\\qquad V-E+F-C = 16-32+24-8 = 0',
  expected: [
    '16 vertices (±1)⁴ and 32 edges, each of length 2 in 4D, before and after any rotation.',
    'The projected position of every vertex is (x, y, z)·d/(d − w).',
    'The slice w = c (|c| < 1) of the upright tesseract is a cube of volume 8.',
    'The vertex-first slice at c = 0 is an octahedron; near c = ±2 it is a small tetrahedron.',
  ],
  related: ['vector-field', 'solids-lab'],
  keywords: ['tesseract', 'hypercube', '4d', 'four dimensions', 'fourth dimension', '4d rotation', 'projection', 'cross section', 'slice', 'polytope', 'hyperplane', 'double rotation', 'flatland', 'euler characteristic', 'higher dimensions'],
  params: [
    { key: 'plane1', label: 'First rotation plane', min: 0, max: 5, step: 1, value: 0, options: PLANE_NAMES.map((p) => p + '-plane'), group: '4D rotation' },
    { key: 'speed1', label: 'First angular speed', min: 0.1, max: 1.5, step: 0.05, value: 0.6, unit: 'rad/s', group: '4D rotation' },
    { key: 'plane2', label: 'Second rotation plane', min: 0, max: 5, step: 1, value: 5, options: PLANE_NAMES.map((p) => p + '-plane'), group: '4D rotation' },
    { key: 'speed2', label: 'Second angular speed', min: 0, max: 1.5, step: 0.05, value: 0.45, unit: 'rad/s', group: '4D rotation' },
    { key: 'd', label: '4D eye distance d', min: 2.5, max: 8, step: 0.1, value: 3.2, group: 'Projection' },
    { key: 'slice', label: 'Tilted slice direction', min: 0, max: 2, step: 1, value: 0, options: SLICE_NORMALS.map((s) => s.name), group: 'Cross-section' },
  ],
  views: {
    default: { position: [4.6, 4.6, 7.4], target: [0, 2.3, 0] },
    slice: { position: [0.5, 4.9, 12.2], target: [0.2, 2.3, 0] },
    front: { position: [0, 2.45, 8.6], target: [0, 2.45, 0] },
  },
  environment: { ground: 0, radius: 6 },
  model: tesseractModel,
  scene(kit) {
    const tess = kit.add(new THREE.Group())
    tess.name = 'tesseract'
    tess.scale.setScalar(SCALE)
    const edgeMat = kit.mat.fresh('#ffffff', { roughness: 0.25, clearcoat: 0.8, metalness: 0.1 })
    const edges = kit.instanced('cylinder', edgeMat, EDGES.length, tess)
    edges.name = 'edges'
    const verts = kit.instanced('sphere', kit.mat.fresh('#ffffff', { roughness: 0.2, clearcoat: 1, metalness: 0.2 }), 16, tess)
    verts.name = 'vertices'
    // Translucent squares, coloured by w.
    const faceGeom = kit.track(new THREE.BufferGeometry())
    faceGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FACES.length * 6 * 3), 3))
    faceGeom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(FACES.length * 6 * 3), 3))
    const faceMat = kit.mat.fresh('#ffffff', { vertexColors: true, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, roughness: 0.2 })
    const faces = kit.mesh(faceGeom, faceMat, tess)
    faces.castShadow = false
    faces.name = 'faces'
    // Slice seen inside the projection.
    const cap = 8 * 4 * 3
    const mkPoly = (parent: THREE.Object3D, mat: THREE.Material, name: string) => {
      const g = kit.track(new THREE.BufferGeometry())
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3))
      const m = kit.mesh(g, mat, parent)
      m.name = name
      m.castShadow = false
      return m
    }
    const cutMat = kit.mat.fresh(palette.teal, { transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.3 })
    const cutPoly = mkPoly(tess, cutMat, 'projectedSlice')
    const cutDots = kit.instanced('sphere', kit.mat.glow('#d9fff4'), 32, tess)
    cutDots.name = 'cutPoints'
    // True 3D slice exhibit on a pedestal.
    const exhibit = kit.add(new THREE.Group())
    exhibit.name = 'sliceExhibit'
    exhibit.position.set(...EXHIBIT)
    const sliceMat = kit.mat.fresh(palette.teal, { transparent: true, opacity: 0.55, roughness: 0.12, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false })
    const slicePoly = mkPoly(exhibit, sliceMat, 'slicePolyhedron')
    const sliceEdges = kit.instanced('cylinder', kit.mat.fresh('#e9fffa', { emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.5, roughness: 0.3 }), 48, exhibit)
    sliceEdges.name = 'sliceEdges'
    const sliceDots = kit.instanced('sphere', kit.mat.plastic('#ffffff', 0.2), 32, exhibit)
    const pedestal = kit.add(new THREE.Group())
    const column = kit.mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.0, 40), kit.mat.metal('#4a5260', 0.35), pedestal)
    column.position.y = 0.5
    const plate = kit.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 48), kit.mat.glass('#9fc6ff', 0.35), pedestal)
    plate.position.y = 1.025
    pedestal.position.set(EXHIBIT[0], 0, EXHIBIT[2])
    const innerLabel = kit.label('inner cube: w = −1', { kind: 'label' })
    const outerLabel = kit.label('outer cube: w = +1', { kind: 'label' })
    const projLabel = kit.label('3D projection of the 4D tesseract', { kind: 'note' })
    const sliceLabel = kit.label('', { kind: 'note' })
    const legend = kit.label('edge colour = w: blue −, teal 0, amber +', { kind: 'label' })
    kit.inspect(edges, () => ({ name: 'Tesseract edges', lines: ['32 edges, each of length 2 in 4D', 'Colour: w-coordinate (blue negative, amber positive)', 'Thickness ∝ perspective factor d/(d − w)'] }))

    const m4 = new THREE.Matrix4()
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      one = new THREE.Quaternion()
    const col = new THREE.Color(),
      col2 = new THREE.Color()
    const stops = ['#3d6bff', '#4ce7c2', '#ffb369', '#ff779e']
    const wColor = (w: number, out: THREE.Color) => {
      const x = Math.max(0, Math.min(1, (w + 1.6) / 3.2)) * (stops.length - 1)
      const i = Math.min(stops.length - 2, Math.floor(x))
      return out.set(stops[i]).lerp(col2.set(stops[i + 1]), x - i)
    }

    return {
      update({ data }, _v, opts) {
        const v4 = vertices4(data.pose)
        const P = v4.map((v) => project(v, data.d))
        const k = v4.map((v) => projectionScale(v[3], data.d))
        tess.position.set(-SHIFT * data.shift, Y0, 0)
        EDGES.forEach(([i, j], e) => {
          a.set(...P[i])
          b.set(...P[j])
          edges.setMatrixAt(e, rodMatrix(m4, a, b, 0.032 * Math.sqrt((k[i] + k[j]) / 2)))
          edges.setColorAt(e, wColor((v4[i][3] + v4[j][3]) / 2, col))
        })
        edges.count = EDGES.length
        edges.instanceMatrix.needsUpdate = true
        if (edges.instanceColor) edges.instanceColor.needsUpdate = true
        v4.forEach((v, i) => {
          verts.setMatrixAt(i, m4.compose(a.set(...P[i]), one, sc.setScalar(0.075 * k[i])))
          verts.setColorAt(i, wColor(v[3], col))
        })
        verts.count = 16
        verts.instanceMatrix.needsUpdate = true
        if (verts.instanceColor) verts.instanceColor.needsUpdate = true
        const fp = faceGeom.attributes.position as THREE.BufferAttribute,
          fc = faceGeom.attributes.color as THREE.BufferAttribute
        let o = 0
        for (const f of FACES)
          for (const idx of [f[0], f[1], f[2], f[0], f[2], f[3]]) {
            fp.setXYZ(o, ...P[idx])
            wColor(v4[idx][3], col)
            fc.setXYZ(o++, col.r, col.g, col.b)
          }
        fp.needsUpdate = fc.needsUpdate = true
        faceGeom.computeVertexNormals()
        faceGeom.computeBoundingSphere()
        faceMat.opacity = 0.1 * (1 - 0.6 * data.slice)

        // Slice: cut points and cells inside the projection, true shape on the pedestal.
        const s = data.c === null ? null : sliceAt(v4, data.c)
        const fill = (mesh: THREE.Mesh, pts: [number, number, number][]) => {
          const pos = mesh.geometry.attributes.position as THREE.BufferAttribute
          let n = 0
          if (s)
            for (const f of s.faces)
              for (let q = 1; q + 1 < f.length && n + 3 <= cap; q++)
                for (const id of [f[0], f[q], f[q + 1]]) pos.setXYZ(n++, ...pts[id])
          pos.needsUpdate = true
          mesh.geometry.setDrawRange(0, n)
          mesh.geometry.computeVertexNormals()
          mesh.geometry.computeBoundingSphere()
          mesh.visible = n > 0
        }
        const projected = s ? s.points4.map((p) => project(p, data.d)) : []
        fill(cutPoly, projected)
        cutMat.opacity = 0.32 * data.slice
        for (let i = 0; i < 32; i++) {
          if (s && i < projected.length) cutDots.setMatrixAt(i, m4.compose(a.set(...projected[i]), one, sc.setScalar(0.06)))
          else cutDots.setMatrixAt(i, m4.makeScale(0, 0, 0))
        }
        cutDots.count = 32
        cutDots.instanceMatrix.needsUpdate = true
        cutDots.visible = !!s && s.points.length > 0

        exhibit.visible = pedestal.visible = data.slice > 0
        exhibit.scale.setScalar(EXHIBIT_SCALE * Math.max(0.001, data.slice))
        exhibit.position.set(...EXHIBIT)
        fill(slicePoly, s ? s.points : [])
        const segs: [number, number][] = []
        if (s)
          for (const f of s.faces)
            for (let q = 0; q < f.length; q++) {
              const e: [number, number] = [Math.min(f[q], f[(q + 1) % f.length]), Math.max(f[q], f[(q + 1) % f.length])]
              if (!segs.some((x) => x[0] === e[0] && x[1] === e[1])) segs.push(e)
            }
        for (let i = 0; i < 48; i++) {
          if (s && i < segs.length) sliceEdges.setMatrixAt(i, rodMatrix(m4, a.set(...s.points[segs[i][0]]), b.set(...s.points[segs[i][1]]), 0.035))
          else sliceEdges.setMatrixAt(i, m4.makeScale(0, 0, 0))
        }
        sliceEdges.count = 48
        sliceEdges.instanceMatrix.needsUpdate = true
        for (let i = 0; i < 32; i++) {
          if (s && i < s.points.length) sliceDots.setMatrixAt(i, m4.compose(a.set(...s.points[i]), one, sc.setScalar(0.07)))
          else sliceDots.setMatrixAt(i, m4.makeScale(0, 0, 0))
        }
        sliceDots.count = 32
        sliceDots.instanceMatrix.needsUpdate = true

        // Labels.
        const L = data.labels.cubes
        const innerTop = project([-1, 1, 1, -1], data.d)
        const outerTop = project([1, 1, 1, 1], data.d)
        innerLabel.show(L > 0.5).at(a.set(innerTop[0] * SCALE, Y0 + innerTop[1] * SCALE + 0.15, innerTop[2] * SCALE).clone())
        outerLabel.show(L > 0.5).at(a.set(outerTop[0] * SCALE + 0.1, Y0 + outerTop[1] * SCALE + 0.25, outerTop[2] * SCALE).clone())
        // Captions: under the projection (clear of the equation overlay) and above the slice exhibit.
        projLabel.show(data.slice > 0.5).at(new THREE.Vector3(-SHIFT * data.shift, 0.15, 0))
        sliceLabel
          .show(data.slice > 0.5 && !!s)
          .set(data.c === null ? '' : `true 3D slice at c = ${fmt(data.c, 2)}`)
          .at(new THREE.Vector3(EXHIBIT[0], EXHIBIT[1] + 1.3, 0))
        // Legend beside the object (clear of the bottom caption and the top-left equation overlay).
        legend.show(opts.helpers && data.pose.extrude[3] > 0.5 && data.slice < 0.5).at(new THREE.Vector3(-2.6, 0.2, 0))
      },
    }
  },
}

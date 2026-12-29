import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import type { Concept, Readout, Values } from '../types'
import { fmt } from '../types'
import { blend3, clean, col3, cross3, det3, dot3, inv3, meshVolume, mul3, norm3, rank3, rotX, rotZ, sub3, texMat3, texNum, texVec, txtMat3, txtNum, txtVec, unit3, type Mat3, type Vec3 } from './la'
import { Deform, LA, Poly, Rods, S, arcPoints, boxTris, colorMix, merge, plate, softSign } from './draw'

export const PRESETS_3D = ['Rotation about z', 'Rotation about x', 'Scaling', 'Reflection (x → −x)', 'Shear (x += s·z)', 'Custom'] as const
const FLOOR = -2.2

/** The 12 outward-oriented triangles of the unit cube [0,1]³ (pure data for the volume measurement). */
export const CUBE_TRIS: Vec3[][] = (() => {
  const c = (i: number): Vec3 => [i & 1, (i >> 1) & 1, (i >> 2) & 1]
  const quads = [
    [0, 2, 3, 1], // z = 0 (normal −z)
    [4, 5, 7, 6], // z = 1
    [0, 1, 5, 4], // y = 0
    [2, 6, 7, 3], // y = 1
    [0, 4, 6, 2], // x = 0
    [1, 3, 7, 5], // x = 1
  ]
  return quads.flatMap(([a, b, d, e]) => [
    [c(a), c(b), c(d)],
    [c(a), c(d), c(e)],
  ])
})()
/** Volume of the drawn image of the unit cube: divergence theorem over its transformed triangles. */
export function measuredVolume(M: Mat3) {
  const flat = CUBE_TRIS.flatMap((tri) => tri.flatMap((p) => mul3(M, p)))
  return clean(Math.abs(meshVolume(flat)))
}

type Rot = { axis: 'z' | 'x'; angle: number }
export function presetMatrix3(v: Values): { A: Mat3; name: string; rotation: Rot | null; detail: string } {
  const th = (v.theta * Math.PI) / 180
  switch (v.preset) {
    case 0:
      return { A: rotZ(th), name: `Rotation about z by ${txtNum(v.theta)}°`, rotation: { axis: 'z', angle: th }, detail: 'Columns (cos θ, sin θ, 0), (−sin θ, cos θ, 0), (0, 0, 1): the z-axis is fixed, lengths and volumes are preserved, det = 1.' }
    case 1:
      return { A: rotX(th), name: `Rotation about x by ${txtNum(v.theta)}°`, rotation: { axis: 'x', angle: th }, detail: 'Columns (1, 0, 0), (0, cos θ, sin θ), (0, −sin θ, cos θ): the x-axis is fixed and the yz-plane turns; det = 1.' }
    case 2:
      return { A: [v.sx, 0, 0, 0, v.sy, 0, 0, 0, v.sz], name: `Scaling (${txtNum(v.sx)}, ${txtNum(v.sy)}, ${txtNum(v.sz)})`, rotation: null, detail: `Each axis is scaled independently; det = sx·sy·sz = ${txtNum(v.sx * v.sy * v.sz)}.` }
    case 3:
      return { A: [-1, 0, 0, 0, 1, 0, 0, 0, 1], name: 'Reflection in the yz-plane', rotation: null, detail: 'x ↦ −x: the mirror is the yz-plane. Volumes are kept but det = −1, so a right-handed triad becomes left-handed and the F is mirrored.' }
    case 4:
      return { A: [1, 0, v.s, 0, 1, 0, 0, 0, 1], name: `Shear x += ${txtNum(v.s)}·z`, rotation: null, detail: 'Horizontal layers slide sideways in proportion to their height, like a deck of cards; det = 1, so volume is unchanged.' }
    default:
      return { A: [v.a11, v.a12, v.a13, v.a21, v.a22, v.a23, v.a31, v.a32, v.a33], name: 'Custom', rotation: null, detail: 'Custom entries: each column is the image of one basis vector.' }
  }
}
export const path3 = (A: Mat3, r: Rot | null, u: number): Mat3 => (r ? (r.axis === 'z' ? rotZ(r.angle * u) : rotX(r.angle * u)) : blend3(A, u))

export type Matrix3Data = {
  A: Mat3
  M: Mat3
  u: number
  detM: number
  appear: number
  basis: number
  targets: number
  volume: number
  orient: number
  lattice: number
}

const F_AT: Vec3 = [1.45, -1.6, -1.2]
const LAT = [-1, 0, 1]

export function matrix3dModel(values: Values) {
  const { A, name, rotation, detail } = presetMatrix3(values)
  const det = det3(A)
  const singular = Math.abs(det) < 1e-9
  const rank = rank3(A)
  const inv = inv3(A)
  const cols = [0, 1, 2].map((j) => col3(A, j))
  const orient = singular ? 'collapse' : det > 0 ? 'keep' : 'flip'
  const presetLabel = rotation ? `R${rotation.axis}(${txtNum(values.theta)}°)` : (PRESETS_3D[values.preset] ?? 'Custom')
  const I = `\\textcolor{${LA.i}}`,
    J = `\\textcolor{${LA.j}}`,
    K = `\\textcolor{${LA.k}}`,
    Am = `\\textcolor{${LA.amber}}`
  const stages = sequence([
    {
      id: 'space',
      label: 'Space, a cube and a lattice',
      duration: 3,
      simple: 'Three axes, a glass unit cube, a lattice of points joined by thin bars, and a letter F built from blocks. The red, green and blue arrows are the basis vectors î, ĵ, k̂.',
      math: 'Every point is x·î + y·ĵ + z·k̂ with î = (1,0,0), ĵ = (0,1,0), k̂ = (0,0,1). The glass cube [0,1]³ has volume 1; the lattice holds the integer points of [−1, 1]³.',
      advanced: 'A 3×3 matrix defines the linear map x ↦ Ax of ℝ³. It is determined by the images of the three basis vectors, and it always fixes the origin.',
      tex: `${I}{\\hat\\imath}=${texVec([1, 0, 0])},\\ ${J}{\\hat\\jmath}=${texVec([0, 1, 0])},\\ ${K}{\\hat k}=${texVec([0, 0, 1])}`,
    },
    {
      id: 'columns',
      label: 'Columns: where î, ĵ, k̂ land',
      duration: 3.5,
      simple: 'The three columns of the matrix are three destinations: one for each basis arrow. The faint arrows show where î, ĵ and k̂ are going to end up.',
      math: `A = ${txtMat3(A)}: Aî = ${txtVec(cols[0])}, Aĵ = ${txtVec(cols[1])}, Ak̂ = ${txtVec(cols[2])}.`,
      advanced: `A(x, y, z) = x·c₁ + y·c₂ + z·c₃ where cⱼ is column j. ${name}: ${detail}`,
      tex: `A = \\begin{bmatrix}${I}{a_{11}} & ${J}{a_{12}} & ${K}{a_{13}}\\\\ ${I}{a_{21}} & ${J}{a_{22}} & ${K}{a_{23}}\\\\ ${I}{a_{31}} & ${J}{a_{32}} & ${K}{a_{33}}\\end{bmatrix}`,
    },
    {
      id: 'transform',
      label: 'Transform space continuously',
      duration: 7,
      simple: 'All of space now moves at once. The cube becomes a slanted box, lattice bars stay straight and evenly spaced, and the origin stays where it is.',
      math: rotation
        ? `For a rotation the angle is interpolated: M(t) = R_${rotation.axis}(t·θ) with θ = ${txtNum(values.theta)}°. Every frame is a genuine rotation, so the cube never changes shape.`
        : 'Between start and end we draw M(t) = (1 − t)I + tA, so each point moves on the straight segment from x to Ax.',
      advanced: rotation
        ? 'Blending (1 − t)I + tR linearly would shrink and distort the cube mid-way (it is not orthogonal), so rotation presets interpolate the angle, keeping det M(t) = 1 and all lengths.'
        : 'det M(t) is a cubic polynomial in t. If det A < 0 it must cross 0 for some t in (0, 1): the space is momentarily flattened, which is the only way a continuous deformation can reverse orientation.',
      tex: rotation ? `M(${Am}{t}) = R_${rotation.axis}(${Am}{t}\\,\\theta)` : `M(${Am}{t}) = (1-${Am}{t})\\,I + ${Am}{t}\\,A`,
    },
    {
      id: 'volume',
      label: 'Volume scales by |det A|',
      duration: 5,
      view: 'volume',
      simple: 'The cube became a parallelepiped. Its volume is the factor by which every volume in space is multiplied — the F, the lattice cells, everything.',
      math: `Volume = base area × height = |(Aî × Aĵ) · Ak̂| = |det A| = ${txtNum(Math.abs(det), 4)}. The measured value sums signed tetrahedra over the drawn faces.`,
      advanced: 'det A = c₁ · (c₂ × c₃), the scalar triple product of the columns. Expanding along the first row gives a₁₁(a₂₂a₃₃ − a₂₃a₃₂) − a₁₂(a₂₁a₃₃ − a₂₃a₃₁) + a₁₃(a₂₁a₃₂ − a₂₂a₃₁).',
      tex: `\\text{volume} = ${Am}{|\\det A|} = |\\,${I}{\\mathbf c_1}\\cdot(${J}{\\mathbf c_2}\\times ${K}{\\mathbf c_3})\\,|`,
    },
    {
      id: 'orientation',
      label: orient === 'keep' ? 'Right-handed stays right-handed' : orient === 'flip' ? 'Handedness reversed' : 'Space flattened: det A = 0',
      duration: 4.5,
      simple:
        orient === 'keep'
          ? 'Curl the fingers of your right hand from Aî to Aĵ: your thumb (yellow arrow) points to the same side as Ak̂. The F still reads normally.'
          : orient === 'flip'
            ? 'Curl your right hand from Aî to Aĵ: the thumb (yellow arrow) now points away from Ak̂. Space was mirrored — the F reads backwards and turns magenta.'
            : 'The image of space is flat: the cube has zero volume and the three column arrows lie in one plane (or line).',
      math: singular
        ? `det A = 0, rank ${rank}: the columns are linearly dependent, so A squeezes ℝ³ onto a ${rank === 2 ? 'plane' : rank === 1 ? 'line' : 'point'}.`
        : `det A = ${txtNum(det, 4)} ${det > 0 ? '> 0: the triple (Aî, Aĵ, Ak̂) is right-handed like (î, ĵ, k̂)' : '< 0: the triple (Aî, Aĵ, Ak̂) is left-handed'}.`,
      advanced: singular
        ? 'The kernel has dimension 3 − rank > 0, so infinitely many points map to the origin and A has no inverse.'
        : 'The sign of det is the sign of (Aî × Aĵ)·Ak̂. Rotations have det = +1; a reflection has det = −1, and no continuous path of invertible matrices joins them.',
      tex: `\\det A ${orient === 'keep' ? `\\textcolor{${LA.teal}}{> 0}` : orient === 'flip' ? `\\textcolor{${LA.back}}{< 0}` : `\\textcolor{${LA.red}}{= 0}`}`,
    },
    {
      id: 'lattice',
      label: 'Lines stay lines',
      duration: 4.5,
      view: 'orbit',
      simple: 'Look at the lattice from another side: each row of points is still on a straight line, neighbouring rows stay parallel and the spacing is still even. That is what “linear” means.',
      math: 'A(p + s·d) = Ap + s·Ad: a line through p with direction d becomes the line through Ap with direction Ad, and equal steps s stay equal.',
      advanced: 'Linear maps preserve lines, parallelism and ratios along a line, and fix the origin. Translations are not linear; they are handled with 4×4 homogeneous matrices in computer graphics.',
      tex: `A(\\mathbf p + s\\,\\mathbf d) = A\\mathbf p + s\\,${Am}{A\\mathbf d}`,
    },
    {
      id: 'summary',
      label: inv ? 'Invertible: A⁻¹ undoes A' : 'Not invertible',
      duration: 4,
      simple: inv
        ? 'Nothing was squashed flat, so every point of the new space came from exactly one old point: the transformation can be undone.'
        : 'Space was flattened, so different points landed on the same spot: there is no way to undo the transformation.',
      math: inv ? `A⁻¹ = adj(A)/det A = ${txtMat3(inv.map((x) => +x.toFixed(3)) as Mat3)}; det A⁻¹ = 1/det A = ${fmt(1 / det, 4)}.` : `det A = 0, rank A = ${rank} < 3: no inverse exists.`,
      advanced: 'det(AB) = det A · det B: volume factors multiply when transformations are composed, and det(A⁻¹) = 1/det A. The invertible matrices split into two components, det > 0 and det < 0.',
      tex: inv ? `A^{-1} = \\frac{\\operatorname{adj}A}{${Am}{\\det A}}` : `\\det A = 0 \\Rightarrow \\text{no } A^{-1}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  return {
    duration: St.summary.end,
    stages,
    at(t: number) {
      const u = t < St.transform.start ? 0 : ease.inOut(phase(t, St.transform.start + 0.4, St.transform.end - 0.6))
      const M = path3(A, rotation, u)
      const detM = det3(M)
      const vol = measuredVolume(M)
      const mc = [0, 1, 2].map((j) => col3(M, j))
      const inStage = (id: string) => t >= St[id].start && t < St[id].end
      const values: Readout[] = [
        { label: 'Preset', value: presetLabel, kind: 'model' },
        ...[0, 1, 2].map((i) => ({ label: `A row ${i + 1}`, value: [0, 1, 2].map((j) => txtNum(A[i * 3 + j], 2)).join(',  '), kind: 'model' as const })),
        { label: rotation ? 'Angle fraction t' : 'Blend t', value: u, kind: 'model', digits: 3 },
        { label: 'det A', value: det, kind: 'exact', digits: 4 },
        { label: 'det M(t)', value: detM, kind: 'exact', digits: 4, emphasis: u > 0 && u < 1 && Math.abs(detM) < 0.03 },
        { label: 'Measured volume', value: vol, kind: 'measured', digits: 4, emphasis: inStage('volume') },
        { label: 'Handedness', value: Math.abs(detM) < 1e-9 ? 'flat (det = 0)' : detM > 0 ? 'right-handed' : 'left-handed', kind: 'exact', emphasis: inStage('orientation') },
        { label: 'M(t)î', value: txtVec(mc[0].map((x) => +x.toFixed(2))), kind: 'exact' },
        { label: 'M(t)ĵ', value: txtVec(mc[1].map((x) => +x.toFixed(2))), kind: 'exact' },
        { label: 'M(t)k̂', value: txtVec(mc[2].map((x) => +x.toFixed(2))), kind: 'exact' },
        { label: 'rank A', value: rank, kind: 'exact' },
      ]
      let tex: string, note: string
      if (t < St.columns.start) {
        tex = `\\mathbf x = x\\,${I}{\\hat\\imath} + y\\,${J}{\\hat\\jmath} + z\\,${K}{\\hat k}`
        note = 'Original space: axes, glass unit cube, integer lattice of [−1, 1]³ and a block letter F.'
      } else if (t < St.transform.start) {
        tex = `A = ${texMat3(A)}`
        note = `${name}. Faint arrows: the targets Aî, Aĵ, Ak̂ (the columns of A).`
      } else if (t < St.volume.start) {
        tex = `M(${texNum(+u.toFixed(2))}) = ${texMat3(M)}`
        note =
          u <= 0
            ? 'Ready: space is about to move.'
            : u >= 1
              ? `Arrived: every point x is now at Ax; det A = ${fmt(det, 4)}.`
              : Math.abs(detM) < 0.03
                ? 'det M(t) ≈ 0: space is momentarily squashed flat.'
                : `t = ${fmt(u, 2)}: det M(t) = ${fmt(detM, 3)}; lattice bars stay straight and parallel.`
      } else if (t < St.orientation.start) {
        tex = `|\\det A| = |${texVec(cols[0])}\\cdot\\left(${texVec(cols[1])}\\times${texVec(cols[2])}\\right)| = ${texNum(Math.abs(det), 4)}`
        note = `Measured volume of the slanted box: ${fmt(vol, 4)} = |det A|.`
      } else if (t < St.lattice.start) {
        tex = `\\det A = ${texNum(det, 4)}`
        note = orient === 'keep' ? 'Right-hand rule from Aî to Aĵ points to the side of Ak̂: right-handed, orientation kept.' : orient === 'flip' ? 'The right-hand normal points away from Ak̂: the image triad is left-handed — space was mirrored.' : 'All three columns lie in a common plane: no volume, no handedness.'
      } else if (t < St.summary.start) {
        tex = `A(\\mathbf p + s\\,\\mathbf d) = A\\mathbf p + s\\,A\\mathbf d`
        note = 'Rows of lattice points remain straight, parallel and evenly spaced after the transformation.'
      } else {
        tex = inv ? `A^{-1} = ${texMat3(inv.map((x) => +x.toFixed(3)) as Mat3, 3)}` : `\\operatorname{rank} A = ${rank} < 3`
        note = inv ? `det A⁻¹ = 1/det A = ${fmt(1 / det, 4)}: volumes shrink back by the same factor.` : 'Flattened space cannot be unfolded: A has no inverse.'
      }
      const data: Matrix3Data = {
        A,
        M,
        u,
        detM,
        appear: ease.out(phase(t, 0, 1)),
        basis: ease.out(phase(t, 0.6, 1.6)),
        targets: t >= St.columns.start + 0.3 && t < St.transform.end ? Math.min(ease.out(phase(t, St.columns.start + 0.3, St.columns.start + 1.2)), 1 - phase(t, St.transform.end - 0.6, St.transform.end)) : 0,
        volume: t >= St.volume.start && t < St.orientation.start ? ease.out(phase(t, St.volume.start, St.volume.start + 1)) : 0,
        orient: t >= St.orientation.start && t < St.lattice.start ? ease.out(phase(t, St.orientation.start, St.orientation.start + 1)) : 0,
        lattice: t >= St.lattice.start && t < St.summary.start ? Math.sin(Math.PI * phase(t, St.lattice.start, St.summary.start)) : 0,
      }
      return { values, tex, note, data }
    },
  }
}

export const matrix3d: Concept<Matrix3Data> = {
  id: 'matrix-3d',
  title: '3×3 matrices transform space',
  category: 'Linear Algebra',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Transformation',
  objective: 'See a 3×3 matrix as a motion of all of space: columns are the images of î, ĵ, k̂, |det| is the volume factor and its sign is handedness.',
  summary: 'A glass unit cube, an integer lattice and a block letter F transform continuously (true rotations for rotation presets); the parallelepiped volume equals |det A| and mirroring flips handedness.',
  formula: 'A\\mathbf x = x\\,\\mathbf c_1 + y\\,\\mathbf c_2 + z\\,\\mathbf c_3,\\qquad \\det A = \\mathbf c_1\\cdot(\\mathbf c_2\\times\\mathbf c_3)',
  expected: [
    'At the end the basis arrows end exactly at the columns of A.',
    'The measured volume of the transformed cube equals |det A| at every instant (for M(t)).',
    'Rotation presets keep det M(t) = 1 and every edge length along the whole motion.',
    'Lattice points stay on straight, evenly spaced rows.',
    'When det A < 0 the F is mirrored and the right-hand normal of (Aî, Aĵ) points away from Ak̂.',
  ],
  related: ['matrix-2d', 'vector-operations', 'linear-systems', 'eigenvectors'],
  keywords: [
    '3x3',
    '3×3 matrix',
    'matrix 3d',
    'transformation of space',
    'linear transformation',
    'determinant',
    'volume',
    'parallelepiped',
    'triple product',
    'rotation matrix',
    'rotation about z',
    'rotation about x',
    'reflection',
    'mirror',
    'shear',
    'scaling',
    'handedness',
    'orientation',
    'unit cube',
    'lattice',
  ],
  params: [
    { key: 'preset', label: 'Preset', min: 0, max: PRESETS_3D.length - 1, step: 1, value: 5, options: [...PRESETS_3D], group: 'Matrix' },
    { key: 'theta', label: 'Rotation angle θ', min: -180, max: 180, step: 1, value: 60, unit: '°', group: 'Preset settings' },
    { key: 'sx', label: 'Scale x', min: -3, max: 3, step: 0.1, value: 1.5, group: 'Preset settings' },
    { key: 'sy', label: 'Scale y', min: -3, max: 3, step: 0.1, value: 1, group: 'Preset settings' },
    { key: 'sz', label: 'Scale z', min: -3, max: 3, step: 0.1, value: 0.6, group: 'Preset settings' },
    { key: 's', label: 'Shear s', min: -3, max: 3, step: 0.1, value: 0.8, group: 'Preset settings' },
    { key: 'a11', label: 'a₁₁', min: -3, max: 3, step: 0.1, value: 1.5, group: 'Custom entries' },
    { key: 'a12', label: 'a₁₂', min: -3, max: 3, step: 0.1, value: 0.4, group: 'Custom entries' },
    { key: 'a13', label: 'a₁₃', min: -3, max: 3, step: 0.1, value: 0.3, group: 'Custom entries' },
    { key: 'a21', label: 'a₂₁', min: -3, max: 3, step: 0.1, value: 0, group: 'Custom entries' },
    { key: 'a22', label: 'a₂₂', min: -3, max: 3, step: 0.1, value: 1.2, group: 'Custom entries' },
    { key: 'a23', label: 'a₂₃', min: -3, max: 3, step: 0.1, value: 0.5, group: 'Custom entries' },
    { key: 'a31', label: 'a₃₁', min: -3, max: 3, step: 0.1, value: 0.3, group: 'Custom entries' },
    { key: 'a32', label: 'a₃₂', min: -3, max: 3, step: 0.1, value: -0.2, group: 'Custom entries' },
    { key: 'a33', label: 'a₃₃', min: -3, max: 3, step: 0.1, value: 1, group: 'Custom entries' },
  ],
  views: {
    default: { position: [6.4, 4.6, 8.2], target: [0.3, -0.2, -0.1] },
    volume: { position: [4.2, 3.6, 5.6], target: [0.6, 0.4, -0.4] },
    orbit: { position: [-7.6, 3.4, 5.8], target: [0.2, -0.2, 0] },
    top: { position: [0.2, 11.5, 0.6], target: [0.2, 0, 0] },
  },
  environment: { ground: FLOOR - 0.14, radius: 5.5 },
  model: matrix3dModel,
  scene(kit) {
    const floor = plate(kit, 3.2)
    floor.position.y = FLOOR
    for (let i = -3; i <= 3; i++) {
      kit.line(LA.ghost, 1, { opacity: 0.5 }).set([S([i, -3.2, FLOOR + 0.004]), S([i, 3.2, FLOOR + 0.004])])
      kit.line(LA.ghost, 1, { opacity: 0.5 }).set([S([-3.2, i, FLOOR + 0.004]), S([3.2, i, FLOOR + 0.004])])
    }
    kit.axes({ x: [-2.8, 3], y: [-2.8, 3], z: [FLOOR, 3], math: true, radius: 0.014 })

    // Lattice edges of [−1, 1]³: original (ghost) and transformed (coloured by direction).
    const edges: [Vec3, Vec3, number][] = []
    for (const a of LAT)
      for (const b of LAT) {
        edges.push([[-1, a, b], [1, a, b], 0])
        edges.push([[a, -1, b], [a, 1, b], 1])
        edges.push([[a, b, -1], [a, b, 1], 2])
      }
    const ghost = new Rods(kit, kit.mat.glow('#7d8aa3', 0.28), edges.length, 0.008)
    ghost.begin()
    for (const [p, q] of edges) ghost.push(S(p), S(q))
    ghost.end()
    ghost.mesh.castShadow = false
    const bars = new Rods(kit, kit.mat.plastic('#ffffff', 0.4), edges.length, 0.016)
    bars.mesh.name = 'latticeBars'
    const tint = [new THREE.Color(LA.i).lerp(new THREE.Color('#ffffff'), 0.45), new THREE.Color(LA.j).lerp(new THREE.Color('#ffffff'), 0.45), new THREE.Color(LA.k).lerp(new THREE.Color('#ffffff'), 0.45)]
    const points: Vec3[] = []
    for (const x of LAT) for (const y of LAT) for (const z of LAT) points.push([x, y, z])
    const dots = kit.instanced('sphere', kit.mat.plastic('#eef1f6', 0.25), points.length)
    dots.name = 'latticePoints'

    // Glass unit cube with bright edges.
    const glass = kit.mat.fresh(LA.teal, { transparent: true, opacity: 0.3, roughness: 0.08, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false })
    const cube = new Deform(kit, boxTris([0, 0, 0], [1, 1, 1], '#ffffff'), glass)
    cube.mesh.name = 'unitCube'
    cube.mesh.castShadow = false
    const cubeEdges = new Rods(kit, kit.mat.plastic(LA.teal, 0.3), 12, 0.022)
    const cubeE: [Vec3, Vec3][] = []
    for (let i = 0; i < 8; i++)
      for (const bit of [1, 2, 4]) {
        const j = i | bit
        if (j !== i) cubeE.push([[i & 1, (i >> 1) & 1, (i >> 2) & 1], [j & 1, (j >> 1) & 1, (j >> 2) & 1]])
      }
    const ghostCube = kit.line('#c9d2df', 1.2, { dashed: true, opacity: 0.7 })
    ghostCube.set(
      ([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] as Vec3[]).map((p) => S(p)),
    )

    // Letter F from three blocks (standing in the xz-plane, facing −y).
    const fMat = kit.mat.fresh(LA.amber, { roughness: 0.42, clearcoat: 0.4, side: THREE.DoubleSide })
    const [fx, fy, fz] = F_AT
    const fGeom = merge([
      boxTris([fx, fy, fz], [fx + 0.3, fy + 0.3, fz + 1.5], '#ffffff'),
      boxTris([fx + 0.3, fy, fz + 1.2], [fx + 1, fy + 0.3, fz + 1.5], '#ffffff'),
      boxTris([fx + 0.3, fy, fz + 0.6], [fx + 0.78, fy + 0.3, fz + 0.88], '#ffffff'),
    ])
    const letter = new Deform(kit, fGeom, fMat)
    letter.mesh.name = 'letterF'

    // Basis arrows, their targets and tip markers.
    const cs = [LA.i, LA.j, LA.k]
    const arrows = cs.map((c, i) => {
      const a = kit.arrow(kit.mat.plastic(c, 0.3), { radius: 0.045, head: 0.26 })
      a.group.name = ['basisI', 'basisJ', 'basisK'][i]
      return a
    })
    const targets = cs.map((c) => kit.arrow(kit.mat.glow(c, 0.3), { radius: 0.05, head: 0.28 }))
    const tips = [0, 1, 2].map((i) => {
      const o = kit.add(new THREE.Object3D())
      o.name = ['tipI', 'tipJ', 'tipK'][i]
      return o
    })
    const names = ['î', 'ĵ', 'k̂']
    const labels = names.map((n) => kit.label(n, { kind: 'label' }))

    // Volume construction: base parallelogram and height.
    const base = new Poly(kit, kit.mat.fresh(LA.amber, { transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }), 4)
    const height = kit.line(LA.amber, 2.2, { dashed: true })
    const volLabel = kit.label('', { kind: 'value' })
    // Orientation: arc from Aî to Aĵ and the right-hand normal.
    const arc = kit.line(LA.yellow, 3.5)
    const normal = kit.arrow(kit.mat.plastic(LA.yellow, 0.3), { radius: 0.04, head: 0.24 })
    normal.group.name = 'rightHandNormal'
    const handLabel = kit.label('', { kind: 'value' })

    let cur = { M: blend3([1, 0, 0, 0, 1, 0, 0, 0, 1], 0), det: 1 }
    kit.inspect(cube.mesh, () => ({ name: 'Image of the unit cube', lines: [`volume = |det M| = ${fmt(Math.abs(cur.det), 4)}`, `edges: ${[0, 1, 2].map((j) => txtVec(col3(cur.M, j), 2)).join(' ')}`] }))
    kit.inspect(letter.mesh, () => ({ name: 'Block letter F', lines: ['Asymmetric: a mirror image reads backwards.', cur.det < 0 ? 'Currently mirrored (det < 0).' : 'Not mirrored.'] }))
    const col = new THREE.Color()
    const m4 = new THREE.Matrix4()
    const q0 = new THREE.Quaternion()

    return {
      update({ data }, _v, opts) {
        const { M, A } = data
        cur = { M, det: data.detM }
        const sgn = softSign(data.detM, 0.08)
        const flipK = (1 - sgn) / 2
        // Lattice
        bars.begin()
        for (const [p, q, d] of edges) bars.push(S(mul3(M, p)), S(mul3(M, q)), 0.016 * (1 + 0.6 * data.lattice), tint[d])
        bars.end()
        const r = 0.055 * data.appear * (1 + 0.8 * data.lattice)
        points.forEach((p, i) => dots.setMatrixAt(i, m4.compose(S(mul3(M, p)), q0, new THREE.Vector3(r, r, r))))
        dots.count = points.length
        dots.instanceMatrix.needsUpdate = true
        dots.visible = data.appear > 0
        // Cube and F
        cube.apply(M)
        glass.color.copy(colorMix(LA.teal, LA.back, flipK, col))
        glass.opacity = 0.22 + 0.18 * data.volume
        cubeEdges.begin()
        for (const [p, q] of cubeE) cubeEdges.push(S(mul3(M, p)), S(mul3(M, q)), 0.022 * (1 + 0.5 * data.volume))
        cubeEdges.end()
        ghostCube.line.visible = opts.helpers && data.u > 0.02
        letter.apply(M)
        fMat.color.copy(colorMix(LA.amber, LA.back, flipK, col))
        letter.mesh.visible = data.appear > 0.02
        // Basis arrows
        for (let i = 0; i < 3; i++) {
          const c = col3(M, i)
          arrows[i].set(S([0, 0, 0]), S(c.map((x) => x * data.basis)))
          tips[i].position.copy(S(c))
          const l = norm3(c)
          labels[i].set(data.u > 0.02 ? 'A' + names[i] : names[i]).at(S(l > 1e-6 ? c.map((x) => x * (1 + 0.25 / l)) : c).add(new THREE.Vector3(0, 0.12, 0))).show(data.basis > 0.6 && l > 0.08)
          targets[i].group.visible = data.targets > 0
          if (data.targets > 0) targets[i].set(S([0, 0, 0]), S(col3(A, i)))
        }
        // Volume = base area × height
        const c1 = col3(M, 0),
          c2 = col3(M, 1),
          c3 = col3(M, 2)
        const showVol = data.volume > 0
        if (showVol) {
          base.set(([[0, 0, 0], c1, [c1[0] + c2[0], c1[1] + c2[1], c1[2] + c2[2]], c2] as Vec3[]).map((p) => S(p)))
          const n = unit3(cross3(c1, c2))
          if (n && opts.helpers) {
            const h = dot3(c3, n)
            height.set([S(c3), S(sub3(c3, n.map((x) => x * h) as Vec3))])
          } else height.set([])
        } else {
          base.set([])
          height.set([])
        }
        const ctr = mul3(M, [0.5, 0.5, 0.5])
        volLabel.set(`volume ${fmt(Math.abs(data.detM), 3)}`).at(S(ctr).add(new THREE.Vector3(0, 0.25, 0))).show(data.volume > 0.5)
        // Right-hand rule: arc from Aî to Aĵ and normal Aî × Aĵ.
        const n = unit3(cross3(c1, c2))
        const u1 = unit3(c1)
        const showO = data.orient > 0 && !!n && !!u1
        if (showO && n && u1) {
          const w = cross3(n, u1)
          const ang = Math.atan2(dot3(c2, w), dot3(c2, u1)) * data.orient
          arc.set(arcPoints([0, 0, 0], u1, w, 0.55, 0, ang, 32).map((p) => S(p)))
          normal.set(S([0, 0, 0]), S(n.map((x) => x * 1.1 * data.orient)))
          handLabel.set(data.detM > 0 ? 'right-handed' : 'left-handed').at(S(n.map((x) => x * 1.45))).show(data.orient > 0.6)
        } else {
          arc.set([])
          handLabel.show(false)
        }
        normal.group.visible = showO
      },
    }
  },
}

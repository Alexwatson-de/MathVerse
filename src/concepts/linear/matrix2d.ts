import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import type { Concept, Readout, Values } from '../types'
import { fmt } from '../types'
import { blend2, clean, det2, inv2, len2, mul2, rot2, shoelace, texMat2, texNum, texVec, txtMat2, txtNum, txtVec, type Mat2, type Mat3, type Vec2 } from './la'
import { Deform, LA, Rods, S, arcPoints, clipSquare, extrude, plate, softSign } from './draw'

export const PRESETS_2D = ['Shear', 'Rotation θ', 'Scaling', 'Reflection', 'Projection (singular)', 'Custom'] as const
export const W2 = 4 // half-width of the visible window (math units)
const N = 12 // grid lines −N..N are transformed and clipped to the window
const H = 0.08 // slab thickness
const LIFT = 0.03
const ARROW_Z = 0.19

export const SQUARE: Vec2[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]
const F_AT: Vec2 = [1.2, -2.3]
export const F_POLY: Vec2[] = (
  [
    [0, 0],
    [0.28, 0],
    [0.28, 0.56],
    [0.72, 0.56],
    [0.72, 0.82],
    [0.28, 0.82],
    [0.28, 1.12],
    [0.9, 1.12],
    [0.9, 1.4],
    [0, 1.4],
  ] as Vec2[]
).map(([x, y]) => [x + F_AT[0], y + F_AT[1]])
export const CIRCLE = { c: [-1.7, 1.4] as Vec2, r: 0.6 }

/** The matrix chosen by the preset (rotation keeps its angle so it can be interpolated as a true rotation). */
export function presetMatrix2(v: Values): { A: Mat2; name: string; rotation: number | null; detail: string } {
  const th = (v.theta * Math.PI) / 180
  const c = Math.cos(th),
    s = Math.sin(th)
  switch (v.preset) {
    case 0:
      return { A: [1, v.k, 0, 1], name: `Shear (k = ${txtNum(v.k)})`, rotation: null, detail: `Horizontal shear: points slide sideways by k times their height. î stays put, ĵ moves to (k, 1). det = 1, so areas are unchanged.` }
    case 1:
      return { A: rot2(th), name: `Rotation (θ = ${txtNum(v.theta)}°)`, rotation: th, detail: `Rotation by θ: the columns are (cos θ, sin θ) and (−sin θ, cos θ). Lengths, angles and areas are preserved; det = cos²θ + sin²θ = 1.` }
    case 2:
      return { A: [v.k, 0, 0, v.m], name: `Scaling (${txtNum(v.k)}, ${txtNum(v.m)})`, rotation: null, detail: `Axis scaling: x is multiplied by ${txtNum(v.k)} and y by ${txtNum(v.m)}. det = ${txtNum(v.k * v.m)}${v.k * v.m < 0 ? ' (negative: one axis is reversed)' : ''}.` }
    case 3:
      return {
        A: [Math.cos(2 * th), Math.sin(2 * th), Math.sin(2 * th), -Math.cos(2 * th)],
        name: `Reflection (mirror at ${txtNum(v.theta)}°)`,
        rotation: null,
        detail: `Reflection in the line through the origin at angle θ: [[cos 2θ, sin 2θ], [sin 2θ, −cos 2θ]]. Points on the mirror stay fixed; det = −1, so orientation is reversed.`,
      }
    case 4:
      return { A: [c * c, c * s, c * s, s * s], name: `Projection (onto ${txtNum(v.theta)}° line)`, rotation: null, detail: `Orthogonal projection onto the line at angle θ: [[cos²θ, cos θ sin θ], [cos θ sin θ, sin²θ]]. Every point drops perpendicularly onto the line; det = 0.` }
    default:
      return { A: [v.a, v.b, v.c, v.d], name: 'Custom', rotation: null, detail: `Custom entries a = ${txtNum(v.a)}, b = ${txtNum(v.b)}, c = ${txtNum(v.c)}, d = ${txtNum(v.d)}.` }
  }
}
export const path2 = (A: Mat2, rotation: number | null, u: number): Mat2 => (rotation !== null ? rot2(rotation * u) : blend2(A, u))
/** Area of the drawn image of the unit square (shoelace formula on the generated corners). */
export const measuredArea = (M: Mat2) => clean(Math.abs(shoelace(SQUARE.map((p) => mul2(M, p)))))
export function singular2(A: Mat2) {
  const T = A.reduce((s, x) => s + x * x, 0),
    D = det2(A)
  const max = Math.sqrt(Math.max(0, (T + Math.sqrt(Math.max(0, T * T - 4 * D * D))) / 2))
  return { max, min: max > 1e-12 ? Math.abs(D) / max : 0 }
}

export type Matrix2Data = {
  A: Mat2
  M: Mat2
  u: number
  det: number
  detM: number
  flip: number
  appear: number
  basis: number
  targets: number
  area: number
  arc: number
  vec: number
  decomp: number
  kernel: number
  v: Vec2
}

const sgnTex = (d: number) => (Math.abs(d) < 1e-9 ? '= 0' : d > 0 ? '> 0' : '< 0')

export function matrix2dModel(values: Values) {
  const { A, name, rotation, detail } = presetMatrix2(values)
  const [a, b, c, d] = A
  const det = det2(A)
  const singular = Math.abs(det) < 1e-9
  const zero = A.every((x) => Math.abs(x) < 1e-12)
  const inv = inv2(A)
  const v: Vec2 = [values.vx, values.vy]
  const Av = mul2(A, v)
  const sv = singular2(A)
  const orient = singular ? 'collapse' : det > 0 ? 'keep' : 'flip'
  const I = `\\textcolor{${LA.i}}`,
    J = `\\textcolor{${LA.j}}`,
    Y = `\\textcolor{${LA.yellow}}`,
    Am = `\\textcolor{${LA.amber}}`
  const stages = sequence([
    {
      id: 'plane',
      label: 'The plane and its grid',
      duration: 3,
      simple: 'This floor is the coordinate plane. The faint lines are the original grid; the bright blue lines will move. A unit square, a circle and a letter F sit on it, and the red and green arrows are the basis vectors î and ĵ.',
      math: 'Every point is x·î + y·ĵ with î = (1, 0) and ĵ = (0, 1). The unit square has corners (0,0), (1,0), (1,1), (0,1) and area 1; the circle has radius 0.65.',
      advanced: 'A 2×2 matrix A defines the linear map T(x) = Ax of ℝ². Linearity, T(αx + βy) = αT(x) + βT(y), means the whole map is fixed by the two vectors T(î) and T(ĵ).',
      tex: `${I}{\\hat\\imath}=\\begin{bmatrix}1\\\\0\\end{bmatrix},\\quad ${J}{\\hat\\jmath}=\\begin{bmatrix}0\\\\1\\end{bmatrix}`,
    },
    {
      id: 'columns',
      label: 'Columns: where î and ĵ land',
      duration: 3.5,
      simple: 'The matrix is a recipe. Its first column says where î must go and its second column where ĵ must go. The faint arrows mark those two destinations.',
      math: `A = ${txtMat2(A)} sends î to its first column (a, c) = ${txtVec([a, c])} and ĵ to its second column (b, d) = ${txtVec([b, d])}.`,
      advanced: `Because A(x, y) = x·(first column) + y·(second column), the columns are exactly the images of the basis vectors. ${name}: ${detail}`,
      tex: `A = \\begin{bmatrix}${I}{a} & ${J}{b}\\\\ ${I}{c} & ${J}{d}\\end{bmatrix} = ${texMat2(A)}`,
    },
    {
      id: 'transform',
      label: 'Deform the plane continuously',
      duration: 7,
      simple: 'Now the whole plane moves smoothly from “do nothing” to A. Grid lines stay straight, parallel and evenly spaced, the origin never moves, and every object rides along with the grid.',
      math:
        rotation !== null
          ? `For a rotation the angle itself is interpolated: M(t) = R(t·θ) with θ = ${txtNum(values.theta)}°, so every intermediate frame is a true rotation.`
          : 'In between we draw M(t) = (1 − t)I + tA: at t = 0 nothing moves, at t = 1 every point x has arrived at Ax. Each point travels in a straight line from x to Ax.',
      advanced:
        rotation !== null
          ? 'A straight-line blend (1 − t)I + tR would shrink the plane mid-way (det = (1 − t)² + 2t(1 − t)cos θ + t² < 1), so for rotations the angle is interpolated instead; det R(tθ) = 1 throughout.'
          : 'det M(t) is a quadratic in t, so if det A < 0 it must pass through zero mid-way: a continuous motion inside the plane cannot reverse orientation without collapsing the plane for an instant. Watch the slabs flatten at that moment.',
      tex: rotation !== null ? `M(${Am}{t}) = R(${Am}{t}\\,\\theta)` : `M(${Am}{t}) = (1-${Am}{t})\\,I + ${Am}{t}\\,A`,
    },
    {
      id: 'area',
      label: 'Area scales by |det A|',
      duration: 5,
      view: 'top',
      simple: 'The unit square became a parallelogram. Its area is the scale factor for every area in the plane: the circle, the F and every grid cell were all multiplied by the same number.',
      math: `Area = |ad − bc| = |(${txtNum(a)})(${txtNum(d)}) − (${txtNum(b)})(${txtNum(c)})| = ${txtNum(Math.abs(det), 4)}. The “measured” readout applies the shoelace formula to the corners actually drawn.`,
      advanced: `The parallelogram spanned by the columns has area |det A|. Any region is approximated by grid squares, so all areas scale by |det A|: the circle (r = 0.6) becomes an ellipse of area π·0.6²·|det A| = ${fmt(Math.PI * 0.36 * Math.abs(det), 4)}, with semi-axes 0.6·σ₁ = ${fmt(0.6 * sv.max, 3)} and 0.6·σ₂ = ${fmt(0.6 * sv.min, 3)} (σ = singular values).`,
      tex: `\\text{area} = ${Am}{|\\det A|} = |ad - bc|`,
    },
    {
      id: 'orientation',
      label: orient === 'keep' ? 'Orientation preserved' : orient === 'flip' ? 'Orientation reversed' : 'Collapse: det A = 0',
      duration: 4.5,
      view: 'low',
      simple:
        orient === 'keep'
          ? 'The curved arrow from Aî to Aĵ still turns counter-clockwise and the coloured tops still face up: the plane was stretched and sheared, but not turned over.'
          : orient === 'flip'
            ? 'The curved arrow from Aî to Aĵ now turns clockwise, and the objects show their magenta undersides: the plane was flipped over like a page. The F reads backwards.'
            : zero
              ? 'Every point was sent to the origin: the whole plane collapsed to a single point. Nothing survives, so no area and no direction is left.'
              : 'Everything collapsed onto one amber line. The square has zero area, and a whole line of points (dashed red) was crushed onto the origin.',
      math: singular
        ? `det A = 0: the columns ${txtVec([a, c])} and ${txtVec([b, d])} are parallel${zero ? ' (both zero)' : ''}, so the image is ${zero ? 'the single point 0' : 'the line they span'} (rank ${zero ? 0 : 1}). The kernel {x : Ax = 0} ${zero ? 'is the whole plane' : 'is the dashed line'}.`
        : `det A = ${txtNum(det, 4)}. Its sign tells whether the turn from the first column to the second is counter-clockwise (+) or clockwise (−); its size is the area factor.`,
      advanced: singular
        ? 'Rank–nullity: dim(image) + dim(kernel) = 2. Areas become 0, Ax = b has no solution for b off the image and infinitely many for b on it, and A has no inverse.'
        : 'A continuous motion cannot change the sign of det without passing through 0. In 3D the slabs use diag(M, sign det M), whose determinant is |det M| ≥ 0, so a planar reflection is realised as turning the sheet over, which is why the magenta undersides appear on top.',
      tex: `\\det A = ad - bc ${orient === 'keep' ? `\\textcolor{${LA.teal}}{> 0}` : orient === 'flip' ? `\\textcolor{${LA.back}}{< 0}` : `\\textcolor{${LA.red}}{= 0}`}`,
    },
    {
      id: 'vector',
      label: 'Any vector: combine the columns',
      duration: 5.5,
      view: 'top',
      simple: 'Pick any vector v (yellow). To find where it lands, walk x steps along the new î and then y steps along the new ĵ. The yellow arrow ends exactly there.',
      math: `Av = x·(Aî) + y·(Aĵ) = ${txtNum(v[0])}·${txtVec([a, c])} + ${txtNum(v[1])}·${txtVec([b, d])} = ${txtVec(Av)}. Its length changes from |v| = ${fmt(len2(v), 4)} to |Av| = ${fmt(len2(Av), 4)}.`,
      advanced: `The stretch |Av|/|v| depends on direction: it always lies between the singular values σ₂ = ${fmt(sv.min, 4)} and σ₁ = ${fmt(sv.max, 4)} of A, the semi-axes of the ellipse that the unit circle becomes. Distances between points p, q scale the same way because |Ap − Aq| = |A(p − q)|.`,
      tex: `A${Y}{\\mathbf v} = ${I}{x}\\,A\\hat\\imath + ${J}{y}\\,A\\hat\\jmath`,
    },
    {
      id: 'inverse',
      label: singular ? 'No way back' : 'Undo with A⁻¹',
      duration: 6,
      simple: singular
        ? 'A whole line of points landed on each image point, so there is no way to know where to send them back. A matrix with det A = 0 has no inverse.'
        : 'Because det A ≠ 0, nothing was crushed, so the map can be undone: the plane flows back to the original grid, then A is applied once more.',
      math: singular
        ? 'A⁻¹ would be (1/det A)·[[d, −b], [−c, a]], but 1/det A is undefined. The system Ax = b has no solution for b off the amber line and infinitely many for b on it.'
        : `A⁻¹ = (1/det A)·[[d, −b], [−c, a]] = ${txtMat2(inv!)}. Applying A⁻¹ after A gives the identity, and det A⁻¹ = 1/det A = ${fmt(1 / det, 4)}.`,
      advanced: singular
        ? 'A is invertible exactly when its columns are independent, i.e. det A ≠ 0, i.e. the kernel is {0}. Here the kernel is non-trivial, so A is not one-to-one.'
        : 'The return trip retraces M(t) backwards, which ends at the same place as applying A⁻¹ to every transformed point. Inverse areas scale by 1/|det A|.',
      tex: singular ? `\\det A = 0 \\;\\Rightarrow\\; A^{-1}\\ \\text{does not exist}` : `A^{-1} = \\frac{1}{${Am}{ad-bc}}\\begin{bmatrix} d & -b\\\\ -c & a\\end{bmatrix}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const uAt = (t: number) => {
    if (t < St.transform.start) return 0
    if (t < St.inverse.start) return ease.inOut(phase(t, St.transform.start + 0.4, St.transform.end - 0.6))
    if (singular) return 1
    const s = St.inverse.start
    return 1 - ease.inOut(phase(t, s + 0.5, s + 2.6)) + ease.inOut(phase(t, s + 3.3, s + 5.4))
  }
  return {
    duration: St.inverse.end,
    stages,
    at(t: number) {
      const u = uAt(t)
      const M = path2(A, rotation, u)
      const detM = det2(M)
      const Mv = mul2(M, v)
      const area = measuredArea(M)
      const inStage = (id: string) => t >= St[id].start && t < St[id].end
      const values: Readout[] = [
        { label: 'Matrix A', value: txtMat2(A), kind: 'model' },
        { label: 'Blend t', value: u, kind: 'model', digits: 3 },
        { label: 'M(t)', value: txtMat2(M.map((x) => +x.toFixed(2)) as Mat2), kind: 'exact' },
        { label: 'det A', value: det, kind: 'exact', digits: 4 },
        { label: 'det M(t)', value: detM, kind: 'exact', digits: 4, emphasis: u > 0 && u < 1 && Math.abs(detM) < 0.03 },
        { label: 'Measured area', value: area, kind: 'measured', digits: 4, emphasis: inStage('area') },
        { label: 'Orientation', value: Math.abs(detM) < 1e-9 ? 'collapsed (det = 0)' : detM > 0 ? 'preserved (det > 0)' : 'reversed (det < 0)', kind: 'exact', emphasis: inStage('orientation') },
        { label: 'v', value: txtVec(v), kind: 'model' },
        { label: 'M(t)·v', value: txtVec(Mv), kind: 'exact', emphasis: inStage('vector') },
        { label: '|v|', value: len2(v), kind: 'exact', digits: 4 },
        { label: '|M(t)·v|', value: len2(Mv), kind: 'exact', digits: 4 },
        { label: 'A⁻¹', value: inv ? txtMat2(inv.map((x) => +x.toFixed(3)) as Mat2) : 'none (det = 0)', kind: 'exact' },
      ]
      let tex: string
      let note: string
      if (t < St.columns.start) {
        tex = `\\mathbf x = x\\,${I}{\\hat\\imath} + y\\,${J}{\\hat\\jmath}`
        note = 'The original plane: grid, unit square, circle and letter F. î (red) and ĵ (green) are the basis vectors.'
      } else if (t < St.transform.start) {
        tex = `A${I}{\\hat\\imath} = ${texVec([a, c])},\\quad A${J}{\\hat\\jmath} = ${texVec([b, d])}`
        note = `${name}: î should land on ${txtVec([a, c])} and ĵ on ${txtVec([b, d])} — the faint target arrows.`
      } else if (t < St.area.start) {
        tex = `M(${texNum(+u.toFixed(2))}) = ${texMat2(M)},\\quad \\det M = ${texNum(+detM.toFixed(3), 3)}`
        note =
          u <= 0
            ? 'Ready: the plane is about to move.'
            : u >= 1
              ? `Arrived: every point x now sits at Ax. det A = ${txtNum(det, 4)}.`
              : Math.abs(detM) < 0.03
                ? 'det M(t) ≈ 0: the plane is momentarily collapsed onto a line — the slabs are flat.'
                : `t = ${fmt(u, 2)}: grid lines stay straight and evenly spaced; det M(t) = ${fmt(detM, 3)}.`
      } else if (t < St.orientation.start) {
        tex = `|\\det A| = |(${texNum(a)})(${texNum(d)}) - (${texNum(b)})(${texNum(c)})| = ${texNum(Math.abs(det), 4)}`
        note = `Measured area of the parallelogram: ${fmt(area, 4)} = |det A|. Every area in the plane is multiplied by this factor.`
      } else if (t < St.vector.start) {
        tex = `\\det A = ${texNum(det, 4)} ${sgnTex(det)}`
        note =
          orient === 'keep'
            ? 'Counter-clockwise turn from Aî to Aĵ: orientation preserved, the coloured tops face up.'
            : orient === 'flip'
              ? 'Clockwise turn from Aî to Aĵ: the plane was turned over — magenta undersides now face up and the F is mirrored.'
              : 'Collapse: the image is a line (amber); the dashed red kernel line was crushed to the origin.'
      } else if (t < St.inverse.start) {
        tex = `A${texVec(v)} = ${texNum(v[0])}${texVec([a, c])} + (${texNum(v[1])})${texVec([b, d])} = ${texVec(Av)}`
        note = `v = ${txtVec(v)} lands at Av = ${txtVec(Av)}; length ${fmt(len2(v), 3)} → ${fmt(len2(Av), 3)}.`
      } else {
        tex = inv ? `A^{-1} = \\frac{1}{${texNum(det, 3)}}${texMat2([d, -b, -c, a])} = ${texMat2(inv)}` : `\\det A = 0:\\ A^{-1}\\ \\text{does not exist}`
        note = inv
          ? u < 0.999 && u > 0.001
            ? `Undoing and redoing the map: t = ${fmt(u, 2)}.`
            : u <= 0.001
              ? 'Back at the identity: A⁻¹A = I. Now A is applied again.'
              : 'A⁻¹ undoes A exactly because no information was lost (det A ≠ 0).'
          : 'No inverse: each point of the amber line is the image of a whole dashed line of points.'
      }
      const data: Matrix2Data = {
        A,
        M,
        u,
        det,
        detM,
        flip: softSign(detM),
        appear: ease.out(phase(t, 0, 1.1)),
        basis: ease.out(phase(t, 0.7, 1.7)),
        targets: t >= St.columns.start + 0.3 && t < St.transform.end ? Math.min(ease.out(phase(t, St.columns.start + 0.3, St.columns.start + 1.2)), 1 - phase(t, St.transform.end - 0.6, St.transform.end)) : 0,
        area: ease.out(phase(t, St.area.start, St.area.start + 0.8)) * (t < St.vector.start ? 1 : 0.35),
        arc: t >= St.orientation.start ? ease.out(phase(t, St.orientation.start, St.orientation.start + 1.2)) : 0,
        vec: t >= St.vector.start ? ease.out(phase(t, St.vector.start, St.vector.start + 0.8)) : 0,
        decomp: t >= St.vector.start && t < St.inverse.start ? phase(t, St.vector.start + 0.8, St.vector.start + 3.5) : 0,
        kernel: singular && t >= St.orientation.start ? ease.out(phase(t, St.orientation.start, St.orientation.start + 1)) : 0,
        v,
      }
      return { values, tex, note, data }
    },
  }
}

export const matrix2d: Concept<Matrix2Data> = {
  id: 'matrix-2d',
  title: '2×2 matrices transform the plane',
  category: 'Linear Algebra',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Transformation',
  objective: 'See a 2×2 matrix as a motion of the whole plane: columns are the images of î and ĵ, the determinant is the area factor and its sign is orientation.',
  summary: 'A floor grid with a unit square, a circle and an extruded letter F deforms continuously from I to A; basis arrows land on the columns, areas scale by |det A|, and the plane turns over when det A < 0.',
  formula: 'A\\begin{bmatrix}x\\\\y\\end{bmatrix} = x\\begin{bmatrix}a\\\\c\\end{bmatrix} + y\\begin{bmatrix}b\\\\d\\end{bmatrix},\\qquad \\det A = ad - bc',
  expected: [
    'At the end of the motion the basis arrows end at the columns (a, c) and (b, d).',
    'Every transformed grid line is the image of an original grid line; lines stay straight, parallel and evenly spaced.',
    'The measured area of the image of the unit square equals |det A| (shoelace formula on the drawn corners).',
    'When det A < 0 the orientation arc turns clockwise and the slabs show their undersides; when det A = 0 the plane collapses onto a line.',
    'Av equals x·(first column) + y·(second column).',
  ],
  related: ['matrix-3d', 'eigenvectors', 'linear-systems', 'vector-operations'],
  keywords: [
    'matrix',
    'matrix transformation',
    'linear transformation',
    'linear map',
    '2x2',
    '2×2 matrix',
    'determinant',
    'area',
    'shear',
    'rotation matrix',
    'reflection',
    'projection',
    'scaling',
    'basis vectors',
    'i hat',
    'j hat',
    'columns',
    'orientation',
    'inverse matrix',
    'singular matrix',
    'grid deformation',
    'parallelogram',
  ],
  params: [
    { key: 'preset', label: 'Preset', min: 0, max: PRESETS_2D.length - 1, step: 1, value: 5, options: [...PRESETS_2D], group: 'Matrix' },
    { key: 'a', label: 'a (row 1, col 1)', min: -3, max: 3, step: 0.1, value: 2, group: 'Custom entries' },
    { key: 'b', label: 'b (row 1, col 2)', min: -3, max: 3, step: 0.1, value: 1, group: 'Custom entries' },
    { key: 'c', label: 'c (row 2, col 1)', min: -3, max: 3, step: 0.1, value: 0.5, group: 'Custom entries' },
    { key: 'd', label: 'd (row 2, col 2)', min: -3, max: 3, step: 0.1, value: 1.5, group: 'Custom entries' },
    { key: 'theta', label: 'Angle θ (rotation, mirror, projection line)', min: -180, max: 180, step: 1, value: 60, unit: '°', group: 'Preset settings' },
    { key: 'k', label: 'Shear k / x-scale', min: -3, max: 3, step: 0.1, value: 1.5, group: 'Preset settings' },
    { key: 'm', label: 'y-scale (Scaling)', min: -3, max: 3, step: 0.1, value: 0.6, group: 'Preset settings' },
    { key: 'vx', label: 'Selected vector v: x', min: -3, max: 3, step: 0.1, value: -1.2, group: 'Selected vector' },
    { key: 'vy', label: 'Selected vector v: y', min: -3, max: 3, step: 0.1, value: -1, group: 'Selected vector' },
  ],
  views: {
    default: { position: [0.4, 7.9, 8.1], target: [0, -0.5, 0.45] },
    top: { position: [0, 12.2, 0.5], target: [0, 0, 0.15] },
    low: { position: [5.6, 2.5, 6.6], target: [0.2, 0, -0.1] },
    oblique: { position: [-6.8, 6.2, 6.8], target: [0, 0, 0] },
  },
  environment: { ground: -0.16, radius: 5.5 },
  model: matrix2dModel,
  scene(kit, values) {
    const v3 = (x: number, y: number, z = 0) => S([x, y, z])
    plate(kit, W2 + 0.1)
    const ghostMat = { opacity: 0.6 }
    for (let i = -W2; i <= W2; i++) {
      kit.line(LA.ghost, i === 0 ? 1.6 : 1, ghostMat).set([v3(i, -W2, 0.004), v3(i, W2, 0.004)])
      kit.line(LA.ghost, i === 0 ? 1.6 : 1, ghostMat).set([v3(-W2, i, 0.004), v3(W2, i, 0.004)])
    }
    const grid = new Rods(kit, kit.mat.plastic(LA.grid, 0.4), 2 * (2 * N + 1), 0.013)
    grid.mesh.name = 'grid'
    const axisX = kit.rod(kit.mat.plastic(LA.axis, 0.3), 0.022)
    const axisY = kit.rod(kit.mat.plastic(LA.axis, 0.3), 0.022)
    axisX.mesh.name = 'gridAxisX'
    axisY.mesh.name = 'gridAxisY'

    const slab = kit.mat.fresh('#b9b9b9', { vertexColors: true, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.3 })
    const segs = kit.high ? 72 : 40
    const circle: Vec2[] = Array.from({ length: segs }, (_, i) => [CIRCLE.c[0] + CIRCLE.r * Math.cos((2 * Math.PI * i) / segs), CIRCLE.c[1] + CIRCLE.r * Math.sin((2 * Math.PI * i) / segs)])
    const square = new Deform(kit, extrude(SQUARE, [], -H / 2, H / 2, { top: LA.teal, bottom: LA.back, side: LA.side }), slab)
    const disc = new Deform(kit, extrude(circle, [], -H / 2, H / 2, { top: LA.blue, bottom: LA.back, side: LA.side }, true), slab)
    const letter = new Deform(kit, extrude(F_POLY, [], -H / 2, H / 2, { top: LA.amber, bottom: LA.back, side: LA.side }), slab)
    square.mesh.name = 'unitSquare'
    disc.mesh.name = 'circle'
    letter.mesh.name = 'letterF'

    const iArrow = kit.arrow(kit.mat.plastic(LA.i, 0.3), { radius: 0.055, head: 0.3 })
    const jArrow = kit.arrow(kit.mat.plastic(LA.j, 0.3), { radius: 0.055, head: 0.3 })
    iArrow.group.name = 'basisI'
    jArrow.group.name = 'basisJ'
    const tipI = kit.add(new THREE.Object3D())
    const tipJ = kit.add(new THREE.Object3D())
    tipI.name = 'tipI'
    tipJ.name = 'tipJ'
    const iTarget = kit.arrow(kit.mat.glow(LA.i, 0.32), { radius: 0.05, head: 0.3 })
    const jTarget = kit.arrow(kit.mat.glow(LA.j, 0.32), { radius: 0.05, head: 0.3 })
    const iLabel = kit.label('î', { kind: 'label' })
    const jLabel = kit.label('ĵ', { kind: 'label' })

    const outline = kit.line(LA.amber, 3)
    const areaLabel = kit.label('', { kind: 'value' })
    const arcLine = kit.line(LA.yellow, 4)
    const arcHead = kit.mesh(new THREE.ConeGeometry(0.1, 0.28, 18), kit.mat.plastic(LA.yellow, 0.3))
    arcHead.castShadow = false
    const kernel = kit.line(LA.red, 2.2, { dashed: true })
    const image = kit.rod(kit.mat.glow(LA.amber, 0.85), 0.03)
    image.mesh.name = 'imageLine'

    const vGhost = kit.arrow(kit.mat.glow(LA.yellow, 0.35), { radius: 0.04, head: 0.26 })
    const vArrow = kit.arrow(kit.mat.plastic(LA.yellow, 0.25), { radius: 0.05, head: 0.3 })
    vArrow.group.name = 'imageV'
    const stepX = kit.line(LA.i, 2.2, { dashed: true })
    const stepY = kit.line(LA.j, 2.2, { dashed: true })
    const vLabel = kit.label('v', { kind: 'label' })
    const avLabel = kit.label('', { kind: 'value' })

    let cur = { M: [1, 0, 0, 1] as Mat2, det: 1 }
    kit.inspect(square.mesh, () => ({
      name: 'Image of the unit square',
      lines: [`corners ${SQUARE.map((p) => txtVec(mul2(cur.M, p), 2)).join(' ')}`, `area = |det M| = ${fmt(Math.abs(cur.det), 4)}`],
    }))
    kit.inspect(letter.mesh, () => ({ name: 'Letter F', lines: ['An asymmetric shape: it reads backwards after a reflection.', `orientation: ${cur.det > 0 ? 'preserved' : cur.det < 0 ? 'reversed' : 'collapsed'}`] }))
    kit.inspect(iArrow.group, () => ({ name: 'Aî (first column)', lines: [txtVec([cur.M[0], cur.M[2]])] }))
    kit.inspect(jArrow.group, () => ({ name: 'Aĵ (second column)', lines: [txtVec([cur.M[1], cur.M[3]])] }))

    return {
      update({ data }, _v, opts) {
        const { M, A } = data
        cur = { M, det: data.detM }
        // Transformed grid: images of x = i and y = j, clipped to the window.
        grid.begin()
        for (let i = -N; i <= N; i++) {
          if (i === 0) continue
          for (const [p, q] of [
            [
              [i, -N],
              [i, N],
            ],
            [
              [-N, i],
              [N, i],
            ],
          ] as [Vec2, Vec2][]) {
            const c = clipSquare(mul2(M, p), mul2(M, q), W2)
            if (c) grid.push(v3(c[0][0], c[0][1], 0.016), v3(c[1][0], c[1][1], 0.016))
          }
        }
        grid.end()
        const ax = clipSquare(mul2(M, [-N, 0]), mul2(M, [N, 0]), W2)
        const ay = clipSquare(mul2(M, [0, -N]), mul2(M, [0, N]), W2)
        axisX.mesh.visible = !!ax
        axisY.mesh.visible = !!ay
        if (ax) axisX.set(v3(ax[0][0], ax[0][1], 0.02), v3(ax[1][0], ax[1][1], 0.02))
        if (ay) axisY.set(v3(ay[0][0], ay[0][1], 0.02), v3(ay[1][0], ay[1][1], 0.02))

        // Slabs: diag(M, s) with s = smooth sign of det M turns the sheet over when det < 0.
        const zs = data.flip * data.appear
        const L: Mat3 = [M[0], M[1], 0, M[2], M[3], 0, 0, 0, zs]
        for (const o of [square, disc, letter]) {
          o.mesh.visible = data.appear > 0.01
          o.apply(L, [0, 0, LIFT + (H / 2) * data.appear])
        }

        const e1 = mul2(M, [1, 0]),
          e2 = mul2(M, [0, 1])
        const g = data.basis
        iArrow.set(v3(0, 0, ARROW_Z), v3(g * e1[0], g * e1[1], ARROW_Z))
        jArrow.set(v3(0, 0, ARROW_Z), v3(g * e2[0], g * e2[1], ARROW_Z))
        tipI.position.copy(v3(e1[0], e1[1], ARROW_Z))
        tipJ.position.copy(v3(e2[0], e2[1], ARROW_Z))
        iArrow.group.visible &&= g > 0
        jArrow.group.visible &&= g > 0
        const named = data.u > 0.02
        const off = (e: Vec2) => {
          const l = len2(e) || 1
          return [e[0] + (0.28 * e[0]) / l, e[1] + (0.28 * e[1]) / l] as Vec2
        }
        const li = off(e1),
          lj = off(e2)
        iLabel.set(named ? 'Aî' : 'î').at(v3(li[0], li[1], ARROW_Z + 0.15)).show(g > 0.6 && len2(e1) > 0.08)
        jLabel.set(named ? 'Aĵ' : 'ĵ').at(v3(lj[0], lj[1], ARROW_Z + 0.15)).show(g > 0.6 && len2(e2) > 0.08)
        iTarget.group.visible = jTarget.group.visible = data.targets > 0
        if (data.targets > 0) {
          iTarget.set(v3(0, 0, ARROW_Z - 0.02), v3(A[0], A[2], ARROW_Z - 0.02))
          jTarget.set(v3(0, 0, ARROW_Z - 0.02), v3(A[1], A[3], ARROW_Z - 0.02))
        }

        // Area outline of the parallelogram.
        const corners = SQUARE.map((p) => mul2(M, p))
        const top = LIFT + H + 0.012
        outline.set(data.area > 0 ? [...corners, corners[0]].map((p) => v3(p[0], p[1], top)) : [])
        const cx = (corners[0][0] + corners[2][0]) / 2,
          cy = (corners[0][1] + corners[2][1]) / 2
        areaLabel.set(`area ${fmt(measuredArea(M), 3)}`).at(v3(cx, cy, top + 0.05)).show(data.area > 0.5)

        // Orientation arc from Aî to Aĵ (counter-clockwise if det > 0).
        const showArc = data.arc > 0 && len2(e1) > 0.05 && len2(e2) > 0.05 && Math.abs(data.detM) > 1e-6
        if (showArc) {
          const a1 = Math.atan2(e1[1], e1[0])
          const delta = Math.atan2(data.detM, e1[0] * e2[0] + e1[1] * e2[1]) * data.arc
          const r = 0.75
          const pts = arcPoints([0, 0, ARROW_Z], [1, 0, 0], [0, 1, 0], r, a1, a1 + delta, 36)
          arcLine.set(pts.map((p) => S(p)))
          const end = a1 + delta
          const dir = Math.sign(delta) || 1
          arcHead.position.copy(S(pts[pts.length - 1]))
          arcHead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), S([-Math.sin(end) * dir, Math.cos(end) * dir, 0]).normalize())
        } else arcLine.set([])
        arcHead.visible = showArc && Math.abs(data.detM) > 1e-6

        // Collapse: kernel (dashed) and image line.
        const [a, b, c, d] = A
        const showKernel = data.kernel > 0 && A.some((x) => Math.abs(x) > 1e-12)
        if (showKernel) {
          const k: Vec2 = Math.hypot(a, b) > 1e-9 ? [-b, a] : [-d, c]
          const kl = len2(k)
          const kk = clipSquare([(-20 * k[0]) / kl, (-20 * k[1]) / kl], [(20 * k[0]) / kl, (20 * k[1]) / kl], W2)!
          kernel.set(kk.map((p) => v3(p[0], p[1], 0.03)))
          const col: Vec2 = Math.hypot(a, c) > 1e-9 ? [a, c] : [b, d]
          const cl = len2(col)
          const ii = clipSquare([(-20 * col[0]) / cl, (-20 * col[1]) / cl], [(20 * col[0]) / cl, (20 * col[1]) / cl], W2)!
          image.set(v3(ii[0][0], ii[0][1], 0.04), v3(ii[1][0], ii[1][1], 0.04))
        } else kernel.set([])
        image.mesh.visible = showKernel && data.u > 0.98

        // Selected vector and its image as a combination of the columns.
        const v = data.v
        const Mv = mul2(M, v)
        vGhost.group.visible = vArrow.group.visible = data.vec > 0
        if (data.vec > 0) {
          vGhost.set(v3(0, 0, ARROW_Z), v3(v[0], v[1], ARROW_Z))
          vArrow.set(v3(0, 0, ARROW_Z + 0.01), v3(Mv[0] * data.vec, Mv[1] * data.vec, ARROW_Z + 0.01))
        }
        vLabel.at(v3(v[0] * 1.08, v[1] * 1.08, ARROW_Z + 0.2)).show(data.vec > 0.5 && len2(v) > 0.2)
        avLabel.set(`Av = ${txtVec(Mv, 2)}`).at(v3(Mv[0], Mv[1], ARROW_Z + 0.35)).show(data.vec > 0.9 && len2(Mv) > 0.1)
        const k1 = Math.min(1, data.decomp * 2),
          k2 = Math.max(0, data.decomp * 2 - 1)
        const p1 = [v[0] * e1[0] * k1, v[0] * e1[1] * k1] as Vec2
        stepX.set(data.decomp > 0 && opts.helpers ? [v3(0, 0, ARROW_Z), v3(p1[0], p1[1], ARROW_Z)] : [])
        stepY.set(k2 > 0 && opts.helpers ? [v3(p1[0], p1[1], ARROW_Z), v3(p1[0] + v[1] * e2[0] * k2, p1[1] + v[1] * e2[1] * k2, ARROW_Z)] : [])
      },
    }
  },
}

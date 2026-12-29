import * as THREE from 'three'
import { ease, phase, sequence, type StageText } from '../../animations/timeline'
import type { Concept, Readout, Values } from '../types'
import { fmt } from '../types'
import { add3, angle3, cross3, dot3, lerp3, norm3, perp3, proj3, scale3, sub3, texNum, texVec, txtNum, txtVec, unit3, type Vec3 } from './la'
import { LA, Poly, S, arcPoints } from './draw'

export const OPS = ['Addition', 'Subtraction', 'Dot product', 'Cross product', 'Projection', 'Unit vector'] as const
const L = 4.2 // half-size of the framed space

export type ArrowId = 'a' | 'b' | 'r' | 'a2' | 'b2' | 'x' | 'u' | 'ub' | 'r2'
export type Arc = { c: Vec3; u: Vec3; v: Vec3; r: number; a0: number; a1: number }
export type VecData = {
  op: number
  a: Vec3
  b: Vec3
  arrows: { id: ArrowId; from: Vec3; to: Vec3 }[]
  face: { pts: Vec3[]; color: string; opacity: number } | null
  arc: Arc | null
  curl: Arc | null
  dashed: Vec3[][]
  rightAngles: { at: Vec3; u: Vec3; v: Vec3 }[]
  sphere: number
  disc: { n: Vec3; r: number; opacity: number; color: string } | null
  path: Vec3[] | null
  ticks: Vec3[]
  names: { text: string; at: Vec3 }[]
  values: { text: string; at: Vec3 }[]
}

const tipLabel = (from: Vec3, to: Vec3, push = 0.32): Vec3 => {
  const d = unit3(sub3(to, from)) ?? [0, 0, 1]
  return [to[0] + d[0] * push, to[1] + d[1] * push, to[2] + d[2] * push + 0.12]
}
const mid = (p: Vec3, q: Vec3): Vec3 => lerp3(p, q, 0.5)
const deg = (r: number) => (r * 180) / Math.PI

/** Everything an operation needs, computed once from a and b (exact closed forms). */
export function vectorFacts(a: Vec3, b: Vec3) {
  const na = norm3(a),
    nb = norm3(b)
  const cross = cross3(a, b)
  const P = proj3(a, b)
  return {
    sum: add3(a, b),
    diff: sub3(a, b),
    dot: dot3(a, b),
    na,
    nb,
    theta: angle3(a, b),
    cross,
    area: norm3(cross),
    proj: P,
    perp: P ? sub3(a, P) : null,
    ua: unit3(a),
    ub: unit3(b),
  }
}

/** Area of the drawn parallelogram face (two triangles of its generated corners). */
export function polygonArea(pts: Vec3[]) {
  let s: Vec3 = [0, 0, 0]
  for (let i = 1; i < pts.length - 1; i++) s = add3(s, cross3(sub3(pts[i], pts[0]), sub3(pts[i + 1], pts[0])))
  return norm3(s) / 2
}

type StageDef = StageText & { duration: number }

export function vectorModel(values: Values) {
  const op = Math.max(0, Math.min(OPS.length - 1, Math.round(values.op)))
  const a: Vec3 = [values.ax, values.ay, values.az]
  const b: Vec3 = [values.bx, values.by, values.bz]
  const F = vectorFacts(a, b)
  const A = `\\textcolor{${LA.teal}}`,
    B = `\\textcolor{${LA.violet}}`,
    R = `\\textcolor{${LA.amber}}`,
    X = `\\textcolor{${LA.rose}}`,
    U = `\\textcolor{${LA.yellow}}`
  const ta = txtVec(a),
    tb = txtVec(b)
  const zeroA = F.na < 1e-9,
    zeroB = F.nb < 1e-9
  const thetaTxt = Number.isFinite(F.theta) ? `${fmt(deg(F.theta), 2)}°` : 'undefined (zero vector)'
  const intro: StageDef = {
    id: 'vectors',
    label: 'Two vectors in space',
    duration: 3,
    simple: 'Two arrows start at the origin: a (teal) and b (violet). Each is a displacement — so far along x, so far along y and so far up or down in z. Dashed drop lines show where each tip sits above the floor grid.',
    math: `a = ${ta}, b = ${tb}. Lengths |a| = √(a_x² + a_y² + a_z²) = ${fmt(F.na, 4)} and |b| = ${fmt(F.nb, 4)}.`,
    advanced: 'A free vector is determined only by length and direction, so an arrow may be slid anywhere without changing the vector; drawing from the origin identifies vectors with points of ℝ³.',
    tex: `${A}{\\mathbf a} = ${texVec(a)},\\quad ${B}{\\mathbf b} = ${texVec(b)}`,
  }
  let defs: StageDef[]
  switch (op) {
    case 0:
      defs = [
        intro,
        {
          id: 'slide',
          label: 'Tip to tail',
          duration: 4,
          simple: 'Slide a copy of b so its tail sits on the tip of a. Sliding does not change a vector: same length, same direction.',
          math: `The copy of b now runs from a = ${ta} to a + b = ${txtVec(F.sum)}.`,
          advanced: 'Translating an arrow leaves the vector unchanged; this translation invariance is what makes the tip-to-tail construction legitimate.',
          tex: `${A}{\\mathbf a} + ${B}{\\mathbf b}`,
        },
        {
          id: 'resultant',
          label: 'The resultant a + b',
          duration: 4,
          simple: 'The amber arrow goes straight from the start of a to the end of the moved b. Walking along a and then b lands you exactly where a + b points.',
          math: `a + b = (${txtNum(a[0])} + ${txtNum(b[0])}, ${txtNum(a[1])} + ${txtNum(b[1])}, ${txtNum(a[2])} + ${txtNum(b[2])}) = ${txtVec(F.sum)}, with |a + b| = ${fmt(norm3(F.sum), 4)}.`,
          advanced: `Triangle inequality: |a + b| ≤ |a| + |b|, here ${fmt(norm3(F.sum), 4)} ≤ ${fmt(F.na + F.nb, 4)}, with equality only when a and b point the same way.`,
          tex: `${R}{\\mathbf a + \\mathbf b} = ${texVec(F.sum)}`,
        },
        {
          id: 'parallelogram',
          label: 'Parallelogram: b + a = a + b',
          duration: 4.5,
          view: 'oblique',
          simple: 'Now take b first and then a. You arrive at the same point: the two routes are the sides of a parallelogram, and a + b is its diagonal.',
          math: 'a + b = b + a (commutativity). The glass parallelogram has sides a and b and diagonal a + b.',
          advanced: `Parallelogram law: |a + b|² + |a − b|² = 2|a|² + 2|b|²; here ${fmt(norm3(F.sum) ** 2, 3)} + ${fmt(norm3(F.diff) ** 2, 3)} = ${fmt(2 * F.na ** 2 + 2 * F.nb ** 2, 3)}.`,
          tex: `${A}{\\mathbf a} + ${B}{\\mathbf b} = ${B}{\\mathbf b} + ${A}{\\mathbf a}`,
        },
        {
          id: 'components',
          label: 'Add component by component',
          duration: 4.5,
          simple: 'Adding vectors is just adding their x parts, their y parts and their z parts. The coloured steps walk the x, then the y, then the z part of a + b.',
          math: `(a_x + b_x, a_y + b_y, a_z + b_z) = (${txtNum(F.sum[0])}, ${txtNum(F.sum[1])}, ${txtNum(F.sum[2])}).`,
          advanced: 'Addition is component-wise in every basis because taking coordinates is a linear map; the steps are the projections of a + b onto the coordinate axes.',
          tex: `\\mathbf a + \\mathbf b = \\begin{bmatrix}\\textcolor{${LA.i}}{a_x + b_x}\\\\ \\textcolor{${LA.j}}{a_y + b_y}\\\\ \\textcolor{${LA.k}}{a_z + b_z}\\end{bmatrix}`,
        },
      ]
      break
    case 1:
      defs = [
        intro,
        {
          id: 'negate',
          label: 'Negate b',
          duration: 4,
          simple: 'First turn b around: −b has the same length but points the opposite way. Watch it shrink through zero and grow out the other side.',
          math: `−b = (−1)·b = ${txtVec(scale3(b, -1))}; |−b| = |b| = ${fmt(F.nb, 4)}.`,
          advanced: 'Scalar multiplication by k scales length by |k| and reverses direction for k < 0; the animation shows k·b for k going from 1 to −1.',
          tex: `${X}{-\\mathbf b} = (-1)\\,${B}{\\mathbf b}`,
        },
        {
          id: 'tail',
          label: 'a + (−b)',
          duration: 4,
          simple: 'Now add −b to a the usual way: slide −b so its tail is on the tip of a.',
          math: `The copy of −b runs from a = ${ta} to a + (−b) = ${txtVec(F.diff)}.`,
          advanced: 'Subtraction is defined as adding the additive inverse: a − b := a + (−b).',
          tex: `${A}{\\mathbf a} + (${X}{-\\mathbf b})`,
        },
        {
          id: 'difference',
          label: 'The difference a − b',
          duration: 4,
          simple: 'The amber arrow from the origin to that point is a − b.',
          math: `a − b = ${txtVec(F.diff)}, |a − b| = ${fmt(norm3(F.diff), 4)}.`,
          advanced: 'Component-wise: (a_x − b_x, a_y − b_y, a_z − b_z). Note a − b ≠ b − a: they are opposite vectors.',
          tex: `${R}{\\mathbf a - \\mathbf b} = ${texVec(F.diff)}`,
        },
        {
          id: 'tiptotip',
          label: 'From the tip of b to the tip of a',
          duration: 4.5,
          view: 'oblique',
          simple: 'Slide a − b so it starts at the tip of b: it ends exactly at the tip of a. The difference is the arrow that takes you from b to a.',
          math: `b + (a − b) = a, so a − b joins the two tips. Its length is the distance between the points: ${fmt(norm3(F.diff), 4)}.`,
          advanced: 'This is why displacement between positions p and q is q − p, and distance is |q − p| = √((q_x − p_x)² + (q_y − p_y)² + (q_z − p_z)²).',
          tex: `${B}{\\mathbf b} + (${R}{\\mathbf a - \\mathbf b}) = ${A}{\\mathbf a}`,
        },
      ]
      break
    case 2:
      defs = [
        intro,
        {
          id: 'angle',
          label: 'The angle between them',
          duration: 4,
          simple: 'Two arrows from the same point always lie in a common flat plane, and the arc measures the angle between them.',
          math: `θ = ${thetaTxt}, cos θ = ${Number.isFinite(F.theta) ? fmt(Math.cos(F.theta), 4) : '—'}.`,
          advanced: 'The angle is defined by cos θ = a·b / (|a||b|), which is guaranteed to lie in [−1, 1] by the Cauchy–Schwarz inequality |a·b| ≤ |a||b|.',
          tex: `\\cos\\theta = \\frac{\\mathbf a\\cdot\\mathbf b}{|\\mathbf a|\\,|\\mathbf b|}`,
        },
        {
          id: 'project',
          label: 'Shadow of a on b',
          duration: 4.5,
          view: 'oblique',
          simple: 'Shine a light perpendicular to b: a casts a shadow on the line through b. Its signed length says how much of a points along b.',
          math: `comp_b a = |a| cos θ = a·b / |b| = ${zeroB ? '— (b = 0)' : fmt(F.dot / F.nb, 4)}.`,
          advanced: 'The foot of the perpendicular is the closest point of the line to the tip of a; the drop line is orthogonal to b.',
          tex: `\\operatorname{comp}_{\\mathbf b}\\mathbf a = ${R}{|\\mathbf a|\\cos\\theta}`,
        },
        {
          id: 'product',
          label: 'Dot product as an area',
          duration: 4.5,
          simple: 'Multiply the shadow length by the length of b: that is the dot product. The rectangle has one side |b| and the other the shadow, so its area is |a·b|; it is teal when a·b > 0 and rose when a·b < 0.',
          math: `a·b = |b|·comp_b a = a_x b_x + a_y b_y + a_z b_z = ${txtNum(a[0] * b[0], 3)} + ${txtNum(a[1] * b[1], 3)} + ${txtNum(a[2] * b[2], 3)} = ${txtNum(F.dot, 4)}.`,
          advanced: 'The geometric form |a||b|cos θ and the algebraic sum agree by the law of cosines: |a − b|² = |a|² + |b|² − 2|a||b|cos θ, and expanding the left side gives |a|² + |b|² − 2Σaᵢbᵢ.',
          tex: `\\mathbf a\\cdot\\mathbf b = ${R}{|\\mathbf a||\\mathbf b|\\cos\\theta} = a_xb_x + a_yb_y + a_zb_z`,
        },
        {
          id: 'sign',
          label: 'Sign of the dot product',
          duration: 4.5,
          simple: `The glass disc is every direction perpendicular to b, where the dot product is zero. a is on the ${F.dot > 1e-9 ? 'same side as b, so a·b > 0' : F.dot < -1e-9 ? 'opposite side, so a·b < 0' : 'disc itself, so a·b = 0'}.`,
          math: `a·b = ${txtNum(F.dot, 4)}: ${F.dot > 1e-9 ? 'acute angle (θ < 90°)' : F.dot < -1e-9 ? 'obtuse angle (θ > 90°)' : 'perpendicular (θ = 90°) or a zero vector'}.`,
          advanced: 'The set {x : x·b = 0} is the plane through the origin with normal b; the dot product with b is a linear function that is positive on one half-space and negative on the other.',
          tex: `\\mathbf a\\cdot\\mathbf b ${F.dot > 1e-9 ? '> 0' : F.dot < -1e-9 ? '< 0' : '= 0'}`,
        },
      ]
      break
    case 3:
      defs = [
        intro,
        {
          id: 'plane',
          label: 'The plane of a and b',
          duration: 3.5,
          simple: 'The two arrows span a flat plane (the faint disc). The cross product will point straight out of that plane.',
          math: `θ = ${thetaTxt}; sin θ = ${Number.isFinite(F.theta) ? fmt(Math.sin(F.theta), 4) : '—'}.`,
          advanced: 'If a and b are parallel (or one is zero) they span only a line, and the cross product is the zero vector.',
          tex: `\\operatorname{span}\\{${A}{\\mathbf a}, ${B}{\\mathbf b}\\}`,
        },
        {
          id: 'parallelogram',
          label: 'Parallelogram area',
          duration: 4.5,
          view: 'oblique',
          simple: 'Complete the parallelogram with sides a and b. Its area is base × height = |a| · (|b| sin θ).',
          math: `Area = |a||b| sin θ = ${fmt(F.na, 3)} · ${fmt(F.nb, 3)} · ${Number.isFinite(F.theta) ? fmt(Math.sin(F.theta), 4) : '0'} = ${fmt(F.area, 4)}.`,
          advanced: 'The measured readout sums the areas of the two triangles of the drawn face; it agrees with |a × b| to rounding.',
          tex: `\\text{area} = ${R}{|\\mathbf a||\\mathbf b|\\sin\\theta}`,
        },
        {
          id: 'perpendicular',
          label: 'a × b: perpendicular, length = area',
          duration: 4.5,
          simple: 'The cross product grows straight out of the plane. Its length equals the area of the parallelogram, and it is at right angles to both a and b.',
          math: `a × b = ${txtVec(F.cross)}, |a × b| = ${fmt(F.area, 4)}; (a × b)·a = ${txtNum(dot3(F.cross, a), 6)}, (a × b)·b = ${txtNum(dot3(F.cross, b), 6)}.`,
          advanced: 'The cross product is the unique vector with |a × b| = |a||b|sin θ, orthogonal to a and b, such that (a, b, a × b) is right-handed (for non-parallel a, b).',
          tex: `${R}{\\mathbf a\\times\\mathbf b} \\perp ${A}{\\mathbf a},\\ ${B}{\\mathbf b},\\quad |\\mathbf a\\times\\mathbf b| = \\text{area}`,
        },
        {
          id: 'righthand',
          label: 'Right-hand rule',
          duration: 5.5,
          view: 'close',
          simple: 'Point the fingers of your right hand along a and curl them toward b (the yellow curling arrow). Your thumb points along a × b. Swap the order and the thumb flips: b × a points the opposite way.',
          math: `b × a = −(a × b) = ${txtVec(scale3(F.cross, -1))}: the cross product is anti-commutative.`,
          advanced: 'Orientation: det[a b a×b] = |a × b|² ≥ 0, so (a, b, a × b) has the same handedness as (î, ĵ, k̂). In a left-handed coordinate system the formula would give the opposite arrow.',
          tex: `${B}{\\mathbf b}\\times${A}{\\mathbf a} = -(${A}{\\mathbf a}\\times${B}{\\mathbf b})`,
        },
        {
          id: 'components',
          label: 'Component formula',
          duration: 4,
          simple: 'The coordinates come from a determinant pattern: each component uses the other two components of a and b.',
          math: `a × b = (a_y b_z − a_z b_y, a_z b_x − a_x b_z, a_x b_y − a_y b_x) = ${txtVec(F.cross)}.`,
          advanced: 'Formally a × b = det[[î, ĵ, k̂], [a_x, a_y, a_z], [b_x, b_y, b_z]]; the coloured steps show the x, y and z components of a × b.',
          tex: `\\mathbf a\\times\\mathbf b = \\begin{vmatrix}\\textcolor{${LA.i}}{\\hat\\imath} & \\textcolor{${LA.j}}{\\hat\\jmath} & \\textcolor{${LA.k}}{\\hat k}\\\\ a_x & a_y & a_z\\\\ b_x & b_y & b_z\\end{vmatrix}`,
        },
      ]
      break
    case 4:
      defs = [
        intro,
        {
          id: 'line',
          label: 'The line through b',
          duration: 3.5,
          simple: 'Extend b into a full line through the origin (dashed). We want the point on this line nearest to the tip of a.',
          math: 'The line is {s·b : s real}. The projection will be the multiple s·b closest to a.',
          advanced: 'Minimising |a − s b|² = |a|² − 2s a·b + s²|b|² over s gives s = a·b / |b|².',
          tex: `\\{\\,s\\,${B}{\\mathbf b} : s\\in\\mathbb R\\}`,
        },
        {
          id: 'drop',
          label: 'Drop a perpendicular',
          duration: 4.5,
          view: 'oblique',
          simple: 'From the tip of a, drop straight down onto the line, meeting it at a right angle.',
          math: `The foot is at s·b with s = a·b / |b|² = ${zeroB ? '— (b = 0)' : fmt(F.dot / (F.nb * F.nb), 4)}.`,
          advanced: 'The residual a − s b is orthogonal to b exactly at the minimiser, the defining property of an orthogonal projection.',
          tex: `s = \\frac{\\mathbf a\\cdot\\mathbf b}{\\mathbf b\\cdot\\mathbf b}`,
        },
        {
          id: 'projection',
          label: 'The projection vector',
          duration: 4,
          simple: 'The amber arrow from the origin to the foot is the projection of a onto b: the part of a that points along b.',
          math: `proj_b a = (a·b / |b|²) b = ${F.proj ? txtVec(F.proj) : '— (b = 0)'}, length ${F.proj ? fmt(norm3(F.proj), 4) : '—'}.`,
          advanced: 'As a matrix, proj_b = b bᵀ / (bᵀb): symmetric, rank 1, and idempotent (projecting twice changes nothing).',
          tex: `${R}{\\operatorname{proj}_{\\mathbf b}\\mathbf a} = \\frac{\\mathbf a\\cdot\\mathbf b}{|\\mathbf b|^2}\\,\\mathbf b`,
        },
        {
          id: 'orthogonal',
          label: 'Parallel + perpendicular',
          duration: 4.5,
          simple: 'The rose arrow is what is left over: it is perpendicular to b. Together, amber + rose rebuild a exactly.',
          math: `a − proj_b a = ${F.perp ? txtVec(F.perp) : '—'}, and (a − proj_b a)·b = ${F.perp ? txtNum(dot3(F.perp, b), 6) : '—'}.`,
          advanced: 'Orthogonal decomposition a = a∥ + a⊥ is unique; it is the first step of Gram–Schmidt and of least-squares fitting.',
          tex: `${A}{\\mathbf a} = ${R}{\\mathbf a_\\parallel} + ${X}{\\mathbf a_\\perp},\\quad ${X}{\\mathbf a_\\perp}\\cdot${B}{\\mathbf b} = 0`,
        },
      ]
      break
    default:
      defs = [
        intro,
        {
          id: 'sphere',
          label: 'The unit sphere',
          duration: 3.5,
          simple: 'The glass ball has radius 1. Every arrow from the centre to its surface has length exactly 1 — a unit vector.',
          math: 'Unit sphere: {x : |x| = 1}. Unit vectors describe pure direction.',
          advanced: 'Directions in ℝ³ correspond one-to-one with points on the unit sphere S².',
          tex: `|${U}{\\hat{\\mathbf u}}| = 1`,
        },
        {
          id: 'length',
          label: 'Measure |a|',
          duration: 4,
          simple: 'The small beads mark each whole unit along a. Its length is a little more than the number of beads.',
          math: `|a| = √(${txtNum(a[0])}² + ${txtNum(a[1])}² + ${txtNum(a[2])}²) = ${fmt(F.na, 4)}.`,
          advanced: 'The Euclidean norm comes from Pythagoras applied twice: first in the floor plane, then with the vertical component.',
          tex: `|\\mathbf a| = \\sqrt{a_x^2 + a_y^2 + a_z^2}`,
        },
        {
          id: 'normalize',
          label: 'Normalize: divide by the length',
          duration: 5,
          simple: 'Shrink (or stretch) a along its own line until its tip touches the sphere. Same direction, length 1.',
          math: zeroA ? 'a = 0 has no direction, so it cannot be normalised.' : `â = a / |a| = ${txtVec(F.ua!)}.`,
          advanced: 'Normalisation is the map x ↦ x/|x|, defined for x ≠ 0; it is the radial projection onto the unit sphere.',
          tex: `${U}{\\hat{\\mathbf a}} = \\frac{\\mathbf a}{|\\mathbf a|}`,
        },
        {
          id: 'direction',
          label: 'Directions keep their angle',
          duration: 4.5,
          view: 'oblique',
          simple: 'Normalise b too. Both unit arrows now end on the sphere, and the angle between them is the same as before.',
          math: zeroB ? 'b = 0 cannot be normalised.' : `b̂ = ${txtVec(F.ub!)}; â·b̂ = cos θ = ${Number.isFinite(F.theta) ? fmt(Math.cos(F.theta), 4) : '—'}.`,
          advanced: 'For unit vectors the dot product is exactly the cosine of the angle, and the great-circle distance on the sphere is θ itself.',
          tex: `${U}{\\hat{\\mathbf a}}\\cdot${U}{\\hat{\\mathbf b}} = \\cos\\theta`,
        },
      ]
  }
  const summaryTex = [
    `${R}{\\mathbf a + \\mathbf b} = ${texVec(F.sum)}`,
    `${R}{\\mathbf a - \\mathbf b} = ${texVec(F.diff)},\\ |\\mathbf a - \\mathbf b| = ${texNum(+norm3(F.diff).toFixed(4), 4)}`,
    `\\mathbf a\\cdot\\mathbf b = ${texNum(F.dot, 4)},\\ \\theta = ${Number.isFinite(F.theta) ? fmt(deg(F.theta), 2) + '^\\circ' : '\\text{undefined}'}`,
    `${R}{\\mathbf a\\times\\mathbf b} = ${texVec(F.cross)},\\ |\\mathbf a\\times\\mathbf b| = ${texNum(+F.area.toFixed(4), 4)}`,
    `${R}{\\operatorname{proj}_{\\mathbf b}\\mathbf a} = ${F.proj ? texVec(F.proj) : '\\text{undefined}'}`,
    `${U}{\\hat{\\mathbf a}} = ${F.ua ? texVec(F.ua, 3) : '\\text{undefined}'}`,
  ][op]
  defs.push({
    id: 'summary',
    label: 'Summary',
    duration: 3.5,
    simple: [
      'Vector addition: walk one arrow then the other; the order does not matter.',
      'Vector subtraction: a − b is the arrow from the tip of b to the tip of a.',
      'The dot product multiplies the length of b by the shadow of a on b; its sign tells you whether the angle is acute or obtuse.',
      'The cross product is perpendicular to both vectors, follows the right-hand rule, and its length is the parallelogram area.',
      'Projection splits a into a part along b and a part perpendicular to b.',
      'A unit vector keeps only the direction: divide by the length.',
    ][op],
    math: [
      `a + b = ${txtVec(F.sum)}.`,
      `a − b = ${txtVec(F.diff)}, distance between the tips ${fmt(norm3(F.diff), 4)}.`,
      `a·b = ${txtNum(F.dot, 4)} = |a||b|cos θ with θ = ${thetaTxt}.`,
      `a × b = ${txtVec(F.cross)}, |a × b| = ${fmt(F.area, 4)} = parallelogram area.`,
      `proj_b a = ${F.proj ? txtVec(F.proj) : '—'}, a⊥ = ${F.perp ? txtVec(F.perp) : '—'}.`,
      `â = ${F.ua ? txtVec(F.ua) : '—'}, b̂ = ${F.ub ? txtVec(F.ub) : '—'}.`,
    ][op],
    advanced: [
      'ℝ³ with addition and scalar multiplication is the model vector space; the same rules hold in any dimension.',
      'Distances in ℝⁿ are norms of differences; the triangle inequality |a − c| ≤ |a − b| + |b − c| follows from that of addition.',
      'The dot product is a symmetric positive-definite bilinear form; it defines lengths and angles (an inner product).',
      'The cross product exists only in ℝ³ (and ℝ⁷); it is bilinear, anti-commutative, and |a × b|² + (a·b)² = |a|²|b|² (Lagrange identity).',
      'Projection onto a subspace minimises distance; for several orthonormal directions it is the sum of the individual projections.',
      'Unit vectors make dot products into cosines and are used for normals, directions of motion and orthonormal bases.',
    ][op],
    tex: summaryTex,
  })
  const stages = sequence(defs)
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const prog = (t: number, id: string, a0 = 0.3, a1 = 0.6) => (St[id] ? ease.inOut(phase(t, St[id].start + a0, St[id].end - a1)) : 0)
  const after = (t: number, id: string) => (St[id] ? t >= St[id].start : false)

  return {
    duration: St.summary.end,
    stages,
    at(t: number) {
      const g = ease.out(phase(t, 0.2, 1.8))
      const O: Vec3 = [0, 0, 0]
      const d: VecData = { op, a, b, arrows: [], face: null, arc: null, curl: null, dashed: [], rightAngles: [], sphere: 0, disc: null, path: null, ticks: [], names: [], values: [] }
      const arrow = (id: ArrowId, from: Vec3, to: Vec3) => d.arrows.push({ id, from, to })
      const name = (text: string, from: Vec3, to: Vec3) => norm3(sub3(to, from)) > 0.15 && d.names.push({ text, at: tipLabel(from, to) })
      let showA = true,
        showB = true
      const angleArc = (r = 0.75, k = 1): Arc | null => {
        if (!F.ua || !F.ub || !Number.isFinite(F.theta) || F.theta < 1e-3) return null
        const w = unit3(sub3(F.ub, scale3(F.ua, dot3(F.ub, F.ua)))) ?? perp3(F.ua)
        return { c: O, u: F.ua, v: w, r, a0: 0, a1: F.theta * k }
      }
      const values: Readout[] = [
        { label: 'a', value: ta, kind: 'model' },
        { label: 'b', value: tb, kind: 'model' },
        { label: '|a|', value: F.na, kind: 'exact', digits: 4 },
        { label: '|b|', value: F.nb, kind: 'exact', digits: 4 },
      ]
      let tex = `${A}{\\mathbf a} = ${texVec(a)},\\ ${B}{\\mathbf b} = ${texVec(b)}`
      let note = `a = ${ta}, b = ${tb}.`
      const stage = stages.find((s) => t >= s.start && t < s.end)?.id ?? 'summary'
      if (op === 0) {
        const s1 = prog(t, 'slide')
        const kr = prog(t, 'resultant', 0.2, 1.2)
        const s2 = prog(t, 'parallelogram', 0.2, 1.2)
        if (after(t, 'slide')) arrow('b2', scale3(a, s1), add3(scale3(a, s1), b))
        if (after(t, 'resultant')) arrow('r', O, scale3(F.sum, kr))
        if (after(t, 'parallelogram')) {
          arrow('a2', scale3(b, s2), add3(scale3(b, s2), a))
          d.face = { pts: [O, a, F.sum, b], color: LA.amber, opacity: 0.22 * s2 }
        }
        if (after(t, 'components')) {
          const r = prog(t, 'components', 0.2, 1.0) * 3
          const p1: Vec3 = [F.sum[0], 0, 0],
            p2: Vec3 = [F.sum[0], F.sum[1], 0]
          const pts: Vec3[] = [O, lerp3(O, p1, Math.min(1, r))]
          if (r > 1) pts.push(lerp3(p1, p2, Math.min(1, r - 1)))
          if (r > 2) pts.push(lerp3(p2, F.sum, r - 2))
          d.path = pts
        }
        if (kr > 0.5) name('a + b', O, F.sum)
        if (kr > 0.9) d.values.push({ text: txtVec(F.sum, 2), at: add3(tipLabel(O, F.sum, 0.4), [0, 0, 0.35]) })
        values.push({ label: 'a + b', value: txtVec(F.sum), kind: 'exact', emphasis: stage === 'resultant' }, { label: '|a + b|', value: norm3(F.sum), kind: 'exact', digits: 4 }, { label: 'b + a', value: txtVec(add3(b, a)), kind: 'exact', emphasis: stage === 'parallelogram' })
        if (stage === 'slide') note = 'Sliding b keeps its length and direction; its tail now sits on the tip of a.'
        if (stage === 'resultant') {
          tex = `${R}{\\mathbf a + \\mathbf b} = ${texVec(a)} + ${texVec(b)} = ${texVec(F.sum)}`
          note = `a + b = ${txtVec(F.sum)}, length ${fmt(norm3(F.sum), 4)}.`
        }
        if (stage === 'parallelogram') {
          tex = `${A}{\\mathbf a} + ${B}{\\mathbf b} = ${B}{\\mathbf b} + ${A}{\\mathbf a} = ${texVec(F.sum)}`
          note = 'Either order reaches the same corner of the parallelogram.'
        }
        if (stage === 'components' || stage === 'summary') {
          tex = `\\begin{bmatrix}${texNum(a[0])} + ${texNum(b[0])}\\\\ ${texNum(a[1])} + ${texNum(b[1])}\\\\ ${texNum(a[2])} + ${texNum(b[2])}\\end{bmatrix} = ${texVec(F.sum)}`
          note = `x: ${txtNum(F.sum[0])}, y: ${txtNum(F.sum[1])}, z: ${txtNum(F.sum[2])} — each component added separately.`
        }
      } else if (op === 1) {
        const sn = prog(t, 'negate', 0.3, 0.8)
        const st = prog(t, 'tail')
        const kr = prog(t, 'difference', 0.2, 1.2)
        const s3 = prog(t, 'tiptotip', 0.2, 1.4)
        const negB = scale3(b, -1)
        if (after(t, 'negate')) {
          const f = 1 - 2 * sn
          if (after(t, 'tail')) arrow('x', scale3(a, st), add3(scale3(a, st), negB))
          else arrow('x', O, scale3(b, f))
          if (f < -0.3 || after(t, 'tail')) name('−b', after(t, 'tail') ? scale3(a, st) : O, after(t, 'tail') ? add3(scale3(a, st), negB) : scale3(b, f))
        }
        if (after(t, 'difference')) {
          arrow('r', O, scale3(F.diff, kr))
          if (kr > 0.5) name('a − b', O, F.diff)
        }
        if (after(t, 'tiptotip')) {
          arrow('r2', scale3(b, s3), add3(scale3(b, s3), F.diff))
          if (s3 > 0.95) d.values.push({ text: `|a − b| = ${fmt(norm3(F.diff), 3)}`, at: add3(mid(a, b), [0, 0, 0.35]) })
        }
        values.push({ label: '−b', value: txtVec(negB), kind: 'exact' }, { label: 'a − b', value: txtVec(F.diff), kind: 'exact', emphasis: stage === 'difference' }, { label: '|a − b| (distance)', value: norm3(F.diff), kind: 'exact', digits: 4, emphasis: stage === 'tiptotip' })
        if (stage === 'negate') {
          tex = `(${texNum(+(1 - 2 * sn).toFixed(2))})\\,${B}{\\mathbf b} = ${texVec(scale3(b, +(1 - 2 * sn).toFixed(2)))}`
          note = 'k·b for k going from 1 to −1: the arrow shrinks through zero and reappears reversed.'
        }
        if (stage === 'tail') {
          tex = `${A}{\\mathbf a} + (${X}{-\\mathbf b}) = ${texVec(a)} + ${texVec(negB)}`
          note = '−b slides so its tail sits on the tip of a.'
        }
        if (stage === 'difference') {
          tex = `${R}{\\mathbf a - \\mathbf b} = ${texVec(F.diff)}`
          note = `a − b = ${txtVec(F.diff)}.`
        }
        if (stage === 'tiptotip' || stage === 'summary') {
          tex = `|\\mathbf a - \\mathbf b| = \\sqrt{${F.diff.map((x) => `(${texNum(x)})^2`).join(' + ')}} = ${texNum(+norm3(F.diff).toFixed(4), 4)}`
          note = `Placed at the tip of b, a − b ends on the tip of a: the tips are ${fmt(norm3(F.diff), 4)} apart.`
        }
      } else if (op === 2) {
        const ka = prog(t, 'angle', 0.2, 1.4)
        const sd = prog(t, 'project', 0.2, 2.4)
        const kp = prog(t, 'project', 2.3, 0.6)
        const kr = prog(t, 'product', 0.3, 1.2)
        if (after(t, 'angle')) {
          d.arc = angleArc(0.75, ka)
          if (ka > 0.9 && d.arc) d.names.push({ text: `θ = ${fmt(deg(F.theta), 1)}°`, at: scale3(add3(F.ua!, F.ub!), 0.62) })
        }
        if (after(t, 'project') && F.proj && F.ub) {
          d.dashed.push([scale3(F.ub, -L), scale3(F.ub, L)])
          d.dashed.push([a, lerp3(a, F.proj, sd)])
          if (kp > 0) arrow('r', O, scale3(F.proj, kp))
          if (sd > 0.98 && F.perp && norm3(F.perp) > 1e-6 && norm3(F.proj) > 1e-6) d.rightAngles.push({ at: F.proj, u: unit3(F.perp)!, v: scale3(unit3(F.proj)!, -1) })
          if (kp > 0.9) d.values.push({ text: `comp = ${fmt(F.dot / F.nb, 3)}`, at: add3(mid(O, F.proj), [0, 0, -0.35]) })
        }
        if (after(t, 'product') && F.ub && !zeroB) {
          const w = F.perp && norm3(F.perp) > 1e-9 ? unit3(F.perp)! : perp3(F.ub)
          const h = (Math.abs(F.dot) / F.nb) * kr
          d.face = { pts: [O, b, add3(b, scale3(w, h)), scale3(w, h)], color: F.dot >= 0 ? LA.teal : LA.rose, opacity: 0.32 }
          if (kr > 0.9) d.values.push({ text: `area |a·b| = ${fmt(Math.abs(F.dot), 3)}`, at: add3(add3(scale3(b, 0.5), scale3(w, h * 0.5)), [0, 0, 0.3]) })
        }
        if (after(t, 'sign') && F.ub) d.disc = { n: F.ub, r: 2.6, opacity: 0.16 * prog(t, 'sign', 0, 3.5), color: LA.blue }
        values.push(
          { label: 'a·b', value: F.dot, kind: 'exact', digits: 4, emphasis: stage === 'product' || stage === 'sign' },
          { label: 'θ', value: Number.isFinite(F.theta) ? deg(F.theta) : '—', unit: Number.isFinite(F.theta) ? '°' : undefined, kind: 'exact', digits: 3, emphasis: stage === 'angle' },
          { label: 'cos θ', value: Number.isFinite(F.theta) ? Math.cos(F.theta) : '—', kind: 'exact', digits: 4 },
          { label: 'comp_b a', value: zeroB ? '—' : F.dot / F.nb, kind: 'exact', digits: 4, emphasis: stage === 'project' },
        )
        if (stage === 'angle') {
          tex = `\\cos\\theta = \\frac{${texNum(F.dot, 3)}}{${texNum(+F.na.toFixed(3), 3)}\\cdot${texNum(+F.nb.toFixed(3), 3)}} = ${Number.isFinite(F.theta) ? texNum(+Math.cos(F.theta).toFixed(4), 4) : '\\text{undefined}'}`
          note = `θ = ${thetaTxt}.`
        }
        if (stage === 'project') {
          tex = `\\operatorname{comp}_{\\mathbf b}\\mathbf a = \\frac{\\mathbf a\\cdot\\mathbf b}{|\\mathbf b|} = ${zeroB ? '\\text{undefined}' : texNum(+(F.dot / F.nb).toFixed(4), 4)}`
          note = sd < 1 ? 'The drop line falls perpendicular to b.' : `The shadow of a on b has signed length ${zeroB ? '—' : fmt(F.dot / F.nb, 4)}.`
        }
        if (stage === 'product' || stage === 'sign' || stage === 'summary') {
          tex = `\\mathbf a\\cdot\\mathbf b = ${a.map((x, i) => `(${texNum(x)})(${texNum(b[i])})`).join(' + ')} = ${texNum(F.dot, 4)}`
          note = stage === 'sign' ? `a·b = 0 on the glass disc; here a·b = ${fmt(F.dot, 4)} (${F.dot > 1e-9 ? 'same side as b' : F.dot < -1e-9 ? 'opposite side' : 'on the disc'}).` : `Rectangle |b| × |comp| has area |a·b| = ${fmt(Math.abs(F.dot), 4)}.`
        }
      } else if (op === 3) {
        const kd = prog(t, 'plane', 0, 2)
        const kf = prog(t, 'parallelogram', 0.2, 1.4)
        const kn = prog(t, 'perpendicular', 0.2, 1.4)
        const kc = prog(t, 'righthand', 0.3, 2.2)
        const kb = prog(t, 'righthand', 3.0, 0.8)
        const n = unit3(F.cross)
        if (after(t, 'plane') && n) d.disc = { n, r: 3, opacity: 0.12 * kd, color: LA.violet }
        if (after(t, 'plane')) d.arc = angleArc(0.7, Math.min(1, kd * 1.5))
        if (after(t, 'parallelogram')) {
          d.face = { pts: [O, a, F.sum, b], color: LA.amber, opacity: 0.38 * kf }
          arrow('a2', b, F.sum)
          arrow('b2', a, F.sum)
          if (kf > 0.9) d.values.push({ text: `area ${fmt(F.area, 3)}`, at: add3(scale3(F.sum, 0.5), [0, 0, 0.25]) })
        }
        if (after(t, 'perpendicular') && n) {
          arrow('r', O, scale3(F.cross, kn))
          if (kn > 0.6) name('a × b', O, F.cross)
          if (kn > 0.98) {
            if (F.ua) d.rightAngles.push({ at: O, u: n, v: F.ua })
            if (F.ub) d.rightAngles.push({ at: O, u: n, v: F.ub })
          }
        }
        if (after(t, 'righthand') && n && F.ua) {
          const c = scale3(F.cross, 0.45)
          const v = cross3(n, F.ua)
          d.curl = { c, u: F.ua, v, r: 0.5, a0: 0, a1: 1.7 * Math.PI * kc }
          if (kb > 0) {
            arrow('r2', O, scale3(F.cross, -kb))
            if (kb > 0.6) name('b × a', O, scale3(F.cross, -1))
          }
        }
        if (after(t, 'components') && n) {
          const r = prog(t, 'components', 0.2, 0.8) * 3
          const p1: Vec3 = [F.cross[0], 0, 0],
            p2: Vec3 = [F.cross[0], F.cross[1], 0]
          const pts: Vec3[] = [O, lerp3(O, p1, Math.min(1, r))]
          if (r > 1) pts.push(lerp3(p1, p2, Math.min(1, r - 1)))
          if (r > 2) pts.push(lerp3(p2, F.cross, r - 2))
          d.path = pts
        }
        const faceArea = polygonArea([O, a, F.sum, b])
        values.push(
          { label: 'θ', value: Number.isFinite(F.theta) ? deg(F.theta) : '—', unit: Number.isFinite(F.theta) ? '°' : undefined, kind: 'exact', digits: 3 },
          { label: 'a × b', value: txtVec(F.cross), kind: 'exact', emphasis: stage === 'perpendicular' || stage === 'components' },
          { label: '|a × b|', value: F.area, kind: 'exact', digits: 4 },
          { label: '|a||b| sin θ', value: Number.isFinite(F.theta) ? F.na * F.nb * Math.sin(F.theta) : 0, kind: 'exact', digits: 4 },
          { label: 'Face area (measured)', value: faceArea, kind: 'measured', digits: 4, emphasis: stage === 'parallelogram' },
          { label: '(a × b)·a', value: dot3(F.cross, a), kind: 'exact', digits: 6 },
        )
        if (!n) note = 'a and b are parallel (or zero): they span no parallelogram, so a × b = 0.'
        else if (stage === 'plane') note = `a and b span a plane; θ = ${thetaTxt}.`
        else if (stage === 'parallelogram') note = `Parallelogram area |a||b| sin θ = ${fmt(F.area, 4)} (measured ${fmt(faceArea, 4)}).`
        else if (stage === 'perpendicular') note = `a × b = ${txtVec(F.cross)} is perpendicular to both and has length ${fmt(F.area, 4)}.`
        else if (stage === 'righthand') note = kb > 0 ? 'Reverse the order: b × a points the opposite way.' : 'Fingers curl from a toward b; the thumb gives the direction of a × b.'
        else if (stage === 'components' || stage === 'summary') note = `Components (${txtNum(F.cross[0])}, ${txtNum(F.cross[1])}, ${txtNum(F.cross[2])}) from the determinant pattern.`
        if (stage === 'parallelogram') tex = `|\\mathbf a\\times\\mathbf b| = ${texNum(+F.na.toFixed(3), 3)}\\cdot${texNum(+F.nb.toFixed(3), 3)}\\cdot\\sin(${Number.isFinite(F.theta) ? fmt(deg(F.theta), 1) : '0'}^\\circ) = ${texNum(+F.area.toFixed(4), 4)}`
        if (stage === 'perpendicular' || stage === 'righthand') tex = `${R}{\\mathbf a\\times\\mathbf b} = ${texVec(F.cross)}`
        if (stage === 'components' || stage === 'summary')
          tex = `\\mathbf a\\times\\mathbf b = \\begin{bmatrix}(${texNum(a[1])})(${texNum(b[2])}) - (${texNum(a[2])})(${texNum(b[1])})\\\\ (${texNum(a[2])})(${texNum(b[0])}) - (${texNum(a[0])})(${texNum(b[2])})\\\\ (${texNum(a[0])})(${texNum(b[1])}) - (${texNum(a[1])})(${texNum(b[0])})\\end{bmatrix} = ${texVec(F.cross)}`
      } else if (op === 4) {
        const kl = prog(t, 'line', 0, 2)
        const sd = prog(t, 'drop', 0.3, 1.2)
        const kp = prog(t, 'projection', 0.2, 1.2)
        const kx = prog(t, 'orthogonal', 0.2, 1.6)
        if (after(t, 'line') && F.ub) d.dashed.push([scale3(F.ub, -L * kl), scale3(F.ub, L * kl)])
        if (after(t, 'drop') && F.proj) {
          d.dashed.push([a, lerp3(a, F.proj, sd)])
          if (sd > 0.98 && F.perp && norm3(F.perp) > 1e-6 && norm3(F.proj) > 1e-6) d.rightAngles.push({ at: F.proj, u: unit3(F.perp)!, v: scale3(unit3(F.proj)!, -1) })
        }
        if (after(t, 'projection') && F.proj) {
          arrow('r', O, scale3(F.proj, kp))
          if (kp > 0.6) name('proj', O, F.proj)
        }
        if (after(t, 'orthogonal') && F.proj && F.perp) {
          arrow('x', F.proj, add3(F.proj, scale3(F.perp, kx)))
          if (kx > 0.7) d.names.push({ text: 'a⊥', at: add3(lerp3(F.proj, a, 0.5), [0, 0, 0.25]) })
        }
        values.push(
          { label: 's = a·b/|b|²', value: zeroB ? '—' : F.dot / (F.nb * F.nb), kind: 'exact', digits: 4, emphasis: stage === 'drop' },
          { label: 'proj_b a', value: F.proj ? txtVec(F.proj) : '—', kind: 'exact', emphasis: stage === 'projection' },
          { label: 'a⊥ = a − proj', value: F.perp ? txtVec(F.perp) : '—', kind: 'exact' },
          { label: 'a⊥ · b', value: F.perp ? dot3(F.perp, b) : '—', kind: 'exact', digits: 6, emphasis: stage === 'orthogonal' },
        )
        if (zeroB) note = 'b = 0: there is no line to project onto.'
        else if (stage === 'line') note = 'The dashed line contains every multiple s·b.'
        else if (stage === 'drop') {
          tex = `s = \\frac{${texNum(F.dot, 3)}}{${texNum(+(F.nb * F.nb).toFixed(3), 3)}} = ${texNum(+(F.dot / (F.nb * F.nb)).toFixed(4), 4)}`
          note = 'The drop line meets the line through b at a right angle.'
        } else if (stage === 'projection') {
          tex = `${R}{\\operatorname{proj}_{\\mathbf b}\\mathbf a} = ${texNum(+(F.dot / (F.nb * F.nb)).toFixed(4), 4)}\\,${texVec(b)} = ${texVec(F.proj!)}`
          note = `proj_b a = ${txtVec(F.proj!)}.`
        } else if (stage === 'orthogonal' || stage === 'summary') {
          tex = `${A}{\\mathbf a} = ${R}{${texVec(F.proj!)}} + ${X}{${texVec(F.perp!)}}`
          note = `a⊥·b = ${fmt(dot3(F.perp!, b), 6)}: the leftover is perpendicular to b.`
        }
      } else {
        const ks = prog(t, 'sphere', 0, 1.6)
        const kn = prog(t, 'normalize', 0.4, 1.0)
        const kd = prog(t, 'direction', 0.2, 1.6)
        d.sphere = after(t, 'sphere') ? ks : 0
        if (after(t, 'length') && F.ua) {
          const n = Math.floor(F.na + 1e-9)
          for (let i = 1; i <= Math.min(n, 6); i++) d.ticks.push(scale3(F.ua, i))
          d.values.push({ text: `|a| = ${fmt(F.na, 3)}`, at: add3(scale3(a, 0.55), [0, 0, 0.4]) })
        }
        if (after(t, 'normalize') && F.ua) {
          showA = false
          arrow('a2', O, a)
          arrow('u', O, scale3(F.ua, F.na + (1 - F.na) * kn))
          if (kn > 0.9) name('â', O, F.ua)
        }
        if (after(t, 'direction') && F.ub) {
          showB = false
          arrow('b2', O, b)
          arrow('ub', O, scale3(F.ub, F.nb + (1 - F.nb) * kd))
          if (kd > 0.9) name('b̂', O, F.ub)
          if (kd > 0.95) d.arc = angleArc(1.0, 1)
        }
        values.push(
          { label: 'â', value: F.ua ? txtVec(F.ua) : '— (a = 0)', kind: 'exact', emphasis: stage === 'normalize' },
          { label: 'b̂', value: F.ub ? txtVec(F.ub) : '— (b = 0)', kind: 'exact', emphasis: stage === 'direction' },
          { label: '|â|', value: F.ua ? norm3(F.ua) : '—', kind: 'exact', digits: 6 },
          { label: 'â·b̂ = cos θ', value: F.ua && F.ub ? dot3(F.ua, F.ub) : '—', kind: 'exact', digits: 4 },
        )
        if (stage === 'sphere') note = 'Every point of the glass sphere is at distance 1 from the origin.'
        if (stage === 'length') {
          tex = `|\\mathbf a| = \\sqrt{${a.map((x) => `(${texNum(x)})^2`).join(' + ')}} = ${texNum(+F.na.toFixed(4), 4)}`
          note = `Beads every unit along a: |a| = ${fmt(F.na, 4)}.`
        }
        if (stage === 'normalize') {
          tex = F.ua ? `${U}{\\hat{\\mathbf a}} = \\frac{1}{${texNum(+F.na.toFixed(4), 4)}}${texVec(a)} = ${texVec(F.ua, 3)}` : '\\mathbf a = \\mathbf 0'
          note = F.ua ? `Length ${fmt(F.na + (1 - F.na) * kn, 3)} → 1 along the same line.` : 'The zero vector has no direction.'
        }
        if (stage === 'direction' || stage === 'summary') {
          tex = F.ub ? `${U}{\\hat{\\mathbf b}} = ${texVec(F.ub, 3)},\\ \\hat{\\mathbf a}\\cdot\\hat{\\mathbf b} = ${F.ua ? texNum(+dot3(F.ua, F.ub).toFixed(4), 4) : '\\text{undefined}'}` : '\\mathbf b = \\mathbf 0'
          note = 'Both unit arrows end on the sphere; the angle between them is unchanged.'
        }
      }
      if (stage === 'vectors') note = `a = ${ta} (|a| = ${fmt(F.na, 3)}), b = ${tb} (|b| = ${fmt(F.nb, 3)}).`
      if (showA) arrow('a', O, scale3(a, g))
      if (showB) arrow('b', O, scale3(b, g))
      if (g > 0.6 && showA) name('a', O, a)
      if (g > 0.6 && showB) name('b', O, b)
      return { values, tex, note, data: d }
    },
  }
}

const ARROW_STYLE: Record<ArrowId, { color: string; glow?: number; radius: number }> = {
  a: { color: LA.teal, radius: 0.055 },
  b: { color: LA.violet, radius: 0.055 },
  r: { color: LA.amber, radius: 0.065 },
  a2: { color: LA.teal, glow: 0.4, radius: 0.045 },
  b2: { color: LA.violet, glow: 0.45, radius: 0.045 },
  x: { color: LA.rose, radius: 0.055 },
  u: { color: LA.yellow, radius: 0.05 },
  ub: { color: '#fff0b8', radius: 0.05 },
  r2: { color: LA.amber, glow: 0.5, radius: 0.055 },
}

export const vectorOperations: Concept<VecData> = {
  id: 'vector-operations',
  title: 'Vector operations in 3D',
  category: 'Linear Algebra',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Build each vector operation geometrically in space: tip-to-tail sums, differences as tip-to-tip arrows, dot products as projections, cross products as perpendicular areas, projections and normalisation.',
  summary: 'Two vectors in a framed 3D space with a floor grid; choose an operation to see its construction animate: sliding arrows, parallelograms, angle arcs, perpendicular drops, a right-hand curl and the unit sphere.',
  formula: '\\mathbf a\\cdot\\mathbf b = |\\mathbf a||\\mathbf b|\\cos\\theta,\\qquad |\\mathbf a\\times\\mathbf b| = |\\mathbf a||\\mathbf b|\\sin\\theta',
  expected: [
    'The resultant arrow ends at a + b, and the tip-to-tail copy of b ends at the same point.',
    'a − b drawn from the tip of b ends at the tip of a.',
    'The projection foot lies on the line through b and the drop line is perpendicular to b.',
    'a × b is orthogonal to a and b and its length equals the measured parallelogram area.',
    'Normalised vectors end on the unit sphere.',
  ],
  related: ['matrix-3d', 'linear-systems', 'matrix-2d'],
  keywords: [
    'vector',
    'vectors',
    'vector addition',
    'add vectors',
    'tip to tail',
    'parallelogram law',
    'vector subtraction',
    'difference',
    'dot product',
    'scalar product',
    'inner product',
    'angle between vectors',
    'cross product',
    'vector product',
    'right hand rule',
    'right-hand rule',
    'normal vector',
    'perpendicular',
    'projection',
    'vector projection',
    'component',
    'unit vector',
    'normalize',
    'magnitude',
    'length of a vector',
    '3d vectors',
  ],
  params: [
    { key: 'op', label: 'Operation', min: 0, max: OPS.length - 1, step: 1, value: 0, options: [...OPS], group: 'Operation' },
    { key: 'ax', label: 'a: x', min: -3, max: 3, step: 0.1, value: 2, group: 'Vector a' },
    { key: 'ay', label: 'a: y', min: -3, max: 3, step: 0.1, value: 0.5, group: 'Vector a' },
    { key: 'az', label: 'a: z', min: -3, max: 3, step: 0.1, value: 0.8, group: 'Vector a' },
    { key: 'bx', label: 'b: x', min: -3, max: 3, step: 0.1, value: 0.6, group: 'Vector b' },
    { key: 'by', label: 'b: y', min: -3, max: 3, step: 0.1, value: 2.2, group: 'Vector b' },
    { key: 'bz', label: 'b: z', min: -3, max: 3, step: 0.1, value: 1.2, group: 'Vector b' },
  ],
  views: {
    default: { position: [6.6, 5.4, 8.4], target: [0.6, 0.6, -0.6] },
    oblique: { position: [-5.2, 5.8, 8.2], target: [0.6, 0.6, -0.6] },
    close: { position: [4.6, 3.6, 5.4], target: [0.6, 1.0, -0.6] },
    top: { position: [0.4, 12, 0.6], target: [0.4, 0, -0.4] },
  },
  environment: { ground: -3.45, radius: 6 },
  model: vectorModel,
  scene(kit) {
    // Framed space: translucent floor at z = 0 with grid, axes, and a thin box frame.
    const floor = kit.box(2 * L + 0.3, 0.04, 2 * L + 0.3, kit.mat.fresh('#7f95b8', { transparent: true, opacity: 0.1, roughness: 0.2, depthWrite: false }))
    floor.position.y = -0.025
    floor.castShadow = false
    for (let i = -4; i <= 4; i++) {
      kit.line(LA.ghost, i === 0 ? 1.4 : 1, { opacity: 0.6 }).set([S([i, -L, 0]), S([i, L, 0])])
      kit.line(LA.ghost, i === 0 ? 1.4 : 1, { opacity: 0.6 }).set([S([-L, i, 0]), S([L, i, 0])])
    }
    const frame = kit.mat.metal('#4d5562', 0.5)
    const corners: [number, number][] = [
      [-L, -L],
      [L, -L],
      [L, L],
      [-L, L],
    ]
    corners.forEach(([x, y], i) => {
      const [x2, y2] = corners[(i + 1) % 4]
      for (const z of [-3.4, 0, 3.4]) kit.rod(frame, z === 0 ? 0.03 : 0.015).set(S([x, y, z]), S([x2, y2, z]))
      kit.rod(frame, 0.015).set(S([x, y, -3.4]), S([x, y, 3.4]))
    })
    kit.axes({ x: [-L, L + 0.3], y: [-L, L + 0.3], z: [-3.4, 3.7], math: true, radius: 0.016 })

    const arrows = {} as Record<ArrowId, ReturnType<typeof kit.arrow>>
    for (const id of Object.keys(ARROW_STYLE) as ArrowId[]) {
      const s = ARROW_STYLE[id]
      arrows[id] = kit.arrow(s.glow ? kit.mat.glow(s.color, s.glow) : kit.mat.plastic(s.color, 0.28), { radius: s.radius, head: 0.3 })
      arrows[id].group.name = 'arrow-' + id
    }
    const tipMarkers = {} as Record<ArrowId, THREE.Object3D>
    for (const id of Object.keys(ARROW_STYLE) as ArrowId[]) {
      tipMarkers[id] = kit.add(new THREE.Object3D())
      tipMarkers[id].name = 'tip-' + id
    }
    const drops = (['a', 'b', 'r'] as const).map(() => kit.line('#8792a8', 1.3, { dashed: true, opacity: 0.85 }))
    const feet = (['a', 'b', 'r'] as const).map(() => {
      const f = kit.mesh(new THREE.CircleGeometry(0.07, 20), kit.mat.glow('#c9d2df', 0.8))
      f.rotation.x = -Math.PI / 2
      f.castShadow = false
      return f
    })
    const faceMat = kit.mat.fresh(LA.amber, { transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, roughness: 0.15 })
    const face = new Poly(kit, faceMat, 4)
    face.mesh.name = 'face'
    const arc = kit.line(LA.yellow, 3)
    const curl = kit.line(LA.yellow, 4)
    const curlHead = kit.mesh(new THREE.ConeGeometry(0.09, 0.26, 18), kit.mat.plastic(LA.yellow, 0.3))
    curlHead.castShadow = false
    const dashed = [0, 1].map(() => kit.line('#c9d2df', 1.8, { dashed: true }))
    const rights = [0, 1].map(() => kit.line('#eef1f6', 2))
    const sphereMat = kit.mat.fresh('#9db8ff', { transparent: true, opacity: 0.18, roughness: 0.05, clearcoat: 1, depthWrite: false })
    const sphere = kit.mesh(new THREE.SphereGeometry(1, kit.high ? 64 : 32, kit.high ? 40 : 20), sphereMat)
    sphere.name = 'unitSphere'
    sphere.castShadow = false
    const equator = kit.line('#9db8ff', 1.4, { opacity: 0.8 })
    const discMat = kit.mat.fresh(LA.blue, { transparent: true, opacity: 0.15, side: THREE.DoubleSide, depthWrite: false, roughness: 0.1 })
    const disc = kit.mesh(new THREE.CircleGeometry(1, kit.high ? 96 : 48), discMat)
    disc.castShadow = false
    const path = [LA.i, LA.j, LA.k].map((c) => kit.line(c, 3.5))
    const ticks = kit.instanced('sphere', kit.mat.plastic('#eef1f6', 0.3), 6)
    const names = Array.from({ length: 6 }, () => kit.label('', { kind: 'label' }))
    const vals = Array.from({ length: 3 }, () => kit.label('', { kind: 'value' }))
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const zAxis = new THREE.Vector3(0, 0, 1)
    let last: VecData | null = null
    kit.inspect(arrows.r.group, () => ({ name: 'Result', lines: last ? last.arrows.filter((x) => x.id === 'r').map((x) => `from ${txtVec(x.from, 2)} to ${txtVec(x.to, 2)}`) : [] }))
    kit.inspect(face.mesh, () => ({ name: 'Glass face', lines: last?.face ? [`area ${fmt(polygonArea(last.face.pts), 4)}`] : [] }))

    return {
      update({ data }, _v, opts) {
        last = data
        const used = new Set<ArrowId>()
        for (const { id, from, to } of data.arrows) {
          used.add(id)
          arrows[id].set(S(from), S(to))
          tipMarkers[id].position.copy(S(to))
        }
        for (const id of Object.keys(arrows) as ArrowId[]) {
          tipMarkers[id].visible = used.has(id)
          if (!used.has(id)) arrows[id].group.visible = false
        }
        ;(['a', 'b', 'r'] as const).forEach((id, i) => {
          const ar = data.arrows.find((x) => x.id === id && norm3(x.from) < 1e-9)
          const show = !!ar && opts.helpers && Math.abs(ar.to[2]) > 0.05
          drops[i].set(show ? [S(ar!.to), S([ar!.to[0], ar!.to[1], 0])] : [])
          feet[i].visible = show
          if (show) feet[i].position.copy(S([ar!.to[0], ar!.to[1], 0.004]))
        })
        if (data.face && data.face.opacity > 0.001) {
          face.set(data.face.pts.map((p) => S(p)))
          faceMat.color.set(data.face.color)
          faceMat.opacity = data.face.opacity
        } else face.set([])
        const arcPts = (A: Arc | null) => (A ? arcPoints(A.c, A.u, A.v, A.r, A.a0, A.a1, 40).map((p) => S(p)) : [])
        arc.set(data.arc && Math.abs(data.arc.a1 - data.arc.a0) > 1e-3 ? arcPts(data.arc) : [])
        const cp = data.curl && data.curl.a1 > 0.05 ? arcPts(data.curl) : []
        curl.set(cp)
        curlHead.visible = cp.length > 1
        if (cp.length > 1) {
          const c = data.curl!
          const tangent = S(c.u.map((x, i) => -Math.sin(c.a1) * x + Math.cos(c.a1) * c.v[i])).normalize()
          curlHead.position.copy(cp[cp.length - 1])
          curlHead.quaternion.setFromUnitVectors(up, tangent)
        }
        // Construction lines (line through b, perpendicular drop) are part of the mathematics, so they ignore the helper toggle.
        for (let i = 0; i < 2; i++) dashed[i].set(data.dashed[i] ? data.dashed[i].map((p) => S(p)) : [])
        for (let i = 0; i < 2; i++) {
          const r = data.rightAngles[i]
          if (r) {
            const s = 0.22
            rights[i].set([S(add3(r.at, scale3(r.u, s))), S(add3(add3(r.at, scale3(r.u, s)), scale3(r.v, s))), S(add3(r.at, scale3(r.v, s)))])
          } else rights[i].set([])
        }
        sphere.visible = data.sphere > 0
        sphere.scale.setScalar(Math.max(1e-3, data.sphere))
        equator.set(data.sphere > 0.98 ? Array.from({ length: 65 }, (_, i) => S([Math.cos((i / 64) * 2 * Math.PI), Math.sin((i / 64) * 2 * Math.PI), 0])) : [])
        disc.visible = !!data.disc && data.disc.opacity > 0.001
        if (data.disc) {
          disc.scale.setScalar(data.disc.r)
          disc.position.set(0, 0, 0)
          disc.quaternion.setFromUnitVectors(zAxis, S(data.disc.n).normalize())
          discMat.color.set(data.disc.color)
          discMat.opacity = data.disc.opacity
        }
        const P = data.path
        for (let i = 0; i < 3; i++) path[i].set(P && P.length > i + 1 ? [S(P[i]), S(P[i + 1])] : [])
        ticks.count = data.ticks.length
        data.ticks.forEach((p, i) => ticks.setMatrixAt(i, m4.compose(S(p), q, new THREE.Vector3(0.07, 0.07, 0.07))))
        ticks.instanceMatrix.needsUpdate = true
        names.forEach((l, i) => {
          const n = data.names[i]
          l.show(!!n)
          if (n) l.set(n.text).at(S(n.at))
        })
        vals.forEach((l, i) => {
          const n = data.values[i]
          l.show(!!n)
          if (n) l.set(n.text).at(S(n.at))
        })
      },
    }
  },
}

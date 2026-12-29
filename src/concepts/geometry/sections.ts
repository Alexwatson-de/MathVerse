import * as THREE from 'three'
import { ease, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { B, Blocks, Dyn, Rods, S, board, glassy, prismGeometry } from './draw'
import { add, clipPolygon, cross, dist, dot, mul, polyArea, rad, sub, unit, type P } from './math3'

// The renderer does not enable local clipping planes, so the cut is real
// geometry: every triangle of the solid is clipped against the plane each
// frame (Sutherland–Hodgman) and the section is filled as an exact cap.

export const SECTION_SOLIDS = ['Sphere', 'Cylinder', 'Cone', 'Cuboid', 'Cube'] as const
export type SectionSolid = (typeof SECTION_SOLIDS)[number]
export type SDims = { r: number; a: number; b: number; h: number }
export const heightOfS = (s: SectionSolid, d: SDims) => (s === 'Sphere' ? 2 * d.r : s === 'Cube' ? d.a : d.h)
export const boxOf = (s: SectionSolid, d: SDims) => (s === 'Cube' ? { a: d.a, b: d.a, h: d.a } : { a: d.a, b: d.b, h: d.h })
/** Radius of a sphere about (0, 0, H/2) containing the solid. */
export function boundRadius(s: SectionSolid, d: SDims) {
  const H = heightOfS(s, d)
  if (s === 'Sphere') return d.r
  if (s === 'Cylinder' || s === 'Cone') return Math.hypot(d.r, H / 2)
  const b = boxOf(s, d)
  return Math.hypot(b.a, b.b, b.h) / 2
}

/** Plane through the axis point (0, 0, q), tilted by β toward azimuth ψ: n·p = w. */
export function planeOf(betaDeg: number, psiDeg: number, q: number) {
  const b = rad(betaDeg),
    s = rad(psiDeg)
  const n: P = [Math.sin(b) * Math.sin(s), -Math.sin(b) * Math.cos(s), Math.cos(b)]
  const ex: P = [Math.cos(s), Math.sin(s), 0]
  const ey = cross(n, ex)
  const o: P = [0, 0, q]
  return { n, ex, ey, o, w: dot(n, o) }
}
export type Plane = ReturnType<typeof planeOf>

/** ∫ √(a v² + b v + c) dv in closed form, on an interval where the radicand is ≥ 0. */
export function sqrtQuadIntegral(a: number, b: number, c: number, v1: number, v2: number) {
  const F = (v: number) => {
    if (Math.abs(a) < 1e-13) {
      if (Math.abs(b) < 1e-13) return Math.sqrt(Math.max(0, c)) * v
      return (2 / (3 * b)) * Math.max(0, b * v + c) ** 1.5
    }
    const s = v + b / (2 * a)
    const D = c - (b * b) / (4 * a)
    const R = Math.sqrt(Math.max(0, a * s * s + D))
    if (a > 0) {
      if (Math.abs(D) < 1e-14) return (Math.sqrt(a) * s * Math.abs(s)) / 2
      const arg = Math.abs(Math.sqrt(a) * s + R)
      return (s / 2) * R + (D / (2 * Math.sqrt(a))) * Math.log(Math.max(arg, 1e-300))
    }
    const m = -a
    if (D <= 0) return 0
    // At a root of the radicand the asin argument is exactly ±1 and R = 0; snapping
    // avoids the √ε sensitivity of both to rounding in the computed root.
    if (a * s * s + D <= 1e-12 * D) return (D / (2 * Math.sqrt(m))) * Math.asin(Math.sign(s))
    return (s / 2) * R + (D / (2 * Math.sqrt(m))) * Math.asin(Math.max(-1, Math.min(1, s * Math.sqrt(m / D))))
  }
  return F(v2) - F(v1)
}

/** Width² of a round solid's section along the in-plane coordinate v: u² ≤ Q(v) = a v² + b v + c, plus the allowed v-range from 0 ≤ z ≤ H. */
export function roundQuadric(s: SectionSolid, d: SDims, betaDeg: number, q: number) {
  const sb = Math.sin(rad(betaDeg)),
    cb = Math.cos(rad(betaDeg))
  const H = heightOfS(s, d)
  let a: number, b: number, c: number
  if (s === 'Sphere') {
    a = -1
    b = -2 * (q - d.r) * sb
    c = d.r * d.r - (q - d.r) ** 2
  } else if (s === 'Cylinder') {
    a = -cb * cb
    b = 0
    c = d.r * d.r
  } else {
    const kc = d.r / d.h
    a = kc * kc * sb * sb - cb * cb
    b = -2 * kc * kc * (d.h - q) * sb
    c = kc * kc * (d.h - q) ** 2
  }
  // 0 ≤ q + v sin β ≤ H
  let lo = -1e3,
    hi = 1e3
  if (Math.abs(sb) > 1e-12) {
    const v0 = (0 - q) / sb,
      v1 = (H - q) / sb
    lo = Math.min(v0, v1)
    hi = Math.max(v0, v1)
  } else if (q < 0 || q > H) lo = hi = 0
  return { a, b, c, lo, hi }
}
/** Sub-intervals of [lo, hi] where a v² + b v + c ≥ 0. */
export function positiveIntervals(a: number, b: number, c: number, lo: number, hi: number): [number, number][] {
  if (!(hi > lo)) return []
  const roots: number[] = []
  if (Math.abs(a) < 1e-13) {
    if (Math.abs(b) > 1e-13) roots.push(-c / b)
  } else {
    const disc = b * b - 4 * a * c
    if (disc > 0) {
      const sq = Math.sqrt(disc)
      roots.push((-b - sq) / (2 * a), (-b + sq) / (2 * a))
    }
  }
  const pts = [lo, ...roots.filter((x) => x > lo && x < hi).sort((x, y) => x - y), hi]
  const out: [number, number][] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const m = (pts[i] + pts[i + 1]) / 2
    if (a * m * m + b * m + c >= 0) {
      const prev = out[out.length - 1]
      if (prev && Math.abs(prev[1] - pts[i]) < 1e-12) prev[1] = pts[i + 1]
      else out.push([pts[i], pts[i + 1]])
    }
  }
  return out
}

export type Section = { kind: string; area: number; polygon: P[]; plane: Plane; formula: string; formulaLive: string }

/** Exact section of a solid by the plane (β, ψ, q). */
export function section(s: SectionSolid, d: SDims, betaDeg: number, psiDeg: number, q: number, samples = 64): Section {
  const plane = planeOf(betaDeg, psiDeg, q)
  if (s === 'Cuboid' || s === 'Cube') {
    const { a, b, h } = boxOf(s, d)
    const R = 2 * boundRadius(s, d) + 1
    const c: P = [0, 0, h / 2]
    const o = sub(c, mul(plane.n, dot(plane.n, c) - plane.w))
    let poly: P[] = [
      add(o, add(mul(plane.ex, -R), mul(plane.ey, -R))),
      add(o, add(mul(plane.ex, R), mul(plane.ey, -R))),
      add(o, add(mul(plane.ex, R), mul(plane.ey, R))),
      add(o, add(mul(plane.ex, -R), mul(plane.ey, R))),
    ]
    const half: [P, number][] = [
      [[1, 0, 0], a / 2],
      [[-1, 0, 0], a / 2],
      [[0, 1, 0], b / 2],
      [[0, -1, 0], b / 2],
      [[0, 0, 1], h],
      [[0, 0, -1], 0],
    ]
    for (const [n, w] of half) poly = clipPolygon(poly, n, w)
    poly = dedupe(poly)
    const area = poly.length >= 3 ? polyArea(poly) : 0
    const kind = polygonName(poly)
    return { kind, area, polygon: poly, plane, formula: 'A = \\tfrac12\\left|\\sum_i \\vec p_i \\times \\vec p_{i+1}\\right|', formulaLive: `A_{\\text{${kind}}} = ${tn(area, 4)}` }
  }
  const Q = roundQuadric(s, d, betaDeg, q)
  const pieces = positiveIntervals(Q.a, Q.b, Q.c, Q.lo, Q.hi)
  let area = 0
  for (const [v1, v2] of pieces) area += 2 * sqrtQuadIntegral(Q.a, Q.b, Q.c, v1, v2)
  const polygon: P[] = []
  if (pieces.length) {
    const v1 = pieces[0][0],
      v2 = pieces[pieces.length - 1][1]
    const right: P[] = [],
      left: P[] = []
    for (let j = 0; j <= samples; j++) {
      const v = v1 + ((v2 - v1) * (1 - Math.cos((Math.PI * j) / samples))) / 2
      const u = Math.sqrt(Math.max(0, Q.a * v * v + Q.b * v + Q.c))
      right.push(add(plane.o, add(mul(plane.ex, u), mul(plane.ey, v))))
      left.push(add(plane.o, add(mul(plane.ex, -u), mul(plane.ey, v))))
    }
    polygon.push(...right, ...left.reverse().slice(1, -1))
  }
  const kind = roundName(s, d, betaDeg, q, pieces, Q)
  let formula = '',
    live = ''
  if (s === 'Sphere') {
    const dd = Math.abs(dot(plane.n, [0, 0, d.r]) - plane.w)
    formula = 'A = \\pi(r^2 - d^2)'
    live = `A = \\pi(${tn(d.r)}^2 - ${tn(dd, 3)}^2) = ${tn(area, 4)}`
  } else if (s === 'Cylinder') {
    formula = betaDeg === 0 ? 'A = \\pi r^2' : kind === 'ellipse' ? 'A = \\pi r \\cdot \\frac{r}{\\cos\\beta}' : 'A = \\int 2\\sqrt{r^2 - v^2\\cos^2\\beta}\\,dv'
    live = betaDeg === 0 ? `A = \\pi(${tn(d.r)})^2 = ${tn(area, 4)}` : kind === 'ellipse' ? `A = \\frac{\\pi(${tn(d.r)})^2}{\\cos ${tn(betaDeg, 1)}^\\circ} = ${tn(area, 4)}` : `A = ${tn(area, 4)}\\ \\text{(closed-form integral)}`
  } else {
    formula = betaDeg === 0 ? 'A = \\pi r^2 (1 - z/h)^2' : 'A = \\int 2\\sqrt{Q(v)}\\,dv'
    live = betaDeg === 0 ? `A = \\pi(${tn(d.r)})^2(1 - ${tn(q, 2)}/${tn(d.h, 2)})^2 = ${tn(area, 4)}` : `A = ${tn(area, 4)}\\ \\text{(closed-form integral)}`
  }
  return { kind, area, polygon, plane, formula, formulaLive: live }
}

function dedupe(poly: P[]) {
  const out: P[] = []
  for (const p of poly) if (!out.length || dist(out[out.length - 1], p) > 1e-9) out.push(p)
  while (out.length > 1 && dist(out[0], out[out.length - 1]) <= 1e-9) out.pop()
  // Drop collinear points (the plane may pass through an edge).
  return out.filter((p, i) => {
    const a = out[(i + out.length - 1) % out.length],
      b = out[(i + 1) % out.length]
    return out.length < 4 || dist(cross(sub(p, a), sub(b, p)), [0, 0, 0]) > 1e-9
  })
}
export function polygonName(poly: P[]) {
  const n = poly.length
  if (n < 3) return n === 0 ? 'no section' : 'degenerate'
  const sides = poly.map((p, i) => dist(p, poly[(i + 1) % n]))
  const equal = Math.max(...sides) - Math.min(...sides) < 1e-6
  const right = poly.every((p, i) => Math.abs(dot(unit(sub(poly[(i + n - 1) % n], p)), unit(sub(poly[(i + 1) % n], p)))) < 1e-6)
  if (n === 3) return equal ? 'equilateral triangle' : 'triangle'
  if (n === 4) return right ? (equal ? 'square' : 'rectangle') : 'quadrilateral'
  if (n === 5) return 'pentagon'
  if (n === 6) return equal && regularAngles(poly) ? 'regular hexagon' : 'hexagon'
  return `${n}-gon`
}
function regularAngles(poly: P[]) {
  const n = poly.length
  return poly.every((p, i) => Math.abs(dot(unit(sub(poly[(i + n - 1) % n], p)), unit(sub(poly[(i + 1) % n], p))) - Math.cos(Math.PI - (2 * Math.PI) / n)) < 1e-6)
}
function roundName(s: SectionSolid, d: SDims, betaDeg: number, q: number, pieces: [number, number][], Q: { a: number; b: number; c: number; lo: number; hi: number }) {
  if (!pieces.length || pieces.every(([x, y]) => y - x < 1e-9)) return 'no section'
  if (s === 'Sphere') return 'circle'
  const [v1, v2] = [pieces[0][0], pieces[pieces.length - 1][1]]
  const touchesCap = Math.abs(v1 - Q.lo) < 1e-9 || Math.abs(v2 - Q.hi) < 1e-9
  if (s === 'Cylinder') return betaDeg === 0 ? 'circle' : touchesCap ? 'truncated ellipse' : 'ellipse'
  const crit = 90 - (Math.atan(d.r / d.h) * 180) / Math.PI
  if (betaDeg === 0) return 'circle'
  const base = Math.abs(v1 - Q.lo) < 1e-9 || Math.abs(v2 - Q.hi) < 1e-9
  void q
  if (Math.abs(betaDeg - crit) < 1e-9) return 'parabolic segment'
  if (betaDeg > crit) return 'hyperbolic segment'
  return base ? 'ellipse cut by the base' : 'ellipse'
}

/** Horizontal-section area at height z (Cavalieri). */
export function areaAt(s: SectionSolid, d: SDims, z: number) {
  if (s === 'Sphere') return z < 0 || z > 2 * d.r ? 0 : Math.PI * (d.r * d.r - (z - d.r) ** 2)
  if (s === 'Cylinder') return z < 0 || z > d.h ? 0 : Math.PI * d.r * d.r
  if (s === 'Cone') return z < 0 || z > d.h ? 0 : Math.PI * d.r * d.r * (1 - z / d.h) ** 2
  const b = boxOf(s, d)
  return z < 0 || z > b.h ? 0 : b.a * b.b
}
export function volumeOf(s: SectionSolid, d: SDims) {
  if (s === 'Sphere') return (4 / 3) * Math.PI * d.r ** 3
  if (s === 'Cylinder') return Math.PI * d.r * d.r * d.h
  if (s === 'Cone') return (Math.PI * d.r * d.r * d.h) / 3
  const b = boxOf(s, d)
  return b.a * b.b * b.h
}
export const SLABS = 16
export const cavalieriSum = (s: SectionSolid, d: SDims, n = SLABS) => {
  const H = heightOfS(s, d)
  const dz = H / n
  let sum = 0
  for (let i = 0; i < n; i++) sum += areaAt(s, d, (i + 0.5) * dz) * dz
  return sum
}

/** Plane keyframes for the cube's polygon family: (β, ψ, offset from the centre in units of the edge). */
export const CUBE_KEYS: [number, number, number, number][] = [
  // time fraction, β, ψ, D/a
  [0.0, 0, 45, 0.15],
  [0.2, 54.7356103172, 45, 0.6],
  [0.32, 54.7356103172, 45, 0.6],
  [0.52, 62, 32, -0.12],
  [0.64, 62, 32, -0.12],
  [0.84, 54.7356103172, 45, 0],
  [1.0, 54.7356103172, 45, 0],
]

export type SectionData = {
  solid: SectionSolid
  dims: SDims
  beta: number
  psi: number
  q: number
  show: number
  gap: number
  ghost: number
  plane: number
  slabs: number
  shear: number
  cut: boolean
}

export function sectionModel(v: Values) {
  const solid = SECTION_SOLIDS[v.solid] ?? 'Sphere'
  const dims: SDims = { r: v.r, a: v.a, b: v.b, h: v.h }
  const H = heightOfS(solid, dims)
  const box = solid === 'Cube' || solid === 'Cuboid'
  const userQ = v.level * H
  const V = volumeOf(solid, dims)
  const sum = cavalieriSum(solid, dims)
  const critCone = 90 - (Math.atan(dims.r / dims.h) * 180) / Math.PI
  const name = solid.toLowerCase()
  const shapesText = box
    ? {
        simple: 'Tilt the knife and a cube can show a triangle, a four-sided shape, a pentagon or a hexagon — but never a shape with more than six sides, because a cube has only six faces.',
        math: 'Each side of the section lies on a different face, so the polygon has between 3 and 6 sides. With the plane perpendicular to a space diagonal through the centre, the section is a regular hexagon of side a/√2 and area (3√3/4)a².',
        advanced: 'The section polygon is computed exactly by clipping the plane against the six half-spaces of the box; its area follows from the vector shoelace formula ½|Σ pᵢ × pᵢ₊₁|.',
      }
    : solid === 'Sphere'
      ? {
          simple: 'However the plane is tilted, a sphere’s section is always a circle. Its size depends only on how far the plane is from the centre.',
          math: 'A plane at distance d from the centre cuts a circle of radius √(r² − d²): the plane turns around the centre at fixed d and the area stays π(r² − d²).',
          advanced: 'The sphere is invariant under rotations about its centre, so every plane section at distance d is congruent. Great circles (d = 0) have the largest area πr².',
        }
      : solid === 'Cylinder'
        ? {
            simple: 'Tilting the plane stretches the circle into an ellipse. Tilt far enough and the ellipse is cut off by the flat ends.',
            math: 'The section is an ellipse with semi-axes r and r/cos β, so its area is πr²/cos β — until the plane meets a cap; then the exact area is a closed-form integral.',
            advanced: 'In plane coordinates the boundary is u² = r² − v² cos²β. Integrating 2√(r² − v²cos²β) over the allowed v-range gives the area exactly (arcsine antiderivative).',
          }
        : {
            simple: 'Tilting the plane through a cone gives circles, ellipses, a parabola-shaped piece and hyperbola-shaped pieces — the conic sections.',
            math: `The section is an ellipse while β < 90° − α = ${fmt(critCone, 1)}° (α = atan(r/h)), a parabolic segment at equality and a hyperbolic segment beyond.`,
            advanced: 'The boundary satisfies u² = Q(v) with Q quadratic; ∫2√Q dv has closed forms (arcsine, power or logarithm, depending on the sign of the v² coefficient).',
          }
  const stages = sequence([
    {
      id: 'solid',
      label: 'The solid and the knife',
      duration: 4,
      simple: `A glass ${name} and a flat cutting plane above it. Cutting means: keep everything on one side of the plane.`,
      math: 'The cutting plane is {p : n·p = w}; the kept piece is the part of the solid with n·p ≤ w.',
      advanced: 'The scene clips every triangle of the solid against the plane each frame (the renderer has no clipping planes enabled), and fills the cut with the exact section polygon.',
      tex: `\\textcolor{${palette.amber}}{\\vec n\\cdot\\vec p = w}`,
    },
    {
      id: 'sweep',
      label: 'Sweep a level plane',
      duration: 8,
      simple: 'A level plane slides from the bottom to the top. The glowing cut shows the cross-section at each height, and the panel shows it flat.',
      math: `Horizontal section areas: A(z) = ${solid === 'Sphere' ? 'π(r² − (z − r)²)' : solid === 'Cylinder' ? 'πr² (constant)' : solid === 'Cone' ? 'πr²(1 − z/h)²' : 'a·b (constant)'}. The chart plots A(z).`,
      advanced: 'The cross-section area function A(z) determines the volume: V = ∫₀ᴴ A(z) dz. This is the starting point for Cavalieri’s principle.',
      tex: `\\textcolor{${palette.amber}}{A(z)} = ${solid === 'Sphere' ? '\\pi\\,(r^2 - (z-r)^2)' : solid === 'Cylinder' ? '\\pi r^2' : solid === 'Cone' ? '\\pi r^2 (1 - z/h)^2' : 'ab'}`,
    },
    {
      id: 'cut',
      label: 'Cut and lift',
      duration: 6,
      view: 'cut',
      simple: 'The plane moves to the height and tilt you chose. The top piece lifts away so you can see the flat face the knife made.',
      math: 'The exposed face is the cross-section; its area is computed exactly from the plane and the solid’s equations.',
      advanced: box ? 'Each vertex of the section is where the plane crosses a box edge; dedupe handles planes through vertices or along edges.' : 'For solids of revolution the section boundary is u² = Q(v) in plane coordinates, a conic; the area integral has a closed form.',
      tex: `\\textcolor{${palette.amber}}{A_{\\text{section}}}`,
    },
    {
      id: 'shapes',
      label: box ? 'Triangle to hexagon' : solid === 'Sphere' ? 'Always a circle' : 'Tilting the plane',
      duration: 8,
      ...shapesText,
      tex: box ? `A_{\\text{hex}} = \\tfrac{3\\sqrt3}{2}\\left(\\tfrac{a}{\\sqrt2}\\right)^2 = \\textcolor{${palette.amber}}{\\tfrac{3\\sqrt3}{4}a^2}` : solid === 'Sphere' ? `\\textcolor{${palette.amber}}{A = \\pi(r^2 - d^2)}` : solid === 'Cylinder' ? `\\textcolor{${palette.amber}}{A = \\frac{\\pi r^2}{\\cos\\beta}}` : `\\beta \\gtrless 90^\\circ - \\alpha`,
    },
    {
      id: 'cavalieri',
      label: 'Cavalieri’s principle',
      duration: 8,
      view: 'default',
      simple: 'Stack thin slices like a deck of cards, then push the deck sideways. Every slice keeps its area, so the leaning stack holds the same volume.',
      math: `V ≈ Σ A(zᵢ)Δz with ${SLABS} slices = ${fmt(sum, 4)}, approaching V = ${fmt(V, 4)}. Shearing does not change any A(zᵢ).`,
      advanced:
        solid === 'Sphere'
          ? 'Archimedes’ use of the principle: a hemisphere slice π(r² − z²) equals a cylinder slice πr² minus a cone slice πz², so the hemisphere has volume πr³ − ⅓πr³ = ⅔πr³.'
          : 'Cavalieri: if two solids have equal cross-sectional areas at every height, they have equal volumes. In calculus terms V = ∫A(z)dz depends only on A, not on the shape of the slices.',
      tex: `V = \\int_0^H \\textcolor{${palette.amber}}{A(z)}\\,dz`,
    },
    {
      id: 'summary',
      label: 'Sections build volume',
      duration: 4,
      simple: `A ${name} is the sum of its slices. Knowing every cross-section area is enough to know the volume.`,
      math: `Integrating the section area over the full height H = ${fmt(H, 3)} gives V = ∫₀ᴴ A(z) dz = ${fmt(V, 4)}, the exact volume of the ${name}.`,
      advanced: 'Sections connect geometry with integration: area of sections (2D) integrates to volume (3D), just as lengths of sections integrate to area.',
      tex: `V = ${tn(V, 4)}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const pose = (t: number): { beta: number; psi: number; q: number } => {
    if (t < St.sweep.start) return { beta: 0, psi: 0, q: H + 0.6 * ease.out(1 - phase(t, 1.5, 3.8)) * 0 + (H * 1.08 - 0) * (1 - phase(t, 2.5, 3.9)) + 0 }
    if (t < St.cut.start) return { beta: 0, psi: 0, q: H * (0.02 + 0.96 * ease.inOut(phase(t, St.sweep.start + 0.2, St.sweep.end - 0.3))) }
    if (t < St.shapes.start) {
      const k = ease.inOut(phase(t, St.cut.start, St.cut.start + 2))
      return { beta: v.tilt * k, psi: box ? v.azimuth : 0, q: H * 0.98 + (userQ - H * 0.98) * k }
    }
    if (t < St.cavalieri.start) {
      const u = phase(t, St.shapes.start + 0.4, St.shapes.end - 0.4)
      if (box) {
        const b = boxOf(solid, dims)
        const unitD = Math.min(b.a, b.b, b.h)
        const keyed = (i: 1 | 2 | 3) => keyframes(CUBE_KEYS.map((k) => [k[0], k[i]] as const), u)
        const beta = keyed(1),
          psi = keyed(2),
          D = keyed(3) * unitD
        // A plane at signed distance D from the centre along its normal passes the axis at q = H/2 + D / cos β.
        const startBeta = v.tilt,
          w0 = phase(t, St.shapes.start, St.shapes.start + 0.4)
        const bb = u > 0 ? beta : startBeta + (beta - startBeta) * ease.inOut(w0)
        return { beta: Math.round(bb * 1e9) / 1e9, psi, q: b.h / 2 + D / Math.cos(rad(bb)) }
      }
      if (solid === 'Sphere') {
        const dd = Math.abs(userQ - dims.r) < 0.05 ? 0.45 * dims.r : userQ - dims.r
        const beta = 60 * Math.sin(Math.PI * u)
        return { beta, psi: 0, q: dims.r + dd / Math.cos(rad(beta)) }
      }
      if (solid === 'Cylinder') return { beta: 62 * Math.sin(Math.PI * u), psi: 0, q: H / 2 }
      // Cone: tilt through the critical angle and hold exactly on it for a moment.
      const beta = keyframes(
        [
          [0, 0],
          [0.35, critCone],
          [0.55, critCone],
          [0.85, Math.min(84, critCone + 18)],
          [1, Math.min(84, critCone + 18)],
        ],
        u,
      )
      return { beta: u >= 0.35 && u < 0.55 ? critCone : beta, psi: 0, q: H * 0.32 }
    }
    if (t < St.summary.start) return { beta: 0, psi: 0, q: H * 1.08 }
    return { beta: v.tilt, psi: box ? v.azimuth : 0, q: userQ }
  }
  return {
    duration: St.summary.end,
    stages,
    charts: [
      {
        title: 'Horizontal section area A(z)',
        xLabel: 'z',
        x: (t: number) => Math.min(H, Math.max(0, pose(t).q)),
        series: [{ label: 'A(z)', color: palette.amber, points: sample((z) => areaAt(solid, dims, z), 0, H, 80) }],
      },
    ],
    at(t: number) {
      const p = pose(t)
      const sec = section(solid, dims, p.beta, p.psi, p.q, 48)
      const inCut = t >= St.cut.start && t < St.cavalieri.start
      const data: SectionData = {
        solid,
        dims,
        ...p,
        show: ease.out(phase(t, 0, 1.4)),
        gap: inCut ? 0.75 * ease.inOut(phase(t, St.cut.start + 2.2, St.cut.start + 3.6)) : t >= St.summary.start ? 0.5 * ease.inOut(phase(t, St.summary.start, St.summary.start + 1.5)) : 0,
        ghost: t < St.sweep.start ? 1 : 0.12,
        plane: t < St.cavalieri.start || t >= St.summary.start ? ease.out(phase(t, 1, 2.4)) : 0,
        slabs: t >= St.cavalieri.start && t < St.summary.start ? ease.out(phase(t, St.cavalieri.start, St.cavalieri.start + 3)) : 0,
        shear: t >= St.cavalieri.start && t < St.summary.start ? ease.inOut(phase(t, St.cavalieri.start + 3.6, St.cavalieri.start + 6.2)) : 0,
        cut: t >= St.sweep.start,
      }
      const values: Readout[] = [{ label: 'Solid', value: solid, kind: 'model' }]
      const dimList: [string, number][] = solid === 'Sphere' ? [['r', dims.r]] : solid === 'Cube' ? [['a', dims.a]] : solid === 'Cuboid' ? [['a', dims.a], ['b', dims.b], ['h', dims.h]] : [['r', dims.r], ['h', dims.h]]
      for (const [l, x] of dimList) values.push({ label: l, value: x, kind: 'model', digits: 2 })
      values.push({ label: 'Plane crosses axis at z', value: p.q, kind: 'model', digits: 3 }, { label: 'Tilt β', value: p.beta, unit: '°', kind: 'model', digits: 2 })
      if (box) values.push({ label: 'Tilt direction ψ', value: p.psi, unit: '°', kind: 'model', digits: 1 })
      let note = ''
      if (data.slabs > 0) {
        values.push({ label: `Σ A(zᵢ)Δz, ${SLABS} slices`, value: sum, kind: 'numerical', digits: 5 }, { label: 'Volume ∫A dz', value: V, kind: 'exact', digits: 5, emphasis: data.shear >= 1 }, { label: 'Shear of top slice', value: data.shear * 0.9, kind: 'model', digits: 2 })
        note = data.shear > 0 ? `Sheared stack: every slice keeps its area, so the volume stays ${fmt(sum, 4)} (exact ${fmt(V, 4)}).` : `${SLABS} slices, each A(zᵢ)·Δz: total ${fmt(sum, 4)}.`
        return { values, tex: `\\sum_{i=1}^{${SLABS}} A(z_i)\\,\\Delta z = ${tn(sum, 4)} \\approx V = ${tn(V, 4)}`, note, data }
      }
      values.push({ label: 'Section', value: sec.kind, kind: 'exact', emphasis: inCut && /hexagon|parabolic/.test(sec.kind) }, { label: 'Section area (exact)', value: sec.area, kind: 'exact', digits: 5, emphasis: data.gap > 0.7 })
      if (sec.polygon.length >= 3) values.push({ label: 'Drawn polygon area (measured)', value: polyArea(sec.polygon), kind: 'measured', digits: 5 })
      if (box && /hexagon/.test(sec.kind) && sec.kind.startsWith('regular')) values.push({ label: '(3√3/4)a²', value: ((3 * Math.sqrt(3)) / 4) * dims.a ** 2, kind: 'exact', digits: 5, emphasis: true })
      values.push({ label: 'Volume V', value: V, kind: 'exact', digits: 4 })
      note =
        t < St.sweep.start
          ? 'The plane waits above the solid.'
          : sec.kind === 'no section'
            ? 'The plane misses the solid here.'
            : `Section: ${sec.kind}, area ${fmt(sec.area, 4)}${t < St.cut.start ? ` at height z = ${fmt(p.q, 2)}` : ''}.`
      return { values, tex: sec.formulaLive, note, data }
    },
  }
}

export const crossSections: Concept<SectionData> = {
  id: 'cross-sections',
  title: 'Cross-sections and Cavalieri’s principle',
  category: 'Geometry',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Slice solids with a movable, tiltable plane, read the exact area of each section, and see how sections add up to volume.',
  summary: 'A glass solid is really cut: the kept piece is clipped geometry, the removed piece lifts away, and the section is filled and drawn flat on a side panel with its exact area. A level sweep plots A(z), and a sheared stack of slices demonstrates Cavalieri’s principle.',
  formula: 'V = \\int_0^H A(z)\\,dz',
  expected: [
    'Every plane section of a sphere is a circle of area π(r² − d²).',
    'A cube’s sections range from triangles to hexagons; the central section perpendicular to a space diagonal is a regular hexagon of area (3√3/4)a².',
    'Shearing the stack of slices does not change the summed volume.',
  ],
  related: ['solids-lab', 'conic-sections'],
  keywords: ['cross-section', 'cross section', 'section', 'slice', 'slicing', 'plane', 'cut', 'cavalieri', 'volume', 'sphere', 'cylinder', 'cone', 'cube', 'cuboid', 'hexagon', 'triangle', 'pentagon', 'ellipse', 'area', 'integral'],
  params: [
    { key: 'solid', label: 'Solid', min: 0, max: SECTION_SOLIDS.length - 1, step: 1, value: 4, options: [...SECTION_SOLIDS], group: 'Solid' },
    { key: 'r', label: 'Radius r (sphere, cylinder, cone)', min: 0.6, max: 1.6, step: 0.05, value: 1.2, group: 'Solid' },
    { key: 'a', label: 'Edge / width a (cube, cuboid)', min: 0.8, max: 2.6, step: 0.1, value: 2, group: 'Solid' },
    { key: 'b', label: 'Depth b (cuboid only)', min: 0.6, max: 2.4, step: 0.1, value: 1.4, group: 'Solid' },
    { key: 'h', label: 'Height h (cylinder, cone, cuboid)', min: 0.8, max: 3, step: 0.1, value: 2.4, group: 'Solid' },
    { key: 'level', label: 'Plane height (fraction of solid height)', min: 0.05, max: 0.95, step: 0.01, value: 0.55, group: 'Cutting plane' },
    { key: 'tilt', label: 'Plane tilt β', min: 0, max: 70, step: 0.5, value: 30, unit: '°', group: 'Cutting plane' },
    { key: 'azimuth', label: 'Tilt direction ψ (cube, cuboid)', min: 0, max: 90, step: 1, value: 30, unit: '°', group: 'Cutting plane' },
  ],
  views: {
    default: { position: [5.6, 4.6, 8.4], target: [1.35, 1.1, 0] },
    cut: { position: [4.6, 5.6, 7.2], target: [1.3, 1.1, 0] },
  },
  environment: { ground: 0, radius: 6 },
  rebuild: ['solid'],
  model: sectionModel,
  scene(kit, values) {
    const solid = SECTION_SOLIDS[values.solid] ?? 'Sphere'
    const box = solid === 'Cube' || solid === 'Cuboid'
    const seg = kit.high ? 48 : 32
    const lowerMat = glassy(kit, 0.42)
    const upperMat = glassy(kit, 0.12)
    const cap = Math.max(64, (solid === 'Sphere' ? seg * (seg / 2) * 2 : seg * 4) * 2 + 64)
    const lower = new Dyn(kit, lowerMat, cap, true)
    const upper = new Dyn(kit, upperMat, cap, true)
    lower.mesh.name = 'lowerPiece'
    upper.mesh.name = 'upperPiece'
    upper.mesh.castShadow = false
    const capMat = glassy(kit, 0.9, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.45 })
    const caps = new Dyn(kit, capMat, 400, true)
    caps.mesh.name = 'sectionCap'
    caps.mesh.castShadow = false
    const outline = new Rods(kit, kit.mat.glow(palette.amber), 260, 0.014)
    const edgeRods = new Rods(kit, kit.mat.plastic('#e7ecf4', 0.3), 64, 0.012)
    const planeMat = kit.mat.fresh(palette.blue, { transparent: true, opacity: 0.2, roughness: 0.05, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide })
    const plane = kit.mesh(new THREE.PlaneGeometry(1, 1), planeMat)
    plane.name = 'cutPlane'
    plane.castShadow = plane.receiveShadow = false
    const planeEdge = kit.line(palette.blue, 1.6)
    const slabMat = kit.mat.own(new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.4, side: THREE.DoubleSide }))
    const circle = Array.from({ length: 48 }, (_, i) => [Math.cos((2 * Math.PI * i) / 48), Math.sin((2 * Math.PI * i) / 48)] as [number, number])
    const slabs = box ? new Blocks(kit, 'box', slabMat, SLABS) : new Blocks(kit, kit.track(prismGeometry(circle, true)), slabMat, SLABS)
    slabs.mesh.name = 'slabs'
    const slabColors = [new THREE.Color(palette.amber), new THREE.Color('#ffd28f')]
    const areaLabel = kit.label('', { kind: 'value' })
    // Side panel with the flattened section.
    const W = 2.7,
      Hp = 2.5
    const panel = board(kit, W, Hp, palette.amber, 0.08)
    panel.group.position.copy(S([3.25, 0.25, 1.45]))
    panel.group.rotation.y = 0.32
    panel.group.name = 'sectionPanel'
    const flat = new Dyn(kit, glassy(kit, 0.85, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.3 }), 200, true, panel.group)
    flat.mesh.name = 'flatSection'
    const flatLine = kit.line(palette.amber, 2.4, { parent: panel.group })
    const pName = kit.label('', { kind: 'note', parent: panel.group }).at(B(0, Hp / 2 + 0.25))
    const pArea = kit.label('', { kind: 'value', parent: panel.group }).at(B(0, -Hp / 2 - 0.25))
    const cross1 = kit.line('#6d7788', 1, { dashed: true, parent: panel.group })
    const cross2 = kit.line('#6d7788', 1, { dashed: true, parent: panel.group })
    cross1.set([B(-W / 2 + 0.1, 0), B(W / 2 - 0.1, 0)])
    cross2.set([B(0, -Hp / 2 + 0.1), B(0, Hp / 2 - 0.1)])
    let current = { kind: '', area: 0 }
    kit.inspect(caps.mesh, () => ({ name: 'Cross-section', lines: [current.kind, `Area ${fmt(current.area, 5)} (exact)`] }))

    type Tri = { p: [P, P, P]; n?: (p: P) => P; color: THREE.Color }
    let triKey = ''
    let tris: Tri[] = []
    const side = new THREE.Color(palette.violet),
      top = new THREE.Color(palette.teal),
      bottom = new THREE.Color(palette.blue)
    const build = (d: SDims) => {
      const key = `${d.r},${d.a},${d.b},${d.h}`
      if (key === triKey) return
      triKey = key
      tris = []
      const ang = (i: number) => (2 * Math.PI * i) / seg
      if (solid === 'Sphere') {
        const c: P = [0, 0, d.r]
        const pt = (i: number, j: number): P => {
          const th = (Math.PI * j) / (seg / 2),
            ph = ang(i)
          return add(c, [d.r * Math.sin(th) * Math.cos(ph), d.r * Math.sin(th) * Math.sin(ph), -d.r * Math.cos(th)])
        }
        const nf = (p: P) => unit(sub(p, c))
        for (let j = 0; j < seg / 2; j++)
          for (let i = 0; i < seg; i++) {
            const a = pt(i, j),
              b = pt(i + 1, j),
              cc = pt(i + 1, j + 1),
              dd = pt(i, j + 1)
            if (j > 0) tris.push({ p: [a, b, cc], n: nf, color: side })
            if (j < seg / 2 - 1) tris.push({ p: [a, cc, dd], n: nf, color: side })
          }
      } else if (solid === 'Cylinder' || solid === 'Cone') {
        const cone = solid === 'Cone'
        const rim = (i: number, z: number): P => [d.r * Math.cos(ang(i)) * (cone ? 1 - z / d.h : 1), d.r * Math.sin(ang(i)) * (cone ? 1 - z / d.h : 1), z]
        const nf = (p: P): P => {
          const rho = Math.hypot(p[0], p[1])
          if (rho < 1e-9) return [0, 0, 1]
          return unit([p[0] / rho, p[1] / rho, cone ? d.r / d.h : 0])
        }
        for (let i = 0; i < seg; i++) {
          const a = rim(i, 0),
            b = rim(i + 1, 0)
          if (cone) {
            const mid = ang(i + 0.5)
            const apexN = unit([Math.cos(mid), Math.sin(mid), d.r / d.h])
            tris.push({ p: [a, b, [0, 0, d.h]], n: (p) => (Math.hypot(p[0], p[1]) < 1e-6 ? apexN : nf(p)), color: side })
          } else {
            const c2 = rim(i + 1, d.h),
              dd = rim(i, d.h)
            tris.push({ p: [a, b, c2], n: nf, color: side }, { p: [a, c2, dd], n: nf, color: side })
            tris.push({ p: [[0, 0, d.h], dd, c2], color: top })
          }
          tris.push({ p: [[0, 0, 0], b, a], color: bottom })
        }
      } else {
        const { a, b, h } = boxOf(solid, d)
        const V = (x: number, y: number, z: number): P => [(x * a) / 2, (y * b) / 2, z * h]
        const quads: [P, P, P, P, THREE.Color][] = [
          [V(-1, -1, 0), V(-1, 1, 0), V(1, 1, 0), V(1, -1, 0), bottom],
          [V(-1, -1, 1), V(1, -1, 1), V(1, 1, 1), V(-1, 1, 1), top],
          [V(-1, -1, 0), V(1, -1, 0), V(1, -1, 1), V(-1, -1, 1), side],
          [V(1, -1, 0), V(1, 1, 0), V(1, 1, 1), V(1, -1, 1), side],
          [V(1, 1, 0), V(-1, 1, 0), V(-1, 1, 1), V(1, 1, 1), side],
          [V(-1, 1, 0), V(-1, -1, 0), V(-1, -1, 1), V(-1, 1, 1), side],
        ]
        for (const [p, q, r, s2, c] of quads) tris.push({ p: [p, q, r], color: c }, { p: [p, r, s2], color: c })
      }
    }
    const emit = (dyn: Dyn, poly: P[], t: Tri, shift: P) => {
      if (poly.length < 3) return
      dyn.color(t.color)
      const pts = poly.map((p) => add(p, shift))
      if (t.n) {
        const ns = poly.map((p) => t.n!(p))
        for (let i = 1; i < pts.length - 1; i++) dyn.tri(pts[0], pts[i], pts[i + 1], ns[0], ns[i], ns[i + 1])
      } else dyn.fan(pts)
    }
    const boxEdges = (d: SDims, n: P, w: number, gap: P) => {
      const { a, b, h } = boxOf(solid, d)
      const cs: P[] = []
      for (const z of [0, h]) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cs.push([(x * a) / 2, (y * b) / 2, z])
      const E: [number, number][] = [
        [0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7],
      ]
      for (const [i, j] of E) {
        const below = clipPolygon([cs[i], cs[j]], n, w)
        if (below.length === 2) edgeRods.add(below[0], below[1])
        const above = clipPolygon([cs[i], cs[j]], mul(n, -1), -w)
        if (above.length === 2) edgeRods.add(add(above[0], gap), add(above[1], gap), 0.008)
      }
    }

    return {
      update({ data }, _v, opts) {
        const d = data.dims
        build(d)
        const H = heightOfS(solid, d)
        const sec = section(solid, d, data.beta, data.psi, data.q, kit.high ? 64 : 40)
        current = { kind: sec.kind, area: sec.area }
        const { n, w } = sec.plane
        const gap = mul(n, data.gap)
        lowerMat.opacity = 0.42 * data.show
        upperMat.opacity = (data.cut ? 0.1 + 0.18 * Math.min(1, data.gap * 2) : 0.42) * data.show
        lower.begin()
        upper.begin()
        edgeRods.begin()
        const showSolid = data.slabs <= 0 && data.show > 0
        if (showSolid) {
          for (const t of tris) {
            emit(lower, clipPolygon(t.p, n, w), t, [0, 0, 0])
            emit(upper, clipPolygon(t.p, mul(n, -1), -w), t, gap)
          }
          if (box) boxEdges(d, n, w, gap)
        } else if (data.slabs > 0) {
          // Faint outline of the original solid during Cavalieri.
          lowerMat.opacity = 0.08
          for (const t of tris) emit(lower, t.p, t, [0, 0, 0])
        }
        lower.end()
        upper.end()
        edgeRods.end()

        // Section cap (on the kept piece, and on the lifted piece).
        caps.begin()
        outline.begin()
        const hasCap = showSolid && data.cut && sec.polygon.length >= 3
        if (hasCap) {
          const lift = mul(n, 0.003)
          caps.color(palette.amber).fan(sec.polygon.map((p) => add(p, lift)), n)
          outline.loop(sec.polygon.map((p) => add(p, lift)))
          if (data.gap > 0.01) {
            caps.fan(sec.polygon.map((p) => add(p, gap)).reverse(), mul(n, -1))
            outline.loop(sec.polygon.map((p) => add(p, gap)), 0.01)
          }
        }
        caps.end()
        outline.end()
        areaLabel.show(hasCap && opts.helpers !== undefined)
        if (hasCap) {
          const c = sec.polygon.reduce((s, p) => add(s, p), [0, 0, 0] as P).map((x) => x / sec.polygon.length) as P
          areaLabel.set(`A = ${fmt(sec.area, 3)}`).at(S(add(c, mul(n, 0.25 + data.gap * 0.5))))
        }

        // Plane quad, centred where the solid's axis meets it.
        const R = boundRadius(solid, d) + 0.7
        const centre = sub([0, 0, H / 2], mul(n, dot(n, [0, 0, H / 2]) - w))
        plane.visible = data.plane > 0 && data.slabs <= 0
        planeMat.opacity = 0.18 * data.plane
        plane.position.copy(S(centre))
        plane.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(S(sec.plane.ex), S(sec.plane.ey), S(n)))
        plane.scale.set(2 * R, 2 * R, 1)
        planeEdge.set(plane.visible ? [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => S(add(centre, add(mul(sec.plane.ex, x * R), mul(sec.plane.ey, y * R))))) : [])

        // Flat panel: plane coordinates about the projected centre, fixed scale.
        flat.begin()
        const sc = (Math.min(W, Hp) / 2 - 0.15) / boundRadius(solid, d)
        const flat2 = sec.polygon.map((p) => {
          const r0 = sub(p, centre)
          return [dot(r0, sec.plane.ex) * sc, dot(r0, sec.plane.ey) * sc] as [number, number]
        })
        const showFlat = data.cut && data.slabs <= 0 && flat2.length >= 3
        if (showFlat) flat.color(palette.amber).fan(flat2.map(([x, y]) => [x, -0.012, y] as P), [0, -1, 0])
        flat.end()
        flatLine.set(showFlat ? [...flat2, flat2[0]].map(([x, y]) => B(x, y, 0.016)) : [])
        panel.group.visible = data.slabs <= 0
        pName.set(sec.kind).show(data.cut && data.slabs <= 0)
        pArea.set(`A = ${fmt(sec.area, 4)}`).show(showFlat)

        // Cavalieri slabs.
        slabs.begin()
        if (data.slabs > 0) {
          const dz = H / SLABS
          for (let i = 0; i < SLABS; i++) {
            const k = phase(data.slabs, (0.7 * i) / SLABS, (0.7 * i) / SLABS + 0.3)
            if (k <= 0) continue
            const z = (i + 0.5) * dz
            const x = data.shear * 0.9 * (z / H)
            const c: P = [x, 0, z + 0.6 * (1 - ease.out(k))]
            if (box) {
              const b = boxOf(solid, d)
              slabs.add(c, b.a, b.b, dz * 0.9, 0, slabColors[i % 2])
            } else {
              const rho = Math.sqrt(areaAt(solid, d, z) / Math.PI)
              slabs.add(c, rho, rho, dz * 0.9, 0, slabColors[i % 2])
            }
          }
        }
        slabs.end()
      },
    }
  },
}

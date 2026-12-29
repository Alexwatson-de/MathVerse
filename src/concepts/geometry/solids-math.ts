// Pure mathematics of the solids laboratory: polyhedra with hinge trees for
// their nets, isometric developments of cylinders, cones and the torus tube,
// and exact area / volume formulas. Mathematical coordinates, z up, every
// solid resting on the plane z = 0.
import {
  add,
  aboutLine,
  apply,
  centroid,
  compose,
  cross,
  dist,
  dot,
  identity,
  mul,
  newell,
  polyArea,
  regularPolygon,
  signedAngle,
  sub,
  unit,
  type P,
  type P2,
  type Rigid,
} from './math3'

export const SOLIDS = ['Cube', 'Cuboid', 'Sphere', 'Cylinder', 'Cone', 'Square pyramid', 'Triangular prism', 'Hexagonal prism', 'Tetrahedron', 'Octahedron', 'Torus'] as const
export type SolidName = (typeof SOLIDS)[number]
export type Dims = { a: number; b: number; h: number; r: number; t: number }

export type Role = 'base' | 'top' | 'side'
export type Poly = {
  verts: P[]
  faces: number[][]
  role: Role[]
  /** Spanning tree of the face graph in breadth-first order (root first, parent −1). */
  tree: { face: number; parent: number; hinge: [number, number]; depth: number }[]
}

function orient(verts: P[], faces: number[][]) {
  const c = centroid(verts)
  return faces.map((f) => {
    const pts = f.map((i) => verts[i])
    return dot(newell(pts), sub(centroid(pts), c)) < 0 ? f.slice().reverse() : f
  })
}
function buildTree(faces: number[][], spec: [number, number][]): Poly['tree'] {
  const depth = new Map<number, number>([[0, 0]])
  const tree: Poly['tree'] = [{ face: 0, parent: -1, hinge: [0, 0], depth: 0 }]
  for (const [face, parent] of spec) {
    const shared = faces[face].filter((v) => faces[parent].includes(v))
    if (shared.length !== 2) throw Error(`faces ${face} and ${parent} do not share an edge`)
    const d = (depth.get(parent) ?? 0) + 1
    depth.set(face, d)
    tree.push({ face, parent, hinge: [shared[0], shared[1]], depth: d })
  }
  return tree
}

/** Right prism over a counter-clockwise base polygon; the lid hinges on side `lidOn`. */
export function prism(base: P2[], h: number, lidOn = 0): Poly {
  const n = base.length
  const verts: P[] = [...base.map(([x, y]) => [x, y, 0] as P), ...base.map(([x, y]) => [x, y, h] as P)]
  const faces = [Array.from({ length: n }, (_, k) => n - 1 - k), Array.from({ length: n }, (_, k) => n + k)]
  const role: Role[] = ['base', 'top']
  for (let k = 0; k < n; k++) {
    faces.push([k, (k + 1) % n, n + ((k + 1) % n), n + k])
    role.push('side')
  }
  const oriented = orient(verts, faces)
  // Reorder so the base is face 0 and the lid last: base, sides…, top.
  const order = [0, ...Array.from({ length: n }, (_, k) => 2 + k), 1]
  const f2 = order.map((i) => oriented[i])
  const r2 = order.map((i) => role[i])
  const spec: [number, number][] = Array.from({ length: n }, (_, k) => [1 + k, 0] as [number, number])
  spec.push([n + 1, 1 + lidOn])
  return { verts, faces: f2, role: r2, tree: buildTree(f2, spec) }
}
/** Pyramid over a counter-clockwise base with apex above (ax, ay). */
export function pyramid(base: P2[], h: number, apex: P2 = [0, 0]): Poly {
  const n = base.length
  const verts: P[] = [...base.map(([x, y]) => [x, y, 0] as P), [apex[0], apex[1], h]]
  const faces = [Array.from({ length: n }, (_, k) => n - 1 - k)]
  const role: Role[] = ['base']
  for (let k = 0; k < n; k++) {
    faces.push([k, (k + 1) % n, n])
    role.push('side')
  }
  const f2 = orient(verts, faces)
  return { verts, faces: f2, role, tree: buildTree(f2, Array.from({ length: n }, (_, k) => [1 + k, 0] as [number, number])) }
}
/** Regular octahedron of edge a resting on a face (a triangular antiprism). */
export function octahedron(a: number): Poly {
  const R = a / Math.sqrt(3)
  const H = a * Math.sqrt(2 / 3)
  const ang = (k: number) => -Math.PI / 2 + (2 * Math.PI * k) / 3
  const verts: P[] = []
  for (let k = 0; k < 3; k++) verts.push([R * Math.cos(ang(k)), R * Math.sin(ang(k)), 0])
  for (let k = 0; k < 3; k++) verts.push([R * Math.cos(ang(k) + Math.PI / 3), R * Math.sin(ang(k) + Math.PI / 3), H])
  const b = (k: number) => k % 3,
    t = (k: number) => 3 + (k % 3)
  const faces: number[][] = [[0, 2, 1]]
  const role: Role[] = ['base']
  for (let k = 0; k < 3; k++) {
    faces.push([b(k), b(k + 1), t(k)]) // F_k: shares an edge with the base
    role.push('side')
  }
  for (let k = 0; k < 3; k++) {
    faces.push([t(k), b(k + 1), t(k + 1)]) // G_k
    role.push('side')
  }
  faces.push([3, 4, 5])
  role.push('top')
  const f2 = orient(verts, faces)
  // base → F_k → G_k, and the top hangs from G_0.
  const spec: [number, number][] = [
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 1],
    [5, 2],
    [6, 3],
    [7, 4],
  ]
  return { verts, faces: f2, role, tree: buildTree(f2, spec) }
}

export const isPolyhedron = (s: SolidName) => !['Sphere', 'Cylinder', 'Cone', 'Torus'].includes(s)
/** Torus tube radius actually used (kept below the major radius). */
export const tube = (d: Dims) => Math.min(d.t, 0.8 * d.r)

export function polyFor(s: SolidName, d: Dims): Poly | null {
  switch (s) {
    case 'Cube':
      return prism(rect(d.a, d.a), d.a)
    case 'Cuboid':
      return prism(rect(d.a, d.b), d.h)
    case 'Square pyramid':
      return pyramid(rect(d.a, d.a), d.h)
    case 'Triangular prism':
      return prism(centered(regularPolygon(3, d.a)), d.h)
    case 'Hexagonal prism':
      return prism(regularPolygon(6, d.a), d.h)
    case 'Tetrahedron':
      return pyramid(centered(regularPolygon(3, d.a)), d.a * Math.sqrt(2 / 3))
    case 'Octahedron':
      return octahedron(d.a)
    default:
      return null
  }
}
const rect = (w: number, d: number): P2[] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
]
function centered(p: P2[]): P2[] {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length,
    cy = p.reduce((s, q) => s + q[1], 0) / p.length
  return p.map(([x, y]) => [x - cx, y - cy])
}

export function edgesOf(poly: Poly) {
  const set = new Map<string, [number, number]>()
  for (const f of poly.faces)
    for (let i = 0; i < f.length; i++) {
      const a = f[i],
        b = f[(i + 1) % f.length]
      set.set(a < b ? `${a},${b}` : `${b},${a}`, [Math.min(a, b), Math.max(a, b)])
    }
  return [...set.values()]
}
export const faceNormal = (poly: Poly, f: number) => unit(newell(poly.faces[f].map((i) => poly.verts[i])))

/** Signed opening angle of each tree hinge: rotating the child by it makes it coplanar with its parent. */
export function hingeAngles(poly: Poly) {
  return poly.tree.map(({ face, parent, hinge }) => {
    if (parent < 0) return 0
    const axis = unit(sub(poly.verts[hinge[1]], poly.verts[hinge[0]]))
    return signedAngle(faceNormal(poly, face), faceNormal(poly, parent), axis)
  })
}

/** Unfolding schedule: faces open level by level, each over a window of the progress u ∈ [0,1]. */
export function faceProgress(poly: Poly, u: number) {
  const maxDepth = Math.max(...poly.tree.map((x) => x.depth))
  const out = new Array<number>(poly.faces.length).fill(0)
  const w = maxDepth > 1 ? 0.62 : 1
  for (const { face, depth } of poly.tree) {
    if (depth === 0) continue
    const a = maxDepth > 1 ? ((depth - 1) / (maxDepth - 1)) * (1 - w) : 0
    const b = a + w
    const k = Math.min(1, Math.max(0, (u - a) / (b - a)))
    out[face] = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
  }
  return out
}

/** Rigid transform of every face for per-face opening fractions (0 folded, 1 flat). */
export function netTransforms(poly: Poly, k: number[]): Rigid[] {
  const angles = hingeAngles(poly)
  const T: Rigid[] = new Array(poly.faces.length)
  poly.tree.forEach(({ face, parent, hinge }, i) => {
    if (parent < 0) return void (T[face] = identity())
    const o = poly.verts[hinge[0]]
    const axis = unit(sub(poly.verts[hinge[1]], o))
    T[face] = compose(T[parent], aboutLine(o, axis, angles[i] * k[face]))
  })
  return T
}
export const facePoints = (poly: Poly, f: number, T: Rigid) => poly.faces[f].map((i) => apply(T, poly.verts[i]))
/** Area of the net measured from the transformed face polygons. */
export function netArea(poly: Poly, T: Rigid[]) {
  return poly.faces.reduce((s, _, f) => s + polyArea(facePoints(poly, f, T[f])), 0)
}

// ── Curved developments ─────────────────────────────────────────────────────

/**
 * Lateral surface of a cylinder of radius r, height h, unrolling isometrically
 * onto the ground toward −y. u ∈ [−πr, πr] is arc length from the front
 * generator, v ∈ [0, h] the height along it. k = 0 rolled, 1 flat.
 */
export function cylinderSheet(r: number, h: number, k: number, u: number, v: number): P {
  const kappa = (1 - k) / r
  const delta = (Math.PI / 2) * k // tilt of the front generator toward −y
  const g: P = [0, -Math.sin(delta), Math.cos(delta)]
  const m: P = [0, Math.cos(delta), Math.sin(delta)]
  const [s, c] = bend(kappa, u)
  return add(add([0, -r, 0], mul(g, v)), add([s, 0, 0], mul(m, c)))
}
/** (sin κu / κ, (1 − cos κu) / κ) with the straight limit κ → 0. */
function bend(kappa: number, u: number): [number, number] {
  if (Math.abs(kappa * u) < 1e-6) return [u, (kappa * u * u) / 2]
  return [Math.sin(kappa * u) / kappa, (1 - Math.cos(kappa * u)) / kappa]
}
/** Lid disc attached at the top of the front generator; returns centre and in-disc axes. */
export function cylinderLid(r: number, h: number, k: number, kLid: number) {
  const delta = (Math.PI / 2) * k
  const g: P = [0, -Math.sin(delta), Math.cos(delta)]
  const m: P = [0, Math.cos(delta), Math.sin(delta)]
  const zeta = (Math.PI / 2) * kLid
  const w = add(mul(m, Math.cos(zeta)), mul(g, Math.sin(zeta)))
  const hinge = add([0, -r, 0], mul(g, h))
  return { centre: add(hinge, mul(w, r)), x: [1, 0, 0] as P, w, hinge }
}

/**
 * Lateral surface of a cone (base radius r, slant s) developing into its sector.
 * ψ ∈ [−1, 1] runs around the base from the front point, ρ ∈ [0, 1] from apex to base.
 */
export function coneSheet(r: number, h: number, k: number, psi: number, rho: number): P {
  const s = Math.hypot(r, h)
  const a0 = Math.asin(r / s)
  const alpha = a0 + (Math.PI / 2 - a0) * k
  const beta = Math.PI * k
  const radius = s * Math.sin(alpha) // base radius of the intermediate cone
  const e: P = [0, Math.cos(beta), Math.sin(beta)]
  const n: P = [0, -Math.sin(beta), Math.cos(beta)]
  const P0: P = [0, -r, 0]
  const centre = add(P0, mul(e, radius))
  const apex = add(centre, mul(n, s * Math.cos(alpha)))
  const phi = (psi * Math.PI * r) / radius // angle around the intermediate axis
  const rim = add(centre, add(mul(e, -radius * Math.cos(phi)), [radius * Math.sin(phi), 0, 0]))
  return add(apex, mul(sub(rim, apex), rho))
}

/** Torus tube unbending (k ∈ [0,1]) into a straight cylinder along x through (0, −R, r). */
export function torusTube(R: number, r: number, k: number, s: number, psi: number): P {
  const kappa = (1 - k) / R
  const [bx, by] = bend(kappa, s)
  const C: P = [bx, -R + by, r]
  const th = kappa * s
  const N: P = [Math.sin(th), -Math.cos(th), 0] // outward normal of the centre line
  return add(C, add(mul(N, r * Math.cos(psi)), [0, 0, r * Math.sin(psi)]))
}
/** Straight tube of length 2πR unrolling onto the ground (k ∈ [0,1]). */
export function tubeSheet(R: number, r: number, k: number, s: number, w: number): P {
  const kappa = (1 - k) / r
  const [a, b] = bend(kappa, w)
  return [s, -R + a, b]
}
/** Local area stretch of the bent tube relative to the straight one (1 + κ r cos ψ). */
export const torusStretch = (R: number, r: number, k: number, psi: number) => 1 + ((1 - k) / R) * r * Math.cos(psi)

// ── Formulas ─────────────────────────────────────────────────────────────────

export type Facts = {
  area: number
  volume: number
  areaTex: string
  volumeTex: string
  /** Live substituted equations. */
  areaLive: string
  volumeLive: string
  lengths: { label: string; value: number }[]
}
const n2 = (x: number) => (+x.toFixed(2)).toString()
export function facts(s: SolidName, d: Dims): Facts {
  const { a, b, h, r } = d
  const t = tube(d)
  const PI = Math.PI
  switch (s) {
    case 'Cube':
      return {
        area: 6 * a * a,
        volume: a ** 3,
        areaTex: 'A = 6a^2',
        volumeTex: 'V = a^3',
        areaLive: `A = 6(${n2(a)})^2 = ${n2(6 * a * a)}`,
        volumeLive: `V = (${n2(a)})^3 = ${n2(a ** 3)}`,
        lengths: [
          { label: 'Edge a', value: a },
          { label: 'Face diagonal a√2', value: a * Math.SQRT2 },
          { label: 'Space diagonal a√3', value: a * Math.sqrt(3) },
          { label: 'Total edge length 12a', value: 12 * a },
        ],
      }
    case 'Cuboid':
      return {
        area: 2 * (a * b + a * h + b * h),
        volume: a * b * h,
        areaTex: 'A = 2(ab + ah + bh)',
        volumeTex: 'V = abh',
        areaLive: `A = 2(${n2(a)}\\cdot${n2(b)} + ${n2(a)}\\cdot${n2(h)} + ${n2(b)}\\cdot${n2(h)}) = ${n2(2 * (a * b + a * h + b * h))}`,
        volumeLive: `V = ${n2(a)}\\cdot${n2(b)}\\cdot${n2(h)} = ${n2(a * b * h)}`,
        lengths: [
          { label: 'Width a', value: a },
          { label: 'Depth b', value: b },
          { label: 'Height h', value: h },
          { label: 'Space diagonal √(a²+b²+h²)', value: Math.hypot(a, b, h) },
          { label: 'Total edge length 4(a+b+h)', value: 4 * (a + b + h) },
        ],
      }
    case 'Sphere':
      return {
        area: 4 * PI * r * r,
        volume: (4 / 3) * PI * r ** 3,
        areaTex: 'A = 4\\pi r^2',
        volumeTex: 'V = \\tfrac43\\pi r^3',
        areaLive: `A = 4\\pi(${n2(r)})^2 = ${n2(4 * PI * r * r)}`,
        volumeLive: `V = \\tfrac43\\pi(${n2(r)})^3 = ${n2((4 / 3) * PI * r ** 3)}`,
        lengths: [
          { label: 'Radius r', value: r },
          { label: 'Diameter 2r', value: 2 * r },
          { label: 'Great circle 2πr', value: 2 * PI * r },
        ],
      }
    case 'Cylinder':
      return {
        area: 2 * PI * r * r + 2 * PI * r * h,
        volume: PI * r * r * h,
        areaTex: 'A = 2\\pi r^2 + 2\\pi r h',
        volumeTex: 'V = \\pi r^2 h',
        areaLive: `A = 2\\pi(${n2(r)})^2 + 2\\pi(${n2(r)})(${n2(h)}) = ${n2(2 * PI * r * r + 2 * PI * r * h)}`,
        volumeLive: `V = \\pi(${n2(r)})^2(${n2(h)}) = ${n2(PI * r * r * h)}`,
        lengths: [
          { label: 'Radius r', value: r },
          { label: 'Height h', value: h },
          { label: 'Circumference 2πr', value: 2 * PI * r },
          { label: 'Longest chord √(4r²+h²)', value: Math.hypot(2 * r, h) },
        ],
      }
    case 'Cone': {
      const sl = Math.hypot(r, h)
      return {
        area: PI * r * r + PI * r * sl,
        volume: (PI * r * r * h) / 3,
        areaTex: 'A = \\pi r^2 + \\pi r s,\\; s = \\sqrt{r^2+h^2}',
        volumeTex: 'V = \\tfrac13\\pi r^2 h',
        areaLive: `A = \\pi(${n2(r)})^2 + \\pi(${n2(r)})(${n2(sl)}) = ${n2(PI * r * r + PI * r * sl)}`,
        volumeLive: `V = \\tfrac13\\pi(${n2(r)})^2(${n2(h)}) = ${n2((PI * r * r * h) / 3)}`,
        lengths: [
          { label: 'Radius r', value: r },
          { label: 'Height h', value: h },
          { label: 'Slant height s', value: sl },
          { label: 'Sector angle 2πr/s (rad)', value: (2 * PI * r) / sl },
        ],
      }
    }
    case 'Square pyramid': {
      const l = Math.hypot(h, a / 2)
      const e = Math.hypot(h, a / Math.SQRT2)
      return {
        area: a * a + 2 * a * l,
        volume: (a * a * h) / 3,
        areaTex: 'A = a^2 + 2a\\ell,\\; \\ell = \\sqrt{h^2 + (a/2)^2}',
        volumeTex: 'V = \\tfrac13 a^2 h',
        areaLive: `A = (${n2(a)})^2 + 2(${n2(a)})(${n2(l)}) = ${n2(a * a + 2 * a * l)}`,
        volumeLive: `V = \\tfrac13(${n2(a)})^2(${n2(h)}) = ${n2((a * a * h) / 3)}`,
        lengths: [
          { label: 'Base edge a', value: a },
          { label: 'Height h', value: h },
          { label: 'Slant height ℓ', value: l },
          { label: 'Lateral edge √(h²+a²/2)', value: e },
        ],
      }
    }
    case 'Triangular prism': {
      const B = (Math.sqrt(3) / 4) * a * a
      return {
        area: 2 * B + 3 * a * h,
        volume: B * h,
        areaTex: 'A = 2\\cdot\\tfrac{\\sqrt3}{4}a^2 + 3ah',
        volumeTex: 'V = \\tfrac{\\sqrt3}{4}a^2 h',
        areaLive: `A = \\tfrac{\\sqrt3}{2}(${n2(a)})^2 + 3(${n2(a)})(${n2(h)}) = ${n2(2 * B + 3 * a * h)}`,
        volumeLive: `V = \\tfrac{\\sqrt3}{4}(${n2(a)})^2(${n2(h)}) = ${n2(B * h)}`,
        lengths: [
          { label: 'Base edge a', value: a },
          { label: 'Height h', value: h },
          { label: 'Base area B', value: B },
          { label: 'Total edge length 6a+3h', value: 6 * a + 3 * h },
        ],
      }
    }
    case 'Hexagonal prism': {
      const B = ((3 * Math.sqrt(3)) / 2) * a * a
      return {
        area: 2 * B + 6 * a * h,
        volume: B * h,
        areaTex: 'A = 3\\sqrt3\\,a^2 + 6ah',
        volumeTex: 'V = \\tfrac{3\\sqrt3}{2}a^2 h',
        areaLive: `A = 3\\sqrt3(${n2(a)})^2 + 6(${n2(a)})(${n2(h)}) = ${n2(2 * B + 6 * a * h)}`,
        volumeLive: `V = \\tfrac{3\\sqrt3}{2}(${n2(a)})^2(${n2(h)}) = ${n2(B * h)}`,
        lengths: [
          { label: 'Base edge a', value: a },
          { label: 'Height h', value: h },
          { label: 'Long base diagonal 2a', value: 2 * a },
          { label: 'Space diagonal √(4a²+h²)', value: Math.hypot(2 * a, h) },
        ],
      }
    }
    case 'Tetrahedron':
      return {
        area: Math.sqrt(3) * a * a,
        volume: a ** 3 / (6 * Math.SQRT2),
        areaTex: 'A = \\sqrt3\\,a^2',
        volumeTex: 'V = \\frac{a^3}{6\\sqrt2} = \\tfrac13 B H',
        areaLive: `A = \\sqrt3(${n2(a)})^2 = ${n2(Math.sqrt(3) * a * a)}`,
        volumeLive: `V = \\frac{(${n2(a)})^3}{6\\sqrt2} = ${n2(a ** 3 / (6 * Math.SQRT2))}`,
        lengths: [
          { label: 'Edge a', value: a },
          { label: 'Height a√(2/3)', value: a * Math.sqrt(2 / 3) },
          { label: 'Face height a√3/2', value: (a * Math.sqrt(3)) / 2 },
        ],
      }
    case 'Octahedron':
      return {
        area: 2 * Math.sqrt(3) * a * a,
        volume: (Math.SQRT2 / 3) * a ** 3,
        areaTex: 'A = 2\\sqrt3\\,a^2',
        volumeTex: 'V = \\tfrac{\\sqrt2}{3}a^3 = 2\\cdot\\tfrac13 a^2\\tfrac{a}{\\sqrt2}',
        areaLive: `A = 2\\sqrt3(${n2(a)})^2 = ${n2(2 * Math.sqrt(3) * a * a)}`,
        volumeLive: `V = \\tfrac{\\sqrt2}{3}(${n2(a)})^3 = ${n2((Math.SQRT2 / 3) * a ** 3)}`,
        lengths: [
          { label: 'Edge a', value: a },
          { label: 'Vertex-to-vertex a√2', value: a * Math.SQRT2 },
          { label: 'Face-to-face a√(2/3)', value: a * Math.sqrt(2 / 3) },
        ],
      }
    case 'Torus':
      return {
        area: 4 * PI * PI * r * t,
        volume: 2 * PI * PI * r * t * t,
        areaTex: 'A = (2\\pi r)(2\\pi R) = 4\\pi^2 R r',
        volumeTex: 'V = (\\pi r^2)(2\\pi R) = 2\\pi^2 R r^2',
        areaLive: `A = 4\\pi^2(${n2(r)})(${n2(t)}) = ${n2(4 * PI * PI * r * t)}`,
        volumeLive: `V = 2\\pi^2(${n2(r)})(${n2(t)})^2 = ${n2(2 * PI * PI * r * t * t)}`,
        lengths: [
          { label: 'Major radius R', value: r },
          { label: 'Tube radius r', value: t },
          { label: 'Outer diameter 2(R+r)', value: 2 * (r + t) },
          { label: 'Centre circle 2πR', value: 2 * PI * r },
        ],
      }
  }
}

// ── Measured developments of curved solids ──────────────────────────────────

/** Area of the flat cylinder / cone / torus net measured from developed geometry. */
export function measuredCurvedNet(s: SolidName, d: Dims) {
  const { r, h } = d
  if (s === 'Cylinder') {
    const c = [cylinderSheet(r, h, 1, -Math.PI * r, 0), cylinderSheet(r, h, 1, Math.PI * r, 0), cylinderSheet(r, h, 1, Math.PI * r, h)]
    const lid = cylinderLid(r, h, 1, 1)
    const rect = dist(c[0], c[1]) * dist(c[1], c[2])
    const disc = Math.PI * dist(lid.centre, lid.hinge) ** 2
    // The base disc never moves: its radius is read from the rolled-up rim.
    const base = Math.PI * dist([0, 0, 0], cylinderSheet(r, h, 0, Math.PI * r * 0.37, 0)) ** 2
    return { parts: [rect, base, disc], total: rect + base + disc, flat: Math.max(...c.map((p) => Math.abs(p[2])), Math.abs(lid.centre[2])) }
  }
  if (s === 'Cone') {
    const apex = coneSheet(r, h, 1, 0, 0)
    const e1 = coneSheet(r, h, 1, -1, 1),
      e2 = coneSheet(r, h, 1, 1, 1)
    const R = dist(apex, e1)
    const u = unit(sub(e1, apex)),
      w = unit(sub(e2, apex))
    // Opening angle of the sector: the reflex side faces the base disc, so measure through the front.
    const mid = unit(sub(coneSheet(r, h, 1, 0, 1), apex))
    const theta = Math.acos(Math.max(-1, Math.min(1, dot(u, mid)))) + Math.acos(Math.max(-1, Math.min(1, dot(mid, w))))
    const sector = 0.5 * R * R * theta
    const base = Math.PI * dist([0, 0, 0], coneSheet(r, h, 0, 0.41, 1)) ** 2
    return { parts: [sector, base], total: sector + base, flat: Math.max(Math.abs(apex[2]), Math.abs(e1[2]), Math.abs(e2[2])) }
  }
  if (s === 'Torus') {
    const t = tube(d)
    const c = [tubeSheet(r, t, 1, -Math.PI * r, -Math.PI * t), tubeSheet(r, t, 1, Math.PI * r, -Math.PI * t), tubeSheet(r, t, 1, Math.PI * r, Math.PI * t)]
    const rect = dist(c[0], c[1]) * dist(c[1], c[2])
    return { parts: [rect], total: rect, flat: Math.max(...c.map((p) => Math.abs(p[2]))) }
  }
  if (s === 'Sphere') {
    // Archimedes: the circumscribed cylinder's lateral surface, unrolled.
    const c = [cylinderSheet(r, 2 * r, 1, -Math.PI * r, 0), cylinderSheet(r, 2 * r, 1, Math.PI * r, 0), cylinderSheet(r, 2 * r, 1, Math.PI * r, 2 * r)]
    const rect = dist(c[0], c[1]) * dist(c[1], c[2])
    return { parts: [rect], total: rect, flat: Math.max(...c.map((p) => Math.abs(p[2]))) }
  }
  return { parts: [], total: 0, flat: 0 }
}

/** Euler characteristic counts from the polyhedron data. */
export function euler(poly: Poly) {
  const V = poly.verts.length,
    E = edgesOf(poly).length,
    F = poly.faces.length
  return { V, E, F, chi: V - E + F }
}

/** Unit cell layout for filling a box with cubelets (exact partial cells at the far faces). */
export function cubelets(a: number, b: number, h: number, cell: number) {
  const split = (L: number) => {
    const n = Math.max(1, Math.ceil(L / cell - 1e-9))
    return Array.from({ length: n }, (_, i) => [i * cell, Math.min(L, (i + 1) * cell)] as [number, number])
  }
  const xs = split(a),
    ys = split(b),
    zs = split(h)
  const cells: { lo: P; hi: P; layer: number }[] = []
  zs.forEach(([z0, z1], layer) => {
    for (const [y0, y1] of ys) for (const [x0, x1] of xs) cells.push({ lo: [x0 - a / 2, y0 - b / 2, z0], hi: [x1 - a / 2, y1 - b / 2, z1], layer })
  })
  return { cells, layers: zs.length, perLayer: xs.length * ys.length }
}

export const cellVolume = (c: { lo: P; hi: P }) => (c.hi[0] - c.lo[0]) * (c.hi[1] - c.lo[1]) * (c.hi[2] - c.lo[2])

/** Height of liquid in a pyramid/cone (apex up) holding fraction f of its volume. */
export const pyramidLevel = (h: number, f: number) => h * (1 - Math.cbrt(Math.max(0, 1 - f)))

export { cross }

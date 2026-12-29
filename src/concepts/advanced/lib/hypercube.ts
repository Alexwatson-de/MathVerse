// The 4D hypercube: combinatorics, rotations in coordinate planes, perspective projection
// 4D → 3D and hyperplane cross-sections. Pure functions, no Three.js.

export type V4 = [number, number, number, number]
export type V3 = [number, number, number]

/** 16 vertices (±1)^4; bit i of the index selects the sign of coordinate i. */
export const VERTICES: V4[] = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((k) => ((i >> k) & 1 ? 1 : -1)) as V4)

/** 32 edges: vertex pairs differing in exactly one coordinate. */
export const EDGES: [number, number][] = []
for (let i = 0; i < 16; i++) for (let k = 0; k < 4; k++) if (!((i >> k) & 1)) EDGES.push([i, i | (1 << k)])
export const edgeAxis = (e: [number, number]) => Math.log2(e[0] ^ e[1])

/** 24 square faces: two free axes, the other two coordinates fixed; vertices in cyclic order. */
export const FACES: [number, number, number, number][] = []
for (let a = 0; a < 4; a++)
  for (let b = a + 1; b < 4; b++) {
    const fixed = [0, 1, 2, 3].filter((k) => k !== a && k !== b)
    for (let s = 0; s < 4; s++) {
      const base = (s & 1 ? 1 << fixed[0] : 0) | (s & 2 ? 1 << fixed[1] : 0)
      FACES.push([base, base | (1 << a), base | (1 << a) | (1 << b), base | (1 << b)])
    }
  }

/** 8 cubic cells: one coordinate fixed at ±1. */
export const CELLS: { axis: number; sign: number }[] = []
for (let axis = 0; axis < 4; axis++) for (const sign of [-1, 1]) CELLS.push({ axis, sign })

export const PLANES: [number, number][] = [
  [0, 3],
  [1, 3],
  [2, 3],
  [0, 1],
  [0, 2],
  [1, 2],
]
export const PLANE_NAMES = ['xw', 'yw', 'zw', 'xy', 'xz', 'yz']

/** Rotation by angle in the coordinate plane (i, j): x_i → c x_i − s x_j, x_j → s x_i + c x_j. */
export function rotatePlane(v: V4, plane: [number, number], angle: number): V4 {
  const [i, j] = plane
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const o = [...v] as V4
  o[i] = c * v[i] - s * v[j]
  o[j] = s * v[i] + c * v[j]
  return o
}

/** Tilt that carries the unit direction n onto +w (rotation in the plane spanned by e_w and n), by fraction k. */
export function tilt(v: V4, n: V4, k: number): V4 {
  const m = Math.hypot(...n)
  const nn = n.map((x) => x / m) as V4
  const alpha = Math.acos(Math.max(-1, Math.min(1, nn[3])))
  if (alpha < 1e-9 || k === 0) return [...v]
  const u = [nn[0], nn[1], nn[2], 0] as V4
  const um = Math.hypot(...u)
  for (let i = 0; i < 4; i++) u[i] /= um
  const a = v[3],
    b = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]
  const phi = -alpha * k
  const a2 = a * Math.cos(phi) - b * Math.sin(phi),
    b2 = a * Math.sin(phi) + b * Math.cos(phi)
  return [v[0] + (b2 - b) * u[0], v[1] + (b2 - b) * u[1], v[2] + (b2 - b) * u[2], a2]
}

export type Pose4 = { extrude: V4; plane1: number; angle1: number; plane2: number; angle2: number; tiltN: V4; tilt: number }

/** Vertex positions in 4D for a construction/rotation state. */
export function vertices4(p: Pose4): V4[] {
  return VERTICES.map((v) => {
    let q = v.map((x, i) => x * p.extrude[i]) as V4
    q = rotatePlane(q, PLANES[p.plane1], p.angle1)
    q = rotatePlane(q, PLANES[p.plane2], p.angle2)
    return tilt(q, p.tiltN, p.tilt)
  })
}

/** Perspective projection from a 4D eye at w = d onto the hyperplane w = 0: (x, y, z)·d/(d − w). */
export function project(v: V4, d: number): V3 {
  const k = d / (d - v[3])
  return [v[0] * k, v[1] * k, v[2] * k]
}
export const projectionScale = (w: number, d: number) => d / (d - w)

export const dist4 = (a: V4, b: V4) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3])

export type Slice = {
  /** Distinct cut points (x, y, z) inside the hyperplane w = c, with their 4D positions. */
  points: V3[]
  points4: V4[]
  /** Convex polygons (one per cell that is cut), as indices into points, in cyclic order. */
  faces: number[][]
  volume: number
}

/** Cross-section of the (already transformed) hypercube by the hyperplane w = c. */
export function sliceAt(verts: V4[], c: number): Slice {
  const points: V3[] = [],
    points4: V4[] = []
  const key = (p: V4) => p.map((x) => Math.round(x * 1e7)).join(',')
  const index = new Map<string, number>()
  const add = (p: V4) => {
    const k = key(p)
    let i = index.get(k)
    if (i === undefined) {
      i = points.length
      index.set(k, i)
      points.push([p[0], p[1], p[2]])
      points4.push(p)
    }
    return i
  }
  const edgePoint = EDGES.map(([a, b]) => {
    const da = verts[a][3] - c,
      db = verts[b][3] - c
    if ((da > 0 && db > 0) || (da < 0 && db < 0)) return -1
    if (da === db) return -1 // edge lying inside the hyperplane is covered by its endpoints' other edges
    const s = da / (da - db)
    return add(verts[a].map((x, i) => x + (verts[b][i] - x) * s) as V4)
  })
  const faces: number[][] = []
  for (const cell of CELLS) {
    const ids = new Set<number>()
    EDGES.forEach(([a, b], e) => {
      const inCell = (v: number) => (((v >> cell.axis) & 1) === 1 ? 1 : -1) === cell.sign
      if (edgePoint[e] >= 0 && inCell(a) && inCell(b)) ids.add(edgePoint[e])
    })
    const poly = [...ids]
    if (poly.length < 3) continue
    const P = poly.map((i) => points[i])
    const o = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length, s[2] + p[2] / P.length], [0, 0, 0] as V3)
    // Polygon normal (largest cross product), then sort by angle around the centroid.
    let n: V3 = [0, 0, 0]
    for (let i = 0; i < P.length; i++)
      for (let j = i + 1; j < P.length; j++) {
        const a = sub(P[i], o),
          b = sub(P[j], o)
        const cr = cross(a, b)
        if (Math.hypot(...cr) > Math.hypot(...n)) n = cr
      }
    if (Math.hypot(...n) < 1e-10) continue
    const u = norm(sub(P[0], o))
    const w = norm(cross(norm(n), u))
    const ang = P.map((p) => {
      const d = sub(p, o)
      return Math.atan2(dot(d, w), dot(d, u))
    })
    faces.push(poly.map((id, k) => [id, ang[k]] as const).sort((a, b) => a[1] - b[1]).map((x) => x[0]))
  }
  // Volume of the convex polytope: cones from its centroid over every face.
  let volume = 0
  if (points.length >= 4 && faces.length >= 4) {
    const o = points.reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length, s[2] + p[2] / points.length], [0, 0, 0] as V3)
    for (const f of faces) for (let k = 1; k + 1 < f.length; k++) volume += Math.abs(dot(sub(points[f[0]], o), cross(sub(points[f[k]], o), sub(points[f[k + 1]], o)))) / 6
  }
  return { points, points4, faces, volume }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const m = Math.hypot(...a) || 1
  return [a[0] / m, a[1] / m, a[2] / m]
}

export const SLICE_NORMALS: { name: string; n: V4; tex: string }[] = [
  { name: 'Vertex-first: n ∝ (1,1,1,1)', n: [1, 1, 1, 1], tex: '(1,1,1,1)/2' },
  { name: 'Edge-first: n ∝ (1,1,1,0)', n: [1, 1, 1, 0], tex: '(1,1,1,0)/\\sqrt3' },
  { name: 'Face-first: n ∝ (1,1,0,0)', n: [1, 1, 0, 0], tex: '(1,1,0,0)/\\sqrt2' },
]

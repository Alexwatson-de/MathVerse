// Small, allocation-light 3D/2D helpers in mathematical (z-up) coordinates.
// Pure functions only: no Three.js, so the mathematics can be unit tested directly.

export type P = [number, number, number]
export type P2 = [number, number]

export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: P, s: number): P => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: P) => Math.hypot(a[0], a[1], a[2])
export const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const unit = (a: P): P => {
  const l = len(a)
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]
}
export const mix = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
export const centroid = (pts: P[]): P => mul(pts.reduce((s, p) => add(s, p), [0, 0, 0] as P), 1 / Math.max(1, pts.length))

/** Row-major 3×3 rotation matrix and translation: p ↦ R p + t. */
export type Rigid = { R: number[]; t: P }
export const identity = (): Rigid => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] })

/** Rodrigues rotation matrix about a unit axis. */
export function rotation(axis: P, angle: number): number[] {
  const [x, y, z] = unit(axis)
  const c = Math.cos(angle),
    s = Math.sin(angle),
    C = 1 - c
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]
}
export const rotate = (R: number[], v: P): P => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]]
export const apply = (T: Rigid, p: P): P => add(rotate(T.R, p), T.t)
/** Rotation about the line through `origin` with direction `axis`. */
export function aboutLine(origin: P, axis: P, angle: number): Rigid {
  const R = rotation(axis, angle)
  return { R, t: sub(origin, rotate(R, origin)) }
}
export const translation = (v: P): Rigid => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [...v] as P })
/** (A ∘ B)(p) = A(B(p)). */
export function compose(A: Rigid, B: Rigid): Rigid {
  const a = A.R,
    b = B.R
  const R = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]
  return { R, t: add(rotate(a, B.t), A.t) }
}

/** Newell normal (not normalised; its length is twice the polygon area). */
export function newell(pts: P[]): P {
  let x = 0,
    y = 0,
    z = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length]
    x += (a[1] - b[1]) * (a[2] + b[2])
    y += (a[2] - b[2]) * (a[0] + b[0])
    z += (a[0] - b[0]) * (a[1] + b[1])
  }
  return [x, y, z]
}
/** Area of a planar polygon in 3D. */
export const polyArea = (pts: P[]) => len(newell(pts)) / 2
/** Signed shoelace area of a 2D polygon (positive when counter-clockwise). */
export function area2(pts: P2[]) {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return s / 2
}

/** Keep the part of a convex or simple polygon with n·p ≤ d (Sutherland–Hodgman). */
export function clipPolygon(poly: P[], n: P, d: number): P[] {
  const out: P[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length]
    const da = dot(n, a) - d,
      db = dot(n, b) - d
    if (da <= 0) out.push(a)
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(mix(a, b, da / (da - db)))
  }
  return out
}

/** Intersection of two convex 2D polygons (both counter-clockwise). */
export function clip2(subject: P2[], clip: P2[]): P2[] {
  let out = subject
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i],
      b = clip[(i + 1) % clip.length]
    const side = (p: P2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    const input = out
    out = []
    for (let j = 0; j < input.length; j++) {
      const p = input[j],
        q = input[(j + 1) % input.length]
      const sp = side(p),
        sq = side(q)
      if (sp >= 0) out.push(p)
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) {
        const k = sp / (sp - sq)
        out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k])
      }
    }
  }
  return out
}
export const ccw = (pts: P2[]) => (area2(pts) < 0 ? pts.slice().reverse() : pts)

/** Regular n-gon with edge `edge`, one edge centred at the front (−y), counter-clockwise. */
export function regularPolygon(n: number, edge: number): P2[] {
  const R = edge / (2 * Math.sin(Math.PI / n))
  return Array.from({ length: n }, (_, k) => {
    const a = -Math.PI / 2 - Math.PI / n + (2 * Math.PI * k) / n
    return [R * Math.cos(a), R * Math.sin(a)] as P2
  })
}

/** Signed angle from vector a to vector b about unit axis (both ⟂ axis). */
export const signedAngle = (a: P, b: P, axis: P) => Math.atan2(dot(axis, cross(a, b)), dot(a, b))

export const deg = (r: number) => (r * 180) / Math.PI
export const rad = (d: number) => (d * Math.PI) / 180

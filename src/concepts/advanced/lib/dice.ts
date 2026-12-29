// Deterministic dice experiment: seeded outcomes, keyframed tumbles that land on the
// drawn face, counting schedule and running statistics. Scene coordinates (Y up), no Three.js.
import { random } from '../../../animations/timeline'

export type V3 = [number, number, number]
export type Q = [number, number, number, number] // x, y, z, w

/** Local outward normal of each face value; opposite faces sum to 7. */
export const FACE_NORMALS: Record<number, V3> = {
  1: [0, 1, 0],
  6: [0, -1, 0],
  2: [1, 0, 0],
  5: [-1, 0, 0],
  3: [0, 0, 1],
  4: [0, 0, -1],
}

export const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const qaxis = (axis: V3, angle: number): Q => {
  const m = Math.hypot(...axis) || 1
  const s = Math.sin(angle / 2) / m
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}
export const qconj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]]
export function qrot(q: Q, v: V3): V3 {
  const p: Q = [v[0], v[1], v[2], 0]
  const r = qmul(qmul(q, p), qconj(q))
  return [r[0], r[1], r[2]]
}
export function qslerp(a: Q, b: Q, t: number): Q {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const bb: Q = d < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b
  d = Math.abs(d)
  if (d > 0.9995) {
    const r = a.map((x, i) => x + (bb[i] - x) * t) as Q
    const m = Math.hypot(...r)
    return r.map((x) => x / m) as Q
  }
  const th = Math.acos(d)
  const sa = Math.sin((1 - t) * th) / Math.sin(th),
    sb = Math.sin(t * th) / Math.sin(th)
  return [a[0] * sa + bb[0] * sb, a[1] * sa + bb[1] * sb, a[2] * sa + bb[2] * sb, a[3] * sa + bb[3] * sb]
}
/** Rotation taking unit vector a onto unit vector b. */
export function qfromTo(a: V3, b: V3): Q {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  if (d > 1 - 1e-12) return [0, 0, 0, 1]
  if (d < -1 + 1e-12) {
    const perp: V3 = Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1]] : [-a[1], a[0], 0]
    return qaxis(perp, Math.PI)
  }
  const c: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const q: Q = [c[0], c[1], c[2], 1 + d]
  const m = Math.hypot(...q)
  return q.map((x) => x / m) as Q
}

/** Face value whose outward normal points most nearly up (+Y) under orientation q. */
export function topFace(q: Q) {
  let best = 1,
    bestY = -Infinity
  for (const [face, n] of Object.entries(FACE_NORMALS)) {
    const y = qrot(q, n)[1]
    if (y > bestY) {
      bestY = y
      best = +face
    }
  }
  return best
}

/** Resting orientation with `face` up and a yaw about the vertical. */
export const restOrientation = (face: number, yaw: number) => qmul(qaxis([0, 1, 0], yaw), qfromTo(FACE_NORMALS[face], [0, 1, 0]))

/** Height of the centre of a rounded cube (half-size h, edge radius r) resting on y = 0 at orientation q. */
export function supportHeight(q: Q, h: number, r: number) {
  const u = qrot(qconj(q), [0, 1, 0])
  return (h - r) * (Math.abs(u[0]) + Math.abs(u[1]) + Math.abs(u[2])) + r
}

export type Pose = { p: V3; q: Q }
export type Throw = {
  start: number
  duration: number
  pickup: number
  from: Pose
  throwPos: V3
  final: Pose
  axis: V3
  turns: number
  bounce: number
  /** Roll index whose outcome this throw shows. */
  index: number
  face: number
}

export const DIE = 0.7
export const HALF = DIE / 2
export const EDGE = 0.12 * DIE

/** Pose of a die during a throw at time t (clamped to the throw). Pure. */
export function throwPose(th: Throw, t: number): Pose {
  const s = Math.min(1, Math.max(0, (t - th.start) / th.duration))
  const spin = (sp: number) => qmul(qaxis(th.axis, th.turns * (1 - (1 - (1 - sp) ** 2.6))), th.final.q)
  const q0 = spin(0)
  if (s < th.pickup) {
    // Pick up the die from where it rested and swing it to the release point.
    const k = s / th.pickup
    const e = k * k * (3 - 2 * k)
    const q = qslerp(th.from.q, q0, e)
    const lift = Math.sin(Math.PI * k) * 0.5
    return { p: [th.from.p[0] + (th.throwPos[0] - th.from.p[0]) * e, th.from.p[1] + (th.throwPos[1] - th.from.p[1]) * e + lift, th.from.p[2] + (th.throwPos[2] - th.from.p[2]) * e], q }
  }
  const sp = (s - th.pickup) / (1 - th.pickup)
  const q = sp >= 1 ? th.final.q : spin(sp)
  const g = 1 - (1 - sp) ** 2.2
  const x = th.throwPos[0] + (th.final.p[0] - th.throwPos[0]) * g
  const z = th.throwPos[2] + (th.final.p[2] - th.throwPos[2]) * g
  // Clearance of the lowest point above the felt: a fall, then decaying bounces, then rolling to rest.
  const y0 = th.throwPos[1] - supportHeight(q0, HALF, EDGE)
  const segs = [
    [0.0, 0.2],
    [0.2, 0.42],
    [0.42, 0.57],
    [0.57, 0.66],
  ]
  const heights = [0, 0.55 * th.bounce, 0.22 * th.bounce, 0.07 * th.bounce]
  let c = 0
  if (sp < segs[0][1]) {
    const k = sp / segs[0][1]
    c = Math.max(0, y0) * (1 - k * k)
  } else
    for (let i = 1; i < segs.length; i++)
      if (sp >= segs[i][0] && sp < segs[i][1]) {
        const k = (sp - segs[i][0]) / (segs[i][1] - segs[i][0])
        c = 4 * heights[i] * k * (1 - k)
      }
  return { p: [x, c + supportHeight(q, HALF, EDGE), z], q }
}

export type DiceExperiment = {
  two: boolean
  N: number
  P: number
  outcomes: number[][] // [die][roll]
  sums: number[]
  /** Category values (1..6 or 2..12) and theoretical probabilities. */
  categories: number[]
  probs: number[]
  /** prefix[m][c] = count of category c among the first m rolls. */
  prefix: Int32Array[]
  throws: Throw[][] // per die, in time order
  rest0: Pose[]
}

export const physicalLanes = (die: number, two: boolean) => (two ? (die === 0 ? 0.72 : -0.72) : 0)

/** Seeded outcomes: die faces drawn as 1 + floor(6·u) from one stream (a₀, b₀, a₁, b₁, …). */
export function diceOutcomes(two: boolean, N: number, seed: number) {
  const rnd = random(seed * 2654435761 + 11)
  const a: number[] = [],
    b: number[] = []
  for (let i = 0; i < N; i++) {
    a.push(1 + Math.floor(rnd() * 6))
    if (two) b.push(1 + Math.floor(rnd() * 6))
  }
  return two ? [a, b] : [a]
}

export function theoretical(two: boolean) {
  if (!two) return { categories: [1, 2, 3, 4, 5, 6], probs: new Array(6).fill(1 / 6) }
  const categories = Array.from({ length: 11 }, (_, i) => i + 2)
  return { categories, probs: categories.map((s) => (6 - Math.abs(s - 7)) / 36) }
}

/** Build the throws for the given display slots: [start, duration, index, physical]. */
export function buildThrows(exp: { two: boolean; outcomes: number[][] }, slots: { start: number; duration: number; index: number; physical: boolean }[], seed: number, rest0: Pose[]) {
  const rnd = random(seed * 40503 + 977)
  return exp.outcomes.map((faces, die) => {
    let from = rest0[die]
    const lane = physicalLanes(die, exp.two)
    return slots.map((sl) => {
      const face = faces[sl.index]
      const fx = -0.55 + rnd() * 2.1 + (exp.two && die === 1 ? 0.25 : 0)
      const fz = lane + (rnd() - 0.5) * (exp.two ? 0.5 : 1.3)
      const final: Pose = { p: [fx, HALF, fz], q: restOrientation(face, rnd() * Math.PI * 2) }
      const throwPos: V3 = [-2.75, 1.5 + rnd() * 0.4, lane * 0.8 + (rnd() - 0.5) * 0.4]
      const dir: V3 = [final.p[0] - throwPos[0], 0, final.p[2] - throwPos[2]]
      const dm = Math.hypot(...dir) || 1
      // Rolling about dir × up, with a small random wobble.
      const axis: V3 = [-dir[2] / dm + (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.5, dir[0] / dm + (rnd() - 0.5) * 0.3]
      const turns = 2 * Math.PI * (sl.physical ? 1.7 + 1.1 * rnd() : 0.9 + 0.6 * rnd())
      const th: Throw = { start: sl.start, duration: sl.duration, pickup: sl.physical ? 0.17 : 0.2, from, throwPos, final, axis: [-axis[0], axis[1], -axis[2]], turns, bounce: sl.physical ? 1 : 0.6, index: sl.index, face }
      from = final
      return th
    })
  })
}

/** Category index of roll i. */
export function categoryOf(exp: { two: boolean; outcomes: number[][] }, i: number) {
  return exp.two ? exp.outcomes[0][i] + exp.outcomes[1][i] - 2 : exp.outcomes[0][i] - 1
}

export function prefixCounts(exp: { two: boolean; outcomes: number[][] }, N: number, K: number) {
  const prefix: Int32Array[] = [new Int32Array(K)]
  for (let i = 0; i < N; i++) {
    const c = prefix[i].slice()
    c[categoryOf(exp, i)]++
    prefix.push(c)
  }
  return prefix
}

/** Pose of die d at time t: the most recent throw that has started, else the initial rest pose. */
export function diePose(throws: Throw[], rest: Pose, t: number): { pose: Pose; throw: Throw | null } {
  let lo = 0,
    hi = throws.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (throws[mid].start <= t) lo = mid + 1
    else hi = mid
  }
  const th = lo > 0 ? throws[lo - 1] : null
  return { pose: th ? throwPose(th, t) : rest, throw: th }
}

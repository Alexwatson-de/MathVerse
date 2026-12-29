import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { Dyn, Rods, S, solidColors } from './draw'
import { aboutLine, add, apply, polyArea, sub, unit, type P } from './math3'

/** Display size of the (a + b) frame, in scene units (the proof is scale invariant). */
export const FRAME = 3.2
export const THICK = 0.09
const HOP = 0.55

export type Pose = { x: number; y: number; theta: number; z: number }
type Layout = { A: number; Bb: number; T: number; scale: number; xL: number; yL: number; xF: number; yF: number }

export function layout(a: number, b: number): Layout {
  const scale = FRAME / (a + b)
  const A = a * scale,
    Bb = b * scale
  return { A, Bb, T: FRAME, scale, xL: -2.5 - A / 2, yL: (A - Bb) / 2, xF: 0.75, yF: -FRAME / 2 }
}

/** Triangle in its own frame: right angle at the origin, leg a on +x, leg b on +y. */
export const triangleLocal = (L: Layout): [number, number][] => [
  [0, 0],
  [L.A, 0],
  [0, L.Bb],
]
const rot = (th: number, [x, y]: [number, number]): [number, number] => [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th)]
export const placed = (pts: [number, number][], p: Pose): P[] => pts.map((q) => {
  const [x, y] = rot(p.theta, q)
  return [x + p.x, y + p.y, p.z] as P
})

const D90 = Math.PI / 2
/** Arrangement 1 (hole c²) and arrangement 2 (holes a² and b²) for the four copies. */
export function arrangements(L: Layout) {
  const { A, Bb, T, xF, yF } = L
  const one: Pose[] = [
    { x: xF, y: yF, theta: 0, z: 0 },
    { x: xF + T, y: yF, theta: D90, z: 0 },
    { x: xF + T, y: yF + T, theta: 2 * D90, z: 0 },
    { x: xF, y: yF + T, theta: 3 * D90, z: 0 },
  ]
  const two: Pose[] = [
    { x: xF, y: yF + A, theta: 0, z: 0 },
    { x: xF + T, y: yF, theta: D90, z: 0 },
    { x: xF + A, y: yF + T, theta: 2 * D90, z: 0 },
    { x: xF + A, y: yF + A, theta: 3 * D90, z: 0 },
  ]
  void Bb
  return { one, two }
}
/** Square tiles in the left figure (on the legs and the hypotenuse) and their target holes in the frame. */
export function tiles(L: Layout) {
  const { A, Bb, xL, yL, xF, yF } = L
  const local = {
    a2: [
      [0, 0],
      [0, -A],
      [A, -A],
      [A, 0],
    ] as [number, number][],
    b2: [
      [0, 0],
      [0, Bb],
      [-Bb, Bb],
      [-Bb, 0],
    ] as [number, number][],
    c2: [
      [A, 0],
      [A + Bb, A],
      [Bb, A + Bb],
      [0, Bb],
    ] as [number, number][],
  }
  return {
    local,
    home: { x: xL, y: yL },
    /** Translations that drop each tile into its hole (all pure translations). */
    to: {
      c2: { x: xF, y: yF },
      a2: { x: xF, y: yF + A },
      b2: { x: xF + A + Bb, y: yF + A },
    },
    // Hinge sides on the triangle for the 'built on each side' animation.
    hinge: { a2: [[0, 0], [A, 0]], b2: [[0, 0], [0, Bb]], c2: [[A, 0], [0, Bb]] } as Record<string, [number, number][]>,
  }
}

const lerpPose = (p: Pose, q: Pose, k: number): Pose => {
  const e = ease.inOut(k)
  return { x: p.x + (q.x - p.x) * e, y: p.y + (q.y - p.y) * e, theta: p.theta + (q.theta - p.theta) * e, z: HOP * Math.sin(Math.PI * Math.min(1, Math.max(0, k))) }
}

export type PyData = {
  L: Layout
  grow: number
  tilesUp: [number, number, number]
  frame: number
  triangles: (Pose | null)[]
  tileAt: Record<'a2' | 'b2' | 'c2', { dx: number; dy: number; z: number }>
  holes: 0 | 1 | 2
  labels: number
}

export function pythagorasModel(v: Values) {
  const a = v.a,
    b = v.b
  const c = Math.hypot(a, b)
  const L = layout(a, b)
  const arr = arrangements(L)
  const tl = tiles(L)
  const stages = sequence([
    {
      id: 'triangle',
      label: 'A right triangle',
      duration: 4,
      simple: 'A triangle with one square corner (a right angle). Its two short sides are the legs a and b; the long side opposite the right angle is the hypotenuse c.',
      math: `Legs a = ${fmt(a, 2)}, b = ${fmt(b, 2)}; the theorem predicts c = √(a² + b²) = ${fmt(c, 4)}.`,
      advanced: 'The claim is about areas: the square on the hypotenuse equals the two squares on the legs together. The proof below uses only congruent pieces and equal areas (Euclidean geometry, no algebraic manipulation of lengths).',
      tex: `\\textcolor{${palette.teal}}{\\angle C = 90^\\circ}`,
    },
    {
      id: 'squares',
      label: 'Squares on the sides',
      duration: 5.5,
      simple: 'Build a square tile on each side. The tiles hinge down about the sides of the triangle.',
      math: `Areas: a² = ${fmt(a * a, 4)}, b² = ${fmt(b * b, 4)}, c² = ${fmt(c * c, 4)}.`,
      advanced: 'Each tile rotates rigidly about the side it stands on, so its side length equals that side of the triangle exactly.',
      tex: `\\textcolor{${palette.blue}}{a^2},\\ \\textcolor{${palette.violet}}{b^2},\\ \\textcolor{${palette.amber}}{c^2}`,
    },
    {
      id: 'frame',
      label: 'Four copies in a big square',
      duration: 5,
      view: 'frame',
      simple: 'Four copies of the triangle slide into a big square whose side is a + b, one in each corner.',
      math: `Frame area (a + b)² = ${fmt((a + b) ** 2, 4)}; the four triangles cover 4 · ab/2 = 2ab = ${fmt(2 * a * b, 4)}.`,
      advanced: 'Along each side of the frame a leg a meets a leg b, so the side is exactly a + b. Copies are moved by rotations and translations only (congruent, same orientation).',
      tex: `(a+b)^2 = \\textcolor{${palette.teal}}{4\\cdot\\tfrac{ab}{2}} + \\text{hole}`,
    },
    {
      id: 'hole1',
      label: 'The hole is c²',
      duration: 5,
      simple: 'The empty space in the middle is a tilted square. The c² tile fits into it exactly.',
      math: `Hole = (a + b)² − 2ab = ${fmt((a + b) ** 2 - 2 * a * b, 4)} = c².`,
      advanced: 'The hole’s sides are four hypotenuses (length c). At each corner the angles of two triangles add to 90° (the acute angles of a right triangle are complementary), so the hole’s angles are 180° − 90° = 90°: it is a square.',
      tex: `(a+b)^2 = 2ab + \\textcolor{${palette.amber}}{c^2}`,
    },
    {
      id: 'rearrange',
      label: 'Slide the triangles',
      duration: 7,
      simple: 'Lift the c² tile out. Now slide three triangles to new positions — no turning, no stretching — so they pair up into two rectangles.',
      math: 'Each moving triangle is translated by a or b along a side of the frame; the frame and the four triangles are unchanged.',
      advanced: 'Translations are isometries: the moved triangles are congruent to the originals, so the covered area is still 2ab and the uncovered area cannot have changed.',
      tex: '\\text{same frame, same four triangles}',
    },
    {
      id: 'hole2',
      label: 'Now the holes are a² and b²',
      duration: 5,
      simple: 'Two square holes appear, of sides a and b. The a² and b² tiles drop into them exactly.',
      math: `Holes: a² + b² = ${fmt(a * a, 4)} + ${fmt(b * b, 4)} = ${fmt(a * a + b * b, 4)}.`,
      advanced: 'The holes are squares because the rectangles (two triangles each) fill opposite corners exactly: [0, a]² and [a, a + b]² in frame coordinates.',
      tex: `(a+b)^2 = 2ab + \\textcolor{${palette.blue}}{a^2} + \\textcolor{${palette.violet}}{b^2}`,
    },
    {
      id: 'proof',
      label: 'Therefore c² = a² + b²',
      duration: 5,
      view: 'default',
      simple: 'Same big square, same four triangles: what is left over must be the same. So the big tile has the same area as the two small tiles together.',
      math: `(a + b)² − 2ab = c² and (a + b)² − 2ab = a² + b², hence c² = a² + b² (${fmt(c * c, 4)} = ${fmt(a * a + b * b, 4)}).`,
      advanced: 'Expanding (a + b)² = a² + 2ab + b² gives the same identity algebraically. The converse also holds: if c² = a² + b² the triangle is right-angled (law of cosines c² = a² + b² − 2ab cos C).',
      tex: `\\textcolor{${palette.amber}}{c^2} = \\textcolor{${palette.blue}}{a^2} + \\textcolor{${palette.violet}}{b^2}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const home: Pose = { x: L.xL, y: L.yL, theta: 0, z: 0 }
  return {
    duration: St.proof.end,
    stages,
    at(t: number) {
      const F = St.frame.start,
        R = St.rearrange.start
      // Copies leave the original triangle one after another.
      const triangles: (Pose | null)[] = arr.one.map((target, i) => {
        if (t < F + 0.4 + i * 0.9) return null
        const k = phase(t, F + 0.4 + i * 0.9, F + 1.9 + i * 0.9)
        let p = lerpPose(home, target, k)
        if (t >= R) {
          // Rearrangement order: copy 4, then 3, then 1 (copy 2 does not move).
          const slot = [2, -1, 1, 0][i]
          if (slot >= 0) p = lerpPose(target, arr.two[i], phase(t, R + 1.6 + slot * 1.5, R + 2.9 + slot * 1.5))
          else p = target
        }
        return p
      })
      const tileT = (name: 'a2' | 'b2' | 'c2', t0: number, t1: number, back0?: number, back1?: number) => {
        const to = tl.to[name]
        const k = phase(t, t0, t1)
        const kb = back0 !== undefined ? phase(t, back0, back1!) : 0
        const e = ease.inOut(k) * (1 - ease.inOut(kb))
        return { dx: (to.x - L.xL) * e, dy: (to.y - L.yL) * e, z: HOP * (Math.sin(Math.PI * k) + Math.sin(Math.PI * kb)) }
      }
      const tileAt = {
        c2: tileT('c2', St.hole1.start + 0.5, St.hole1.start + 2.3, R + 0.1, R + 1.5),
        a2: tileT('a2', St.hole2.start + 0.3, St.hole2.start + 2),
        b2: tileT('b2', St.hole2.start + 1.2, St.hole2.start + 2.9),
      }
      const data: PyData = {
        L,
        grow: ease.out(phase(t, 0.2, 1.8)),
        tilesUp: [0, 1, 2].map((i) => ease.inOut(phase(t, St.squares.start + 0.3 + i * 1.3, St.squares.start + 1.9 + i * 1.3))) as [number, number, number],
        frame: ease.out(phase(t, F, F + 0.8)),
        triangles,
        tileAt,
        holes: t >= St.hole2.start - 0.8 ? 2 : t >= St.frame.start + 4 ? 1 : 0,
        labels: ease.out(phase(t, 1.4, 2.2)),
      }
      const values: Readout[] = [
        { label: 'Leg a', value: a, kind: 'model', digits: 3 },
        { label: 'Leg b', value: b, kind: 'model', digits: 3 },
        { label: 'Hypotenuse c', value: c, kind: 'exact', digits: 4 },
      ]
      if (t >= St.squares.start)
        values.push(
          { label: 'a²', value: a * a, kind: 'exact', digits: 4 },
          { label: 'b²', value: b * b, kind: 'exact', digits: 4 },
          { label: 'c²', value: c * c, kind: 'exact', digits: 4, emphasis: t >= St.proof.start },
          { label: 'a² + b²', value: a * a + b * b, kind: 'exact', digits: 4, emphasis: t >= St.proof.start },
        )
      let tex = `c = \\sqrt{a^2 + b^2} = \\sqrt{${tn(a)}^2 + ${tn(b)}^2} = ${tn(c, 4)}`
      let note = t < St.squares.start ? `Right triangle with legs ${fmt(a, 2)} and ${fmt(b, 2)}.` : `Tiles: a² = ${fmt(a * a, 3)}, b² = ${fmt(b * b, 3)}, c² = ${fmt(c * c, 3)}.`
      if (t >= F) {
        const placedTris = triangles.filter((p): p is Pose => !!p && p.z < 1e-9 && p.x >= L.xF - 1e-9)
        const covered = placedTris.reduce((s, p) => s + polyArea(placed(triangleLocal(L), p)), 0) / L.scale ** 2
        values.push({ label: 'Frame (a + b)²', value: (a + b) ** 2, kind: 'exact', digits: 4 }, { label: 'Area of triangles in frame (measured)', value: covered, kind: 'measured', digits: 4 })
        // Rigidity check: every copy keeps the triangle's edge lengths.
        const mismatch = Math.max(0, ...triangles.filter((p): p is Pose => !!p).map((p) => edgeMismatch(placed(triangleLocal(L), p), L) / L.scale))
        values.push({ label: 'Edge-length change of moved pieces', value: mismatch, kind: 'measured', digits: 6 })
        tex = `(${tn(a)} + ${tn(b)})^2 = ${tn((a + b) ** 2, 3)} = 4\\cdot\\tfrac{${tn(a)}\\cdot${tn(b)}}{2} + \\text{hole}`
        note = 'Four congruent copies move into the frame by rotations and translations.'
      }
      if (data.holes >= 1 && t < R + 1.5) {
        values.push({ label: 'Hole area (measured)', value: holeArea(L, 1), kind: 'measured', digits: 4, emphasis: tileAt.c2.dx !== 0 && tileAt.c2.z < 1e-9 })
        tex = `(a+b)^2 - 2ab = ${tn((a + b) ** 2, 3)} - ${tn(2 * a * b, 3)} = ${tn(c * c, 3)} = c^2`
        note = tileAt.c2.z < 1e-9 && tileAt.c2.dx !== 0 ? `The c² tile fills the hole exactly: ${fmt(c * c, 4)}.` : 'The uncovered region is a square with side c.'
      }
      if (t >= R + 1.5 && t < St.hole2.start) note = 'Triangles slide (pure translations) into two rectangles.'
      if (t >= St.hole2.start - 0.8) {
        values.push({ label: 'Holes a² + b² (measured)', value: holeArea(L, 2), kind: 'measured', digits: 4, emphasis: true })
        tex = `(a+b)^2 - 2ab = ${tn(a * a, 3)} + ${tn(b * b, 3)} = ${tn(a * a + b * b, 3)} = a^2 + b^2`
        note = `Holes: ${fmt(a * a, 3)} + ${fmt(b * b, 3)} = ${fmt(a * a + b * b, 3)}.`
      }
      if (t >= St.proof.start) {
        tex = `c^2 = ${tn(c * c, 4)} = ${tn(a * a, 4)} + ${tn(b * b, 4)} = a^2 + b^2`
        note = 'Same frame, same four triangles ⇒ the leftover areas are equal: c² = a² + b².'
      }
      return { values, tex, note, data }
    },
  }
}

/** Area of the uncovered region(s) of the frame in arrangement 1 or 2, from piece vertices (true units). */
export function holeArea(L: Layout, which: 1 | 2) {
  const arr = arrangements(L)
  const poses = which === 1 ? arr.one : arr.two
  const tris = poses.map((p) => placed(triangleLocal(L), p))
  const frame = L.T * L.T
  return (frame - tris.reduce((s, t) => s + polyArea(t), 0)) / L.scale ** 2
}
/** Largest deviation of a placed triangle's edges from (a, b, c), display units. */
export function edgeMismatch(tri: P[], L: Layout) {
  const e = [0, 1, 2].map((i) => Math.hypot(tri[i][0] - tri[(i + 1) % 3][0], tri[i][1] - tri[(i + 1) % 3][1])).sort((x, y) => x - y)
  const ref = [L.A, L.Bb, Math.hypot(L.A, L.Bb)].sort((x, y) => x - y)
  return Math.max(...e.map((x, i) => Math.abs(x - ref[i])))
}

/** Tile vertices (math coordinates) for the current frame, used by the scene and the tests. */
export function tileVertices(d: PyData, name: 'a2' | 'b2' | 'c2'): P[] | null {
  const tl = tiles(d.L)
  const i = name === 'a2' ? 0 : name === 'b2' ? 1 : 2
  const up = d.tilesUp[i]
  if (up <= 0) return null
  const base = tl.local[name].map(([x, y]) => [x + tl.home.x, y + tl.home.y, 0] as P)
  const [h0, h1] = tl.hinge[name].map(([x, y]) => [x + tl.home.x, y + tl.home.y, 0] as P)
  // Stand the tile up on its side, then let it hinge down outward.
  const axis = unit(sub(h1, h0))
  const centre = base.reduce((s, p) => add(s, p), [0, 0, 0] as P).map((x) => x / 4) as P
  let sign = 1
  const test = apply(aboutLine(h0, axis, Math.PI / 2), centre)
  if (test[2] < 0) sign = -1
  const T = aboutLine(h0, axis, sign * (1 - up) * (Math.PI / 2))
  const m = d.tileAt[name]
  return base.map((p) => {
    const q = apply(T, p)
    return [q[0] + m.dx, q[1] + m.dy, q[2] + m.z] as P
  })
}

export const pythagoras: Concept<PyData> = {
  id: 'pythagoras',
  title: 'Pythagoras’ theorem: a rearrangement proof',
  category: 'Geometry',
  difficulty: 'Introductory',
  dimension: '2D in 3D',
  kind: 'Proof',
  objective: 'Prove c² = a² + b² by moving four congruent triangles inside a square of side a + b, and see the leftover area change shape but not size.',
  summary: 'Square tiles stand up on the sides of a right triangle and hinge down. Four rigid copies of the triangle fill the corners of an (a + b) frame leaving a c² hole; sliding three of them leaves a² and b² holes instead, and the real tiles drop in exactly.',
  formula: 'c^2 = a^2 + b^2',
  expected: [
    'The four moving triangles keep their edge lengths a, b, c at every moment (rigid motions).',
    'The hole in the first arrangement has area c² and the c² tile fits it exactly.',
    'The holes in the second arrangement have areas a² and b², and the frame and triangles are unchanged.',
  ],
  related: ['unit-circle', 'completing-square', 'solids-lab'],
  keywords: ['pythagoras', 'pythagorean theorem', 'right triangle', 'hypotenuse', 'legs', 'proof', 'rearrangement', 'dissection', 'squares', 'area', 'a² + b² = c²', 'distance'],
  params: [
    { key: 'a', label: 'Leg a', min: 0.5, max: 3, step: 0.05, value: 1.5, group: 'Triangle' },
    { key: 'b', label: 'Leg b', min: 0.5, max: 3, step: 0.05, value: 2, group: 'Triangle' },
  ],
  views: {
    default: { position: [-0.7, 9.4, 8.6], target: [-0.7, 0, 0.3] },
    frame: { position: [2.0, 6.8, 5.8], target: [1.9, 0, 0.1] },
  },
  environment: { ground: 0, radius: 6 },
  model: pythagorasModel,
  scene(kit) {
    const mat = solidColors(kit)
    const pieces = new Dyn(kit, mat, 400, true)
    pieces.mesh.name = 'pieces'
    const tileMat = solidColors(kit, { transparent: true, opacity: 0.94 })
    const tileDyn = new Dyn(kit, tileMat, 200, true)
    tileDyn.mesh.name = 'tiles'
    const outlines = new Rods(kit, kit.mat.matte('#0b1016', 0.6), 80, 0.008)
    const frameRods = new Rods(kit, kit.mat.plastic(palette.white, 0.3), 8, 0.025)
    const plate = new Dyn(kit, solidColors(kit, { roughness: 0.9 }), 16, true)
    const holeLines = new Rods(kit, kit.mat.glow(palette.amber, 0.9), 16, 0.012)
    const ghosts = new Rods(kit, kit.mat.glow('#6d7788', 0.8), 16, 0.006)
    const rightMark = new Rods(kit, kit.mat.glow(palette.white), 2, 0.01)
    const sideLabels = ['a', 'b', 'c'].map((s) => kit.label(s, { kind: 'label' }))
    const tileLabels = { a2: kit.label('a²', { kind: 'value' }), b2: kit.label('b²', { kind: 'value' }), c2: kit.label('c²', { kind: 'value' }) }
    const frameLabel = kit.label('', { kind: 'note' })
    const sumLabel = kit.label('', { kind: 'note' })
    const triColors = [palette.teal, '#36c9a8', '#62f0cf', '#2fae93'].map((c) => new THREE.Color(c))
    const tileColors = { a2: new THREE.Color(palette.blue), b2: new THREE.Color(palette.violet), c2: new THREE.Color(palette.amber) }
    const slab = (dyn: Dyn, pts: P[], color: THREE.Color, h = THICK) => {
      dyn.color(color)
      const top = pts.map((p) => [p[0], p[1], p[2] + h] as P)
      const n = pts.length
      // Orient counter-clockwise from above.
      const ccw = (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]) > 0
      const T = ccw ? top : top.slice().reverse()
      const Bt = ccw ? pts.slice().reverse() : pts
      dyn.fan(T)
      dyn.fan(Bt)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        dyn.quad(pts[i], pts[j], top[j], top[i])
      }
    }
    const lift = (pts: P[], h: number) => pts.map((p) => [p[0], p[1], p[2] + h] as P)

    return {
      update({ data }, _v, opts) {
        const L = data.L
        pieces.begin()
        tileDyn.begin()
        outlines.begin()
        // Original triangle (scaled in at the start from its right angle).
        const g = data.grow
        const orig = triangleLocal(L).map(([x, y]) => [L.xL + x * g, L.yL + y * g, 0] as P)
        if (g > 0) {
          slab(pieces, orig, new THREE.Color('#d9e1ec'))
          outlines.loop(lift(orig, THICK + 0.001))
        }
        rightMark.begin()
        if (g > 0.9) {
          const s = Math.min(L.A, L.Bb) * 0.16
          rightMark.add([L.xL + s, L.yL, THICK + 0.01], [L.xL + s, L.yL + s, THICK + 0.01]).add([L.xL + s, L.yL + s, THICK + 0.01], [L.xL, L.yL + s, THICK + 0.01])
        }
        rightMark.end()
        // Moving copies.
        data.triangles.forEach((p, i) => {
          if (!p) return
          const pts = placed(triangleLocal(L), p)
          slab(pieces, pts, triColors[i])
          outlines.loop(lift(pts, THICK + 0.001))
        })
        // Tiles.
        for (const name of ['a2', 'b2', 'c2'] as const) {
          const v = tileVertices(data, name)
          const lab = tileLabels[name]
          if (!v) {
            lab.show(false)
            continue
          }
          slab(tileDyn, v, tileColors[name], THICK * 0.8)
          outlines.loop(lift(v, THICK * 0.8 + 0.001))
          const c = v.reduce((s, q) => add(s, q), [0, 0, 0] as P).map((x) => x / 4) as P
          const sa = L.A / L.scale,
            sb = L.Bb / L.scale
          lab.set(name === 'a2' ? `a² = ${fmt(sa, 2)}² = ${fmt(sa * sa, 3)}` : name === 'b2' ? `b² = ${fmt(sb, 2)}² = ${fmt(sb * sb, 3)}` : `c² = ${fmt(Math.hypot(sa, sb), 3)}² = ${fmt(sa * sa + sb * sb, 3)}`)
          lab.at(S([c[0], c[1], c[2] + 0.25])).show(data.tilesUp[name === 'a2' ? 0 : name === 'b2' ? 1 : 2] > 0.95)
        }
        pieces.end()
        tileDyn.end()
        outlines.end()
        // Side labels on the original triangle until the tiles (whose labels carry the lengths) stand up.
        const mid = (p: [number, number], q: [number, number], off: [number, number]) => S([L.xL + (p[0] + q[0]) / 2 + off[0], L.yL + (p[1] + q[1]) / 2 + off[1], THICK + 0.1])
        const k = Math.hypot(L.A, L.Bb)
        sideLabels[0].set(`a = ${fmt(L.A / L.scale, 2)}`).at(mid([0, 0], [L.A, 0], [0, -0.25])).show(data.labels > 0.5 && data.tilesUp[0] < 0.3)
        sideLabels[1].set(`b = ${fmt(L.Bb / L.scale, 2)}`).at(mid([0, 0], [0, L.Bb], [-0.45, 0])).show(data.labels > 0.5 && data.tilesUp[1] < 0.3)
        sideLabels[2].set(`c = ${fmt(k / L.scale, 3)}`).at(mid([L.A, 0], [0, L.Bb], [(L.Bb / k) * 0.35, (L.A / k) * 0.35])).show(data.labels > 0.5 && data.tilesUp[2] < 0.3)
        // Frame: base plate and border.
        frameRods.begin()
        plate.begin()
        if (data.frame > 0) {
          const { xF, yF, T } = L
          const sq: P[] = [
            [xF, yF, 0.001],
            [xF + T, yF, 0.001],
            [xF + T, yF + T, 0.001],
            [xF, yF + T, 0.001],
          ]
          slab(plate, sq, new THREE.Color('#202833'), 0.004)
          frameRods.loop(sq.map((p) => [p[0], p[1], 0.03] as P))
        }
        plate.end()
        frameRods.end()
        frameLabel.set(`(a + b)² = ${fmt(((L.A + L.Bb) / L.scale) ** 2, 3)}`).at(S([L.xF + L.T / 2, L.yF + L.T + 0.35, 0])).show(data.frame > 0.5)
        // Hole outlines (helpers): the uncovered region of the current arrangement.
        holeLines.begin()
        if (opts.helpers && data.holes) {
          const { A, Bb, xF, yF } = L
          const z = 0.012
          if (data.holes === 1) holeLines.loop([[xF + A, yF, z], [xF + A + Bb, yF + A, z], [xF + Bb, yF + A + Bb, z], [xF, yF + Bb, z]])
          else {
            holeLines.loop([[xF, yF, z], [xF + A, yF, z], [xF + A, yF + A, z], [xF, yF + A, z]])
            holeLines.loop([[xF + A, yF + A, z], [xF + A + Bb, yF + A, z], [xF + A + Bb, yF + A + Bb, z], [xF + A, yF + A + Bb, z]])
          }
        }
        holeLines.end()
        // Ghost outlines where moved tiles came from.
        ghosts.begin()
        if (opts.helpers) {
          const tl = tiles(L)
          for (const name of ['a2', 'b2', 'c2'] as const) {
            const m = data.tileAt[name]
            if (Math.hypot(m.dx, m.dy) > 0.05) ghosts.loop(tl.local[name].map(([x, y]) => [x + tl.home.x, y + tl.home.y, 0.01] as P))
          }
        }
        ghosts.end()
        const done = data.tileAt.a2.dx !== 0 && data.tileAt.b2.dx !== 0 && data.tileAt.b2.z < 1e-9
        sumLabel.set('c² = a² + b²').at(S([L.xF + L.T / 2, L.yF - 0.45, 0])).show(done)
      },
    }
  },
}

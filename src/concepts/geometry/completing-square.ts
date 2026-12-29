import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { B, Dim, Dyn, Rods, S, board, solidColors } from './draw'
import type { P } from './math3'

export const X_SYMBOLIC = 2
export const TILE = 0.1
/** Bottom-left corner of the x² tile on the table (math coordinates). */
export const ORIGIN: [number, number] = [-2.3, -0.2]

export type Rect = { x: number; y: number; w: number; d: number; z: number }
export type CSData = {
  b: number
  c: number
  X: number
  show: number
  split: number
  corner: number
  ghost: number
  cMove: number
  graph: number
  vertex: number
  dims: number
}

/** Exact facts about x² + bx + c. */
export function quad(b: number, c: number) {
  const h = -b / 2
  const k = c - (b * b) / 4
  const disc = b * b - 4 * c
  const roots = disc > 1e-12 ? [(-b - Math.sqrt(disc)) / 2, (-b + Math.sqrt(disc)) / 2] : Math.abs(disc) <= 1e-12 ? [h] : []
  return { h, k, disc, roots, rhs: (b * b) / 4 - c }
}
/** Largest real root if it is positive and small enough to draw as a tile length. */
export function drawableRoot(b: number, c: number) {
  const q = quad(b, c)
  const r = q.roots.length ? Math.max(...q.roots) : NaN
  return r > 0.25 && r <= 3.4 ? r : null
}

/** Tile rectangles (table coordinates relative to ORIGIN) for the current frame: rigid motions only. */
export function tileRects(d: CSData) {
  const { X, b } = d
  const h2 = b / 2
  const lerp = (p: number, q: number, k: number) => p + (q - p) * k
  const e1 = ease.inOut(phase(d.split, 0, 0.5)),
    e2 = ease.inOut(phase(d.split, 0.4, 1))
  const hop = (k: number) => 0.4 * Math.sin(Math.PI * Math.min(1, Math.max(0, k)))
  // bx strip starts in front of the x² tile: [0, b] × [−X − 0.5, −0.5].
  const strip0 = { x: 0, y: -X - 0.5 }
  // Half 1 (right side): translate to [X, X + b/2] × [0, X].
  const half1: Rect = { x: lerp(strip0.x + h2, X, e1), y: lerp(strip0.y, 0, e1), w: h2, d: X, z: hop(phase(d.split, 0, 0.5)) }
  // Half 2 (top side): rotate a quarter turn about its centre and translate to [0, X] × [X, X + b/2].
  const startC = [strip0.x + h2 / 2, strip0.y + X / 2]
  const endC = [X / 2, X + h2 / 2]
  const rot = (Math.PI / 2) * e2
  const half2 = { cx: lerp(startC[0], endC[0], e2), cy: lerp(startC[1], endC[1], e2), w: h2, d: X, rot, z: hop(phase(d.split, 0.4, 1)) }
  const e3 = ease.inOut(d.corner)
  const corner: Rect = { x: lerp(X + h2 + 0.9, X, e3), y: lerp(X + h2 + 0.9, X, e3), w: h2, d: h2, z: 0.5 * Math.sin(Math.PI * d.corner) }
  return { square: { x: 0, y: 0, w: X, d: X, z: 0 } as Rect, half1, half2, corner, strip0 }
}
/** Corner points of half 2 (a rectangle rotated about its centre). */
export function half2Corners(h: { cx: number; cy: number; w: number; d: number; rot: number }): [number, number][] {
  const c = Math.cos(h.rot),
    s = Math.sin(h.rot)
  return [
    [-h.w / 2, -h.d / 2],
    [h.w / 2, -h.d / 2],
    [h.w / 2, h.d / 2],
    [-h.w / 2, h.d / 2],
  ].map(([x, y]) => [h.cx + x * c - y * s, h.cy + x * s + y * c])
}

export function completingModel(v: Values) {
  const b = v.b,
    c = v.c
  const q = quad(b, c)
  const root = drawableRoot(b, c)
  const h2 = b / 2
  const sgn = (x: number) => (x < 0 ? `- ${tn(-x, 3)}` : `+ ${tn(x, 3)}`)
  const poly = `x^2 ${sgn(b)}x ${sgn(c)}`
  const stages = sequence([
    {
      id: 'tiles',
      label: 'Algebra tiles',
      duration: 4.5,
      simple: `Model x² + ${fmt(b, 2)}x ${c < 0 ? '−' : '+'} ${fmt(Math.abs(c), 2)} with tiles: a square of side x, a strip ${fmt(b, 2)} by x, and the constant ${c < 0 ? '(a debt, drawn red)' : '(drawn green)'}.`,
      math: 'Area model: x² is an x-by-x square, bx is a b-by-x rectangle, and c is a constant area. The length x is unknown, so the tiles show it symbolically.',
      advanced: 'Algebra tiles encode the distributive law geometrically: a rectangle with sides (p + q) and r has area pr + qr. Negative coefficients are represented by "negative area" tiles.',
      tex: `\\textcolor{${palette.blue}}{x^2} + \\textcolor{${palette.teal}}{bx} + \\textcolor{${c < 0 ? palette.rose : palette.lime}}{c}`,
    },
    {
      id: 'split',
      label: 'Split bx in half',
      duration: 6,
      simple: 'Cut the bx strip into two equal strips and put one on the right of the square and the other on top (turning it a quarter turn).',
      math: `bx = (b/2)x + (b/2)x, each strip ${fmt(h2, 3)} by x. Moving and turning a tile does not change its area.`,
      advanced: 'The two strips are congruent rigid images of the halves; the shape is now an L whose outer boundary is almost a square of side x + b/2.',
      tex: `bx = \\textcolor{${palette.teal}}{\\tfrac b2 x} + \\textcolor{${palette.teal}}{\\tfrac b2 x}`,
    },
    {
      id: 'complete',
      label: 'Complete the square',
      duration: 6,
      simple: `One small corner is missing. A square of side b/2 = ${fmt(h2, 2)} fills it, making a big square of side x + b/2. To keep things fair we also owe that corner back.`,
      math: `x² + bx + (b/2)² = (x + b/2)², so x² + bx + c = (x + b/2)² − (b/2)² + c = (x + ${fmt(h2, 3)})² ${q.k < 0 ? '−' : '+'} ${fmt(Math.abs(q.k), 3)}.`,
      advanced: 'Adding and subtracting (b/2)² is an identity, valid for every x. This rewriting is the vertex form; the corner tile is literally the term that is "completed".',
      tex: `x^2 + bx + \\textcolor{${palette.amber}}{\\left(\\tfrac b2\\right)^2} = \\left(x + \\tfrac b2\\right)^2`,
    },
    {
      id: 'solve',
      label: 'Solve x² + bx + c = 0',
      duration: 7,
      simple: q.rhs >= 0 ? `Setting the expression to zero means the big square must have area ${fmt(q.rhs, 3)}. A square of that area has side √${fmt(q.rhs, 3)} = ${fmt(Math.sqrt(q.rhs), 3)}, which tells us x.` : `Setting the expression to zero would need a big square of negative area ${fmt(q.rhs, 3)} — impossible for real x, so there are no real solutions.`,
      math: `(x + b/2)² = b²/4 − c = ${fmt(q.rhs, 4)} ⇒ x = −b/2 ± √(b²/4 − c)${q.roots.length ? ` = ${q.roots.map((r) => fmt(r, 4)).join(' or ')}` : ' (no real roots)'}.`,
      advanced: root ? `The tiles now take the true length x = ${fmt(root, 4)} (the positive root), and the big square’s measured area equals b²/4 − c exactly. The negative root has no tile picture but satisfies the same equation.` : 'Only positive lengths can be drawn as tiles; the algebra still works for negative or complex roots, which is why the method generalises to the quadratic formula.',
      tex: `\\left(x + \\tfrac b2\\right)^2 = \\textcolor{${palette.amber}}{\\tfrac{b^2}{4} - c}`,
    },
    {
      id: 'parabola',
      label: 'The parabola’s vertex',
      duration: 7,
      view: 'graph',
      simple: `The graph of y = x² + bx + c is a parabola. Its lowest point sits at x = −b/2 — exactly where the big square shrinks to nothing — and its height there is c − (b/2)².`,
      math: `Vertex (h, k) = (−b/2, c − b²/4) = (${fmt(q.h, 3)}, ${fmt(q.k, 3)}); y = (x − h)² + k ≥ k.`,
      advanced: 'Because (x + b/2)² ≥ 0 with equality only at x = −b/2, the minimum of the quadratic is k. The parabola crosses y = 0 where (x + b/2)² = −k, i.e. at the roots, symmetric about the axis x = h.',
      tex: `y = \\left(x \\textcolor{${palette.amber}}{+ \\tfrac b2}\\right)^2 \\textcolor{${palette.rose}}{+ c - \\tfrac{b^2}{4}}`,
    },
    {
      id: 'formula',
      label: 'The quadratic formula',
      duration: 5,
      view: 'default',
      simple: 'Doing the same steps with letters gives a formula that solves every quadratic. The number under the square root decides how many solutions there are.',
      math: `x = (−b ± √(b² − 4c)) / 2, discriminant Δ = b² − 4c = ${fmt(q.disc, 4)}: ${q.disc > 1e-12 ? 'two real roots' : Math.abs(q.disc) <= 1e-12 ? 'one repeated root' : 'no real roots (two complex roots)'}.`,
      advanced: 'For ax² + bx + c divide by a first: x = (−b ± √(b² − 4ac))/(2a). The roots sum to −b and multiply to c (Vieta), visible as the symmetry about x = −b/2.',
      tex: `x = \\frac{-b \\pm \\sqrt{\\textcolor{${palette.amber}}{b^2 - 4c}}}{2}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  return {
    duration: St.formula.end,
    stages,
    at(t: number) {
      const morph = root !== null ? ease.inOut(phase(t, St.solve.start + 1.6, St.solve.start + 4)) : 0
      const X = X_SYMBOLIC + ((root ?? X_SYMBOLIC) - X_SYMBOLIC) * morph
      const data: CSData = {
        b,
        c,
        X,
        show: ease.out(phase(t, 0.2, 1.8)),
        split: phase(t, St.split.start + 0.4, St.split.end - 0.6),
        corner: phase(t, St.complete.start + 1.2, St.complete.start + 3.4),
        ghost: ease.out(phase(t, St.complete.start + 3.4, St.complete.start + 4.4)),
        cMove: 0,
        graph: ease.out(phase(t, St.parabola.start, St.parabola.start + 1.4)),
        vertex: ease.out(phase(t, St.parabola.start + 2, St.parabola.start + 3)),
        dims: t >= St.solve.start ? ease.out(phase(t, St.solve.start + 0.3, St.solve.start + 1.2)) : 0,
      }
      const values: Readout[] = [
        { label: 'b', value: b, kind: 'model', digits: 2 },
        { label: 'c', value: c, kind: 'model', digits: 2 },
        { label: 'b/2', value: h2, kind: 'exact', digits: 4 },
        { label: '(b/2)²', value: h2 * h2, kind: 'exact', digits: 4, emphasis: t >= St.complete.start && t < St.solve.start },
      ]
      // Areas read from the tile geometry (measured) at the current x.
      const R = tileRects(data)
      const bigArea = (R.square.w + R.half1.w) * (R.square.d + R.half2.w)
      const tileSum = R.square.w * R.square.d + R.half1.w * R.half1.d + R.half2.w * R.half2.d + R.corner.w * R.corner.d
      let tex = `${poly}`
      let note = `x² + ${fmt(b, 2)}x ${c < 0 ? '−' : '+'} ${fmt(Math.abs(c), 2)}: tiles for each term (x drawn as ${fmt(X, 2)}).`
      if (t >= St.split.start) {
        tex = `${poly} = x^2 + ${tn(h2, 3)}x + ${tn(h2, 3)}x ${sgn(c)}`
        note = 'The bx strip splits into two b/2·x strips that move rigidly onto two sides of x².'
      }
      if (t >= St.complete.start) {
        values.push({ label: 'Big square (x + b/2)² (measured)', value: bigArea, kind: 'measured', digits: 4 }, { label: 'Sum of tile areas (measured)', value: tileSum, kind: 'measured', digits: 4 })
        tex = `${poly} = \\left(x + ${tn(h2, 3)}\\right)^2 - ${tn(h2 * h2, 3)} ${sgn(c)} = \\left(x + ${tn(h2, 3)}\\right)^2 ${sgn(q.k)}`
        note = data.corner >= 1 ? `The corner (b/2)² = ${fmt(h2 * h2, 3)} completes the square of side x + ${fmt(h2, 2)}.` : 'One corner of side b/2 is missing.'
      }
      if (t >= St.solve.start) {
        values.push({ label: 'b²/4 − c', value: q.rhs, kind: 'exact', digits: 4, emphasis: true })
        if (q.roots.length) values.push({ label: q.roots.length === 2 ? 'Roots x₁, x₂' : 'Repeated root', value: q.roots.map((r) => fmt(r, 4)).join(', '), kind: 'exact' })
        else values.push({ label: 'Roots', value: 'none real', kind: 'exact' })
        tex = q.rhs >= 0 ? `\\left(x + ${tn(h2, 3)}\\right)^2 = ${tn(q.rhs, 4)} \\Rightarrow x = ${tn(q.h, 3)} \\pm ${tn(Math.sqrt(q.rhs), 4)}` : `\\left(x + ${tn(h2, 3)}\\right)^2 = ${tn(q.rhs, 4)} < 0\\ \\Rightarrow\\ \\text{no real } x`
        note = root !== null ? (morph >= 1 ? `x = ${fmt(root, 4)}: the big square has area ${fmt(bigArea, 4)} = b²/4 − c.` : 'Giving x its true value…') : q.rhs < 0 ? 'b²/4 − c < 0: no square has negative area, so no real solution.' : 'The positive solution is too small (or absent) to draw; the algebra still gives the roots.'
      }
      if (t >= St.parabola.start) {
        values.push({ label: 'Vertex h = −b/2', value: q.h, kind: 'exact', digits: 4 }, { label: 'Vertex k = c − b²/4', value: q.k, kind: 'exact', digits: 4, emphasis: data.vertex > 0.9 })
        tex = `y = ${poly} = (x ${sgn(h2)})^2 ${sgn(q.k)},\\quad V = (${tn(q.h, 3)},\\ ${tn(q.k, 3)})`
        note = `Vertex at (${fmt(q.h, 3)}, ${fmt(q.k, 3)}): the minimum value is c − (b/2)², reached where x + b/2 = 0.`
      }
      if (t >= St.formula.start) {
        values.push({ label: 'Discriminant b² − 4c', value: q.disc, kind: 'exact', digits: 4, emphasis: true })
        tex = `x = \\frac{-${tn(b, 2)} \\pm \\sqrt{${tn(b, 2)}^2 - 4(${tn(c, 2)})}}{2} = \\frac{-${tn(b, 2)} \\pm \\sqrt{${tn(q.disc, 3)}}}{2}`
        note = q.disc > 1e-12 ? `Δ = ${fmt(q.disc, 3)} > 0: two real roots ${q.roots.map((r) => fmt(r, 3)).join(' and ')}.` : Math.abs(q.disc) <= 1e-12 ? 'Δ = 0: the vertex touches the x-axis (one repeated root).' : `Δ = ${fmt(q.disc, 3)} < 0: the parabola stays above the axis — no real roots.`
      }
      return { values, tex, note, data }
    },
  }
}

export const completingSquare: Concept<CSData> = {
  id: 'completing-square',
  title: 'Completing the square with algebra tiles',
  category: 'Algebra and Equations',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Proof',
  objective: 'Turn x² + bx + c into (x + b/2)² + (c − b²/4) by physically rearranging area tiles, then use it to solve the equation and locate the parabola’s vertex.',
  summary: 'Solid algebra tiles lie on a table: the bx strip splits into two b/2·x strips that move onto two sides of the x² tile, and the missing (b/2)² corner slides in to complete the square. The same numbers give the roots, the quadratic formula and the vertex on a small 3D graph.',
  formula: 'x^2 + bx + c = \\left(x + \\tfrac b2\\right)^2 + c - \\tfrac{b^2}{4}',
  expected: [
    'The strips move rigidly: each keeps size b/2 × x.',
    'With the corner tile in place the outline is a square of side x + b/2 and the tile areas add up to its area.',
    'The parabola’s vertex is (−b/2, c − b²/4), and its x-intercepts are the roots.',
  ],
  related: ['pythagoras', 'unit-circle'],
  keywords: ['completing the square', 'quadratic', 'quadratic equation', 'quadratic formula', 'algebra tiles', 'vertex form', 'parabola', 'vertex', 'roots', 'discriminant', 'factor', 'solve', 'x²'],
  params: [
    { key: 'b', label: 'Coefficient b', min: 0.4, max: 4, step: 0.1, value: 2, group: 'Quadratic x² + bx + c' },
    { key: 'c', label: 'Constant c', min: -4, max: 4, step: 0.1, value: -3, group: 'Quadratic x² + bx + c' },
  ],
  views: {
    default: { position: [0.9, 7.4, 8.0], target: [0.6, 0.6, -0.5] },
    graph: { position: [0.8, 4.4, 7.0], target: [0.6, 1.5, -2.0] },
  },
  environment: { ground: 0, radius: 6 },
  model: completingModel,
  scene(kit) {
    const tiles = new Dyn(kit, solidColors(kit), 200, true)
    tiles.mesh.name = 'tiles'
    const ghost = new Dyn(kit, solidColors(kit, { transparent: true, opacity: 0.35 }), 40, true)
    const edges = new Rods(kit, kit.mat.matte('#0b1016', 0.6), 80, 0.008)
    const missing = kit.line(palette.amber, 2, { dashed: true })
    const outline = new Rods(kit, kit.mat.glow(palette.amber), 4, 0.016)
    const dimX = new Dim(kit, palette.white)
    const dimH = new Dim(kit, palette.white)
    const dimSide = new Dim(kit, palette.amber)
    const labels = {
      x2: kit.label('x²', { kind: 'value' }),
      h1: kit.label('', { kind: 'value' }),
      h2: kit.label('', { kind: 'value' }),
      corner: kit.label('', { kind: 'value' }),
      c: kit.label('', { kind: 'value' }),
      debt: kit.label('', { kind: 'value' }),
    }
    const col = { x2: new THREE.Color(palette.blue), x: new THREE.Color(palette.teal), corner: new THREE.Color(palette.amber), cpos: new THREE.Color(palette.lime), cneg: new THREE.Color(palette.rose) }
    // Graph board behind the tiles.
    const Wp = 3.8,
      Hp = 2.8
    const g = board(kit, Wp, Hp, palette.blue, 0.1)
    g.group.position.copy(S([0.6, 3.2, 1.65]))
    g.group.name = 'graph'
    const curve = kit.line(palette.teal, 3, { parent: g.group })
    const xAxis = kit.line('#8c96a8', 1.4, { parent: g.group })
    const yAxis = kit.line('#8c96a8', 1.4, { parent: g.group })
    const symAxis = kit.line(palette.amber, 1.4, { dashed: true, parent: g.group })
    const vDot = kit.sphere(0.07, kit.mat.glow(palette.amber), g.group)
    vDot.name = 'vertex'
    const rootDots = [0, 1].map(() => kit.sphere(0.055, kit.mat.glow(palette.rose), g.group))
    const vLabel = kit.label('', { kind: 'value', parent: g.group })
    const gTitle = kit.label('', { kind: 'note', parent: g.group }).at(B(0, Hp / 2 + 0.25))
    const T = (x: number, y: number, z: number): P => [ORIGIN[0] + x, ORIGIN[1] + y, z]
    const slab = (r: { x: number; y: number; w: number; d: number; z: number }, color: THREE.Color, dyn = tiles, h = TILE) => {
      const p0 = T(r.x, r.y, r.z),
        p1 = T(r.x + r.w, r.y, r.z),
        p2 = T(r.x + r.w, r.y + r.d, r.z),
        p3 = T(r.x, r.y + r.d, r.z)
      boxFrom(dyn, [p0, p1, p2, p3], h, color)
      edges.loop([p0, p1, p2, p3].map((p) => [p[0], p[1], p[2] + h + 0.001] as P))
    }
    const boxFrom = (dyn: Dyn, base: P[], h: number, color: THREE.Color) => {
      dyn.color(color)
      const top = base.map((p) => [p[0], p[1], p[2] + h] as P)
      dyn.fan(top)
      dyn.fan(base.slice().reverse())
      for (let i = 0; i < 4; i++) dyn.quad(base[i], base[(i + 1) % 4], top[(i + 1) % 4], top[i])
    }

    return {
      update({ data }, _v, opts) {
        const { X, b, c } = data
        const h2 = b / 2
        const R = tileRects(data)
        tiles.begin()
        ghost.begin()
        edges.begin()
        const k = data.show
        if (k > 0) {
          slab({ ...R.square, w: X * k, d: X * k }, col.x2)
          slab(R.half1, col.x)
          const c2 = half2Corners(R.half2).map(([x, y]) => T(x, y, R.half2.z))
          boxFrom(tiles, c2, TILE, new THREE.Color(palette.teal).offsetHSL(0, 0, 0.06))
          edges.loop(c2.map((p) => [p[0], p[1], p[2] + TILE + 0.001] as P))
          // Constant tile: a square of area |c| in front-right of the strip.
          const sc = Math.sqrt(Math.abs(c))
          if (sc > 0.01) slab({ x: b + 0.6, y: -sc - 0.5, w: sc, d: sc, z: 0 }, c < 0 ? col.cneg : col.cpos)
          if (data.corner > 0) slab(R.corner, col.corner)
          // Owed corner: a ghost (b/2)² square beside the constant tile.
          if (data.ghost > 0) {
            const gx = b + 0.6 + sc + 0.3
            const p = [T(gx, -h2 - 0.5, 0), T(gx + h2, -h2 - 0.5, 0), T(gx + h2, -0.5, 0), T(gx, -0.5, 0)]
            boxFrom(ghost, p, TILE * 0.6, col.cneg)
          }
        }
        tiles.end()
        ghost.end()
        edges.end()
        const zl = TILE + 0.2
        labels.x2.at(S(T(X / 2, X / 2, zl))).show(k > 0.8).set(X === X_SYMBOLIC ? 'x²' : `x² = ${fmt(X * X, 3)}`)
        labels.h1.set(data.split > 0.5 ? '(b/2)x' : 'bx').at(S(T(R.half1.x + h2 / 2 - (data.split < 0.01 ? -h2 / 2 : 0), R.half1.y + X / 2, zl + R.half1.z))).show(k > 0.8)
        labels.h2.set('(b/2)x').at(S(T(R.half2.cx, R.half2.cy, zl + R.half2.z))).show(data.split > 0.5)
        labels.corner.set(`(b/2)² = ${fmt(h2 * h2, 3)}`).at(S(T(R.corner.x + h2 / 2, R.corner.y + h2 / 2, zl + R.corner.z))).show(data.corner > 0.05)
        const sc = Math.sqrt(Math.abs(c))
        labels.c.set(`c = ${fmt(c, 2)}`).at(S(T(b + 0.6 + sc / 2, -sc / 2 - 0.5, zl))).show(k > 0.8 && sc > 0.01)
        labels.debt.set(`−(b/2)²`).at(S(T(b + 0.6 + sc + 0.3 + h2 / 2, -h2 / 2 - 0.5, zl))).show(data.ghost > 0.5)
        // Missing corner outline before the tile arrives.
        const showMissing = data.split >= 1 && data.corner < 1 && opts.helpers
        missing.set(showMissing ? [T(X, X, 0.02), T(X + h2, X, 0.02), T(X + h2, X + h2, 0.02), T(X, X + h2, 0.02), T(X, X, 0.02)].map((p) => S(p)) : [])
        outline.begin()
        if (data.corner >= 1) outline.loop([T(0, 0, TILE + 0.02), T(X + h2, 0, TILE + 0.02), T(X + h2, X + h2, TILE + 0.02), T(0, X + h2, TILE + 0.02)])
        outline.end()
        // Dimension callouts: x, b/2 and the side x + b/2 when solving.
        if (data.dims > 0) {
          dimX.set(T(0, 0, 0.02), T(X, 0, 0.02), [0, -0.3, 0], X === X_SYMBOLIC ? 'x' : `x = ${fmt(X, 3)}`, data.dims, [0, -0.18, 0.12])
          dimH.set(T(X, 0, 0.02), T(X + h2, 0, 0.02), [0, -0.3, 0], `b/2 = ${fmt(h2, 2)}`, data.dims, [0, -0.18, 0.12])
          dimSide.set(T(X + h2, 0, 0.02), T(X + h2, X + h2, 0.02), [0.35, 0, 0], `x + b/2 = ${fmt(X + h2, 3)}`, data.dims, [0.62, 0, 0.12])
        } else {
          dimX.hide()
          dimH.hide()
          dimSide.hide()
        }
        // Graph of y = x² + bx + c.
        const q = quad(b, c)
        const show = data.graph > 0
        g.group.visible = show
        if (show) {
          const span = 2.6
          const ymin = Math.min(0, q.k) - 0.6,
            ymax = Math.max(0.6, q.k + span * span + 0.3)
          const sx = (Wp - 0.5) / (2 * span),
            sy = (Hp - 0.5) / (ymax - ymin)
          const G = (x: number, y: number) => B((x - q.h) * sx, (y - (ymin + ymax) / 2) * sy)
          const n = 80
          const pts = Array.from({ length: n + 1 }, (_, i) => {
            const x = q.h - span + (2 * span * i) / n
            return G(x, x * x + b * x + c)
          })
          curve.set(pts.slice(0, Math.max(2, Math.round(pts.length * data.graph))))
          xAxis.set(0 >= ymin && 0 <= ymax ? [G(q.h - span, 0), G(q.h + span, 0)] : [])
          yAxis.set(Math.abs(q.h) <= span ? [G(0, ymin), G(0, ymax)] : [])
          symAxis.set(data.vertex > 0 && opts.helpers ? [G(q.h, ymin), G(q.h, ymax)] : [])
          vDot.visible = data.vertex > 0
          vDot.position.copy(G(q.h, q.k))
          vLabel.set(`vertex (${fmt(q.h, 2)}, ${fmt(q.k, 2)})`).at(G(q.h, q.k).add(new THREE.Vector3(0, -0.22, 0))).show(data.vertex > 0.5)
          rootDots.forEach((d, i) => {
            const r = q.roots[i]
            d.visible = data.vertex > 0 && r !== undefined && Math.abs(r - q.h) <= span
            if (d.visible) d.position.copy(G(r, 0))
          })
          gTitle.set(`y = x² ${b < 0 ? '−' : '+'} ${fmt(Math.abs(b), 2)}x ${c < 0 ? '−' : '+'} ${fmt(Math.abs(c), 2)}`).show(true)
        } else {
          vLabel.show(false)
          gTitle.show(false)
        }
      },
    }
  },
}

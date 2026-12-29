import * as THREE from 'three'
import { ease, lerp, phase, sequence } from '../../animations/timeline'
import type { Concept, Readout, Values } from '../types'
import { add3, cross3, dot3, norm3, reduce, scale3, texNum, txtNum, txtVec, type Reduction, type Row, type RowOp, type Step, type Vec3 } from './la'
import { LA, Poly, S, clipLineBox, clipPlaneBox, plate } from './draw'

export const CASES = ['Unique solution', 'Infinitely many (line)', 'No solution (prism)', 'No solution (parallel planes)'] as const
export const BOX = 3
const PLANE_COLORS = [LA.teal, LA.violet, LA.amber]
const SUB = ['₁', '₂', '₃']

/** The augmented system for a case, anchored at point p (the solution, or a point shared by planes 1 and 2). */
export function systemFor(v: Values): { rows: Row[]; anchor: Vec3 } {
  const p: Vec3 = [v.px, v.py, v.pz]
  const row = (n: Vec3, extra = 0): Row => [n[0], n[1], n[2], dot3(n, p) + extra]
  const g = v.gap
  switch (v.case) {
    case 1:
      return { rows: [row([1, 1, 1]), row([1, -1, 2]), row([2, 0, 3])], anchor: p }
    case 2:
      return { rows: [row([1, 1, 1]), row([1, -1, 2]), row([2, 0, 3], g)], anchor: p }
    case 3:
      return { rows: [row([1, 1, 1]), row([1, 1, 1], g), row([1, -1, 2])], anchor: p }
    default:
      return { rows: [row([1, 1, 1]), row([2, -1, 1]), row([1, 2, -1])], anchor: p }
  }
}

const opTex = (op: RowOp) => {
  if (op.type === 'swap') return `R_${op.a + 1} \\leftrightarrow R_${op.b + 1}`
  if (op.type === 'scale') return `R_${op.target + 1} \\leftarrow ${texNum(op.factor)}\\,R_${op.target + 1}`
  const f = op.factor
  const mag = Math.abs(f)
  return `R_${op.target + 1} \\leftarrow R_${op.target + 1} ${f < 0 ? '-' : '+'} ${Math.abs(mag - 1) < 1e-12 ? '' : texNum(mag)}R_${op.source + 1}`
}
export const opText = (op: RowOp) => {
  if (op.type === 'swap') return `R${SUB[op.a]} ↔ R${SUB[op.b]}`
  if (op.type === 'scale') return `R${SUB[op.target]} ← ${txtNum(op.factor)}·R${SUB[op.target]}`
  const mag = Math.abs(op.factor)
  return `R${SUB[op.target]} ← R${SUB[op.target]} ${op.factor < 0 ? '−' : '+'} ${Math.abs(mag - 1) < 1e-12 ? '' : txtNum(mag) + '·'}R${SUB[op.source]}`
}
export function eqText(r: Row) {
  const terms: string[] = []
  ;['x', 'y', 'z'].forEach((v, i) => {
    const c = r[i]
    if (Math.abs(c) < 1e-10) return
    const mag = Math.abs(c)
    const coef = Math.abs(mag - 1) < 1e-10 ? '' : txtNum(mag, 3)
    terms.push(`${terms.length ? (c < 0 ? ' − ' : ' + ') : c < 0 ? '−' : ''}${coef}${v}`)
  })
  return `${terms.join('') || '0'} = ${txtNum(r[3], 3)}`
}
export function augTex(rows: Row[], slot: number[], highlight = -1) {
  const body = rows
    .map((r, i) => {
      const c = PLANE_COLORS[slot[i]]
      const cells = r.map((x) => texNum(x, 3))
      return (i === highlight ? cells.map((x) => `\\textcolor{${c}}{\\boldsymbol{${x}}}`) : cells.map((x) => `\\textcolor{${c}}{${x}}`)).join(' & ')
    })
    .join(' \\\\ ')
  return `\\left[\\begin{array}{rrr|r} ${body} \\end{array}\\right]`
}

type Segment = { step: Step; start: number; end: number; slotBefore: number[] }
export type SystemsData = {
  /** Equation drawn by each plane object (coefficients n, right side d). */
  planes: { n: Vec3; d: number; opacity: number; label: string; pulse: number }[]
  hinge: [number, number] | null
  pairs: number
  solution: number
  red: Reduction
  anchor: Vec3
  kind: Reduction['solution']['kind']
}

export function systemsModel(values: Values) {
  const { rows, anchor } = systemFor(values)
  const red = reduce(rows)
  const sol = red.solution
  const caseId = Math.round(values.case)
  // Lay out the elimination steps on the timeline.
  const lead = 0.6
  const dur = (s: Step) => (s.op.type === 'add' ? 2.3 : 1.4)
  const fw = red.steps.filter((s) => s.phase === 'forward')
  const bw = red.steps.filter((s) => s.phase === 'backward')
  const fwT = lead + fw.reduce((a, s) => a + dur(s), 0) + 0.4
  const bwT = bw.length ? lead + bw.reduce((a, s) => a + dur(s), 0) + 0.4 : 2
  // Row swaps exchange which plane object a row is drawn by; track the final assignment for colours.
  const finalSlot = red.steps.reduce((sl, s) => {
    if (s.op.type !== 'swap') return sl
    const next = sl.slice()
    ;[next[s.op.a], next[s.op.b]] = [next[s.op.b], next[s.op.a]]
    return next
  }, [0, 1, 2])
  const solTxt =
    sol.kind === 'unique'
      ? `the single point ${txtVec(sol.point)}`
      : sol.kind === 'line'
        ? `the line ${txtVec(sol.point)} + s·${txtVec(sol.direction)}`
        : sol.kind === 'none'
          ? 'empty: no point satisfies all three equations'
          : sol.kind === 'plane'
            ? 'a whole plane'
            : 'all of space'
  const T = (i: number) => `\\textcolor{${PLANE_COLORS[i]}}`
  const sysTex = `\\begin{cases} ${rows.map((r, i) => T(i) + `{${eqText(r).replace(/−/g, '-')}}`).join(' \\\\ ')} \\end{cases}`
  const caseWords = [
    'three planes that meet in exactly one point',
    'three planes that share one common line (the third equation is the sum of the first two)',
    'three planes that meet in pairs along three parallel lines, forming a triangular prism with no common point',
    'two parallel planes (same left side, different right side) and a third plane crossing both',
  ][caseId]
  const stages = sequence([
    {
      id: 'planes',
      label: 'Each equation is a plane',
      duration: 3.5,
      simple: 'Each equation ax + by + cz = d describes a flat plane in space. Three equations give three glass planes; a solution must lie on all of them at once.',
      math: `Rows: ${rows.map((r, i) => `R${SUB[i]}: ${eqText(r)}`).join(';  ')}.`,
      advanced: 'The coefficient vector (a, b, c) is the plane’s normal; d fixes its distance from the origin, d/|(a, b, c)|. Scaling an equation does not move its plane.',
      tex: sysTex,
    },
    {
      id: 'pairs',
      label: 'Pairs meet in lines',
      duration: 4,
      simple: 'Any two non-parallel planes cross along a straight line. The white lines show where each pair meets.',
      math: 'The line where planes i and j meet runs along nᵢ × nⱼ, the cross product of their normals.',
      advanced: 'Parallel normals (nᵢ × nⱼ = 0) mean parallel or identical planes: then the pair has no line of intersection, or the same plane twice.',
      tex: `\\mathbf n_i \\times \\mathbf n_j`,
    },
    {
      id: 'solution',
      label: sol.kind === 'unique' ? 'One common point' : sol.kind === 'line' ? 'A common line' : 'No common point',
      duration: 3.5,
      simple:
        sol.kind === 'unique'
          ? 'All three lines pass through one glowing point: the only point on every plane. The system has exactly one solution.'
          : sol.kind === 'line'
            ? 'All three planes contain the same amber line, so every point on it solves the system: infinitely many solutions.'
            : caseId === 2
              ? 'The three crossing lines are parallel and never meet: the planes form a triangular tube. No point lies on all three planes.'
              : 'Two of the planes are parallel and never meet, so no point can be on both: no solution.',
      math: `Here: ${caseWords}. Solution set: ${solTxt}.`,
      advanced: 'Geometrically the solution set is the intersection of the three planes: a point, a line, a plane, or empty. Algebraically we find it by row reduction.',
      tex: sol.kind === 'unique' ? `\\textcolor{${LA.yellow}}{(x, y, z) = ${txtVec(sol.point)}}` : sol.kind === 'line' ? `\\textcolor{${LA.yellow}}{\\mathbf x = \\mathbf p + s\\,\\mathbf d}` : `\\textcolor{${LA.red}}{\\varnothing}`,
    },
    {
      id: 'forward',
      label: 'Elimination (forward)',
      duration: fwT,
      view: 'wide',
      simple:
        'Gaussian elimination: replace one equation by itself plus a multiple of another. Watch the changing plane swing around a glowing hinge line — the line it shares with the other plane — so no solution is ever lost or created.',
      math: `Forward steps: ${fw.map((s) => opText(s.op)).join(', ')}. Each step clears the entries below a pivot.`,
      advanced: 'Rᵢ ← Rᵢ + c·Rⱼ is invertible (undo with −c), and any x satisfying Rᵢ and Rⱼ satisfies (nᵢ + s c nⱼ)·x = dᵢ + s c dⱼ for every s. So the blended plane always contains plane i ∩ plane j and the solution set is preserved throughout the morph.',
      tex: `R_i \\leftarrow R_i + \\textcolor{${LA.yellow}}{c}\\,R_j`,
    },
    {
      id: 'backward',
      label: 'Back substitution (backward)',
      duration: bwT,
      view: 'wide',
      simple: bw.length ? 'Now clear the entries above each pivot, working upward. The planes keep turning about their hinges until each equation involves as few variables as possible.' : 'Nothing is left to clear above the pivots.',
      math: bw.length ? `Backward steps: ${bw.map((s) => opText(s.op)).join(', ')}.` : 'The forward phase already produced reduced form.',
      advanced: 'The result is the reduced row echelon form (RREF): every pivot is 1 and is the only non-zero entry in its column. RREF is unique for a given matrix.',
      tex: `\\text{clear above each pivot}`,
    },
    {
      id: 'rref',
      label: 'Read the answer from RREF',
      duration: 4,
      simple:
        sol.kind === 'unique'
          ? 'The planes have become x = const, y = const and z = const: three walls meeting at right angles at the solution. The answer can be read straight off.'
          : sol.kind === 'line'
            ? 'One equation turned into 0 = 0 and vanished (it added no information). The two remaining planes meet along the solution line; z is free.'
            : 'One equation turned into 0 = 1, which can never be true: that plane flew off to infinity. The system is inconsistent.',
      math: `RREF: ${red.rref.map((r) => `[${r.map((x) => txtNum(x, 3)).join(', ')}]`).join(' ')}. rank A = ${red.rank}, rank [A|b] = ${red.rankAug}.`,
      advanced:
        sol.kind === 'none'
          ? 'Strict RREF of [A|b] would also clear the right-hand column above the 1 in the row 0 = 1; that only tidies the matrix and does not change the conclusion, so the animation stops at the contradiction.'
          : sol.kind === 'line'
            ? `Free variable: the non-pivot column. Setting z = s gives the parametric line ${txtVec(sol.point)} + s·${txtVec((sol as { direction: Vec3 }).direction)}.`
            : 'With three pivots there are no free variables, so the solution is unique.',
      tex: augTex(red.rref, finalSlot),
    },
    {
      id: 'summary',
      label: 'Rank decides',
      duration: 4,
      simple: 'Row operations never change the solutions, only how easy they are to read. Counting pivots tells you which of the three situations you are in.',
      math: `rank A = ${red.rank}, rank [A|b] = ${red.rankAug}: ${red.rank === 3 ? 'equal to the number of unknowns → unique solution' : red.rank === red.rankAug ? `equal ranks < 3 → ${3 - red.rank} free variable(s), infinitely many solutions` : 'rank A < rank [A|b] → inconsistent, no solution'}.`,
      advanced: 'Rouché–Capelli theorem: Ax = b is solvable iff rank A = rank [A|b]; the solutions then form an affine subspace of dimension n − rank A (here n = 3).',
      tex: `\\operatorname{rank}A ${red.rank === red.rankAug ? '=' : '<'} \\operatorname{rank}[A\\,|\\,\\mathbf b]`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  // Absolute times for every row operation, and the permutation of plane objects before each.
  const segments: Segment[] = []
  let slot = [0, 1, 2]
  let clock = St.forward.start + lead
  for (const s of red.steps) {
    if (s.phase === 'backward' && clock < St.backward.start + lead) clock = St.backward.start + lead
    segments.push({ step: s, start: clock, end: clock + dur(s), slotBefore: slot.slice() })
    if (s.op.type === 'swap') {
      const next = slot.slice()
      ;[next[s.op.a], next[s.op.b]] = [next[s.op.b], next[s.op.a]]
      slot = next
    }
    clock += dur(s)
  }
  const initialNorm = rows.map((r) => norm3([r[0], r[1], r[2]]))

  /** Rows (with their plane-object slots) at time t, the active segment and its progress. */
  const stateAt = (t: number) => {
    let cur = rows.map((r) => [...r] as Row)
    let sl = [0, 1, 2]
    let active: Segment | null = null
    let s = 0
    for (const seg of segments) {
      if (t >= seg.end) {
        cur = seg.step.after.map((r) => [...r] as Row)
        sl = seg.slotBefore.slice()
        if (seg.step.op.type === 'swap') [sl[seg.step.op.a], sl[seg.step.op.b]] = [sl[seg.step.op.b], sl[seg.step.op.a]]
        continue
      }
      if (t >= seg.start) {
        active = seg
        s = ease.inOut(phase(t, seg.start, seg.end - 0.25))
        const op = seg.step.op
        if (op.type === 'add') cur[op.target] = cur[op.target].map((x, j) => x + s * op.factor * cur[op.source][j]) as Row
        else if (op.type === 'scale') {
          const f = s >= 1 ? op.factor : lerp(1, Math.abs(op.factor), s)
          cur[op.target] = cur[op.target].map((x) => x * f) as Row
        }
      }
      break
    }
    return { rows: cur, slot: sl, active, s }
  }

  return {
    duration: St.summary.end,
    stages,
    at(t: number) {
      const { rows: cur, slot: sl, active, s } = stateAt(t)
      const appear = [0, 1, 2].map((i) => ease.out(phase(t, 0.2 + i * 0.7, 1.0 + i * 0.7)))
      const planes: SystemsData['planes'] = [0, 1, 2].map(() => ({ n: [0, 0, 0] as Vec3, d: 0, opacity: 0, label: '', pulse: 0 }))
      cur.forEach((r, i) => {
        const k = sl[i]
        const n: Vec3 = [r[0], r[1], r[2]]
        const nn = norm3(n)
        const fade = Math.min(1, (nn / Math.max(1e-9, initialNorm[k])) * 2.5)
        const pulse = active && ((active.step.op.type === 'add' && active.step.op.target === i) || (active.step.op.type === 'scale' && active.step.op.target === i) || (active.step.op.type === 'swap' && (active.step.op.a === i || active.step.op.b === i))) ? Math.sin(Math.PI * s) : 0
        let label = `R${SUB[i]}`
        if (active?.step.op.type === 'swap' && (active.step.op.a === i || active.step.op.b === i) && s < 0.5) {
          const op = active.step.op
          label = `R${SUB[i === op.a ? op.b : op.a]}`
        }
        planes[k] = { n, d: r[3], opacity: nn < 1e-9 ? 0 : appear[k] * fade, label, pulse }
      })
      let hinge: [number, number] | null = null
      if (active?.step.op.type === 'add') hinge = [sl[active.step.op.target], sl[active.step.op.source]]
      const values: Readout[] = [
        { label: 'Case', value: CASES[caseId], kind: 'model' },
        ...cur.map((r, i) => ({ label: `Row ${i + 1}`, value: eqText(r), kind: 'exact' as const })),
        { label: 'Current step', value: active ? opText(active.step.op) : t < St.forward.start ? 'not started' : t >= St.rref.start ? 'RREF reached' : '—', kind: 'exact', emphasis: !!active },
        { label: 'rank A', value: red.rank, kind: 'exact', emphasis: t >= St.rref.start },
        { label: 'rank [A|b]', value: red.rankAug, kind: 'exact', emphasis: t >= St.rref.start },
        {
          label: 'Solution set',
          value: sol.kind === 'unique' ? 'one point' : sol.kind === 'line' ? 'a line' : sol.kind === 'none' ? 'empty (no solution)' : sol.kind,
          kind: 'exact',
          emphasis: t >= St.solution.start && t < St.forward.start,
        },
        ...(sol.kind === 'unique' ? [{ label: 'Solution (x, y, z)', value: txtVec(sol.point), kind: 'exact' as const }] : []),
        ...(sol.kind === 'line'
          ? [
              { label: 'Point on line', value: txtVec(sol.point), kind: 'exact' as const },
              { label: 'Direction', value: txtVec(sol.direction), kind: 'exact' as const },
            ]
          : []),
      ]
      if (sol.kind === 'unique' || sol.kind === 'line') {
        const pts = sol.kind === 'unique' ? [sol.point] : [sol.point, add3(sol.point, sol.direction)]
        const res = Math.max(...cur.flatMap((r) => pts.map((p) => Math.abs(r[0] * p[0] + r[1] * p[1] + r[2] * p[2] - r[3]))))
        values.push({ label: 'Max residual', value: res, kind: 'numerical', digits: 3 })
      }
      let tex: string, note: string
      if (t < St.forward.start) {
        tex = augTex(rows, [0, 1, 2])
        note =
          t < St.pairs.start
            ? `Three planes: ${rows.map((r, i) => `R${SUB[i]}: ${eqText(r)}`).join(' | ')}.`
            : t < St.solution.start
              ? 'White lines: where each pair of planes meets.'
              : sol.kind === 'unique'
                ? `The three planes share exactly one point ${txtVec(sol.point)}.`
                : sol.kind === 'line'
                  ? 'All three planes contain the amber line: infinitely many solutions.'
                  : 'There is no point common to all three planes.'
      } else if (t < St.rref.start) {
        const target = active ? (active.step.op.type === 'swap' ? -1 : active.step.op.target) : -1
        const shown = active && s < 0.5 ? active.step.before : active ? active.step.after : cur
        tex = (active ? `${opTex(active.step.op)}:\\quad ` : '') + augTex(shown, active ? (s < 0.5 ? active.slotBefore : sl) : sl, target)
        if (active) {
          const op = active.step.op
          note =
            op.type === 'add'
              ? norm3([cur[op.target][0], cur[op.target][1], cur[op.target][2]]) < 1e-6 && Math.abs(cur[op.target][3]) > 1e-6
                ? `${opText(op)}: the left side cancels to 0 but the right side does not — the plane races off to infinity (0 = ${txtNum(active.step.after[op.target][3])}).`
                : `${opText(op)}: plane R${SUB[op.target]} swings about the line it shares with R${SUB[op.source]}; points on both stay on it.`
              : op.type === 'scale'
                ? `${opText(op)}: multiplying an equation by a non-zero number leaves its plane exactly where it is.`
                : `${opText(op)}: swapping two equations just renames the planes.`
        } else note = 'Between steps: the solution set has not changed.'
      } else {
        tex = augTex(red.rref, finalSlot)
        note =
          sol.kind === 'unique'
            ? `RREF: x = ${txtNum(sol.point[0])}, y = ${txtNum(sol.point[1])}, z = ${txtNum(sol.point[2])} — three perpendicular walls through the solution.`
            : sol.kind === 'line'
              ? `RREF has a zero row (0 = 0): z is free, x and y follow — the solution line.`
              : 'RREF contains the row 0 = 1: the system is inconsistent.'
      }
      const data: SystemsData = {
        planes,
        hinge,
        pairs: t >= St.pairs.start ? ease.out(phase(t, St.pairs.start, St.pairs.start + 1.4)) : 0,
        solution: t >= St.solution.start ? ease.out(phase(t, St.solution.start, St.solution.start + 1)) : 0,
        red,
        anchor,
        kind: sol.kind,
      }
      return { values, tex, note, data }
    },
  }
}

export const linearSystems: Concept<SystemsData> = {
  id: 'linear-systems',
  title: 'Systems of equations as planes',
  category: 'Linear Algebra',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Transformation',
  objective: 'See a 3×3 linear system as three planes, classify its solution set (point, line or empty), and watch Gaussian elimination rotate the planes about their shared lines until RREF reveals the answer.',
  summary: 'Three glass planes, their pairwise intersection lines and the solution point or line; every row operation morphs a plane continuously while preserving the solution set, with the augmented matrix updating live.',
  formula: 'A\\mathbf x = \\mathbf b \\;\\longrightarrow\\; \\operatorname{rref}[A\\,|\\,\\mathbf b]',
  expected: [
    'The unique solution lies on all three planes at every moment of the elimination.',
    'Every point of the solution line satisfies all current equations during each morph.',
    'Row reduction ends in RREF with rank 3 (unique), rank 2 = rank [A|b] (line) or rank A < rank [A|b] (no solution).',
    'A row 0 = c ≠ 0 sends its plane to infinity; a row 0 = 0 makes its plane vanish.',
  ],
  related: ['vector-operations', 'matrix-3d', 'matrix-2d'],
  keywords: [
    'system of equations',
    'linear system',
    'simultaneous equations',
    'three equations',
    'planes',
    'intersection of planes',
    'gaussian elimination',
    'gauss jordan',
    'row reduction',
    'row operations',
    'rref',
    'echelon form',
    'augmented matrix',
    'rank',
    'unique solution',
    'infinitely many solutions',
    'no solution',
    'inconsistent',
    'free variable',
    'parametric line',
  ],
  params: [
    { key: 'case', label: 'Situation', min: 0, max: CASES.length - 1, step: 1, value: 0, options: [...CASES], group: 'System' },
    { key: 'px', label: 'Anchor point x', min: -2, max: 2, step: 0.5, value: 1, group: 'System' },
    { key: 'py', label: 'Anchor point y', min: -2, max: 2, step: 0.5, value: 0.5, group: 'System' },
    { key: 'pz', label: 'Anchor point z', min: -2, max: 2, step: 0.5, value: 1, group: 'System' },
    { key: 'gap', label: 'Inconsistency offset δ', min: 0.5, max: 3, step: 0.5, value: 1.5, group: 'System' },
  ],
  views: {
    default: { position: [7.4, 5.4, 9.2], target: [0, 0, 0] },
    wide: { position: [8.6, 6.6, 8.6], target: [0, -0.2, 0] },
    side: { position: [-9.4, 3.6, 6.2], target: [0, 0, 0] },
    top: { position: [0.3, 13, 0.6], target: [0, 0, 0] },
  },
  environment: { ground: -BOX - 0.14, radius: 6 },
  model: systemsModel,
  scene(kit) {
    const floor = plate(kit, BOX)
    floor.position.y = -BOX
    for (let i = -3; i <= 3; i++) {
      kit.line(LA.ghost, 1, { opacity: 0.5 }).set([S([i, -BOX, -BOX + 0.004]), S([i, BOX, -BOX + 0.004])])
      kit.line(LA.ghost, 1, { opacity: 0.5 }).set([S([-BOX, i, -BOX + 0.004]), S([BOX, i, -BOX + 0.004])])
    }
    const frame = kit.mat.metal('#4d5562', 0.5)
    for (let i = 0; i < 8; i++)
      for (const bit of [1, 2, 4]) {
        const j = i | bit
        if (j === i) continue
        const c = (k: number): Vec3 => [k & 1 ? BOX : -BOX, k & 2 ? BOX : -BOX, k & 4 ? BOX : -BOX]
        kit.rod(frame, 0.014).set(S(c(i)), S(c(j)))
      }
    kit.axes({ x: [-BOX, BOX + 0.4], y: [-BOX, BOX + 0.4], z: [-BOX, BOX + 0.4], math: true, radius: 0.014 })

    const mats = PLANE_COLORS.map((c) => kit.mat.fresh(c, { transparent: true, opacity: 0.3, roughness: 0.1, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, emissive: new THREE.Color(c), emissiveIntensity: 0 }))
    const polys = mats.map((m, i) => {
      const p = new Poly(kit, m, 8)
      p.mesh.name = 'plane' + i
      return p
    })
    const outlines = PLANE_COLORS.map((c) => kit.line(c, 2.2))
    const labels = PLANE_COLORS.map(() => kit.label('', { kind: 'label' }))
    const pairLines = [0, 1, 2].map((i) => {
      const r = kit.rod(kit.mat.plastic('#eef1f6', 0.3), 0.022)
      r.mesh.name = 'pair' + i
      return r
    })
    const hinge = kit.rod(kit.mat.glow(LA.yellow, 0.9), 0.04)
    hinge.mesh.name = 'hinge'
    const point = kit.sphere(0.13, kit.mat.plastic(LA.yellow, 0.15))
    point.name = 'solutionPoint'
    const halo = kit.sphere(0.24, kit.mat.glow(LA.yellow, 0.25))
    const solLine = kit.rod(kit.mat.plastic(LA.yellow, 0.2), 0.05)
    solLine.mesh.name = 'solutionLine'
    const solLabel = kit.label('', { kind: 'value' })
    let last: SystemsData | null = null
    polys.forEach((p, i) => kit.inspect(p.mesh, () => ({ name: `Plane ${i + 1}`, lines: last ? [eqText([...last.planes[i].n, last.planes[i].d] as Row), `normal ${txtVec(last.planes[i].n, 3)}`] : [] })))

    const pairIdx: [number, number][] = [
      [0, 1],
      [1, 2],
      [0, 2],
    ]
    const lineOf = (i: number, j: number, P: SystemsData['planes']) => {
      const a = P[i],
        b = P[j]
      if (a.opacity < 0.05 || b.opacity < 0.05) return null
      const u = cross3(a.n, b.n)
      const uu = dot3(u, u)
      if (uu < 1e-10) return null
      const p = scale3(add3(scale3(cross3(b.n, u), a.d), scale3(cross3(u, a.n), b.d)), 1 / uu)
      return clipLineBox(p, u, BOX)
    }
    return {
      update({ data }, _v, opts) {
        last = data
        const P = data.planes
        P.forEach((pl, k) => {
          const poly = pl.opacity > 0.01 ? clipPlaneBox(pl.n, pl.d, BOX) : []
          polys[k].set(poly.map((p) => S(p)))
          mats[k].opacity = 0.3 * pl.opacity
          mats[k].emissiveIntensity = 0.55 * pl.pulse
          outlines[k].set(poly.length >= 3 && pl.opacity > 0.3 ? [...poly, poly[0]].map((p) => S(p)) : [])
          if (poly.length >= 3) {
            // Label at the polygon vertex nearest the viewer side (+x, −y, +z) to keep labels apart.
            let best = poly[0]
            for (const p of poly) if (p[0] - p[1] + p[2] > best[0] - best[1] + best[2]) best = p
            const c = poly.reduce((s, p) => add3(s, scale3(p, 1 / poly.length)), [0, 0, 0] as Vec3)
            labels[k].set(pl.label).at(S(add3(scale3(c, 0.35), scale3(best, 0.65)))).show(pl.opacity > 0.5)
          } else labels[k].show(false)
        })
        pairIdx.forEach(([i, j], k) => {
          const seg = data.pairs > 0 ? lineOf(i, j, P) : null
          pairLines[k].mesh.visible = !!seg
          if (seg) pairLines[k].set(S(seg[0]), S(seg[1]), 0.022 * data.pairs)
        })
        const hs = data.hinge ? lineOf(data.hinge[0], data.hinge[1], P) : null
        hinge.mesh.visible = !!hs && opts.helpers
        if (hs) hinge.set(S(hs[0]), S(hs[1]))
        const sol = data.red.solution
        point.visible = halo.visible = sol.kind === 'unique' && data.solution > 0
        if (sol.kind === 'unique') {
          point.position.copy(S(sol.point))
          point.scale.setScalar(0.13 * Math.max(0.001, data.solution))
          halo.position.copy(S(sol.point))
          solLabel.set(txtVec(sol.point)).at(S(add3(sol.point, [0.35, -0.35, 0.4]))).show(data.solution > 0.6)
        }
        const ls = sol.kind === 'line' && data.solution > 0 ? clipLineBox(sol.point, sol.direction, BOX) : null
        solLine.mesh.visible = !!ls
        if (ls && sol.kind === 'line') {
          solLine.set(S(ls[0]), S(ls[1]), 0.05 * data.solution)
          // Label the lower end of the line, away from the equation overlay in the upper-left corner.
          const low = ls[0][2] <= ls[1][2] ? ls[0] : ls[1]
          solLabel.set(`p + s·${txtVec(sol.direction)}`).at(S(add3(low, [0, 0, 0.35]))).show(data.solution > 0.6)
        }
        if (sol.kind !== 'unique' && sol.kind !== 'line') solLabel.show(false)
      },
    }
  },
}

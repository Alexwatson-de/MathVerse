// @vitest-environment happy-dom
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { random } from '../../src/animations/timeline'
import { defaults, type Values } from '../../src/concepts/types'
import {
  applyOp,
  cof3,
  cross3,
  det2,
  det3,
  dot3,
  eig2,
  inv2,
  inv3,
  matmul2,
  matmul3,
  meshVolume,
  mul2,
  mul3,
  norm3,
  proj3,
  rank3,
  reduce,
  sub3,
  add3,
  texNum,
  transpose3,
  type Mat2,
  type Mat3,
  type Row,
  type Vec2,
  type Vec3,
} from '../../src/concepts/linear/la'
import { matrix2d, presetMatrix2, SQUARE, W2 } from '../../src/concepts/linear/matrix2d'
import { CUBE_TRIS, matrix3d, measuredVolume, presetMatrix3 } from '../../src/concepts/linear/matrix3d'
import { eigenvectors, lineAngle, powerIterates, presetMatrixEig, R0, RING } from '../../src/concepts/linear/eigen'
import { polygonArea, vectorFacts, vectorOperations } from '../../src/concepts/linear/vectors'
import { linearSystems, systemFor } from '../../src/concepts/linear/systems'
import { mount } from './harness'

const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}
const str = (frame: { values: { label: string; value: number | string }[] }, label: string) => String(frame.values.find((r) => r.label === label)?.value)
/** Scene (Y-up) to mathematical (z-up) coordinates. */
const M = (p: THREE.Vector3): Vec3 => [p.x, -p.z, p.y]
const close3 = (a: number[], b: number[], digits = 9) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits))
const rnd = (seed: number) => {
  const r = random(seed)
  return () => Math.round((r() * 6 - 3) * 10) / 10
}
/** Endpoints of every visible instance of an instanced unit cylinder, in math coordinates. */
function segments(mesh: THREE.InstancedMesh): [Vec3, Vec3][] {
  const out: [Vec3, Vec3][] = []
  const m = new THREE.Matrix4(),
    p = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    s = new THREE.Vector3()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m)
    m.decompose(p, q, s)
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q).multiplyScalar(s.y / 2)
    out.push([M(p.clone().sub(axis)), M(p.clone().add(axis))])
  }
  return out
}
const stageOf = (model: { stages: { id: string; start: number; end: number }[] }, id: string) => {
  const s = model.stages.find((x) => x.id === id)
  if (!s) throw Error(`no stage ${id}`)
  return s
}

describe('linear concepts: timeline budget', () => {
  const all = [matrix2d, matrix3d, eigenvectors, vectorOperations, linearSystems]
  it('every option of every concept runs 20–45 s in 5–8 stages', () => {
    for (const c of all) {
      const opt = c.params.find((p) => p.options)!
      for (let i = 0; i < opt.options!.length; i++) {
        const m = c.model({ ...defaults(c), [opt.key]: i })
        expect(m.duration, `${c.id} ${opt.options![i]}`).toBeGreaterThanOrEqual(20)
        expect(m.duration, `${c.id} ${opt.options![i]}`).toBeLessThanOrEqual(45)
        expect(m.stages.length).toBeGreaterThanOrEqual(5)
        expect(m.stages.length).toBeLessThanOrEqual(8)
        expect(c.category).toBe('Linear Algebra')
      }
    }
  })
})

describe('linear algebra core', () => {
  it('2×2 products, determinants and inverses', () => {
    const A: Mat2 = [2, 1, 0.5, 1.5]
    expect(mul2(A, [1, 0])).toEqual([2, 0.5])
    expect(mul2(A, [0, 1])).toEqual([1, 1.5])
    expect(det2(A)).toBeCloseTo(2.5, 12)
    close3(matmul2(A, inv2(A)!), [1, 0, 0, 1], 12)
    expect(inv2([1, 2, 2, 4])).toBeNull()
    expect(det2(matmul2(A, [0, -1, 1, 0]))).toBeCloseTo(det2(A), 12)
    // Singular presets report an exact zero, not floating-point round-off.
    for (const theta of [17, 30, 60, 135]) expect(det2(presetMatrix2({ ...defaults(matrix2d), preset: 4, theta }).A)).toBe(0)
  })

  it('3×3 determinant, cofactors, inverse and det(AB) = det A det B on random matrices', () => {
    const r = rnd(42)
    for (let k = 0; k < 40; k++) {
      const A = Array.from({ length: 9 }, r) as Mat3
      const B = Array.from({ length: 9 }, r) as Mat3
      expect(det3(matmul3(A, B))).toBeCloseTo(det3(A) * det3(B), 9)
      // Cofactor matrix C = det(A)·A⁻ᵀ, i.e. Aᵀ C = det(A)·I.
      close3(matmul3(transpose3(A), cof3(A)), [det3(A), 0, 0, 0, det3(A), 0, 0, 0, det3(A)], 9)
      const inv = inv3(A)
      if (Math.abs(det3(A)) > 1e-6) close3(matmul3(A, inv!), [1, 0, 0, 0, 1, 0, 0, 0, 1], 8)
      // Linearity of A x.
      const x: Vec3 = [r(), r(), r()],
        y: Vec3 = [r(), r(), r()]
      close3(mul3(A, add3(x, y)), add3(mul3(A, x), mul3(A, y)), 10)
    }
    expect(inv3([1, 2, 3, 2, 4, 6, 0, 1, 1])).toBeNull()
    expect(rank3([1, 2, 3, 2, 4, 6, 0, 1, 1])).toBe(2)
    expect(rank3([1, 1, 1, 2, 2, 2, 3, 3, 3])).toBe(1)
    // Signed volume of the transformed unit cube equals det.
    const A: Mat3 = [1.5, 0.4, 0.3, 0, 1.2, 0.5, 0.3, -0.2, 1]
    expect(meshVolume(CUBE_TRIS.flatMap((t) => t.flatMap((p) => mul3(A, p))))).toBeCloseTo(det3(A), 12)
    expect(measuredVolume([-1, 0, 0, 0, 1, 0, 0, 0, 1])).toBeCloseTo(1, 12)
  })

  it('formats exact fractions for KaTeX', () => {
    expect(texNum(0.5)).toBe('0.5')
    expect(texNum(5 / 6)).toBe('\\tfrac{5}{6}')
    expect(texNum(-7 / 3)).toBe('-\\tfrac{7}{3}')
    expect(texNum(4)).toBe('4')
    expect(texNum(Math.SQRT2, 3)).toBe('1.414')
  })
})

describe('eigenvalues and eigenvectors', () => {
  const check = (A: Mat2) => {
    const e = eig2(A)
    if (e.kind === 'complex') {
      // Complex pair: (A − λI)v = 0 with λ = re + i·im, v = cvec.
      const [[vr1, vi1], [vr2, vi2]] = e.cvec!
      const [a, b, c, d] = A
      const re = e.re,
        im = e.im
      // Row 1: (a − λ)v₁ + b v₂, row 2: c v₁ + (d − λ)v₂ (complex arithmetic).
      const r1 = [(a - re) * vr1 + im * vi1 + b * vr2, (a - re) * vi1 - im * vr1 + b * vi2]
      const r2 = [c * vr1 + (d - re) * vr2 + im * vi2, c * vi1 + (d - re) * vi2 - im * vr2]
      for (const x of [...r1, ...r2]) expect(Math.abs(x)).toBeLessThan(1e-9)
      expect(2 * re).toBeCloseTo(e.tr, 10)
      expect(re * re + im * im).toBeCloseTo(e.det, 9)
    } else {
      e.values.forEach((l, i) => {
        const v = e.vectors[i] ?? ([1, 0] as Vec2)
        const Av = mul2(A, v)
        expect(Math.hypot(Av[0] - l * v[0], Av[1] - l * v[1])).toBeLessThan(1e-9)
        expect(Math.hypot(v[0], v[1])).toBeCloseTo(1, 12)
      })
      if (e.kind === 'distinct') {
        expect(e.values[0] + e.values[1]).toBeCloseTo(e.tr, 10)
        expect(e.values[0] * e.values[1]).toBeCloseTo(e.det, 9)
        expect(Math.abs(e.values[0])).toBeGreaterThanOrEqual(Math.abs(e.values[1]))
      }
    }
    return e
  }

  it('default custom matrix [[2,1],[½,3/2]] has λ = 5/2 and 1 with v ∥ (2,1), (1,−1)', () => {
    const e = check([2, 1, 0.5, 1.5])
    expect(e.kind).toBe('distinct')
    expect(e.values[0]).toBeCloseTo(2.5, 12)
    expect(e.values[1]).toBeCloseTo(1, 12)
    expect(lineAngle(e.vectors[0], [2, 1])).toBeLessThan(1e-9)
    expect(lineAngle(e.vectors[1], [1, -1])).toBeLessThan(1e-9)
  })

  it('symmetric matrices have orthogonal eigenvectors', () => {
    const e = check([2, 1, 1, 2])
    expect(e.values).toEqual([3, 1])
    expect(Math.abs(e.vectors[0][0] * e.vectors[1][0] + e.vectors[0][1] * e.vectors[1][1])).toBeLessThan(1e-12)
  })

  it('repeated eigenvalues: defective shear vs scalar matrix', () => {
    const shear = check([1, 1, 0, 1])
    expect(shear.kind).toBe('repeated')
    expect(shear.values).toEqual([1])
    expect(lineAngle(shear.vectors[0], [1, 0])).toBeLessThan(1e-12)
    const scalar = check([1.5, 0, 0, 1.5])
    expect(scalar.kind).toBe('scalar')
    expect(scalar.vectors).toEqual([])
  })

  it('complex pair for rotation-scaling [[1,−1],[1,1]]: λ = 1 ± i', () => {
    const e = check([1, -1, 1, 1])
    expect(e.kind).toBe('complex')
    expect(e.re).toBeCloseTo(1, 12)
    expect(e.im).toBeCloseTo(1, 12)
    // A pure rotation also has no real eigenvectors.
    expect(check([0, -1, 1, 0]).kind).toBe('complex')
  })

  it('negative eigenvalue preset: λ = 3/2 and −1', () => {
    const e = check(presetMatrixEig({ preset: 5 } as Values).A)
    expect(e.values[0]).toBeCloseTo(1.5, 12)
    expect(e.values[1]).toBeCloseTo(-1, 12)
  })

  it('A v = λ v on 300 random matrices (every kind)', () => {
    const r = rnd(7)
    const kinds = new Set<string>()
    for (let k = 0; k < 300; k++) kinds.add(check([r(), r(), r(), r()]).kind)
    expect(kinds.has('distinct') && kinds.has('complex')).toBe(true)
  })

  it('power iteration converges to the dominant eigen-line with growth → |λ₁|', () => {
    const A: Mat2 = [2, 1, 0.5, 1.5]
    const v0: Vec2 = [Math.cos((100 * Math.PI) / 180), Math.sin((100 * Math.PI) / 180)]
    const { dirs, growth } = powerIterates(A, v0)
    const e = eig2(A)
    const err = dirs.map((d) => lineAngle(d, e.vectors[0]))
    for (let i = 1; i < err.length; i++) expect(err[i]).toBeLessThan(err[i - 1])
    expect((err.at(-1)! * 180) / Math.PI).toBeLessThan(1)
    expect(growth.at(-1)!).toBeCloseTo(2.5, 2)
  })
})

describe('vector operations', () => {
  const r = rnd(99)
  it('cross product is orthogonal, anti-commutative and |a×b| = parallelogram area', () => {
    for (let k = 0; k < 60; k++) {
      const a: Vec3 = [r(), r(), r()],
        b: Vec3 = [r(), r(), r()]
      const c = cross3(a, b)
      expect(dot3(c, a)).toBeCloseTo(0, 10)
      expect(dot3(c, b)).toBeCloseTo(0, 10)
      close3(cross3(b, a), c.map((x) => -x), 12)
      expect(norm3(c)).toBeCloseTo(polygonArea([[0, 0, 0], a, add3(a, b), b]), 9)
      // Lagrange identity |a×b|² + (a·b)² = |a|²|b|².
      expect(norm3(c) ** 2 + dot3(a, b) ** 2).toBeCloseTo(norm3(a) ** 2 * norm3(b) ** 2, 8)
      // Right-handedness: det[a b a×b] = |a×b|² ≥ 0.
      expect(det3([a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]])).toBeCloseTo(norm3(c) ** 2, 8)
    }
  })

  it('dot product and projection identities', () => {
    for (let k = 0; k < 60; k++) {
      const a: Vec3 = [r(), r(), r()],
        b: Vec3 = [r(), r(), r()]
      const F = vectorFacts(a, b)
      if (F.nb < 1e-9 || F.na < 1e-9) continue
      expect(F.dot).toBeCloseTo(F.na * F.nb * Math.cos(F.theta), 9)
      const P = proj3(a, b)!
      close3(add3(P, F.perp!), a, 12)
      expect(dot3(F.perp!, b)).toBeCloseTo(0, 10)
      expect(norm3(cross3(P, b))).toBeCloseTo(0, 10)
      expect(norm3(P)).toBeCloseTo(Math.abs(F.dot) / F.nb, 10)
    }
  })

  const run = (op: number, extra: Values = {}) => {
    const v: Values = { ...defaults(vectorOperations), op, ...extra }
    const s = mount(vectorOperations, v)
    s.update(s.model.duration)
    return { s, a: [v.ax, v.ay, v.az] as Vec3, b: [v.bx, v.by, v.bz] as Vec3 }
  }

  it('addition: tip-to-tail copy and resultant both end at a + b', () => {
    const { s, a, b } = run(0)
    close3(M(s.at('tip-r')), add3(a, b))
    close3(M(s.at('tip-b2')), add3(a, b))
    close3(M(s.at('tip-a2')), add3(a, b))
    expect(str(s.frame, 'a + b')).toBe('(2.6, 2.7, 2)')
    s.dispose()
  })

  it('subtraction: a − b placed at the tip of b ends at the tip of a', () => {
    const { s, a, b } = run(1)
    close3(M(s.at('tip-r')), sub3(a, b))
    close3(M(s.at('tip-r2')), a)
    expect(num(s.frame, '|a − b| (distance)')).toBeCloseTo(norm3(sub3(a, b)), 12)
    s.dispose()
  })

  it('dot product: projection foot on b, drop line perpendicular to b', () => {
    const { s, a, b } = run(2, { bx: -1.5 })
    const P = proj3(a, b)!
    close3(M(s.at('tip-r')), P)
    const drop = s.frame.data.dashed[1]
    expect(dot3(sub3(drop[0], drop[1]), b)).toBeCloseTo(0, 10)
    expect(num(s.frame, 'a·b')).toBeCloseTo(dot3(a, b), 12)
    expect(s.frame.data.face!.color).toBe(dot3(a, b) >= 0 ? '#4ce7c2' : '#ff779e')
    s.dispose()
  })

  it('cross product: arrow is a × b and the drawn face area equals |a × b|', () => {
    const { s, a, b } = run(3)
    const c = cross3(a, b)
    close3(M(s.at('tip-r')), c)
    // Measure the glass face from its rendered vertices.
    const pos = (s.get('face') as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute
    const pts = [0, 1, 2, 3].map((i) => M(new THREE.Vector3().fromBufferAttribute(pos, i)))
    expect(polygonArea(pts)).toBeCloseTo(norm3(c), 6)
    expect(num(s.frame, 'Face area (measured)')).toBeCloseTo(norm3(c), 9)
    expect(s.frame.values.find((x) => x.label === 'Face area (measured)')!.kind).toBe('measured')
    s.dispose()
  })

  it('projection: perpendicular part runs from the foot to a; unit vectors end on the sphere', () => {
    const { s, a, b } = run(4)
    const P = proj3(a, b)!
    close3(M(s.at('tip-r')), P)
    close3(M(s.at('tip-x')), a)
    s.dispose()
    const u = run(5)
    expect(norm3(M(u.s.at('tip-u')))).toBeCloseTo(1, 9)
    expect(norm3(M(u.s.at('tip-ub')))).toBeCloseTo(1, 9)
    u.s.dispose()
  })
})

describe('Gaussian elimination', () => {
  const sys = (c: number, extra: Values = {}) => systemFor({ ...defaults(linearSystems), case: c, ...extra })
  const satisfies = (rows: Row[], p: Vec3) => rows.every((r) => Math.abs(r[0] * p[0] + r[1] * p[1] + r[2] * p[2] - r[3]) < 1e-9)
  const isRref = (R: Row[], pivots: number[]) => {
    pivots.forEach((c, i) => {
      expect(R[i][c]).toBeCloseTo(1, 12)
      R.forEach((row, k) => k !== i && c < 3 && expect(row[c]).toBeCloseTo(0, 12))
    })
  }

  it('unique: RREF = [I | p], rank 3, the point lies on all three planes', () => {
    const { rows, anchor } = sys(0)
    const red = reduce(rows)
    expect(red.rank).toBe(3)
    expect(red.rankAug).toBe(3)
    expect(red.solution.kind).toBe('unique')
    if (red.solution.kind === 'unique') close3(red.solution.point, anchor, 12)
    red.rref.forEach((r, i) => close3(r.slice(0, 3), [0, 1, 2].map((j) => (i === j ? 1 : 0)), 12))
    expect(satisfies(rows, anchor)).toBe(true)
    isRref(red.rref, red.pivots)
    for (const s of red.steps) expect(applyOp(s.before, s.op)).toEqual(s.after)
  })

  it('infinitely many: rank 2 = rank [A|b], parametric line on all planes', () => {
    const { rows } = sys(1, { px: -1, py: 2, pz: 0.5 })
    const red = reduce(rows)
    expect([red.rank, red.rankAug]).toEqual([2, 2])
    expect(red.solution.kind).toBe('line')
    if (red.solution.kind !== 'line') return
    const { point, direction } = red.solution
    expect(norm3(cross3(direction, [3, -1, -2]))).toBeLessThan(1e-12)
    for (const s of [-2, -0.3, 0, 1.7]) expect(satisfies(rows, add3(point, direction.map((x) => x * s) as Vec3))).toBe(true)
    isRref(red.rref, red.pivots)
    expect(red.rref[2]).toEqual([0, 0, 0, 0])
  })

  it('inconsistent prism and parallel planes: rank A = 2 < rank [A|b] = 3, row 0 = 1', () => {
    for (const c of [2, 3]) {
      const red = reduce(sys(c).rows)
      expect([red.rank, red.rankAug]).toEqual([2, 3])
      expect(red.solution.kind).toBe('none')
      expect(red.rref.some((r) => r[0] === 0 && r[1] === 0 && r[2] === 0 && Math.abs(r[3] - 1) < 1e-12)).toBe(true)
    }
    // Parallel planes need a row swap (zero pivot).
    expect(reduce(sys(3).rows).steps.some((s) => s.op.type === 'swap')).toBe(true)
  })

  it('random systems: unique solutions satisfy Ax = b and ranks agree with det', () => {
    const r = rnd(5)
    for (let k = 0; k < 80; k++) {
      const A = Array.from({ length: 9 }, r) as Mat3
      const b: Vec3 = [r(), r(), r()]
      const rows: Row[] = [0, 1, 2].map((i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2], b[i]])
      const red = reduce(rows)
      if (Math.abs(det3(A)) > 1e-6) {
        expect(red.rank).toBe(3)
        if (red.solution.kind === 'unique') close3(mul3(A, red.solution.point), b, 8)
        else throw Error('expected unique')
      } else expect(red.rank).toBeLessThan(3)
      isRref(red.rref, red.pivots)
    }
  })

  for (const c of [0, 1, 2, 3])
    it(`case ${c}: every morphing plane keeps the solution set and its drawn polygon lies on its plane`, () => {
      const s = mount(linearSystems, { ...defaults(linearSystems), case: c })
      const sol = s.model.at(0).data.red.solution
      const pts: Vec3[] = sol.kind === 'unique' ? [sol.point] : sol.kind === 'line' ? [sol.point, add3(sol.point, sol.direction)] : []
      const fw = stageOf(s.model, 'forward'),
        end = s.model.duration
      for (let k = 0; k <= 80; k++) {
        const t = fw.start + ((end - fw.start) * k) / 80
        const f = s.update(t)
        f.data.planes.forEach((pl, i) => {
          if (norm3(pl.n) > 1e-9) for (const p of pts) expect(Math.abs(dot3(pl.n, p) - pl.d)).toBeLessThan(1e-9)
          const mesh = s.get('plane' + i) as THREE.Mesh
          if (!mesh.visible) return
          const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
          for (let v = 0; v < pos.count; v++) expect(dot3(pl.n, M(new THREE.Vector3().fromBufferAttribute(pos, v))) - pl.d).toBeCloseTo(0, 6)
        })
        if (pts.length) expect(num(f, 'Max residual')).toBeLessThan(1e-9)
      }
      // Final state: unique → planes x = x₀, y = y₀, z = z₀; solution sphere at the point.
      const f = s.update(end)
      if (sol.kind === 'unique') {
        const normals = f.data.planes.map((p) => p.n.map((x) => Math.abs(x) / norm3(p.n)))
        expect(normals.map((n) => n.indexOf(1)).sort()).toEqual([0, 1, 2])
        close3(M(s.at('solutionPoint')), sol.point, 9)
      }
      if (sol.kind === 'none') expect(f.data.planes.filter((p) => p.opacity > 0).length).toBe(2)
      s.dispose()
    })
})

describe('matrix-2d scene geometry', () => {
  const cases: [string, Values][] = [
    ['custom', {}],
    ['shear', { preset: 0, k: 1.5 }],
    ['rotation', { preset: 1, theta: 120 }],
    ['scaling', { preset: 2, k: -1.5, m: 0.6 }],
    ['reflection', { preset: 3, theta: 60 }],
    ['projection', { preset: 4, theta: 30 }],
  ]
  for (const [name, extra] of cases)
    it(`${name}: basis tips land on the columns, grid lines are images of grid lines, measured area = |det|`, () => {
      const v = { ...defaults(matrix2d), ...extra }
      const { A } = presetMatrix2(v)
      const s = mount(matrix2d, v)
      s.update(s.model.duration)
      const ti = M(s.at('tipI')),
        tj = M(s.at('tipJ'))
      expect(ti[0]).toBeCloseTo(A[0], 9)
      expect(ti[1]).toBeCloseTo(A[2], 9)
      expect(tj[0]).toBeCloseTo(A[1], 9)
      expect(tj[1]).toBeCloseTo(A[3], 9)
      const det = det2(A)
      const inv = inv2(A)
      const grid = segments(s.get('grid') as THREE.InstancedMesh)
      expect(grid.length).toBeGreaterThan(0)
      for (const [p, q] of grid) {
        for (const e of [p, q]) {
          expect(Math.abs(e[0])).toBeLessThanOrEqual(W2 + 1e-6)
          expect(Math.abs(e[1])).toBeLessThanOrEqual(W2 + 1e-6)
        }
        if (inv) {
          // Preimages of both endpoints share an integer x or an integer y: the segment is the image of a grid line.
          const a = mul2(inv, [p[0], p[1]]),
            b = mul2(inv, [q[0], q[1]])
          const onX = Math.abs(a[0] - Math.round(a[0])) < 1e-6 && Math.abs(a[0] - b[0]) < 1e-6
          const onY = Math.abs(a[1] - Math.round(a[1])) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6
          expect(onX || onY).toBe(true)
        } else {
          // Singular: every grid line lands on the column space.
          const col: Vec2 = Math.hypot(A[0], A[2]) > 1e-9 ? [A[0], A[2]] : [A[1], A[3]]
          expect(Math.abs(p[0] * col[1] - p[1] * col[0])).toBeLessThan(1e-6)
        }
      }
      // Measure the drawn square: its distinct vertex footprint in the plane.
      const pos = (s.get('unitSquare') as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute
      const corners = SQUARE.map((c) => mul2(A, c))
      const seen: Vec2[] = []
      for (let i = 0; i < pos.count; i++) {
        const m = M(new THREE.Vector3().fromBufferAttribute(pos, i))
        expect(corners.some((c) => Math.hypot(c[0] - m[0], c[1] - m[1]) < 1e-6)).toBe(true)
        if (!seen.some((c) => Math.hypot(c[0] - m[0], c[1] - m[1]) < 1e-9)) seen.push([m[0], m[1]])
      }
      expect(num(s.frame, 'Measured area')).toBeCloseTo(Math.abs(det), 9)
      expect(s.frame.values.find((x) => x.label === 'Measured area')!.kind).toBe('measured')
      s.dispose()
    })

  it('rotation preset interpolates the angle: det M(t) = 1 throughout', () => {
    const m = matrix2d.model({ ...defaults(matrix2d), preset: 1, theta: 150 })
    for (let k = 0; k <= 40; k++) expect(num(m.at((m.duration * k) / 40), 'det M(t)')).toBeCloseTo(1, 12)
  })

  it('reflection: det passes through 0 and the slab turns over (bottom face on top)', () => {
    const v = { ...defaults(matrix2d), preset: 3, theta: 30 }
    const s = mount(matrix2d, v)
    const tr = stageOf(s.model, 'transform')
    const dets = Array.from({ length: 61 }, (_, k) => num(s.model.at(tr.start + ((tr.end - tr.start) * k) / 60), 'det M(t)'))
    expect(Math.min(...dets.map(Math.abs))).toBeLessThan(0.05)
    expect(dets[0]).toBeCloseTo(1, 9)
    expect(dets.at(-1)!).toBeCloseTo(-1, 9)
    const g = (s.get('unitSquare') as THREE.Mesh).geometry
    s.update(0.5)
    const pos0 = g.getAttribute('position') as THREE.BufferAttribute
    const topY0 = pos0.getY(0),
      botY0 = pos0.getY(3)
    expect(topY0).toBeGreaterThan(botY0)
    s.update(s.model.duration)
    const pos1 = g.getAttribute('position') as THREE.BufferAttribute
    // Vertex 0 belongs to the original top cap, vertex 3 to the bottom cap.
    expect(pos1.getY(0)).toBeLessThan(pos1.getY(3))
    expect(str(s.frame, 'Orientation')).toMatch(/reversed/)
    s.dispose()
  })
})

describe('matrix-3d scene geometry', () => {
  const cases: [string, Values][] = [
    ['custom', {}],
    ['rotation z', { preset: 0, theta: 75 }],
    ['rotation x', { preset: 1, theta: -120 }],
    ['scaling', { preset: 2 }],
    ['reflection', { preset: 3 }],
    ['shear', { preset: 4 }],
  ]
  for (const [name, extra] of cases)
    it(`${name}: tips = columns, cube mesh volume = det M(t), lattice bars on lattice lines`, () => {
      const v = { ...defaults(matrix3d), ...extra }
      const { A, rotation } = presetMatrix3(v)
      const s = mount(matrix3d, v)
      const tr = stageOf(s.model, 'transform')
      for (const t of [tr.start + 1, (tr.start + tr.end) / 2, s.model.duration]) {
        const f = s.update(t)
        const Mt = f.data.M
        const pos = (s.get('unitCube') as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute
        const math: number[] = []
        for (let i = 0; i < pos.count; i++) math.push(...M(new THREE.Vector3().fromBufferAttribute(pos, i)))
        expect(meshVolume(math)).toBeCloseTo(det3(Mt), 6)
        expect(num(f, 'Measured volume')).toBeCloseTo(Math.abs(det3(Mt)), 9)
        if (rotation) expect(det3(Mt)).toBeCloseTo(1, 12)
      }
      ;['tipI', 'tipJ', 'tipK'].forEach((n, j) => close3(M(s.at(n)), [A[j], A[3 + j], A[6 + j]], 9))
      const inv = inv3(A)
      if (inv)
        for (const [p, q] of segments(s.get('latticeBars') as THREE.InstancedMesh)) {
          const a = mul3(inv, p),
            b = mul3(inv, q)
          // Both preimages are lattice points of [−1, 1]³ differing in one coordinate by 2.
          for (const x of [...a, ...b]) expect(Math.abs(x - Math.round(x))).toBeLessThan(1e-6)
          expect(norm3(sub3(a, b))).toBeCloseTo(2, 6)
        }
      expect(str(s.frame, 'Handedness')).toBe(det3(A) > 0 ? 'right-handed' : 'left-handed')
      s.dispose()
    })
})

describe('eigenvectors scene geometry', () => {
  it('ring tips land at A·vᵢ and eigen-arrows never leave their lines', () => {
    for (const preset of [0, 1, 2, 5]) {
      const v = { ...defaults(eigenvectors), preset }
      const { A } = presetMatrixEig(v)
      const e = eig2(A)
      const s = mount(eigenvectors, v)
      const tr = stageOf(s.model, 'transform')
      const f = s.update(tr.end)
      for (let i = 0; i < RING; i++) {
        const a = (i * 2 * Math.PI) / RING
        const w = mul2(A, [R0 * Math.cos(a), R0 * Math.sin(a)])
        const p = M(s.at('ringTip' + i))
        expect(p[0]).toBeCloseTo(w[0], 9)
        expect(p[1]).toBeCloseTo(w[1], 9)
      }
      expect(f.data.u).toBe(1)
      const st = stageOf(s.model, 'stretch')
      for (let k = 0; k <= 20; k++) {
        const fr = s.update(st.start + ((st.end - st.start) * k) / 20)
        e.vectors.forEach((ev, i) => {
          const p = M(s.at('eigenTip' + (i + 1)))
          expect(Math.abs(p[0] * ev[1] - p[1] * ev[0])).toBeLessThan(1e-9)
          const factor = 1 - fr.data.u + fr.data.u * e.values[i]
          expect(p[0] * ev[0] + p[1] * ev[1]).toBeCloseTo(R0 * factor, 9)
        })
      }
      s.dispose()
    }
  })

  it('complex case shows no eigen-lines and no real roots on the polynomial panel', () => {
    const s = mount(eigenvectors, { ...defaults(eigenvectors), preset: 3 })
    const pol = stageOf(s.model, 'polynomial')
    s.update(pol.end - 0.1)
    expect(s.get('eigenArrow1').visible).toBe(false)
    expect(s.get('root1').visible).toBe(false)
    expect(str(s.frame, 'Eigenvalues')).toBe('1 ± 1i')
    s.dispose()
    const d = mount(eigenvectors, defaults(eigenvectors))
    d.update(stageOf(d.model, 'polynomial').end - 0.1)
    expect(d.get('root1').visible).toBe(true)
    expect(d.get('root2').visible).toBe(true)
    d.dispose()
  })

  it('power-iteration stage reports a shrinking angle to the dominant line', () => {
    const m = eigenvectors.model(defaults(eigenvectors))
    const p = stageOf(m, 'power')
    const angles: number[] = []
    for (let t = p.start + 1.05; t < p.end - 0.3; t += 0.85) angles.push(num(m.at(t), 'Angle to v₁ line'))
    for (let i = 1; i < angles.length; i++) expect(angles[i]).toBeLessThan(angles[i - 1])
    expect(angles.at(-1)!).toBeLessThan(1)
  })
})

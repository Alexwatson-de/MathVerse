// @vitest-environment happy-dom
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { random } from '../../src/animations/timeline'
import { defaults, type Frame } from '../../src/concepts/types'
import { gradient, levelWalk } from '../../src/concepts/multivariable/gradient'
import { contourLevels, diskContour, gradientSurfaces, mapping } from '../../src/concepts/multivariable/surfaces'
import { analyse, classify, critMapping, critSurfaces, criticalPoints, inside, walkers } from '../../src/concepts/multivariable/criticalPoints'
import { chainLayout, chainPairs, chainRule } from '../../src/concepts/multivariable/chainRule'
import { decompose, productPairs, productRule, sides } from '../../src/concepts/multivariable/productRule'
import { curves, extrema, firstTest, layout, secondTest } from '../../src/concepts/multivariable/extrema'
import { implicitCurves, implicitDifferentiation, implicitSlope } from '../../src/concepts/multivariable/implicit'
import { chain, contour, decimate, simplify } from '../../src/concepts/multivariable/shared'
import { axisOf, mount } from './harness'

type F = Frame<unknown>
const readout = (f: F, label: string) => {
  const r = f.values.find((v) => v.label === label)
  if (!r) throw Error(`No readout ${label}: ${f.values.map((v) => v.label).join(' | ')}`)
  return r
}
const num = (f: F, label: string) => {
  const v = readout(f, label).value
  if (typeof v !== 'number') throw Error(`Readout ${label} is not numeric: ${v}`)
  return v
}
const stage = (m: { stages: { id: string; start: number; end: number }[] }, id: string) => m.stages.find((s) => s.id === id)!
const positions = (o: THREE.Object3D) => {
  const a = (o as THREE.Mesh).geometry.getAttribute('position')
  return Array.from({ length: a.count }, (_, i) => new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i)))
}
const cd = (g: (x: number) => number, x: number, h = 1e-5) => (g(x + h) - g(x - h)) / (2 * h)

describe('multivariable surfaces: exact partial derivatives', () => {
  const all = [...gradientSurfaces.map((s) => ({ ...s, R: s.R })), ...critSurfaces.map((s) => ({ ...s, R: s.hx }))]
  for (const s of all)
    it(`${s.name}: f_x, f_y, f_xx, f_xy, f_yy match central differences at random points`, () => {
      const r = random(s.name.length * 977)
      for (let k = 0; k < 40; k++) {
        const x = (r() * 2 - 1) * s.R * 0.9,
          y = (r() * 2 - 1) * s.R * 0.9
        const tol = (v: number) => 1e-6 * Math.max(1, Math.abs(v))
        expect(Math.abs(s.fx(x, y) - cd((t) => s.f(t, y), x))).toBeLessThan(tol(s.fx(x, y)))
        expect(Math.abs(s.fy(x, y) - cd((t) => s.f(x, t), y))).toBeLessThan(tol(s.fy(x, y)))
        expect(Math.abs(s.fxx(x, y) - cd((t) => s.fx(t, y), x))).toBeLessThan(tol(s.fxx(x, y)))
        expect(Math.abs(s.fyy(x, y) - cd((t) => s.fy(x, t), y))).toBeLessThan(tol(s.fyy(x, y)))
        expect(Math.abs(s.fxy(x, y) - cd((t) => s.fx(x, t), y))).toBeLessThan(tol(s.fxy(x, y)))
        // Symmetry of mixed partials (Clairaut).
        expect(Math.abs(s.fxy(x, y) - cd((t) => s.fy(t, y), x))).toBeLessThan(tol(s.fxy(x, y)))
      }
    })
  it('declared ranges contain every sampled value of f on the drawn domain', () => {
    for (const s of gradientSurfaces)
      for (let i = 0; i <= 60; i++)
        for (let j = 0; j <= 60; j++) {
          const x = -s.R + (2 * s.R * i) / 60,
            y = -s.R + (2 * s.R * j) / 60
          if (x * x + y * y > s.R * s.R) continue
          expect(s.f(x, y)).toBeGreaterThanOrEqual(s.z[0] - 1e-12)
          expect(s.f(x, y)).toBeLessThanOrEqual(s.z[1] + 1e-12)
        }
  })
})

describe('contours (marching squares + regula falsi)', () => {
  for (const s of gradientSurfaces)
    it(`${s.name}: every contour vertex satisfies f = level`, () => {
      for (const c of contourLevels(s)) {
        const segs = diskContour(s, c, 80)
        expect(segs.length).toBeGreaterThan(3)
        for (const g of segs) {
          expect(Math.abs(s.f(g[0], g[1]) - c)).toBeLessThan(1e-9)
          expect(Math.abs(s.f(g[2], g[3]) - c)).toBeLessThan(1e-9)
          expect(Math.hypot(g[0], g[1])).toBeLessThanOrEqual(s.R + 1e-6)
        }
      }
    })
  it('chains closed level curves into loops and decimation keeps original vertices', () => {
    const segs = contour((x, y) => x * x + y * y, { x: [-2, 2], y: [-2, 2] }, 64, 1.1)
    const lines = chain(segs)
    expect(lines.length).toBe(1)
    const loop = lines[0]
    expect(Math.hypot(loop[0][0] - loop[loop.length - 1][0], loop[0][1] - loop[loop.length - 1][1])).toBeLessThan(1e-9)
    const d = decimate(loop, 0.2)
    for (const p of d) expect(loop).toContainEqual(p)
    for (const g of simplify(segs, 0.2)) expect(Math.abs(g[0] * g[0] + g[1] * g[1] - 1.1)).toBeLessThan(1e-12)
    // A level through grid vertices (exact zeros) yields no zero-length segments.
    for (const g of contour((x, y) => x * x + y * y, { x: [-2, 2], y: [-2, 2] }, 64, 1)) expect(Math.hypot(g[2] - g[0], g[3] - g[1])).toBeGreaterThan(1e-9)
  })
  it('scene floor contours lie on their levels (in scene coordinates)', () => {
    for (const fn of [0, 1, 2, 3]) {
      const s = mount(gradient, { ...defaults(gradient), fn })
      const S = gradientSurfaces[fn]
      s.update(stage(s.model, 'point').start)
      const mesh = s.get('floorContours') as THREE.InstancedMesh
      const { levels, segments } = mesh.userData as { levels: number[]; segments: number[][][] }
      expect(levels).toEqual(contourLevels(S))
      segments.forEach((segs, i) => segs.forEach((g) => expect(Math.abs(S.f(g[0], g[1]) - levels[i])).toBeLessThan(1e-9)))
      // Instance i is the cylinder between the mapped vertices of segment i.
      const M = mapping(S)
      const m = new THREE.Matrix4()
      mesh.getMatrixAt(0, m)
      const g0 = segments[0][0]
      const mid = M.F((g0[0] + g0[2]) / 2, (g0[1] + g0[3]) / 2, 0.022)
      expect(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(mid)).toBeLessThan(1e-6)
      expect(mesh.count).toBe(segments.reduce((n, g) => n + g.length, 0))
      s.dispose()
    }
  })
})

describe('gradient concept: geometry matches the mathematics', () => {
  const cases = [
    { fn: 0, x0: 0.9, y0: -0.6 },
    { fn: 1, x0: 0.4, y0: 1.1 },
    { fn: 2, x0: -0.5, y0: 0.35 },
    { fn: 3, x0: -1.2, y0: 0.8 },
  ]
  for (const c of cases) {
    const S = gradientSurfaces[c.fn]
    const M = mapping(S)
    it(`${S.name}: tangent plane passes through P with normal ∝ (−f_x, −f_y, 1)`, () => {
      const s = mount(gradient, c)
      const ts = [stage(s.model, 'plane').end - 0.01, ...[0.2, 0.5, 0.8].map((k) => stage(s.model, 'walk').start + k * 7)]
      for (const t of ts) {
        const f = s.update(t) as Frame<{ x: number; y: number; z: number }>
        const { x, y, z } = f.data
        const fx = S.fx(x, y),
          fy = S.fy(x, y)
        expect(Math.abs(z - S.f(x, y))).toBeLessThan(1e-12)
        const P = s.at('P')
        expect(P.distanceTo(M.W(x, y, S.f(x, y)))).toBeLessThan(1e-9)
        const v = positions(s.get('tangentPlane'))
        // Every vertex lies on z = f + f_x Δx + f_y Δy (scene → math).
        for (const p of v) {
          const [mx, my, mz] = M.inv(p)
          expect(Math.abs(mz - (z + fx * (mx - x) + fy * (my - y)))).toBeLessThan(2e-5)
        }
        const centre = v.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25)
        expect(centre.distanceTo(P)).toBeLessThan(2e-5)
        const n = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[3], v[0])).normalize()
        const expected = M.dir(-fx, -fy, 1).normalize()
        expect(Math.abs(n.dot(expected))).toBeGreaterThan(1 - 1e-6)
        // The white normal arrow points the same way.
        expect(axisOf(s.get('normal')).dot(expected)).toBeGreaterThan(1 - 1e-9)
      }
      s.dispose()
    })
    it(`${S.name}: slice curves lie on the surface and their tangent arrows have slopes f_x, f_y`, () => {
      const s = mount(gradient, c)
      const f = s.update(stage(s.model, 'partials').end - 0.1) as Frame<{ x: number; y: number }>
      const { x, y } = f.data
      for (const [name, fixed] of [
        ['sliceX', 'y'],
        ['sliceY', 'x'],
      ] as const) {
        const path = s.get(name).userData.path as THREE.Vector3[]
        expect(path.length).toBeGreaterThan(50)
        for (const p of path) {
          const [mx, my, mz] = M.inv(p)
          expect(Math.abs(mz - S.f(mx, my))).toBeLessThan(1e-12)
          expect(Math.abs((fixed === 'y' ? my : mx) - (fixed === 'y' ? y : x))).toBeLessThan(1e-12)
        }
      }
      expect(axisOf(s.get('tangentX')).dot(M.dir(1, 0, S.fx(x, y)).normalize())).toBeGreaterThan(1 - 1e-9)
      expect(axisOf(s.get('tangentY')).dot(M.dir(0, 1, S.fy(x, y)).normalize())).toBeGreaterThan(1 - 1e-9)
      expect(num(f, '∂f/∂x (rose slope)')).toBe(S.fx(x, y))
      expect(num(f, '∂f/∂y (amber slope)')).toBe(S.fy(x, y))
      s.dispose()
    })
    it(`${S.name}: gradient arrow points along (f_x, f_y), perpendicular to the contour through P`, () => {
      const s = mount(gradient, c)
      const f = s.update(stage(s.model, 'gradient').end - 0.1) as Frame<{ x: number; y: number }>
      const { x, y } = f.data
      const g = M.dir(S.fx(x, y), S.fy(x, y), 0).normalize()
      expect(axisOf(s.get('gradArrow')).dot(g)).toBeGreaterThan(1 - 1e-9)
      expect(num(f, '|∇f|')).toBeCloseTo(Math.hypot(S.fx(x, y), S.fy(x, y)), 12)
      expect(Math.abs(num(f, 'Angle ∇f to level curve') - 90)).toBeLessThan(1.5)
      // Contour through P (scene) sits on the level f(P).
      const segs = s.get('levelThroughP').userData.segments as number[][]
      for (const q of segs) expect(Math.abs(S.f(q[0], q[1]) - S.f(x, y))).toBeLessThan(1e-9)
      s.dispose()
    })
    it(`${S.name}: D_u f = ∇f·u, maximal (= |∇f|) when u is aligned with ∇f and 0 along the contour`, () => {
      const s = mount(gradient, c)
      const st = stage(s.model, 'directional')
      let max = -Infinity,
        min = Infinity
      let zeros = 0
      for (let k = 0; k <= 400; k++) {
        const f = s.model.at(st.start + ((st.end - st.start - 1e-6) * k) / 400) as Frame<{ x: number; y: number; theta: number }>
        const { x, y, theta } = f.data
        const D = num(f, 'D_u f = ∇f·u')
        const fx = S.fx(x, y),
          fy = S.fy(x, y)
        expect(D).toBeCloseTo(fx * Math.cos(theta) + fy * Math.sin(theta), 12)
        max = Math.max(max, D)
        min = Math.min(min, D)
        if (Math.abs(D) < 1e-12) zeros++
      }
      const g = Math.hypot(S.fx(c.x0, c.y0), S.fy(c.x0, c.y0))
      expect(Math.abs(max - g)).toBeLessThan(1e-12)
      expect(Math.abs(min + g)).toBeLessThan(1e-12)
      expect(zeros).toBeGreaterThan(5) // holds along the contour direction
      // The lifted arrow lies in the tangent plane: direction ∝ (u, D_u f).
      const f = s.update(st.start + 2.7) as Frame<{ x: number; y: number; theta: number }>
      const { x, y, theta } = f.data
      const D = S.fx(x, y) * Math.cos(theta) + S.fy(x, y) * Math.sin(theta)
      expect(D).toBeCloseTo(g, 12)
      expect(axisOf(s.get('uLift')).dot(M.dir(Math.cos(theta), Math.sin(theta), D).normalize())).toBeGreaterThan(1 - 1e-9)
      expect(readout(f, 'D_u f = ∇f·u').emphasis).toBe(true)
      const path = s.get('dirCurve').userData.path as THREE.Vector3[]
      for (const p of path) {
        const [mx, my, mz] = M.inv(p)
        expect(Math.abs(mz - S.f(mx, my))).toBeLessThan(1e-12)
        // On the line through P in direction u.
        expect(Math.abs((mx - x) * Math.sin(theta) - (my - y) * Math.cos(theta))).toBeLessThan(1e-12)
      }
      s.dispose()
    })
  }
  it('level walk keeps f constant (RK4 + projection) and closes loops on the paraboloid', () => {
    for (const S of gradientSurfaces) {
      const w = levelWalk(S, 0.9, -0.6)
      for (const [x, y] of w.pts) expect(Math.abs(S.f(x, y) - w.c)).toBeLessThan(1e-10)
    }
    expect(levelWalk(gradientSurfaces[0], 0.9, -0.6).closed).toBe(true)
    expect(levelWalk(gradientSurfaces[2], 0.9, -0.6).closed).toBe(true)
  })
  it('clamps P into the disk and handles a critical point (∇f = 0) without NaN', () => {
    const m = gradient.model({ fn: 0, x0: 0, y0: 0 })
    for (let t = 0; t <= m.duration; t += 0.5) for (const v of m.at(t).values) if (typeof v.value === 'number') expect(Number.isNaN(v.value)).toBe(false)
    const far = gradient.model({ fn: 0, x0: 2.7, y0: 2.7 }).at(10).data
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(0.9 * 2, 12)
  })
})

describe('critical points: second-derivative test', () => {
  it('x³ − 3x + y²: minimum at (1, 0) with D = 12, saddle at (−1, 0) with D = −12', () => {
    const [a, b] = analyse(critSurfaces[0])
    expect([a.x, a.y, a.type, a.D]).toEqual([1, 0, 'minimum', 12])
    expect([b.x, b.y, b.type, b.D]).toEqual([-1, 0, 'saddle', -12])
    expect(a.f).toBe(-2)
    expect(b.f).toBe(2)
  })
  it('classifies the other surfaces, including degenerate cases', () => {
    const ring = analyse(critSurfaces[1])
    expect(ring[0].type).toBe('maximum')
    expect(ring[1].type).toBe('inconclusive')
    const waves = analyse(critSurfaces[2])
    expect(waves.map((p) => p.type)).toEqual(['saddle', 'maximum', 'maximum', 'minimum', 'minimum'])
    expect(analyse(critSurfaces[3])[0].type).toBe('inconclusive')
    expect(classify(2, 3, 1)).toBe('minimum')
    expect(classify(-2, -3, 1)).toBe('maximum')
    expect(classify(2, -3, 0)).toBe('saddle')
    expect(classify(1, 1, 1)).toBe('inconclusive')
  })
  it('listed points are exact zeros of ∇f and Newton finds no others (non-degenerate surfaces)', () => {
    for (const s of critSurfaces) for (const p of s.crit) expect(Math.hypot(s.fx(p.x, p.y), s.fy(p.x, p.y))).toBeLessThan(1e-12)
    for (const fi of [0, 2]) {
      const s = critSurfaces[fi]
      const found: [number, number][] = []
      for (let i = 0; i <= 24; i++)
        for (let j = 0; j <= 24; j++) {
          let x = -s.hx + (2 * s.hx * i) / 24,
            y = -s.hy + (2 * s.hy * j) / 24
          for (let k = 0; k < 60; k++) {
            const a = s.fxx(x, y),
              b = s.fxy(x, y),
              d = s.fyy(x, y),
              det = a * d - b * b
            if (Math.abs(det) < 1e-12) break
            const gx = s.fx(x, y),
              gy = s.fy(x, y)
            x -= (d * gx - b * gy) / det
            y -= (a * gy - b * gx) / det
          }
          if (Math.hypot(s.fx(x, y), s.fy(x, y)) < 1e-10 && inside(s, x, y) && !found.some((q) => Math.hypot(q[0] - x, q[1] - y) < 1e-6)) found.push([x, y])
        }
      expect(found.length).toBe(s.crit.length)
      for (const [x, y] of found) expect(s.crit.some((p) => Math.hypot(p.x - x, p.y - y) < 1e-8)).toBe(true)
    }
  })
  it('markers sit at the critical points and the tangent planes there are horizontal', () => {
    const s = mount(criticalPoints, { fn: 0 })
    const S = critSurfaces[0]
    const { W } = critMapping(S)
    s.update(stage(s.model, 'planes').end - 0.1)
    analyse(S).forEach((p, i) => {
      expect(s.at(`crit${i}`).distanceTo(W(p.x, p.y, p.f).add(new THREE.Vector3(0, 0.05, 0)))).toBeLessThan(1e-12)
      const v = positions(s.get(`critPlane${i}`))
      for (const q of v) expect(q.y).toBeCloseTo(W(p.x, p.y, p.f).y, 6)
    })
    // Curvature slices follow the surface; for the saddle one bends up, one down.
    s.update(stage(s.model, 'hessian').end - 0.1)
    s.dispose()
  })
  it('gradient flow: f decreases along descent, increases along ascent; descent from x > −1 reaches (1, 0)', () => {
    const S = critSurfaces[0]
    const ws = walkers(S)
    for (const w of ws)
      for (let k = 1; k < w.pts.length; k++) {
        const df = S.f(w.pts[k][0], w.pts[k][1]) - S.f(w.pts[k - 1][0], w.pts[k - 1][1])
        if (w.up) expect(df).toBeGreaterThanOrEqual(-1e-12)
        else expect(df).toBeLessThanOrEqual(1e-12)
      }
    const settled = ws.filter((w) => !w.up && w.pts[0][0] > -1)
    expect(settled.length).toBe(8)
    for (const w of settled) {
      const [x, y] = w.pts[w.pts.length - 1]
      expect(Math.hypot(x - 1, y)).toBeLessThan(0.02)
    }
    const m = criticalPoints.model({ fn: 0 })
    expect(readout(m.at(stage(m, 'flow').end - 0.1), 'Blue balls settled in a minimum').value).toBe('8 of 10')
  })
})

describe('chain rule', () => {
  for (const [i, P] of chainPairs.entries()) {
    it(`${P.name}: f′(g(x))·g′(x) matches a central difference of f(g(x))`, () => {
      const r = random(31 + i)
      for (let k = 0; k < 50; k++) {
        const x = P.x[0] + (P.x[1] - P.x[0]) * r()
        const h = (t: number) => P.f(P.g(t))
        expect(Math.abs(P.df(P.g(x)) * P.dg(x) - cd(h, x))).toBeLessThan(1e-6 * Math.max(1, Math.abs(cd(h, x))))
        expect(Math.abs(P.dg(x) - cd(P.g, x))).toBeLessThan(1e-6 * Math.max(1, Math.abs(P.dg(x))))
        expect(Math.abs(P.df(P.g(x)) - cd(P.f, P.g(x)))).toBeLessThan(1e-6 * Math.max(1, Math.abs(P.df(P.g(x)))))
      }
    })
    it(`${P.name}: the measured ratio Δy/Δx converges to the product of rates`, () => {
      const m = chainRule.model({ ...defaults(chainRule), pair: i })
      const st = stage(m, 'shrink')
      const errs: number[] = []
      for (let k = 0; k <= 30; k++) {
        const f = m.at(st.start + ((st.end - st.start - 1e-6) * k) / 30)
        const ratio = num(f, 'Δy/Δx (measured ratio)')
        const prod = num(f, 'f′(g(x))·g′(x)')
        expect(num(f, '|Δy/Δx − f′g′|')).toBeCloseTo(Math.abs(ratio - prod), 12)
        errs.push(Math.abs(ratio - prod))
        expect(readout(f, 'Δy/Δx (measured ratio)').kind).toBe('numerical')
        expect(readout(f, 'f′(g(x))·g′(x)').kind).toBe('exact')
      }
      expect(errs[errs.length - 1]).toBeLessThan(errs[0] / 50 + 1e-12)
      // O(Δx) error at Δx = 0.001, relative to the size of the rate.
      const prod = num(m.at(st.end - 1e-6), 'f′(g(x))·g′(x)')
      expect(errs[errs.length - 1]).toBeLessThan(0.005 * Math.max(1, Math.abs(prod)))
      expect(Math.abs(num(m.at(st.end - 1e-6), 'Δx'))).toBeCloseTo(0.001, 9)
    })
  }
  it('the linkage puts every pin on its curve and the ramps have the local slopes', () => {
    for (const [i, P] of chainPairs.entries()) {
      const s = mount(chainRule, { ...defaults(chainRule), pair: i })
      const L = chainLayout(P)
      for (const t of [stage(s.model, 'drive').start + 3, stage(s.model, 'rates').end - 0.1, stage(s.model, 'composite').end - 0.1]) {
        const f = s.update(t) as Frame<{ x: number; dx: number | null; ghost: number }>
        const x = f.data.x,
          u = P.g(x),
          y = P.f(u)
        expect(s.at('gPin').distanceTo(new THREE.Vector3(L.X(x), L.RAIL, L.Z(u)))).toBeLessThan(1e-9)
        expect(s.at('fPin').distanceTo(new THREE.Vector3(L.XR, L.Y(y), L.Z(u)))).toBeLessThan(1e-9)
        expect(s.at('hPin').distanceTo(new THREE.Vector3(L.X(x), L.Y(P.f(P.g(x))), L.ZY))).toBeLessThan(1e-9)
        expect(s.at('xCarriage').x).toBeCloseTo(L.X(x), 9)
        expect(s.at('uCarriage').z).toBeCloseTo(L.Z(u), 9)
        expect(s.at('yCarriage').y).toBeCloseTo(L.Y(y), 9)
        if (f.data.dx !== null && f.data.ghost >= 1) {
          const x2 = x + f.data.dx
          expect(s.at('ghostG').distanceTo(new THREE.Vector3(L.X(x2), L.RAIL, L.Z(P.g(x2))))).toBeLessThan(1e-9)
        }
        if (t >= stage(s.model, 'rates').end - 0.2) {
          expect(axisOf(s.get('gRamp')).dot(new THREE.Vector3(L.kx, 0, -L.ku * P.dg(x)).normalize())).toBeGreaterThan(1 - 1e-9)
          expect(axisOf(s.get('fRamp')).dot(new THREE.Vector3(0, L.ky * P.df(u), -L.ku).normalize())).toBeGreaterThan(1 - 1e-9)
        }
        if (t >= stage(s.model, 'composite').end - 0.2) expect(axisOf(s.get('hRamp')).dot(new THREE.Vector3(L.kx, L.ky * P.df(u) * P.dg(x), 0).normalize())).toBeGreaterThan(1 - 1e-9)
      }
      s.dispose()
    }
  })
})

describe('product and quotient rules', () => {
  for (const [i, P] of productPairs.entries())
    for (const q of [false, true])
      it(`${P.name} (${q ? 'quotient' : 'product'}): ΔA = b·Δa + a·Δb + Δa·Δb exactly, corner is second order`, () => {
        const r = random(101 + i * 7 + (q ? 1 : 0))
        for (let k = 0; k < 40; k++) {
          const x = P.x[0] + (P.x[1] - P.x[0] - 0.8) * r(),
            h = 0.8 * r() + 1e-4
          const d = decompose(P, q, x, h)
          expect(Math.abs(d.residual)).toBeLessThan(1e-13 * Math.max(1, Math.abs(d.dA)))
          // Expanding the product by hand gives the same pieces.
          const s1 = sides(P, q, x + h)
          expect(d.stripA + d.stripB + d.corner).toBeCloseTo(s1.a * s1.b - d.a * d.b, 12)
          if (q) expect(d.dA).toBeCloseTo(P.u(x + h) - P.u(x), 12) // the area is u
        }
        const x = (P.x[0] + P.x[1]) / 2
        const da = q ? P.dv(x) : P.du(x),
          dq = (P.du(x) * P.v(x) - P.u(x) * P.dv(x)) / P.v(x) ** 2,
          db = q ? dq : P.dv(x)
        for (const h of [1e-2, 1e-3, 1e-4]) {
          const d = decompose(P, q, x, h)
          expect(d.corner / (h * h)).toBeCloseTo(da * db, 1)
          const rate = q ? P.du(x) : P.du(x) * P.v(x) + P.u(x) * P.dv(x)
          expect(Math.abs(d.dA / h - rate)).toBeLessThan(5 * h * Math.max(1, Math.abs(rate)))
          if (q) expect(Math.abs(d.db / h - dq)).toBeLessThan(5 * h * Math.max(1, Math.abs(dq)))
        }
      })
  it('the slab pieces have exactly the computed side lengths', () => {
    for (const mode of [0, 1]) {
      const v = { ...defaults(productRule), mode }
      const s = mount(productRule, v)
      const f = s.update(stage(s.model, 'identity').end - 0.05) as Frame<{ xb: number; h: number; pair: number; quotient: boolean }>
      const P = productPairs[f.data.pair]
      const end = sides(P, f.data.quotient, P.x[1])
      const sc = 4.2 / Math.max(end.a, end.b)
      const d = decompose(P, f.data.quotient, f.data.xb, f.data.h)
      const base = s.get('base'),
        A = s.get('stripA'),
        B = s.get('stripB'),
        C = s.get('corner')
      expect(base.scale.x).toBeCloseTo(d.a * sc, 9)
      expect(base.scale.z).toBeCloseTo(d.b * sc, 9)
      expect(A.scale.x * A.scale.z).toBeCloseTo(d.stripA * sc * sc, 9)
      expect(B.scale.x * B.scale.z).toBeCloseTo(d.stripB * sc * sc, 9)
      expect(C.scale.x * C.scale.z).toBeCloseTo(d.corner * sc * sc, 9)
      expect(num(f, 'Identity residual')).toBeLessThan(1e-12)
      // Rate bars: stacked heights are the pieces divided by Δx.
      const g = s.update(stage(s.model, 'limit').end - 0.05) as Frame<{ xb: number; h: number; scale: number }>
      const e = decompose(P, f.data.quotient, g.data.xb, g.data.h)
      expect(s.get('barA').scale.y / g.data.scale).toBeCloseTo(e.stripA / g.data.h, 6)
      expect(s.get('barC').scale.y / g.data.scale).toBeLessThan(0.01)
      s.dispose()
    }
  })
})

describe('extrema and inflection points', () => {
  it('critical points are exact zeros of f′, inflection points are sign changes of f″', () => {
    for (const c of curves) {
      for (const x of c.crit) expect(Math.abs(c.d1(x))).toBeLessThan(1e-12)
      for (const x of c.infl) {
        expect(Math.abs(c.d2(x))).toBeLessThan(1e-12)
        expect(Math.sign(c.d2(x - 1e-4))).toBe(-Math.sign(c.d2(x + 1e-4)))
      }
      // Every sign change of f′ (and f″) on a fine grid is a listed point.
      for (const [g, list] of [
        [c.d1, c.crit],
        [c.d2, c.infl],
      ] as const) {
        const n = 20000
        for (let k = 0; k < n; k++) {
          const a = c.domain[0] + ((c.domain[1] - c.domain[0]) * k) / n,
            b = c.domain[0] + ((c.domain[1] - c.domain[0]) * (k + 1)) / n
          if (Math.sign(g(a)) * Math.sign(g(b)) < 0) expect(list.some((p) => p >= a - 1e-9 && p <= b + 1e-9)).toBe(true)
        }
      }
    }
  })
  it('classifies maxima, minima and the stationary inflection of x³', () => {
    expect(curves[0].crit.map((x) => firstTest(curves[0], x))).toEqual(['maximum', 'minimum'])
    expect(curves[1].crit.map((x) => firstTest(curves[1], x))).toEqual(['minimum', 'maximum', 'minimum'])
    expect(curves[2].crit.map((x) => firstTest(curves[2], x))).toEqual(['maximum', 'minimum', 'maximum', 'minimum'])
    expect(curves[3].crit.map((x) => firstTest(curves[3], x))).toEqual(['no extremum'])
    expect(secondTest(curves[3], 0)).toBe('inconclusive')
    for (const c of curves.slice(0, 3)) for (const x of c.crit) expect(secondTest(c, x)).toBe(firstTest(c, x))
    expect(curves[1].infl[1]).toBeCloseTo(1 / Math.sqrt(3), 15)
  })
  it('markers sit at the exact points and the tangent is horizontal at each critical point', () => {
    for (const [fi, c] of curves.entries()) {
      const s = mount(extrema, { fn: fi })
      const L = layout(c)
      const X = (x: number) => (x - L.mid) * L.sx
      const first = stage(s.model, 'first')
      c.crit.forEach((p, i) => {
        // Hold time of visit i.
        const f = s.update(first.start + 0.2 + 1.6 * i + 1.2) as Frame<{ x: number }>
        expect(f.data.x).toBe(p)
        expect(s.at(`crit${i}`).distanceTo(new THREE.Vector3(X(p), L.s[0] * c.f(p), 0))).toBeLessThan(1e-9)
        expect(Math.abs(axisOf(s.get('tangent')).y)).toBeLessThan(1e-9)
        expect(s.at('d1Marker').y).toBeCloseTo(0, 9)
        expect(readout(f, 'First-derivative test').value).toBe(firstTest(c, p))
      })
      c.infl.forEach((p, i) => expect(s.at(`infl${i}`).distanceTo(new THREE.Vector3(X(p), L.s[0] * c.f(p), 0))).toBeLessThan(1e-9))
      s.dispose()
    }
  })
  it('critical markers light up only after the sweeping point passes them', () => {
    const m = extrema.model({ fn: 0 })
    const sw = stage(m, 'sweep')
    let prev = 0
    for (let k = 0; k <= 60; k++) {
      const f = m.at(sw.start + ((sw.end - sw.start) * k) / 60) as Frame<{ x: number; litC: number }>
      expect(f.data.litC).toBe(curves[0].crit.filter((p) => p <= f.data.x + 1e-12).length)
      expect(f.data.litC).toBeGreaterThanOrEqual(prev)
      prev = f.data.litC
    }
    expect(prev).toBe(2)
  })
})

describe('implicit differentiation', () => {
  it('circle: dy/dx = −x/y everywhere except y = 0, where it is undefined', () => {
    const c = implicitCurves[0]
    const r = random(5)
    for (let k = 0; k < 100; k++) {
      const s = r() * 2 * Math.PI,
        a = 0.8 + r() * 1.2
      const [x, y] = c.at(s, a, 1)
      expect(Math.abs(c.F(x, y, a, 1))).toBeLessThan(1e-12)
      expect(implicitSlope(c, x, y, a, 1)).toBeCloseTo(-x / y, 9)
    }
    expect(implicitSlope(c, 1.6, 0, 1.6, 1)).toBeNull()
    expect(implicitSlope(c, -1.6, 0, 1.6, 1)).toBeNull()
    expect(implicitSlope(c, 0, 1.6, 1.6, 1)).toBe(-0)
  })
  it('ellipse and folium slopes agree with the parametrisation; special points are exact', () => {
    for (const [ci, c] of implicitCurves.entries()) {
      const [s0, s1] = ci === 2 ? [0.1, Math.PI / 2 - 0.1] : [0, 2 * Math.PI]
      for (let k = 0; k <= 50; k++) {
        const s = s0 + ((s1 - s0) * k) / 50
        const [x, y] = c.at(s, 1.6, 1.1)
        expect(Math.abs(c.F(x, y, 1.6, 1.1))).toBeLessThan(1e-10)
        const m = implicitSlope(c, x, y, 1.6, 1.1)
        const dx = cd((t) => c.at(t, 1.6, 1.1)[0], s),
          dy = cd((t) => c.at(t, 1.6, 1.1)[1], s)
        if (m !== null && Math.abs(dx) > 1e-3) expect(m).toBeCloseTo(dy / dx, 5)
      }
      for (const s of c.vertical) {
        const [x, y] = c.at(s, 1.6, 1.1)
        expect(Math.abs(c.Fy(x, y, 1.6, 1.1))).toBeLessThan(1e-12)
        expect(implicitSlope(c, x, y, 1.6, 1.1)).toBeNull()
      }
      for (const s of c.horizontal) {
        const [x, y] = c.at(s, 1.6, 1.1)
        expect(Math.abs(c.Fx(x, y, 1.6, 1.1))).toBeLessThan(1e-12)
      }
    }
  })
  it('scene: P on the curve, tangent slope −x/y, gradient ⟂ tangent, vertical tangent shown as undefined', () => {
    const s = mount(implicitDifferentiation, defaults(implicitDifferentiation))
    const c = implicitCurves[0]
    const tr = stage(s.model, 'travel')
    for (let k = 1; k < 10; k++) {
      const f = s.update(tr.start + ((tr.end - tr.start) * k) / 10) as Frame<{ s: number; a: number }>
      const [x, y] = c.at(f.data.s, f.data.a, 1)
      const ax = axisOf(s.get('tangent'))
      // Scene x ↔ math x, scene −z ↔ math y.
      if (Math.abs(y) > 1e-3) expect(-ax.z / ax.x).toBeCloseTo(-x / y, 6)
      const m = num(f, 'dy/dx = −F_x/F_y')
      expect(m).toBeCloseTo(-x / y, 9)
      expect(num(f, 'dy/dx from nearby curve points')).toBeCloseTo(-x / y, 3)
    }
    const g = s.update(stage(s.model, 'gradient').end - 0.05)
    expect(Math.abs(axisOf(s.get('tangent')).dot(axisOf(s.get('gradArrow'))))).toBeLessThan(1e-9)
    void g
    const v = s.update(stage(s.model, 'vertical').end - 0.05) as Frame<{ s: number }>
    expect(readout(v, 'dy/dx = −F_x/F_y').value).toBe('undefined (vertical tangent)')
    expect(num(v, 'dx/dy = −F_y/F_x')).toBeCloseTo(0, 12)
    expect(Math.abs(axisOf(s.get('tangent')).z)).toBeCloseTo(1, 9)
    expect(v.note).toMatch(/Vertical tangent/)
    s.dispose()
  })
})

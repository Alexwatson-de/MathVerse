// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { riemann, riemannFunctions, riemannSetup, riemannSum, samplePoint } from '../../src/concepts/calculus2/riemann'
import { solidOfRevolution, solidSetup, sliceSum, solidFunctions } from '../../src/concepts/calculus2/solid'
import { limits, limitCases, limitSetup, H_MIN } from '../../src/concepts/calculus2/limits'
import { motionDerivatives, motionOf, motionSetup, odometer, WHEEL_R } from '../../src/concepts/calculus2/motion'
import { simpson, tone } from '../../src/concepts/calculus2/shared'
import { defaults, type Frame, type Values } from '../../src/concepts/types'
import { mount } from './harness'

// Several tests mount full scenes many times; allow for a heavily loaded machine.
vi.setConfig({ testTimeout: 60000 })

type F = Pick<Frame, 'values'>
const readout = (f: F, label: string) => {
  const r = f.values.find((x) => x.label === label)
  if (!r) throw Error(`No readout ${label}: ${f.values.map((x) => x.label).join(', ')}`)
  return r
}
const num = (f: F, label: string) => {
  const v = readout(f, label).value
  if (typeof v !== 'number') throw Error(`Readout ${label} is not numeric (${v})`)
  return v
}
const stageOf = (m: { stages: { id: string; start: number; end: number }[] }, id: string) => {
  const s = m.stages.find((x) => x.id === id)
  if (!s) throw Error(`No stage ${id}`)
  return s
}
const m4 = new THREE.Matrix4(),
  P = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  Sc = new THREE.Vector3()
const instance = (mesh: THREE.InstancedMesh, i: number) => {
  mesh.getMatrixAt(i, m4)
  m4.decompose(P, Q, Sc)
  return { p: P.clone(), s: Sc.clone() }
}

describe('riemann: integration as accumulation', () => {
  const R = (over: Values) => ({ ...defaults(riemann), ...over })

  it('evaluates exact integrals from the antiderivative', () => {
    const cases: [number, number, number, number][] = [
      [0, 0, 2, 8 / 3],
      [1, 0, Math.PI, 2 + 1.2 * Math.PI],
      [2, 0, 2, 0],
      [3, 0, 4, 16 / 3],
    ]
    for (const [fn, a, b, exact] of cases) {
      const m = riemann.model(R({ fn, a, b }))
      const f = m.at(stageOf(m, 'region').start + 0.5)
      expect(num(f, 'Exact integral F(b) − F(a)')).toBeCloseTo(exact, 12)
      expect(readout(f, 'Exact integral F(b) − F(a)').kind).toBe('exact')
      // Independent check by Simpson quadrature (√x converges slowly at 0: f′ is unbounded there).
      expect(simpson(riemannFunctions[fn].f, a, b, 4000)).toBeCloseTo(exact, fn === 3 ? 4 : 6)
    }
    // Signed area of the cubic splits at its roots: above + below = net.
    const g = riemannSetup(R({ fn: 2, a: -2, b: 2 }))
    expect(g.above + g.below).toBeCloseTo(g.exact, 12)
    expect(g.below).toBeLessThan(0)
    for (const r of riemannFunctions[2].roots) expect(riemannFunctions[2].f(r)).toBeCloseTo(0, 12)
  })

  it('matches hand-computed left/right/midpoint/trapezoid sums for ∫₀² x² with n = 4', () => {
    const f = (x: number) => x * x
    // Δx = 0.5; left 0,.25,1,2.25; right .25,1,2.25,4; mid .0625,.5625,1.5625,3.0625
    expect(riemannSum(f, 0, 2, 4, 0)).toBeCloseTo(1.75, 12)
    expect(riemannSum(f, 0, 2, 4, 1)).toBeCloseTo(3.75, 12)
    expect(riemannSum(f, 0, 2, 4, 2)).toBeCloseTo(2.625, 12)
    expect(riemannSum(f, 0, 2, 4, 3)).toBeCloseTo(2.75, 12)
    for (const [rule, want] of [
      [0, 1.75],
      [1, 3.75],
      [2, 2.625],
      [3, 2.75],
    ]) {
      const m = riemann.model(R({ rule, n: 4 }))
      const f = m.at(stageOf(m, 'error').start + 1)
      expect(num(f, 'Approximate sum Sₙ')).toBeCloseTo(want, 12)
      expect(readout(f, 'Approximate sum Sₙ').kind).toBe('numerical')
      expect(num(f, 'Absolute error |Sₙ − ∫|')).toBeCloseTo(Math.abs(want - 8 / 3), 12)
    }
  })

  it('error decreases with n: O(1/n) for endpoint rules, O(1/n²) for midpoint and trapezoid', () => {
    for (const fn of [0, 1, 3]) {
      const g = riemannSetup(R({ fn, a: fn === 1 ? 0.5 : 0.25, b: fn === 1 ? 5 : 2.2 }))
      const err = (n: number, rule: number) => Math.abs(riemannSum(g.fn.f, g.A, g.B, n, rule) - g.exact)
      for (const n of [16, 32, 64]) {
        expect(err(n, 0) / err(2 * n, 0)).toBeGreaterThan(1.8)
        expect(err(n, 0) / err(2 * n, 0)).toBeLessThan(2.2)
        expect(err(n, 2) / err(2 * n, 2)).toBeGreaterThan(3.8)
        expect(err(n, 2) / err(2 * n, 2)).toBeLessThan(4.2)
        expect(err(n, 3) / err(2 * n, 3)).toBeGreaterThan(3.8)
        expect(err(n, 3) / err(2 * n, 3)).toBeLessThan(4.2)
      }
    }
    // For x² the midpoint error is exactly (b − a)Δx²/12 · ½f″ = (b − a)Δx²/12.
    expect(riemannSum((x) => x * x, 0, 2, 8, 2) - 8 / 3).toBeCloseTo(-(2 * 0.25 ** 2) / 12, 12)
    // The refinement levels in the model shrink the error at every doubling.
    for (const rule of [0, 1, 2, 3]) {
      const g = riemannSetup(R({ rule, n: 2 }))
      const errs = g.sums.map((s) => Math.abs(s - g.exact))
      for (let i = 1; i < errs.length; i++) expect(errs[i]).toBeLessThan(errs[i - 1])
      expect(g.levels.at(-1)).toBeGreaterThanOrEqual(64)
    }
  })

  it('blocks span their strips and touch the curve at the sample point (signed colours)', () => {
    for (const fn of [0, 2]) {
      for (const rule of [0, 1, 2]) {
        const v = R({ fn, rule, n: 7, a: fn === 2 ? -1.9 : -1, b: 2 })
        const s = mount(riemann, v)
        const g = riemannSetup(v)
        s.update(stageOf(s.model, 'error').start + 0.6)
        const boxes = s.get('riemannBoxes') as THREE.InstancedMesh
        const markers = s.get('samplePoints') as THREE.InstancedMesh
        expect(boxes.count).toBe(7)
        expect(markers.count).toBe(7)
        const dxw = (g.X(g.B) - g.X(g.A)) / 7
        const c = new THREE.Color()
        for (let i = 0; i < 7; i++) {
          const xs = samplePoint(g.A, g.B, 7, i, rule)
          const h = g.Y(g.fn.f(xs))
          const { p, s: sc } = instance(boxes, i)
          // Instance matrices are Float32: compare to ~1e-6.
          expect(p.x).toBeCloseTo(g.X(g.A) + (i + 0.5) * dxw, 5)
          expect(sc.x).toBeLessThan(dxw)
          expect(sc.x).toBeGreaterThan(dxw * 0.8)
          // Top (or bottom, below the axis) face at height f(x*); base on the axis.
          const tip = h >= 0 ? p.y + sc.y / 2 : p.y - sc.y / 2
          const base = h >= 0 ? p.y - sc.y / 2 : p.y + sc.y / 2
          expect(tip).toBeCloseTo(h, 6)
          expect(base).toBeCloseTo(0, 6)
          // The sample marker sits on the front edge of the block, on the curve.
          const mk = instance(markers, i)
          expect(mk.p.x).toBeCloseTo(g.X(xs), 5)
          expect(mk.p.y).toBeCloseTo(tip, 6)
          expect(mk.p.z).toBeCloseTo(g.depth / 2, 6)
          boxes.getColorAt(i, c)
          expect(c.getHex()).toBe(new THREE.Color(h < 0 ? tone.neg : tone.pos).getHex())
        }
        s.dispose()
      }
    }
  })

  it('trapezoid prisms follow the chord between neighbouring curve points', () => {
    const v = R({ fn: 2, rule: 3, n: 6, a: -1.5, b: 1.8 })
    const s = mount(riemann, v)
    const g = riemannSetup(v)
    s.update(stageOf(s.model, 'error').start + 0.6)
    const mesh = s.get('riemannTrapezoids') as THREE.Mesh
    expect(mesh.visible).toBe(true)
    expect((s.get('riemannBoxes') as THREE.InstancedMesh).visible).toBe(false)
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    const count = mesh.geometry.drawRange.count
    const dxw = (g.X(g.B) - g.X(g.A)) / 6
    let checked = 0
    for (let k = 0; k < count; k++) {
      const x = pos.getX(k),
        y = pos.getY(k),
        z = pos.getZ(k)
      if (Math.abs(z - g.depth / 2) > 1e-6 || Math.abs(y) < 1e-6) continue
      const i = Math.min(5, Math.max(0, Math.floor((x - g.X(g.A)) / dxw)))
      const xl = g.A + ((g.B - g.A) * i) / 6,
        xr = g.A + ((g.B - g.A) * (i + 1)) / 6
      const chord = g.Y(g.fn.f(xl)) + ((g.Y(g.fn.f(xr)) - g.Y(g.fn.f(xl))) * (x - g.X(xl))) / dxw
      expect(y).toBeCloseTo(chord, 4)
      checked++
    }
    expect(checked).toBeGreaterThan(12)
    s.dispose()
  })

  it('refinement ends on the final partition and the column holds the sum', () => {
    const v = R({ n: 4, rule: 2 })
    const s = mount(riemann, v)
    const g = riemannSetup(v)
    const f = s.update(stageOf(s.model, 'limit').start + 2)
    const n = g.levels.at(-1)!
    expect(num(f, 'n (strips)')).toBe(n)
    expect(num(f, 'Approximate sum Sₙ')).toBeCloseTo(riemannSum(g.fn.f, g.A, g.B, n, 2), 12)
    const boxes = s.get('riemannBoxes') as THREE.InstancedMesh
    expect(boxes.count).toBe(n)
    for (const i of [0, 17, n - 1]) {
      const { p, s: sc } = instance(boxes, i)
      expect(p.y + sc.y / 2).toBeCloseTo(g.Y(g.fn.f(samplePoint(g.A, g.B, n, i, 2))), 6)
    }
    const fill = s.get('columnFill')
    expect(fill.scale.y).toBeCloseTo(g.kc * s.frame.data.column, 9)
    expect(s.frame.data.column).toBeCloseTo(riemannSum(g.fn.f, g.A, g.B, n, 2), 9)
    expect(s.at('exactMarker').y).toBeCloseTo(g.kc * g.exact, 9)
    s.dispose()
  })

  it('builds the running sum one strip at a time', () => {
    const v = R({ n: 5 })
    const m = riemann.model(v)
    const build = stageOf(m, 'build')
    let prev = -1
    for (let k = 0; k <= 40; k++) {
      const f = m.at(build.start + ((build.end - build.start) * k) / 40)
      const added = f.values.find((x) => x.label === 'Strips added')
      if (!added) continue
      const done = Number(String(added.value).split(' / ')[0])
      expect(done).toBeGreaterThanOrEqual(prev)
      prev = done
      const g = riemannSetup(v)
      const partial = g.areas.slice(0, done).reduce((a, b) => a + b, 0)
      expect(num(f, 'Running sum Σ')).toBeCloseTo(partial, 12)
    }
    expect(prev).toBe(5)
  })
})

describe('solid of revolution', () => {
  const Sv = (over: Values) => ({ ...defaults(solidOfRevolution), ...over })

  it('disc method: x² on [0, 1] about the x-axis has volume π/5', () => {
    const m = solidOfRevolution.model(Sv({ fn: 0, a: 0, b: 1, axis: 0 }))
    const f = m.at(stageOf(m, 'integral').start + 1)
    expect(num(f, 'Volume V (exact)')).toBeCloseTo(Math.PI / 5, 12)
    expect(num(f, 'V / π')).toBeCloseTo(0.2, 12)
    expect(readout(f, 'Volume V (exact)').kind).toBe('exact')
    expect(readout(f, 'Disc sum V_N').kind).toBe('numerical')
    expect(simpson((x) => Math.PI * x ** 4, 0, 1)).toBeCloseTo(Math.PI / 5, 9)
    // √x on [0, 4]: 8π; sin x + 1.5 on [0, 2π]: 5.5π².
    expect(solidSetup(Sv({ fn: 1, a: 0, b: 4, axis: 0 })).exact).toBeCloseTo(8 * Math.PI, 12)
    const vase = solidSetup(Sv({ fn: 3, a: 0, b: 6.3, axis: 0 }))
    expect(vase.B).toBeCloseTo(2 * Math.PI, 12)
    expect(vase.exact).toBeCloseTo(5.5 * Math.PI ** 2, 10)
    for (const [fi, fn] of solidFunctions.entries()) {
      const [lo, hi] = fn.domain
      const g = solidSetup(Sv({ fn: fi, a: lo + 0.1, b: hi - 0.05, axis: 0 }))
      expect(g.exact).toBeCloseTo(simpson((x) => Math.PI * fn.f(x) ** 2, g.A, g.B, 4000), 7)
    }
  })

  it('shell method about the y-axis matches quadrature and the washer method', () => {
    const g = solidSetup(Sv({ fn: 0, a: 0, b: 1, axis: 1 }))
    expect(g.exact).toBeCloseTo(Math.PI / 2, 12)
    // Washers in y: outer radius 1, inner radius √y.
    expect(simpson((y) => Math.PI * (1 - y), 0, 1)).toBeCloseTo(g.exact, 12)
    for (const [fi, fn] of solidFunctions.entries()) {
      const [lo, hi] = fn.domain
      const s = solidSetup(Sv({ fn: fi, a: lo + 0.2, b: hi - 0.1, axis: 1 }))
      expect(s.exact).toBeCloseTo(simpson((x) => 2 * Math.PI * x * fn.f(x), s.A, s.B, 4000), 7)
      expect(Math.abs(sliceSum(fn, 1, s.A, s.B, 20) - s.exact) / Math.abs(sliceSum(fn, 1, s.A, s.B, 40) - s.exact)).toBeCloseTo(4, 0)
    }
  })

  it('surface radius equals f(x) at every sampled vertex and angle (x-axis)', () => {
    const v = Sv({ fn: 3, a: 0.4, b: 5.5, axis: 0 })
    const s = mount(solidOfRevolution, v)
    const g = solidSetup(v)
    const sweep = stageOf(s.model, 'sweep')
    for (const t of [sweep.start + 2.5, sweep.end]) {
      const f = s.update(t)
      const theta = s.frame.data.theta
      expect(num(f, 'Rotation angle θ')).toBeCloseTo((theta * 180) / Math.PI, 9)
      const mesh = s.get('solidSurface') as THREE.Mesh
      expect(mesh.visible).toBe(true)
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let k = 0; k < pos.count; k += 23) {
        const x = pos.getX(k) / g.k + g.mid
        const r = Math.hypot(pos.getY(k), pos.getZ(k)) / g.k
        expect(r).toBeCloseTo(g.fn.f(x), 4)
        const ang = Math.atan2(pos.getZ(k), pos.getY(k))
        expect((ang + 2 * Math.PI) % (2 * Math.PI)).toBeLessThanOrEqual(theta + 1e-4)
        expect(x).toBeGreaterThanOrEqual(g.A - 1e-4)
        expect(x).toBeLessThanOrEqual(g.B + 1e-4)
      }
    }
    s.dispose()
  })

  it('surface height equals f(r) at distance r from the y-axis (shells)', () => {
    const v = Sv({ fn: 1, a: 0.5, b: 3.5, axis: 1 })
    const s = mount(solidOfRevolution, v)
    const g = solidSetup(v)
    s.update(stageOf(s.model, 'sweep').end)
    const pos = (s.get('solidSurface') as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute
    for (let k = 0; k < pos.count; k += 19) {
      const r = Math.hypot(pos.getX(k), pos.getZ(k)) / g.k
      expect((pos.getY(k) - g.Yb) / g.k).toBeCloseTo(g.fn.f(r), 4)
    }
    s.dispose()
  })

  it('swept volume, discs and the cross-section follow the formulas', () => {
    const v = Sv({ fn: 1, a: 0, b: 4, axis: 0, N: 8, xc: 2.5 })
    const s = mount(solidOfRevolution, v)
    const g = solidSetup(v)
    const sweep = stageOf(s.model, 'sweep')
    const f = s.update((sweep.start + sweep.end) / 2)
    expect(num(f, 'Swept volume (θ/2π)·V')).toBeCloseTo((s.frame.data.theta / (2 * Math.PI)) * 8 * Math.PI, 9)
    // The bead circles the axis at radius f(x).
    const bead = s.at('bead')
    expect(Math.hypot(bead.y, bead.z) / g.k).toBeCloseTo(Math.sqrt(2.5), 9)
    // Discs at the integral stage: midpoints, radius f(mᵢ).
    s.update(stageOf(s.model, 'integral').start + 1)
    const discs = s.get('discs') as THREE.InstancedMesh
    expect(discs.count).toBe(8)
    for (let i = 0; i < 8; i++) {
      const { p, s: sc } = instance(discs, i)
      const mid = (i + 0.5) * 0.5
      expect(p.x / g.k + g.mid).toBeCloseTo(mid, 5)
      expect(sc.y / g.k).toBeCloseTo(Math.sqrt(mid), 6)
      expect(sc.z / g.k).toBeCloseTo(Math.sqrt(mid), 6)
    }
    // f² = x is linear, so the midpoint disc sum is exact here.
    expect(g.VN).toBeCloseTo(8 * Math.PI, 10)
    // Cross-section in the explore stage: radius f(x) at the chosen x.
    const e = s.update(s.model.duration)
    expect(num(e, 'Cross-section x')).toBeCloseTo(2.5, 9)
    expect(num(e, 'Disc area A(x) = πf(x)²')).toBeCloseTo(Math.PI * 2.5, 9)
    expect(s.get('crossSection').scale.y / g.k).toBeCloseTo(Math.sqrt(2.5), 6)
    s.dispose()
  })

  it('disc sums converge at second order', () => {
    const fn = solidFunctions[0]
    const exact = Math.PI / 5
    const e = [4, 8, 16, 32].map((N) => Math.abs(sliceSum(fn, 0, 0, 1, N) - exact))
    for (let i = 1; i < e.length; i++) expect(e[i - 1] / e[i]).toBeCloseTo(4, 0)
  })
})

describe('limits and continuity', () => {
  const Lv = (c: number, over: Values = {}) => ({ ...defaults(limits), case: c, ...over })
  const visibleSpheres = (root: THREE.Object3D) => {
    const out: THREE.Mesh[] = []
    root.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.geometry instanceof THREE.SphereGeometry) out.push(m)
    })
    return out
  }

  it('never shows a filled point at a removable hole', () => {
    const s = mount(limits, Lv(0))
    const g = limitSetup(Lv(0))
    const hole = new THREE.Vector3(g.X(2), g.Y(4), 0)
    for (let k = 0; k <= 60; k++) {
      const t = (s.model.duration * k) / 60
      s.update(t)
      expect(s.get('valueDot').visible).toBe(false)
      for (const sp of visibleSpheres(s.kit.root)) {
        const c = sp.getWorldPosition(new THREE.Vector3())
        // No visible sphere contains the missing point.
        expect(c.distanceTo(hole), `${sp.name} at t=${t}`).toBeGreaterThan(sp.scale.x)
      }
      if (t >= stageOf(s.model, 'target').end) {
        const ring = s.get('hole') as THREE.Mesh
        expect(ring.visible).toBe(true)
        expect(ring.geometry).toBeInstanceOf(THREE.TorusGeometry)
        expect(ring.position.distanceTo(hole)).toBeLessThan(1e-9)
      }
    }
    const end = s.update(s.model.duration)
    expect(readout(end, 'f(2) (value at the point)').value).toBe('undefined')
    expect(num(end, 'Limit as x → 2')).toBe(4)
    expect(String(readout(end, 'Verdict').value)).toMatch(/removable/)
    s.dispose()
  })

  it('beads ride the curve and both sides converge to the limit as |x − a| shrinks geometrically', () => {
    const v = Lv(0, { h0: 1.6 })
    const s = mount(limits, v)
    const g = limitSetup(v)
    const ap = stageOf(s.model, 'approach')
    let prevH = Infinity,
      prevErr = Infinity
    for (let k = 0; k <= 30; k++) {
      const f = s.update(ap.start + ((ap.end - ap.start) * k) / 30)
      const h = num(f, 'Distance |x − 2|')
      expect(h).toBeGreaterThan(0)
      expect(h).toBeLessThanOrEqual(prevH + 1e-15)
      // log-linear interpolation between h₀ and H_MIN
      const k01 = Math.log(h / 1.6) / Math.log(H_MIN / 1.6)
      expect(k01).toBeGreaterThanOrEqual(-1e-9)
      expect(k01).toBeLessThanOrEqual(1 + 1e-9)
      const fl = num(f, 'f(x) left'),
        fr = num(f, 'f(x) right')
      expect(num(f, 'x (left bead)')).toBeCloseTo(2 - h, 12)
      expect(num(f, 'x (right bead)')).toBeCloseTo(2 + h, 12)
      const err = Math.max(Math.abs(fl - 4), Math.abs(fr - 4))
      expect(err).toBeLessThanOrEqual(prevErr + 1e-9)
      prevErr = err
      prevH = h
      const L = s.at('beadLeft'),
        R = s.at('beadRight')
      expect(L.x).toBeCloseTo(g.X(2 - h), 9)
      expect(L.y).toBeCloseTo(g.Y(fl), 9)
      expect(R.x).toBeCloseTo(g.X(2 + h), 9)
      expect(R.y).toBeCloseTo(g.Y(fr), 9)
    }
    expect(prevH).toBeCloseTo(H_MIN, 12)
    expect(prevErr).toBeLessThan(1.01e-3)
    s.dispose()
  })

  it('separates a defined value from the limit (removable with f(2) = 1)', () => {
    const s = mount(limits, Lv(1))
    const g = limitSetup(Lv(1))
    const f = s.update(s.model.duration)
    expect(num(f, 'f(2) (value at the point)')).toBe(1)
    expect(num(f, 'Limit as x → 2')).toBe(4)
    expect(s.get('valueDot').visible).toBe(true)
    expect(s.at('valueDot').y).toBeCloseTo(g.Y(1), 9)
    expect(s.get('hole').visible).toBe(true)
    expect(s.at('hole').y).toBeCloseTo(g.Y(4), 9)
    expect(String(readout(f, 'Verdict').value)).toMatch(/f\(2\) = 1 ≠ 4/)
  })

  it('reports infinite one-sided limits with the correct signs', () => {
    const odd = limitModelAtEnd(4)
    expect(readout(odd.f, 'Left limit').value).toBe('−∞')
    expect(readout(odd.f, 'Right limit').value).toBe('+∞')
    expect(readout(odd.f, 'Limit as x → 2').value).toBe('does not exist')
    const ap = odd.m.at(stageOf(odd.m, 'sides').start)
    expect(num(ap, 'f(x) left')).toBeLessThan(-100)
    expect(num(ap, 'f(x) right')).toBeGreaterThan(100)
    const even = limitModelAtEnd(3)
    expect(readout(even.f, 'Left limit').value).toBe('+∞')
    expect(readout(even.f, 'Right limit').value).toBe('+∞')
    expect(readout(even.f, 'Limit as x → 2').value).toBe('+∞ (diverges)')
    expect(String(readout(even.f, 'Verdict').value)).toMatch(/\+∞/)
    // Beads that leave the window are hidden and replaced by escape arrows.
    const s = mount(limits, Lv(4))
    s.update(stageOf(s.model, 'sides').start)
    expect(s.get('beadLeft').visible).toBe(false)
    expect(s.get('beadRight').visible).toBe(false)
    s.dispose()
  })

  it('jump: one-sided limits differ and no δ works; continuous: limit equals f(2)', () => {
    const jump = limitModelAtEnd(2)
    expect(num(jump.f, 'Left limit')).toBe(2)
    expect(num(jump.f, 'Right limit')).toBe(5)
    expect(readout(jump.f, 'Limit as x → 2').value).toBe('does not exist')
    const w = jump.m.at(stageOf(jump.m, 'window').end - 0.1)
    expect(readout(w, 'δ that works').value).toBe('none exists')
    const cont = limitModelAtEnd(5)
    expect(num(cont.f, 'Limit as x → 2')).toBe(3)
    expect(num(cont.f, 'f(2) (value at the point)')).toBe(3)
    expect(String(readout(cont.f, 'Verdict').value)).toMatch(/continuous/)
  })

  it('the reported δ really keeps f within ε of the limit', () => {
    for (const c of [0, 1, 5]) {
      for (const eps of [0.1, 0.5, 0.95]) {
        const g = limitSetup(Lv(c, { eps }))
        const d = g.c.delta(eps)!
        for (let i = 1; i <= 200; i++) {
          const h = (d * i) / 201
          expect(Math.abs(g.f(2 - h) - g.L)).toBeLessThan(eps)
          expect(Math.abs(g.f(2 + h) - g.L)).toBeLessThan(eps)
        }
      }
    }
    expect(limitCases[3].delta(0.5)).toBeCloseTo(0.5, 12)
    expect(limitCases[3].right(2 + 0.49)).toBeGreaterThan(limitCases[3].M!)
  })

  function limitModelAtEnd(c: number) {
    const m = limits.model(Lv(c))
    return { m, f: m.at(m.duration) }
  }
})

describe('motion: position, velocity, acceleration', () => {
  const Mv = (over: Values) => ({ ...defaults(motionDerivatives), ...over })

  for (const motion of [0, 1, 2]) {
    it(`motion ${motion}: velocity and acceleration readouts are derivatives; car and wheels follow s(t)`, () => {
      const v = Mv({ motion })
      const s = mount(motionDerivatives, v)
      const g = motionSetup(v)
      const m = g.m
      const acc = stageOf(s.model, 'acceleration')
      const car = s.get('car'),
        wheel = s.get('wheel0')
      let prev: { s: number; phi: number } | null = null
      for (let k = 0; k <= 24; k++) {
        const f = s.update(acc.start + 0.8 + ((acc.end - acc.start - 1) * k) / 24)
        const tau = num(f, 'Time t')
        const h = 1e-5
        expect(num(f, 'Position s(t)')).toBeCloseTo(m.s(tau), 12)
        expect(num(f, 'Velocity v = ds/dt')).toBeCloseTo((m.s(tau + h) - m.s(tau - h)) / (2 * h), 6)
        expect(num(f, 'Acceleration a = dv/dt')).toBeCloseTo((m.v(tau + h) - m.v(tau - h)) / (2 * h), 5)
        expect(num(f, 'Δs/Δt (Δt = 0.01 s)')).toBeCloseTo(m.v(tau), 3)
        expect(readout(f, 'Δs/Δt (Δt = 0.01 s)').kind).toBe('numerical')
        // Car centre at the road coordinate of s(t).
        expect(car.position.x).toBeCloseTo((m.s(tau) - g.sc) * g.k, 9)
        // Rolling without slipping: angle = displacement / radius (radius in metres = WHEEL_R / k).
        const phi = -wheel.rotation.z
        expect(phi).toBeCloseTo((m.s(tau) - m.s(0)) / (WHEEL_R / g.k), 9)
        expect(num(f, 'Wheel angle φ = (s − s₀)/r')).toBeCloseTo(phi, 9)
        if (prev) expect(Math.abs(phi - prev.phi) * WHEEL_R).toBeCloseTo(Math.abs(m.s(tau) - prev.s) * g.k, 9)
        prev = { s: m.s(tau), phi }
      }
      s.dispose()
    })
  }

  it('stops exactly where v = 0 and emphasises it; the arrows show v = 0 but a ≠ 0', () => {
    const v = Mv({ motion: 0 })
    const s = mount(motionDerivatives, v)
    const f = s.update(stageOf(s.model, 'stop').end - 0.3)
    expect(num(f, 'Time t')).toBeCloseTo(1, 9)
    expect(num(f, 'Velocity v = ds/dt')).toBeCloseTo(0, 9)
    expect(readout(f, 'Velocity v = ds/dt').emphasis).toBe(true)
    expect(num(f, 'Acceleration a = dv/dt')).toBeCloseTo(-2, 9)
    expect(s.get('velocityArrow').visible).toBe(false)
    expect(s.get('accelerationArrow').visible).toBe(true)
    expect(f.note).toMatch(/at rest/)
    s.dispose()
  })

  it('odometer counts every leg; displacement is net', () => {
    const m = motionOf(Mv({ motion: 0 }))
    expect(odometer(m, 4.5)).toBeCloseTo(4 / 3 + 4 / 3 + 3.375, 12)
    expect(odometer(m, 4.5)).toBeCloseTo(simpson((t) => Math.abs(m.v(t)), 0, 1) + simpson((t) => Math.abs(m.v(t)), 1, 3) + simpson((t) => Math.abs(m.v(t)), 3, 4.5), 9)
    const end = motionDerivatives.model(Mv({ motion: 0 })).at(1e3)
    expect(num(end, 'Displacement s − s(0)')).toBeCloseTo(3.375, 12)
    expect(num(end, 'Distance (odometer)')).toBeCloseTo(6.0416666666, 9)
    const u = motionOf(Mv({ motion: 2, v0: -2, acc: 1 }))
    expect(u.zeros).toEqual([2])
    expect(u.s(6)).toBeCloseTo(6, 12)
    expect(odometer(u, 6)).toBeCloseTo(10, 12)
    const sine = motionOf(Mv({ motion: 1 }))
    for (const z of sine.zeros) expect(sine.v(z)).toBeCloseTo(0, 12)
    // No reversal: distance equals |displacement|.
    const forward = motionOf(Mv({ motion: 2, v0: 1, acc: 0.5 }))
    expect(forward.zeros).toEqual([])
    expect(odometer(forward, 6)).toBeCloseTo(Math.abs(forward.s(6) - forward.s(0)), 12)
  })
})

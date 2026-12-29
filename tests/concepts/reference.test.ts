// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { derivative, functions, H_MIN } from '../../src/concepts/calculus/derivative'
import { projectileConcept, LEAD, SLOW } from '../../src/concepts/mechanics/projectile'
import { projectile } from '../../src/simulations/projectile'
import { defaults, type Values } from '../../src/concepts/types'
import { axisOf, mount } from './harness'

const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}

describe('derivative: secant → tangent', () => {
  for (const [i, fn] of functions.entries()) {
    it(`${fn.name}: tangent touches P with slope f′(x) along the whole sweep`, () => {
      const s = mount(derivative, { ...defaults(derivative), fn: i, x0: 0.7 })
      const sweep = s.model.stages.find((x) => x.id === 'sweep')!
      for (let k = 0; k <= 10; k++) {
        const t = sweep.start + ((sweep.end - sweep.start) * k) / 10
        const f = s.update(t)
        const x = num(f, 'x')
        const P = s.at('P')
        expect(P.x).toBeCloseTo(x, 9)
        expect(P.y).toBeCloseTo(fn.f(x), 9)
        const dir = axisOf(s.get('tangent'))
        expect(dir.y / dir.x).toBeCloseTo(fn.d1(x), 6)
        // The tangent rod is centred on P.
        expect(s.get('tangent').position.distanceTo(P)).toBeLessThan(1e-9)
        // The derivative marker sits at height f′(x) on the derivative panel.
        expect(s.at('derivativeMarker').y).toBeCloseTo(fn.d1(x), 9)
        expect(num(f, 'Tangent slope f′(x)')).toBeCloseTo(fn.d1(x), 12)
      }
      s.dispose()
    })
  }

  it('secant slope converges monotonically to f′(x) as h shrinks to the stated minimum', () => {
    const s = mount(derivative, { fn: 1, x0: 1.2, h0: 1.4 })
    const limit = s.model.stages.find((x) => x.id === 'limit')!
    let previous = Infinity
    for (let k = 0; k <= 40; k++) {
      const f = s.update(limit.start + ((limit.end - limit.start) * k) / 40)
      const err = num(f, '|secant − f′(x)|')
      expect(err).toBeLessThanOrEqual(previous + 1e-12)
      previous = err
      // The secant rod passes through P and Q and its slope is the difference quotient.
      const P = s.at('P'),
        Q = s.at('Q')
      const dir = axisOf(s.get('secant'))
      expect(dir.y / dir.x).toBeCloseTo((Q.y - P.y) / (Q.x - P.x), 6)
    }
    expect(Math.abs(num(s.frame, 'h'))).toBeCloseTo(H_MIN, 12)
    expect(previous).toBeLessThan(0.005)
    s.dispose()
  })

  it('keeps Q on the drawn curve by approaching from the left near the right edge', () => {
    const s = mount(derivative, { fn: 0, x0: 2, h0: 1.6 })
    const f = s.update(s.model.stages.find((x) => x.id === 'secant')!.start + 0.1)
    expect(num(f, 'h')).toBeLessThan(0)
    s.dispose()
  })

  it('reports stationary points with the correct classification', () => {
    const m = derivative.model({ fn: 1, x0: -1, h0: 1 })
    const f = m.at(m.stages.find((x) => x.id === 'tangent')!.start + 2)
    expect(f.note).toMatch(/local maximum/)
    const g = derivative.model({ fn: 1, x0: 1, h0: 1 }).at(m.stages.find((x) => x.id === 'tangent')!.start + 2)
    expect(g.note).toMatch(/local minimum/)
  })
})

describe('projectile: kinematics drive the ball', () => {
  it('matches the closed-form level-ground range and flight time', () => {
    const p = projectile(20, 30, 0, 9.81)
    expect(p.range).toBeCloseTo((20 ** 2 * Math.sin(Math.PI / 3)) / 9.81, 10)
    expect(p.flight).toBeCloseTo((2 * 20 * 0.5) / 9.81, 10)
    expect(p.apexHeight).toBeCloseTo((10 ** 2) / (2 * 9.81), 10)
    // 45° maximises level-ground range.
    const best = [30, 40, 45, 50, 60].map((a) => projectile(20, a, 0, 9.81).range)
    expect(Math.max(...best)).toBe(best[2])
  })

  it('from a height, lands where y(T) = 0 and the best angle is below 45°', () => {
    const p = projectile(15, 40, 10, 9.81)
    const T = p.flight
    expect(10 + p.vy0 * T - 0.5 * 9.81 * T * T).toBeCloseTo(0, 9)
    const ranges = Array.from({ length: 90 }, (_, a) => projectile(15, a, 10, 9.81).range)
    expect(ranges.indexOf(Math.max(...ranges))).toBeLessThan(45)
  })

  it('positions both balls on their trajectories at every timeline position', () => {
    const v: Values = { ...defaults(projectileConcept), compare: 1 }
    const s = mount(projectileConcept, v)
    const a = projectile(v.v0, v.angle, v.h0, v.g),
      b = projectile(v.v0b, v.angleb, v.h0, v.g)
    for (let k = 0; k <= 20; k++) {
      const t = (s.model.duration * k) / 20
      s.update(t)
      const tau = Math.min(Math.max(0, t - LEAD) / SLOW, Math.max(a.flight, b.flight))
      const scale = s.frame.data.scale
      for (const [sim, name] of [
        [a, 'ballA'],
        [b, 'ballB'],
      ] as const) {
        const q = sim.at(tau)
        const ball = s.at(name)
        expect(ball.x / scale).toBeCloseTo(q.x, 6)
        expect((ball.y - 0.17) / scale).toBeCloseTo(q.y, 6)
      }
    }
    s.dispose()
  })

  it('highlights v_y = 0 at the apex and lands at the analytic range', () => {
    const v = defaults(projectileConcept)
    const p = projectile(v.v0, v.angle, v.h0, v.g)
    const m = projectileConcept.model(v)
    const apex = m.at(LEAD + SLOW * p.apexTime)
    expect(num(apex, 'v_y')).toBeCloseTo(0, 9)
    expect(apex.values.find((r) => r.label === 'v_y')!.emphasis).toBe(true)
    expect(apex.note).toMatch(/Highest point/)
    const end = m.at(m.duration)
    expect(num(end, 'x')).toBeCloseTo(p.range, 9)
    expect(num(end, 'y')).toBeCloseTo(0, 9)
    expect(m.stages.find((x) => x.id === 'apex')!.start).toBeCloseTo(LEAD + SLOW * (p.apexTime - 0.15), 9)
  })
})

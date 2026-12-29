// @vitest-environment happy-dom
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { random } from '../../src/animations/timeline'
import { defaults, sanitize, type Values } from '../../src/concepts/types'
import { concepts as dynamics } from '../../src/concepts/dynamics'
import { pendulumConcept, PENDULUM_LEAD, pivotHeight } from '../../src/concepts/dynamics/pendulum'
import { springConcept, dampingOf } from '../../src/concepts/dynamics/spring'
import { collisionConcept, CART, CONTACT_GAP, D_S, initialLayout, restitution, S_SCALE } from '../../src/concepts/dynamics/collisions'
import { rotationConcept, SR } from '../../src/concepts/dynamics/rotation'
import { circularConcept } from '../../src/concepts/dynamics/circular'
import { agm, ellipticK, exactPeriod, pendulumEnergy, pendulumRK4, smallAngleLimit, smallAngleModel, smallAnglePeriod } from '../../src/simulations/pendulum'
import { dampedOscillator, oscillatorRK4 } from '../../src/simulations/spring-mass'
import { collide1D, energyLoss, simulateCarts } from '../../src/simulations/collisions'
import { momentOfInertia, spinUp, stringDrive } from '../../src/simulations/rotation'
import { conical, whirl } from '../../src/simulations/circular-motion'
import { axisOf, mount } from './harness'

// Scene sweeps mount full concepts many times; allow for slow shared machines.
vi.setConfig({ testTimeout: 180_000 })

const rad = (d: number) => (d * Math.PI) / 180
const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}
const readout = (frame: { values: { label: string }[] }, label: string) => {
  const r = frame.values.find((x) => x.label === label)
  if (!r) throw Error(`No readout ${label}`)
  return r as { label: string; value: number | string; kind: string; emphasis?: boolean }
}
/** Length of a kit Arrow group: shaft + head. */
const arrowLength = (g: THREE.Object3D) => {
  const [shaft, head] = g.children as THREE.Mesh[]
  return shaft.scale.y + head.scale.y
}
const times = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)

describe('dynamics registry', () => {
  it('exports the five concepts with durations of 20–60 s for defaults and random parameters', () => {
    expect(dynamics.map((c) => c.id)).toEqual(['pendulum', 'spring-mass', 'collisions', 'rotational-motion', 'circular-motion'])
    for (const c of dynamics) {
      const r = random(c.id.length * 97)
      for (let k = 0; k < 20; k++) {
        const raw: Values = {}
        for (const p of c.params) raw[p.key] = p.options ? Math.floor(r() * p.options.length) : p.min + r() * (p.max - p.min)
        const v = k ? sanitize(c, raw) : defaults(c)
        const m = c.model(v)
        const tag = `${c.id} #${k} ${JSON.stringify(v)}`
        expect(m.duration, tag).toBeGreaterThanOrEqual(19.9)
        expect(m.duration, tag).toBeLessThanOrEqual(60)
        expect(m.stages.length).toBeGreaterThanOrEqual(5)
        expect(m.stages.length).toBeLessThanOrEqual(8)
        m.stages.forEach((s, i) => {
          expect(s.tex ?? '', `${c.id}/${s.id}`).toMatch(/\\textcolor\{/)
          expect(s.end, tag).toBeGreaterThanOrEqual(s.start)
          if (i) expect(s.start, tag).toBeCloseTo(m.stages[i - 1].end, 9)
          for (const level of [s.simple, s.math, s.advanced]) expect(level, tag).not.toMatch(/NaN|undefined|Infinity/)
        })
        expect(m.stages.at(-1)!.end).toBeCloseTo(m.duration, 9)
        for (const t of times(0, m.duration, 12)) {
          const f = m.at(t)
          for (const x of f.values) if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${tag} ${x.label} @${t}`).toBe(true)
          expect(f.note ?? '', tag).not.toMatch(/NaN|undefined/)
          expect(f.tex ?? '', tag).not.toMatch(/NaN|undefined/)
        }
      }
    }
  })

  it('scenes keep finite transforms for random parameters (every option combination class)', () => {
    for (const c of dynamics) {
      const r = random(c.id.length * 131 + 5)
      for (let k = 0; k < 4; k++) {
        const raw: Values = {}
        for (const p of c.params) raw[p.key] = p.options ? Math.floor(r() * p.options.length) : p.min + r() * (p.max - p.min)
        const s = mount(c, sanitize(c, raw))
        for (const t of times(0, s.model.duration, 10)) {
          s.update(t)
          s.kit.root.traverseVisible((o) => {
            for (const x of [...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray()]) expect(Number.isFinite(x), `${c.id} ${o.name}`).toBe(true)
          })
        }
        s.dispose()
      }
    }
  })
})

describe('pendulum physics', () => {
  it('AGM elliptic integral matches known values', () => {
    expect(agm(1, Math.SQRT1_2)).toBeCloseTo(0.8472130847939790866, 14)
    expect(ellipticK(0)).toBeCloseTo(Math.PI / 2, 15)
    expect(ellipticK(Math.SQRT1_2)).toBeCloseTo(1.8540746773013719, 13)
    expect(ellipticK(0.5)).toBeCloseTo(1.6857503548125961, 13)
  })

  it('small-angle (5°) RK4 period matches 2π√(L/g) within 0.1 %', () => {
    for (const [L, g] of [
      [1.2, 9.81],
      [0.4, 3.71],
      [2.5, 24],
    ]) {
      const run = pendulumRK4({ L, g, m: 1, b: 0, theta0: rad(5) }, 8 * smallAnglePeriod(L, g))
      const T = run.measuredPeriod()!
      expect(Math.abs(T / smallAnglePeriod(L, g) - 1)).toBeLessThan(1e-3)
    }
  })

  it('RK4 period at 60° and 120° matches 4√(L/g)K(sin θ₀/2) within 0.1 % (actually ≲ 1e-7)', () => {
    for (const deg of [60, 120, 170]) {
      const p = { L: 1.5, g: 9.81, m: 1, b: 0, theta0: rad(deg) }
      const Tex = exactPeriod(p.L, p.g, p.theta0)
      const run = pendulumRK4(p, 6 * Tex)
      const T = run.measuredPeriod()!
      expect(Math.abs(T / Tex - 1)).toBeLessThan(1e-3)
      expect(Math.abs(T / Tex - 1)).toBeLessThan(1e-7)
      // The small-angle formula is clearly wrong at these amplitudes.
      expect(Tex / smallAnglePeriod(p.L, p.g)).toBeGreaterThan(1.07)
    }
    // Series check: T/T₀ ≈ 1 + θ²/16 + 11θ⁴/3072 at 20°.
    const th = rad(20)
    expect(exactPeriod(1, 9.81, th) / smallAnglePeriod(1, 9.81)).toBeCloseTo(1 + th ** 2 / 16 + (11 * th ** 4) / 3072, 6)
    // The 1 % validity limit is near 23°.
    expect((smallAngleLimit(0.01) * 180) / Math.PI).toBeGreaterThan(22)
    expect((smallAngleLimit(0.01) * 180) / Math.PI).toBeLessThan(24)
  })

  it('undamped RK4 conserves energy to 1e-6 relative over the whole run, at every step', () => {
    for (const deg of [20, 90, 170]) {
      const p = { L: 0.8, g: 9.81, m: 2, b: 0, theta0: rad(deg) }
      const run = pendulumRK4(p, 40)
      const E0 = pendulumEnergy(p, p.theta0, 0).total
      let worst = 0
      for (let i = 0; i <= run.n; i++) worst = Math.max(worst, Math.abs(pendulumEnergy(p, run.x[i], run.v[i]).total / E0 - 1))
      expect(worst).toBeLessThan(1e-6)
    }
  })

  it('damped energy decreases monotonically (dE/dt = −bL²θ′² ≤ 0)', () => {
    for (const b of [0.05, 0.6, 2]) {
      const p = { L: 1.1, g: 9.81, m: 0.7, b, theta0: rad(120) }
      const run = pendulumRK4(p, 20)
      const E0 = pendulumEnergy(p, p.theta0, 0).total
      let prev = Infinity
      let worstRise = -Infinity
      for (let i = 0; i <= run.n; i++) {
        const E = pendulumEnergy(p, run.x[i], run.v[i]).total
        if (i) worstRise = Math.max(worstRise, (E - prev) / E0)
        prev = E
      }
      expect(worstRise).toBeLessThanOrEqual(1e-10)
      expect(prev).toBeLessThan(E0 * 0.999)
    }
  })

  it('small-angle model is the exact solution of the linearised ODE', () => {
    const p = { L: 1, g: 9.81, m: 1, b: 0.3, theta0: rad(10) }
    const lin = smallAngleModel(p)
    const h = 1e-4
    for (const t of times(0.1, 8, 40)) {
      const x = (s: number) => lin.at(s).x
      const xpp = (x(t + h) - 2 * x(t) + x(t - h)) / (h * h),
        xp = (x(t + h) - x(t - h)) / (2 * h)
      expect(Math.abs(xpp + (p.b / p.m) * xp + (p.g / p.L) * x(t))).toBeLessThan(1e-5)
    }
  })

  it('scene: bob = pivot + L(sin θ, −cos θ); ghost follows the small-angle model; vectors are tangent/radial', () => {
    for (const model of [0, 2]) {
      const v: Values = { ...defaults(pendulumConcept), model, L: 1.7, theta0: 75, b: 0.1 }
      const s = mount(pendulumConcept, v)
      for (const t of times(0, s.model.duration, 60)) {
        const f = s.update(t)
        const { theta, omega } = f.data.main
        const pivot = s.at('pivot')
        expect(pivot.y).toBeCloseTo(pivotHeight(v.L), 12)
        const bob = s.at('bob')
        expect(bob.x - pivot.x).toBeCloseTo(v.L * Math.sin(theta), 9)
        expect(bob.y - pivot.y).toBeCloseTo(-v.L * Math.cos(theta), 9)
        expect(bob.z).toBeCloseTo(pivot.z, 9)
        // The rod is a rigid radius of length < L ending at the bob.
        expect(axisOf(s.get('rod')).dot(new THREE.Vector3(Math.sin(theta), -Math.cos(theta), 0))).toBeCloseTo(1, 9)
        if (model === 2 && t > PENDULUM_LEAD) {
          const g = s.at('ghostBob')
          const lin = smallAngleModel({ L: v.L, g: v.g, m: v.m, b: v.b, theta0: rad(v.theta0) })
          const th = lin.at(f.data.tau).x
          expect(g.x - pivot.x).toBeCloseTo(v.L * Math.sin(th), 9)
          expect(g.y - pivot.y).toBeCloseTo(-v.L * Math.cos(th), 9)
        }
        const va = s.get('velocityArrow')
        if (va.visible) {
          const dir = axisOf(va)
          expect(Math.abs(dir.dot(new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0)))).toBeCloseTo(1, 9)
          expect(arrowLength(va)).toBeCloseTo(v.L * Math.abs(omega) * f.data.kv, 9)
        }
        const ac = s.get('centripetalArrow')
        if (ac.visible) expect(axisOf(ac).dot(new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0))).toBeCloseTo(1, 9)
      }
      s.dispose()
    }
  })

  it('model: RK4 readouts classed as simulation, closed forms as exact; turning points and the period are emphasised', () => {
    const v: Values = { ...defaults(pendulumConcept), model: 0, theta0: 60 }
    const m = pendulumConcept.model(v)
    const f = m.at(PENDULUM_LEAD + 1)
    expect(readout(f, 'θ').kind).toBe('simulation')
    expect(readout(f, 'T₀ = 2π√(L/g)').kind).toBe('exact')
    expect(readout(f, 'T exact (elliptic K, b = 0)').kind).toBe('exact')
    expect(readout(f, 'Model').kind).toBe('model')
    const run = pendulumRK4({ L: v.L, g: v.g, m: v.m, b: v.b, theta0: rad(v.theta0) }, 60)
    const r = f.data.tau // physical seconds per timeline second after the lead (f is 1 s after release)
    const turn = run.turns[0]
    const at = m.at(PENDULUM_LEAD + turn / r)
    expect(at.note).toMatch(/Turning point/)
    expect(readout(at, "ω = θ'").emphasis).toBe(true)
    expect(Math.abs(num(at, "ω = θ'"))).toBeLessThan(0.05)
    const T = exactPeriod(v.L, v.g, rad(v.theta0))
    const done = m.at(PENDULUM_LEAD + (run.crossings[2] + 0.05 * T) / r)
    expect(readout(done, 'T measured (RK4 zero crossings)').kind).toBe('simulation')
    expect(Math.abs(num(done, 'T measured (RK4 zero crossings)') / T - 1)).toBeLessThan(1e-6)
    expect(done.note).toMatch(/One full period measured/)
    const small = pendulumConcept.model({ ...v, model: 1 }).at(PENDULUM_LEAD + 1)
    expect(readout(small, 'θ').kind).toBe('exact')
  })

  it('states explicitly when the small-angle model is invalid', () => {
    for (const [deg, word] of [
      [60, /invalid/],
      [10, /valid here/],
    ] as const) {
      const m = pendulumConcept.model({ ...defaults(pendulumConcept), theta0: deg })
      const st = m.stages.find((s) => s.id === 'validity')!
      const f = m.at((st.start + st.end) / 2)
      expect(f.note).toMatch(word)
      expect(String(readout(f, 'Small-angle model').value)).toMatch(deg > 23 ? /invalid/ : /valid/)
      expect(st.simple).toMatch(deg > 23 ? /NOT valid/ : /good approximation/)
    }
  })
})

describe('spring–mass ODE', () => {
  const cases = [
    { name: 'undamped', m: 1, c: 0, k: 16 },
    { name: 'underdamped', m: 1.3, c: 1.1, k: 20 },
    { name: 'critically damped', m: 2, c: 2 * Math.sqrt(18 * 2), k: 18 },
    { name: 'overdamped', m: 0.5, c: 9, k: 10 },
  ]
  for (const q of cases)
    it(`${q.name}: closed form satisfies m x″ + c x′ + k x = 0, the initial conditions and RK4`, () => {
      const x0 = 0.37,
        v0 = -0.8
      const o = dampedOscillator(q.m, q.c, q.k, x0, v0)
      expect(o.regime).toBe(q.name)
      expect(o.at(0).x).toBeCloseTo(x0, 14)
      expect(o.at(0).v).toBeCloseTo(v0, 13)
      const h = 1e-4
      const scale = q.k * Math.max(o.amplitude, 1e-3)
      for (const t of times(0.05, 6, 60)) {
        const x = (s: number) => o.at(s).x
        const xpp = (x(t + h) - 2 * x(t) + x(t - h)) / (h * h),
          xp = (x(t + h) - x(t - h)) / (2 * h)
        expect(Math.abs(q.m * xpp + q.c * xp + q.k * x(t)) / scale).toBeLessThan(2e-5)
        // Analytic velocity is the derivative of the analytic position.
        expect(o.at(t).v).toBeCloseTo(xp, 6)
      }
      const rk = oscillatorRK4(q.m, q.c, q.k, x0, v0, 10, 1e-3)
      let worst = 0
      for (const t of times(0, 10, 400)) worst = Math.max(worst, Math.abs(rk.at(t).x - o.at(t).x), Math.abs(rk.at(t).v - o.at(t).v) / 10)
      expect(worst).toBeLessThan(1e-8)
    })

  it('energy never increases when c > 0 and stays constant when c = 0', () => {
    const d = dampedOscillator(1, 0.7, 12, 0.5, 0.4)
    let prev = Infinity
    for (const t of times(0, 15, 600)) {
      const E = d.energy(t).total
      expect(E).toBeLessThanOrEqual(prev + 1e-12)
      prev = E
    }
    const u = dampedOscillator(1, 0, 12, 0.5, 0.4)
    for (const t of times(0, 15, 60)) expect(u.energy(t).total).toBeCloseTo(u.E0, 12)
  })

  it('preset regimes produce ζ = 0, 0.2, 1, 2', () => {
    for (const [preset, z] of [
      [1, 0],
      [2, 0.2],
      [3, 1],
      [4, 2],
    ]) {
      const v: Values = { ...defaults(springConcept), preset }
      const o = dampedOscillator(v.m, dampingOf(v), v.k, v.x0, v.v0)
      expect(o.zeta).toBeCloseTo(z, 12)
    }
  })

  for (const mount of [0, 1])
    it(`scene (${mount ? 'hanging' : 'horizontal'}): coil length = rest length + x at every instant, with a fixed coil count`, () => {
      for (const preset of [0, 3, 4]) {
        const v: Values = { ...defaults(springConcept), mount, preset, x0: -0.45, v0: 0.6 }
        const s = mountScene(v)
        const spring = s.get('spring') as THREE.Mesh
        const count = spring.geometry.getAttribute('position').count
        const o = dampedOscillator(v.m, dampingOf(v), v.k, v.x0, v.v0)
        for (const t of times(0, s.model.duration, 50)) {
          const f = s.update(t)
          const d = f.data
          const expected = d.s * (d.L0 + d.delta + d.x)
          expect(spring.userData.length).toBeCloseTo(expected, 10)
          if (t > 2.3) expect(d.x).toBeCloseTo(o.at(d.tau).x, 12)
          // The geometry itself spans that length along the spring axis.
          spring.geometry.computeBoundingBox()
          const bb = spring.geometry.boundingBox!
          expect(Math.abs(bb.max.y - bb.min.y - expected)).toBeLessThan(0.02)
          expect(spring.geometry.getAttribute('position').count).toBe(count)
          // The block's attachment face sits at the spring's far end.
          const axis = axisOf(spring)
          const end = spring.position.clone().addScaledVector(axis, expected)
          const block = s.at('block')
          const toBlock = block.clone().sub(end)
          expect(toBlock.clone().normalize().dot(axis)).toBeCloseTo(1, 9)
        }
        s.dispose()
      }
    })

  function mountScene(v: Values) {
    return mount(springConcept, v)
  }
})

describe('collisions', () => {
  it('two-body formula: momentum exact, KE conserved for e = 1, sticking for e = 0, v₂′ − v₁′ = −e(u₂ − u₁)', () => {
    const r = random(42)
    for (let i = 0; i < 300; i++) {
      const m1 = 0.2 + 5 * r(),
        m2 = 0.2 + 5 * r(),
        u1 = 3 * r() - 1.5,
        u2 = 3 * r() - 1.5,
        e = [0, 1, r()][i % 3]
      const { v1, v2 } = collide1D(m1, u1, m2, u2, e)
      expect(m1 * v1 + m2 * v2).toBeCloseTo(m1 * u1 + m2 * u2, 13)
      expect(v2 - v1).toBeCloseTo(-e * (u2 - u1), 13)
      const K0 = 0.5 * m1 * u1 ** 2 + 0.5 * m2 * u2 ** 2,
        K1 = 0.5 * m1 * v1 ** 2 + 0.5 * m2 * v2 ** 2
      expect(K0 - K1).toBeCloseTo(energyLoss(m1, u1, m2, u2, e), 12)
      if (e === 1) expect(K1).toBeCloseTo(K0, 12)
      if (e === 0) expect(v1).toBe(v2)
    }
  })

  it('three-cart event sequencing conserves momentum at every event and never lets carts pass through each other', () => {
    const r = random(7)
    for (let k = 0; k < 120; k++) {
      const m = [0.2 + 5 * r(), 0.2 + 5 * r(), 0.2 + 5 * r()]
      const u = [3 * r() - 1.5, 3 * r() - 1.5, 3 * r() - 1.5]
      const e = [0, 1, r()][k % 3]
      const run = simulateCarts(m, initialLayout(3, u).y, u, e)
      const P0 = run.momentum(u)
      let last = 0
      for (const ev of run.events) {
        expect(ev.t).toBeGreaterThanOrEqual(last - 1e-12)
        last = ev.t
        expect(run.momentum(ev.after)).toBeCloseTo(P0, 12)
        expect(ev.approach).toBeGreaterThan(0)
        if (e === 1) expect(run.kinetic(ev.after)).toBeCloseTo(run.kinetic(ev.before), 11)
      }
      expect(run.momentum(run.final)).toBeCloseTo(P0, 12)
      // Afterwards no neighbouring pair is approaching.
      for (let i = 0; i < 2; i++) expect(run.final[i]).toBeLessThanOrEqual(run.final[i + 1] + 1e-12)
      for (const t of times(0, last + 5, 200)) {
        const y = run.at(t).y
        expect(y[0]).toBeLessThanOrEqual(y[1] + 1e-9)
        expect(y[1]).toBeLessThanOrEqual(y[2] + 1e-9)
      }
      if (e === 0 && run.events.length === 2) expect(run.final[0]).toBeCloseTo(run.final[2], 12)
    }
  })

  it('a known three-cart chain: equal masses, elastic, momentum passed down the line', () => {
    const run = simulateCarts([1, 1, 1], [-3.2, 0, 1.2], [0.8, 0, 0], 1)
    expect(run.events.map((e) => e.i)).toEqual([0, 1])
    expect(run.final[0]).toBeCloseTo(0, 14)
    expect(run.final[1]).toBeCloseTo(0, 14)
    expect(run.final[2]).toBeCloseTo(0.8, 14)
    expect(run.events[0].t).toBeCloseTo(4, 12)
    expect(run.events[1].t).toBeCloseTo(5.5, 12)
  })

  for (const type of [0, 1, 2])
    it(`scene (type ${type}): gliders follow the exact solution; P constant; CM uniform; contact distance respected`, () => {
      for (const count of [0, 1]) {
        const v: Values = { ...defaults(collisionConcept), type, count, v3: -0.4 }
        const s = mount(collisionConcept, v)
        const n = count ? 3 : 2
        const m = [v.m1, v.m2, v.m3].slice(0, n),
          u = [v.v1, v.v2, v.v3].slice(0, n)
        const layout = initialLayout(n, u)
        const run = simulateCarts(m, layout.y, u, restitution(v))
        expect(run.events.length).toBeGreaterThan(0)
        // Every glider starts on the track and the first contact is at the centre.
        for (let i = 0; i < n; i++) expect(Math.abs(S_SCALE * layout.y[i] + layout.offs[i])).toBeLessThan(3.3)
        const f0 = s.update(0)
        const X0 = Array.from({ length: n }, (_, i) => s.at('cart' + (i + 1)).x)
        const P0 = run.momentum(u)
        let prevCm: [number, number] | null = null
        for (const t of times(0, s.model.duration, 80)) {
          const f = s.update(t)
          const y = run.at(f.data.tau).y
          const y0 = run.at(0).y
          for (let i = 0; i < n; i++) expect(s.at('cart' + (i + 1)).x - X0[i]).toBeCloseTo(f.data.s * (y[i] - y0[i]), 9)
          for (let i = 0; i + 1 < n; i++) expect(s.at('cart' + (i + 2)).x - s.at('cart' + (i + 1)).x).toBeGreaterThanOrEqual(D_S - 1e-9)
          expect(num(f, 'P total (now)')).toBeCloseTo(P0, 12)
          const cm = s.at('centerOfMass').x
          if (prevCm && f.data.tau - prevCm[1] > 1e-6) expect((cm - prevCm[0]) / (f.data.tau - prevCm[1])).toBeCloseTo(f.data.s * run.vcm, 6)
          prevCm = [cm, f.data.tau]
          // Momentum arrows: direction and length ∝ p.
          for (let i = 0; i < n; i++) {
            const a = s.get('momentumArrow' + (i + 1))
            if (a.visible && f.data.showArrows === 1) expect(arrowLength(a)).toBeCloseTo(Math.abs(f.data.p[i]) * f.data.kc, 9)
          }
        }
        expect(f0.data.ke0).toBeCloseTo(run.kinetic(u), 12)
        const end = s.update(s.model.duration)
        if (type === 0) expect(num(end, 'KE after')).toBeCloseTo(num(end, 'KE before'), 12)
        if (type === 1) {
          expect(new Set(run.final.map((x) => x.toFixed(12))).size).toBe(1)
          // Latched gliders stay at the contact distance.
          if (run.events.length === n - 1 && run.events.every((x) => x.t <= end.data.tau))
            for (let i = 0; i + 1 < n; i++) expect(s.at('cart' + (i + 2)).x - s.at('cart' + (i + 1)).x).toBeCloseTo(CART + CONTACT_GAP, 9)
        }
        if (n === 2) expect(num(end, 'v₂′ − v₁′ (after)')).toBeCloseTo(-restitution(v) * num(end, 'u₂ − u₁ (before)'), 12)
        s.dispose()
      }
    })

  it('emphasises the collision instant in readouts and notes', () => {
    const v = defaults(collisionConcept)
    const m = collisionConcept.model(v)
    const st = m.stages.find((s) => s.id === 'impact')!
    const f = m.at((st.start + st.end) / 2)
    expect(f.note).toMatch(/Collision between gliders 1 and 2/)
    expect(readout(f, 'P total (now)').emphasis).toBe(true)
  })
})

describe('rotational motion', () => {
  it('moments of inertia and the string drive satisfy Newton’s laws', () => {
    expect(momentOfInertia(0, 4, 0.3)).toBeCloseTo(0.18, 14)
    expect(momentOfInertia(1, 4, 0.3)).toBeCloseTo(0.36, 14)
    expect(momentOfInertia(2, 4, 0.3, 0.5, 0.2)).toBeCloseTo(0.18 + 4 * 0.5 * 0.04, 14)
    const I = 0.27,
      m = 0.4,
      r = 0.06,
      g = 9.81
    const d = stringDrive(I, m, r, g)
    expect(m * g - d.tension).toBeCloseTo(m * d.accel, 12)
    expect(d.tension * r).toBeCloseTo(I * d.alpha, 12)
    expect(d.accel).toBeCloseTo(r * d.alpha, 14)
  })

  it('α = τ/I, θ = ½αt², ω = αt while the torque acts, then uniform rotation', () => {
    const v: Values = { ...defaults(rotationConcept), drive: 1, compare: 1, shape: 0, shapeB: 1 }
    const m = rotationConcept.model(v)
    const I = momentOfInertia(0, v.M, v.R)
    for (const t of times(3, m.duration, 40)) {
      const f = m.at(t)
      const a = f.data.A
      if (a.torqueOn) {
        expect(a.alpha).toBeCloseTo(v.tau / I, 12)
        expect(a.theta).toBeCloseTo(0.5 * (v.tau / I) * f.data.tau ** 2, 10)
        expect(a.omega).toBeCloseTo((v.tau / I) * f.data.tau, 10)
      } else expect(a.alpha).toBe(0)
      // Same torque, larger I (ring) ⇒ smaller ω.
      expect(f.data.B!.omega).toBeLessThanOrEqual(a.omega + 1e-12)
    }
    const s = spinUp(2, 3)
    expect(s(5).omega).toBe(6)
    expect(s(5).theta).toBeCloseTo(9 + 12, 12)
  })

  it('scene: wheel and spokes are rotated by exactly θ(t); the hanging mass drops r·θ; ω points along the axle', () => {
    const v: Values = { ...defaults(rotationConcept), compare: 1 }
    const s = mount(rotationConcept, v)
    const spoke0 = s.get('spokeA0')
    const startAngle = (() => {
      s.update(0)
      const d = new THREE.Vector3(1, 0, 0).applyQuaternion(spoke0.getWorldQuaternion(new THREE.Quaternion()))
      return Math.atan2(d.y, d.x)
    })()
    const mass0 = s.at('massA').y
    for (const t of times(0, s.model.duration, 50)) {
      const f = s.update(t)
      const th = f.data.A.theta
      expect(s.get('wheelA').rotation.z).toBeCloseTo(th, 12)
      expect(s.get('wheelB').rotation.z).toBeCloseTo(f.data.B!.theta, 12)
      const d = new THREE.Vector3(1, 0, 0).applyQuaternion(spoke0.getWorldQuaternion(new THREE.Quaternion()))
      const ang = Math.atan2(d.y, d.x)
      const diff = Math.atan2(Math.sin(ang - startAngle - th), Math.cos(ang - startAngle - th))
      expect(Math.abs(diff)).toBeLessThan(1e-9)
      expect(mass0 - s.at('massA').y).toBeCloseTo(SR * Math.min(0.62, v.r * th), 9)
      const w = s.get('omegaA')
      if (w.visible) {
        expect(axisOf(w).z).toBeCloseTo(1, 9)
        expect(arrowLength(w)).toBeCloseTo(f.data.A.omega * f.data.kw, 9)
      }
    }
    s.dispose()
  })
})

describe('circular motion', () => {
  it('conical pendulum: T sin α = mv²/r, T cos α = mg', () => {
    const c = conical(0.9, 4.5, 9.81, 0.25)
    expect(c.tension * Math.sin(c.angle)).toBeCloseTo(0.25 * c.v ** 2 / 0.9, 12)
    expect(c.tension * Math.cos(c.angle)).toBeCloseTo(0.25 * 9.81, 12)
    expect(c.ac).toBeCloseTo(c.v ** 2 / 0.9, 12)
  })

  it('acceleration = v²/r toward the centre; release is tangential; landing after √(2h/g)', () => {
    const r = 1.1,
      omega = 5,
      h = 1.6,
      g = 9.81,
      tCut = 2.3
    const w = whirl({ r, omega, h, g, tCut })
    for (const t of times(0, tCut, 50)) {
      const q = w.at(t)
      const p = new THREE.Vector3(...q.p),
        v = new THREE.Vector3(...q.v),
        a = new THREE.Vector3(...q.a)
      const toCentre = new THREE.Vector3(-p.x, 0, -p.z)
      expect(toCentre.length()).toBeCloseTo(r, 12)
      expect(a.length()).toBeCloseTo(v.lengthSq() / r, 10)
      expect(a.clone().normalize().dot(toCentre.normalize())).toBeCloseTo(1, 12)
      expect(v.dot(new THREE.Vector3(p.x, 0, p.z))).toBeCloseTo(0, 12)
    }
    const c = w.cut
    for (const t of times(tCut, tCut + w.flight, 20)) {
      const q = w.at(t),
        s = t - tCut
      expect(q.v[0]).toBeCloseTo(c.v[0], 12)
      expect(q.v[2]).toBeCloseTo(c.v[2], 12)
      // Horizontal displacement from the cut point is along the tangent.
      const d = new THREE.Vector3(q.p[0] - c.p[0], 0, q.p[2] - c.p[2])
      expect(d.x * c.v[2] - d.z * c.v[0]).toBeCloseTo(0, 12)
      expect(q.p[1]).toBeCloseTo(h - 0.5 * g * s * s, 12)
    }
    expect(w.at(tCut + w.flight + 1).p[1]).toBe(0)
    expect(w.flight).toBeCloseTo(Math.sqrt((2 * h) / g), 14)
  })

  it('scene: ball on the circle, centripetal arrow points to the centre with length ∝ v²/r, release along the tangent', () => {
    const v = defaults(circularConcept)
    const s = mount(circularConcept, v)
    for (const t of times(0, s.model.duration, 80)) {
      const f = s.update(t)
      const d = f.data
      const ball = s.at('ball')
      expect(ball.x).toBeCloseTo(d.s * d.p[0], 9)
      expect(ball.y).toBeCloseTo(d.s * d.p[1], 9)
      expect(ball.z).toBeCloseTo(d.s * d.p[2], 9)
      if (d.state === 'circle') {
        expect(Math.hypot(ball.x, ball.z)).toBeCloseTo(d.s * v.r, 9)
        const a = s.get('centripetalArrow')
        expect(a.visible).toBe(true)
        expect(axisOf(a).dot(new THREE.Vector3(-ball.x, 0, -ball.z).normalize())).toBeCloseTo(1, 9)
        expect(arrowLength(a)).toBeCloseTo((((v.omega * v.r) ** 2) / v.r) * d.ka, 9)
        const vel = axisOf(s.get('velocityArrow'))
        expect(vel.dot(new THREE.Vector3(ball.x, 0, ball.z).normalize())).toBeCloseTo(0, 9)
      } else {
        expect(s.get('centripetalArrow').visible).toBe(false)
        const cp = new THREE.Vector3(...d.cutP).multiplyScalar(d.s)
        const off = new THREE.Vector3(ball.x - cp.x, 0, ball.z - cp.z)
        if (off.length() > 1e-6) expect(off.normalize().dot(new THREE.Vector3(d.cutV[0], 0, d.cutV[2]).normalize())).toBeCloseTo(1, 9)
      }
    }
    s.dispose()
  })
})

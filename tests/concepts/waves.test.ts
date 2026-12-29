// @vitest-environment happy-dom
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { defaults, type Values } from '../../src/concepts/types'
import { LENGTH, longitudinalAmplitude, transverseLongitudinal } from '../../src/concepts/waves/transverse'
import { SPAN, standingWaves, Y0 } from '../../src/concepts/waves/standing'
import { interference, probeAt, rippleGradient, rippleHeight, steadyAmplitude } from '../../src/concepts/waves/interference'
import { DETECTOR, lanes as beatLanes, superpositionBeats } from '../../src/concepts/waves/beats'
import { fourierSeries, LAYOUT } from '../../src/concepts/waves/fourier'
import { charges, electricField, H0 } from '../../src/concepts/waves/electric'
import { compassField, magneticField } from '../../src/concepts/waves/magnetic'
import {
  coefficient,
  drivenString,
  fringePathDifferences,
  gibbsPeak,
  harmonicFrequency,
  hyperbola,
  launched,
  meanSquare,
  numericalCoefficient,
  partialSum,
  peakGain,
  rippleAmplitude,
  rmsError,
  standingWave,
  TAU,
  twoSourceAmplitude,
  wave,
} from '../../src/simulations/waves'
import { field, fieldLines, norm, potential, seedDirections, trajectory, wireField, MU0, type Vec } from '../../src/simulations/electrostatics'
import { mount } from './harness'

const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}
function positions(o: THREE.Object3D) {
  const mesh = o as THREE.InstancedMesh
  const m = new THREE.Matrix4()
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, m)
    return new THREE.Vector3().setFromMatrixPosition(m)
  })
}
const stage = (model: { stages: { id: string; start: number; end: number }[] }, id: string) => model.stages.find((s) => s.id === id)!

describe('transverse and longitudinal waves', () => {
  it('transverse beads move only perpendicular to propagation, with y = A sin(kx − ωt)', () => {
    const v: Values = { ...defaults(transverseLongitudinal), mode: 0 }
    const s = mount(transverseLongitudinal, v)
    const w = wave(v.A, v.lambda, v.f)
    const t0 = stage(s.model, 'travel').start
    let xs: number[] | null = null
    for (const t of [t0, t0 + 0.37, t0 + 1.1, t0 + 2.9]) {
      const f = s.update(t)
      const tau = f.data.tau
      expect(w.v * tau).toBeGreaterThan(LENGTH) // the front has passed every bead
      const p = positions(s.get('beads'))
      expect(p.length).toBeGreaterThan(30)
      if (!xs) xs = p.map((q) => q.x)
      p.forEach((q, i) => {
        expect(q.x).toBeCloseTo(xs![i], 12) // x never changes
        expect(q.z).toBeCloseTo(0, 12)
        // Instance matrices are stored in float32.
        expect(q.y).toBeCloseTo(v.A * Math.sin(w.k * q.x - w.omega * tau), 6)
      })
    }
    s.dispose()
  })

  it('longitudinal molecules move only along x, with s = A sin(kx₀ − ωt) about their rest positions', () => {
    const v: Values = { ...defaults(transverseLongitudinal), mode: 1 }
    const s = mount(transverseLongitudinal, v)
    const w = wave(v.A, v.lambda, v.f)
    const AL = longitudinalAmplitude(v.A, w.k)
    expect(AL * w.k).toBeLessThan(1) // particles never overtake their neighbours
    const t1 = stage(s.model, 'travel').start + 0.2
    s.update(t1)
    const p1 = positions(s.get('molecules'))
    const tau1 = s.frame.data.tau
    s.update(t1 + w.T / 2)
    const p2 = positions(s.get('molecules'))
    s.update(t1 + w.T)
    const p3 = positions(s.get('molecules'))
    expect(p1.length).toBeGreaterThan(100)
    expect(p2.length).toBe(p1.length)
    p1.forEach((q, i) => {
      expect(p2[i].y).toBeCloseTo(q.y, 12)
      expect(p2[i].z).toBeCloseTo(q.z, 12)
      expect(p3[i].x).toBeCloseTo(q.x, 5) // periodic in time with period T (float32 storage)
      const x0 = (q.x + p2[i].x) / 2 // half a period later the displacement is reversed
      expect(q.x - x0).toBeCloseTo(AL * Math.sin(w.k * x0 - w.omega * tau1), 5)
    })
    s.dispose()
  })

  it('tracked bead displacement equals A sin(kx − ωt) and the crest marker moves at ω/k', () => {
    const v = defaults(transverseLongitudinal)
    const s = mount(transverseLongitudinal, v)
    const w = wave(v.A, v.lambda, v.f)
    const travel = stage(s.model, 'travel')
    for (let k = 0; k <= 8; k++) {
      const f = s.update(travel.start + 0.1 + k * 0.6)
      const tau = f.data.tau
      const y = v.A * Math.sin(w.k * v.track - w.omega * tau)
      expect(num(f, 'Bead displacement y')).toBeCloseTo(y, 12)
      expect(s.get('trackedBead').position.x).toBeCloseTo(v.track, 12)
      expect(s.get('trackedBead').position.y).toBeCloseTo(y, 12)
      expect(num(f, 'Bead velocity ẏ')).toBeCloseTo(-v.A * w.omega * Math.cos(w.k * v.track - w.omega * tau), 12)
      // The marker sits on a crest: displacement there is +A.
      const c = f.data.crest!
      expect(launched(w, c, tau)).toBeCloseTo(v.A, 9)
      expect(s.get('crest').position.x).toBeCloseTo(c, 12)
    }
    // Speed between two times without a wrap-around.
    const m = transverseLongitudinal.model(v)
    const a = m.at(travel.start + 0.5).data.crest!,
      b = m.at(travel.start + 0.9).data.crest!
    expect((b - a) / 0.4).toBeCloseTo(w.omega / w.k, 9)
    expect(w.omega / w.k).toBeCloseTo(v.f * v.lambda, 12)
    expect(num(m.at(1), 'Wave speed v = fλ')).toBeCloseTo(v.f * v.lambda, 12)
    expect(num(m.at(1), 'Period T = 1/f')).toBeCloseTo(1 / v.f, 12)
    s.dispose()
  })

  it('compressions are where the density 1/(1 + Ak cos(kx₀ − ωt)) is largest', () => {
    const v: Values = { ...defaults(transverseLongitudinal), mode: 1 }
    const m = transverseLongitudinal.model(v)
    const f = m.at(stage(m, 'travel').start + 1)
    const w = f.data.w
    const c = f.data.compression!
    const rho = (x: number) => 1 / (1 + f.data.AL * w.k * Math.cos(w.k * x - w.omega * f.data.tau))
    for (const dx of [-0.3, -0.1, 0.1, 0.3]) expect(rho(c)).toBeGreaterThan(rho(c + dx))
  })
})

describe('standing waves', () => {
  it('the standing wave equals the sum of two travelling waves; nodes never move', () => {
    for (const n of [1, 2, 3, 6]) {
      const sw = standingWave(0.2, 4, n, 2.5)
      for (let i = 0; i < 50; i++) {
        const x = (4 * i) / 49,
          t = 0.173 * i
        expect(sw.y(x, t)).toBeCloseTo(sw.right(x, t) + sw.left(x, t), 12)
      }
      expect(sw.nodes.length).toBe(n + 1)
      for (const x of sw.nodes) for (let i = 0; i < 40; i++) expect(Math.abs(sw.y(x, i * 0.11))).toBeLessThan(1e-12)
      for (const x of sw.antinodes) expect(Math.abs(sw.y(x, 0))).toBeCloseTo(0.4, 12)
    }
  })

  it('f_n = n v / 2L with v = √(T/μ), and the scene adds the components point by point', () => {
    const v: Values = { ...defaults(standingWaves), n: 4, tension: 9, mu: 0.25, L: 5 }
    const c = Math.sqrt(9 / 0.25)
    expect(harmonicFrequency(4, c, 5)).toBeCloseTo((4 * 6) / 10, 12)
    const s = mount(standingWaves, v)
    const f = s.update(0.5)
    expect(num(f, 'f_n = nv/2L')).toBeCloseTo(2.4, 12)
    expect(num(f, 'λ_n = 2L/n')).toBeCloseTo(2.5, 12)
    expect(num(f, 'Nodes (incl. ends)')).toBe(5)
    const sup = stage(s.model, 'superpose')
    const sw = standingWave(v.A, v.L, 4, c)
    const scale = SPAN / v.L
    for (let k = 0; k < 6; k++) {
      const t = sup.start + 2 + k * 0.6
      const fr = s.update(t)
      const sum = num(fr, 'y = y_R + y_L')
      expect(sum).toBeCloseTo(num(fr, 'y_R(x, t)') + num(fr, 'y_L(x, t)'), 12)
      const xp = num(fr, 'Probe x')
      expect(sum).toBeCloseTo(sw.y(xp, t), 12)
      expect(s.at('probeSum').y).toBeCloseTo(Y0 + scale * sum, 9)
    }
    // Node markers sit at x = mL/n on the rest line.
    s.update(stage(s.model, 'nodes').start + 2)
    for (let m = 0; m <= 4; m++) {
      const p = s.at('node' + m)
      expect(p.x / scale).toBeCloseTo((m * v.L) / 4, 9)
      expect(p.y).toBeCloseTo(Y0, 12)
    }
    s.dispose()
  })

  it('the damped driven string (closed form) satisfies its boundary conditions and resonates at f_n', () => {
    const v = 2.83,
      L = 4,
      gamma = 0.12
    const s = drivenString(v, L, gamma, TAU * 0.3)
    expect(s.gain(0)).toBeCloseTo(1, 12) // y(0) = a
    expect(s.gain(L)).toBeCloseTo(0, 12) // fixed end
    // Check the ODE Y'' = −κ²Y numerically at an interior point.
    const h = 1e-3,
      x = 1.3
    const Y = (q: number) => s.shape(q)
    const d2 = [0, 1].map((k) => (Y(x + h)[k] - 2 * Y(x)[k] + Y(x - h)[k]) / (h * h))
    const [kr, ki] = s.kappa
    const k2: [number, number] = [kr * kr - ki * ki, 2 * kr * ki]
    const rhs = [-(k2[0] * Y(x)[0] - k2[1] * Y(x)[1]), -(k2[0] * Y(x)[1] + k2[1] * Y(x)[0])]
    expect(d2[0]).toBeCloseTo(rhs[0], 3)
    expect(d2[1]).toBeCloseTo(rhs[1], 3)
    for (const n of [1, 2, 3]) {
      const fn = harmonicFrequency(n, v, L)
      let best = 0,
        bestF = 0
      for (let i = -300; i <= 300; i++) {
        const f = fn * (1 + i / 3000)
        const g = peakGain(v, L, gamma, TAU * f, 200)
        if (g > best) {
          best = g
          bestF = f
        }
      }
      expect(Math.abs(bestF - fn) / fn).toBeLessThan(0.005)
      expect(best).toBeGreaterThan(8 * peakGain(v, L, gamma, TAU * (fn + 0.5 * harmonicFrequency(1, v, L)), 200))
    }
  })
})

describe('two-source interference', () => {
  const A = 0.4,
    d = 3,
    lambda = 1.2,
    k = TAU / lambda
  it('path difference 0 is constructive and λ/2 is destructive', () => {
    const p = { x: 0, y: 5 } // on the perpendicular bisector: Δr = 0
    const a = rippleAmplitude(A, Math.hypot(p.x + d / 2, p.y), 0.6)
    expect(steadyAmplitude(A, d, k, 0, p.x, p.y)).toBeCloseTo(2 * a, 12)
    // With φ = π the bisector becomes nodal.
    expect(steadyAmplitude(A, d, k, Math.PI, p.x, p.y)).toBeLessThan(1e-12)
    // A point with Δr = λ/2 on the first nodal hyperbola.
    const [x, y] = hyperbola(d, lambda / 2, 8, 40)[25]
    const r1 = Math.hypot(x + d / 2, y),
      r2 = Math.hypot(x - d / 2, y)
    expect(r2 - r1).toBeCloseTo(lambda / 2, 9)
    const A1 = rippleAmplitude(A, r1, 0.6),
      A2 = rippleAmplitude(A, r2, 0.6)
    expect(steadyAmplitude(A, d, k, 0, x, y)).toBeCloseTo(Math.abs(A1 - A2), 9)
    expect(twoSourceAmplitude(A1, A2, 0)).toBeCloseTo(A1 + A2, 12)
  })

  it('the time-domain surface reaches A₁ + A₂ on antinodal lines and |A₁ − A₂| on nodal lines', () => {
    const m = interference.model({ ...defaults(interference), d, lambda, A, phi: 0 })
    const t = stage(m, 'pattern').start + 2
    const base = m.at(t).data
    const peak = (x: number, y: number) => {
      let best = 0
      for (let i = 0; i < 400; i++) best = Math.max(best, Math.abs(rippleHeight({ ...base, tw: base.tw + (i / 400) / (base.omega / TAU) }, x, y)))
      return best
    }
    for (const kind of ['antinodal', 'nodal'] as const)
      for (const c of fringePathDifferences(d, lambda, 0, kind)) {
        const [x, y] = hyperbola(d, c, 6, 30)[12]
        const r1 = Math.hypot(x + d / 2, y),
          r2 = Math.hypot(x - d / 2, y)
        const A1 = rippleAmplitude(A, r1, 0.6),
          A2 = rippleAmplitude(A, r2, 0.6)
        expect(Math.hypot(x, y)).toBeLessThan(base.v * base.front2 - lambda) // steady state reached
        if (kind === 'antinodal') expect(peak(x, y)).toBeCloseTo(A1 + A2, 3)
        else expect(peak(x, y)).toBeCloseTo(Math.abs(A1 - A2), 3)
        // Fringe condition k(r₂ − r₁) + φ = 2πm (+π for nodal)
        const ph = (k * (r2 - r1)) / Math.PI
        expect(Math.abs(ph - Math.round(ph))).toBeLessThan(1e-9)
        expect(Math.round(ph) % 2 === 0).toBe(kind === 'antinodal')
      }
  })

  it('counts fringes, shifts them with φ and reports Δr at the probe', () => {
    expect(fringePathDifferences(3, 1.2, 0, 'antinodal')).toEqual([-2.4, -1.2, 0, 1.2, 2.4].map((x) => expect.closeTo(x, 9)))
    // Nodal path differences ±0.6, ±1.8 (±3.0 would lie on the source axis beyond the sources).
    expect(fringePathDifferences(3, 1.2, 0, 'nodal')).toEqual([-1.8, -0.6, 0.6, 1.8].map((x) => expect.closeTo(x, 9)))
    const shifted = fringePathDifferences(3, 1.2, Math.PI / 2, 'antinodal')
    for (const c of shifted) expect(((k * c + Math.PI / 2) / TAU) % 1).toBeCloseTo(0, 9)
    const s = mount(interference, { ...defaults(interference), probe: 70 })
    // Just after the probe sweep the probe rests at its parameter angle and φ has not started to move.
    const f = s.update(stage(s.model, 'phase').start + 0.1)
    const p = probeAt(70)
    const r1 = Math.hypot(p.x + d / 2, p.y),
      r2 = Math.hypot(p.x - d / 2, p.y)
    expect(num(f, 'Path difference Δr = r₂ − r₁')).toBeCloseTo(r2 - r1, 12)
    expect(num(f, 'Resultant amplitude')).toBeCloseTo(steadyAmplitude(f.data.A, d, k, 0, p.x, p.y), 12)
    expect(s.get('antinodalLines').visible).toBe(true)
    expect(s.get('nodalLines').visible).toBe(true)
    s.dispose()
  })

  it('water normals use the exact gradient of the height field', () => {
    const m = interference.model(defaults(interference))
    const d = m.at(stage(m, 'two').start + 2.3).data
    const h = 1e-5
    for (const [x, y] of [
      [0.3, 1.2],
      [-2.1, 0.7],
      [1.7, 2.9],
      [-0.4, 3.6],
    ]) {
      const [z, zx, zy] = [...rippleGradient(d, x, y)]
      expect(z).toBeCloseTo(rippleHeight(d, x, y), 14)
      expect(zx).toBeCloseTo((rippleHeight(d, x + h, y) - rippleHeight(d, x - h, y)) / (2 * h), 5)
      expect(zy).toBeCloseTo((rippleHeight(d, x, y + h) - rippleHeight(d, x, y - h)) / (2 * h), 5)
    }
    // The rendered vertex heights equal the field.
    const s = mount(interference)
    s.update(stage(s.model, 'pattern').start + 1)
    const pos = (s.get('water') as THREE.Mesh).geometry.attributes.position
    for (const k of [0, 777, 2001, pos.count - 1]) expect(pos.getY(k)).toBeCloseTo(rippleHeight(s.frame.data, pos.getX(k), -pos.getZ(k)), 5)
    s.dispose()
  })
})

describe('superposition and beats', () => {
  it('the sum lane is y₁ + y₂ and loudness peaks repeat at |f₁ − f₂|', () => {
    const v = defaults(superpositionBeats)
    const m = superpositionBeats.model(v)
    const beatsStage = stage(m, 'beats')
    const d = m.at(beatsStage.start).data
    for (let i = 0; i < 30; i++) {
      const x = i * 0.33,
        t = 3 + i * 0.41
      const l = beatLanes({ ...d, t }, x, t)
      expect(l.sum).toBeCloseTo(l.y1 + l.y2, 12)
      expect(Math.abs(l.sum)).toBeLessThanOrEqual(l.env + 1e-12)
      // Constant frequency: y₁ = A₁ sin(k₁x − ω₁t)
      expect(l.y1).toBeCloseTo(v.A1 * Math.sin((TAU * v.f1 * x) / v.v - TAU * v.f1 * t), 9)
    }
    // Envelope maxima at the listener, before the tuning glide reaches it.
    const tEnd = stage(m, 'tuning').start
    const peaks: number[] = []
    const env = (t: number) => beatLanes({ ...d, t }, DETECTOR, t).env
    for (let i = 1; 0.002 * (i + 1) < tEnd; i++) {
      const [a, b, c] = [env(0.002 * (i - 1)), env(0.002 * i), env(0.002 * (i + 1))]
      if (b > a && b >= c) peaks.push(0.002 * i)
    }
    expect(peaks.length).toBeGreaterThan(3)
    const df = Math.abs(v.f1 - v.f2)
    for (let i = 1; i < peaks.length; i++) expect(peaks[i] - peaks[i - 1]).toBeCloseTo(1 / df, 2)
    expect(num(m.at(beatsStage.start + 1), 'Beat frequency |f₁ − f₂|')).toBeCloseTo(df, 12)
  })

  it('tuning the second source slows the beats', () => {
    const m = superpositionBeats.model(defaults(superpositionBeats))
    const before = num(m.at(stage(m, 'beats').start), 'Beat frequency |f₁ − f₂|')
    const after = num(m.at(m.duration), 'Beat frequency |f₁ − f₂|')
    expect(after).toBeLessThan(before / 5)
  })
})

describe('Fourier series', () => {
  it('coefficients match their closed forms (checked by quadrature)', () => {
    for (let n = 1; n <= 9; n++) {
      expect(coefficient(0, n)).toBeCloseTo(n % 2 ? 4 / (n * Math.PI) : 0, 14)
      expect(coefficient(1, n)).toBeCloseTo((2 * (-1) ** (n + 1)) / (n * Math.PI), 14)
      expect(coefficient(2, n)).toBeCloseTo(n % 2 ? (8 * (-1) ** ((n - 1) / 2)) / (Math.PI ** 2 * n * n) : 0, 14)
      for (const kind of [0, 1, 2]) expect(numericalCoefficient(kind, n)).toBeCloseTo(coefficient(kind, n), 4)
    }
  })

  it('partial sums converge in RMS and agree with Parseval', () => {
    for (const kind of [0, 1, 2]) {
      const errs = [1, 5, 25, 101].map((N) => rmsError(kind, N, 8192))
      for (let i = 1; i < errs.length; i++) expect(errs[i]).toBeLessThan(errs[i - 1])
      expect(errs[3]).toBeLessThan(kind === 2 ? 0.002 : 0.1)
      for (const N of [1, 7, 25]) {
        let s = 0
        for (let n = 1; n <= N; n++) s += coefficient(kind, n) ** 2
        expect(rmsError(kind, N, 16384)).toBeCloseTo(Math.sqrt(meanSquare[kind] - s / 2), 3)
      }
    }
  })

  it('Gibbs overshoot tends to ≈ 1.09 of the jump; none for the continuous triangle', () => {
    // Square: max S_N → (2/π)Si(π) = 1.178980, i.e. 1.0895 of the jump measured from the bottom.
    expect(gibbsPeak(0, 401).ratio).toBeCloseTo(1.08949, 4)
    expect(gibbsPeak(0, 401).value).toBeCloseTo((2 / Math.PI) * 1.851937052, 4)
    // Sawtooth: same limit, approached more slowly because the target itself slopes near the jump.
    const saw = [101, 401, 2001].map((N) => gibbsPeak(1, N).ratio)
    expect(saw[1]).toBeGreaterThan(saw[0])
    expect(saw[2]).toBeGreaterThan(saw[1])
    expect(saw[2]).toBeCloseTo(1.0895, 3)
    // Overshoot is ≈ 9% of the jump and does not shrink with N.
    for (const N of [25, 101, 401]) expect((gibbsPeak(0, N).value - 1) / 2).toBeGreaterThan(0.088)
    expect(gibbsPeak(2, 101).value).toBeLessThanOrEqual(1)
  })

  it('the chain tip of the epicycles traces S_N(θ)', () => {
    const v = { ...defaults(fourierSeries), shape: 1, N: 9 }
    const s = mount(fourierSeries, v)
    const build = stage(s.model, 'build')
    for (let k = 0; k < 8; k++) {
      const f = s.update(build.start + k * 1.1)
      const { theta, H, w } = f.data
      const S = H.reduce((acc, n, j) => acc + w[j] * coefficient(1, n) * Math.sin(n * theta), 0)
      expect(s.at('tip').y).toBeCloseTo(LAYOUT.y0 + LAYOUT.scale * S, 9)
      expect(s.at('pen').y).toBeCloseTo(LAYOUT.y0 + LAYOUT.scale * S, 9)
      expect(num(f, 'Chain tip S_N(θ)')).toBeCloseTo(S, 12)
    }
    // After every term has grown in, the tip equals the plain partial sum.
    const f = s.update(stage(s.model, 'spectrum').start + 1)
    expect(num(f, 'Chain tip S_N(θ)')).toBeCloseTo(partialSum(1, 9, f.data.theta), 12)
    s.dispose()
  })
})

describe('electric field of point charges', () => {
  it('|E| and V are Coulomb superpositions (k = 1)', () => {
    const cs = charges(0, 1.5, 2)
    const p: Vec = [0.3, 0.7, -0.4]
    const r1 = [p[0] + 1, p[1], p[2]],
      r2 = [p[0] - 1, p[1], p[2]]
    const n1 = Math.hypot(...r1),
      n2 = Math.hypot(...r2)
    const E = r1.map((x, i) => (1.5 * x) / n1 ** 3 - (1.5 * r2[i]) / n2 ** 3)
    field(cs, p).forEach((x, i) => expect(x).toBeCloseTo(E[i], 12))
    expect(potential(cs, p)).toBeCloseTo(1.5 / n1 - 1.5 / n2, 12)
    // Midpoint of a dipole: V = 0, E points from + to −.
    expect(potential(cs, [0, 0, 0])).toBeCloseTo(0, 12)
    expect(field(cs, [0, 0, 0])[0]).toBeGreaterThan(0)
    const m = electricField.model(defaults(electricField))
    const f = m.at(1)
    const r0 = f.data.traj.at(0).p
    expect(num(f, '|E| at release point')).toBeCloseTo(norm(field(f.data.charges, r0)), 12)
    expect(num(f, 'V at release point')).toBeCloseTo(potential(f.data.charges, r0), 12)
  })

  it('traced field lines are tangent to E and run from + to − charges', () => {
    const cs = charges(0, 1, 2.6)
    const lines = fieldLines(cs, seedDirections(true))
    expect(lines.length).toBe(30)
    let ending = 0
    for (const l of lines) {
      if (l.end === 'negative') ending++
      for (let i = 0; i + 1 < l.points.length; i += 7) {
        const a = l.points[i],
          b = l.points[i + 1]
        const mid: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
        const E = field(cs, mid)
        const seg = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const dot = (seg[0] * E[0] + seg[1] * E[1] + seg[2] * E[2]) / (Math.hypot(...seg) * norm(E))
        if (l.end === 'negative' && i + 2 >= l.points.length) continue // final snap onto the charge surface
        expect(dot).toBeGreaterThan(0.999)
      }
      // Potential decreases along every field line (E = −∇V).
      expect(potential(cs, l.points.at(-1)!)).toBeLessThan(potential(cs, l.points[0]))
    }
    expect(ending).toBeGreaterThan(15)
  })

  it('the test charge conserves ½mv² + qV along its RK4 trajectory', () => {
    for (const config of [0, 3]) {
      const cs = charges(config, 1, 2.6)
      const tr = trajectory(cs, 0.2, 0.1, [-0.9, 0.55, 0.35], [0, 0, 0], 8)
      const e0 = tr.energy(tr.samples[0].p, tr.samples[0].v).total
      let moved = 0
      for (const s of tr.samples) {
        expect(Math.abs(tr.energy(s.p, s.v).total - e0)).toBeLessThan(1e-6 * Math.max(1, Math.abs(e0)))
        moved = Math.max(moved, Math.hypot(s.p[0] + 0.9, s.p[1] - 0.55, s.p[2] - 0.35))
      }
      expect(moved).toBeGreaterThan(0.5)
    }
  })

  it('the scene places the test charge on the simulated trajectory', () => {
    const s = mount(electricField)
    const test = stage(s.model, 'test')
    for (let k = 0; k < 6; k++) {
      const f = s.update(test.start + 1 + k * 1.3)
      const p = f.data.traj.at(f.data.tTest).p
      const w = s.at('testCharge')
      expect(w.x).toBeCloseTo(p[0], 9)
      expect(w.y).toBeCloseTo(p[2] + H0, 9)
      expect(w.z).toBeCloseTo(-p[1], 9)
    }
    s.dispose()
  })
})

describe('magnetic field of a straight wire', () => {
  it('B = μ₀I/(2πr) circles the wire (right-hand rule)', () => {
    expect(wireField(8, 0.02)).toBeCloseTo((MU0 * 8) / (2 * Math.PI * 0.02), 15)
    expect(wireField(8, 0.02)).toBeCloseTo(8e-5, 12)
    for (const [x, y] of [
      [2, 0],
      [0, 3],
      [-1.5, -2],
    ]) {
      const f = compassField(5, 0, x, y)
      expect(f.bx * x + f.by * y).toBeCloseTo(0, 9) // tangential
      expect(x * f.by - y * f.bx).toBeGreaterThan(0) // counter-clockwise for current along +z
      expect(Math.hypot(f.bx, f.by)).toBeCloseTo(wireField(5, Math.hypot(x, y) / 100) * 1e6, 9)
    }
    const m = magneticField.model(defaults(magneticField))
    const f = m.at(stage(m, 'distance').start + 3)
    const r = num(f, 'Probe distance r')
    expect(num(f, 'B wire = μ₀I/(2πr)')).toBeCloseTo(wireField(num(f, 'Current I'), r / 100) * 1e6, 9)
  })
})

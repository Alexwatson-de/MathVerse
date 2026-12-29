// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { defaults, type Values } from '../../src/concepts/types'
import { random } from '../../src/animations/timeline'
import { mount } from './harness'
// Vector field
import { vectorField, paddleAxis } from '../../src/concepts/advanced/vectorField'
import { BOX, curl, det3, divergence, fieldPresets, sampleAt, streamline, trajectory, seedPoints, type Vec3 } from '../../src/concepts/advanced/lib/fields'
// Flux
import { surfaceFlux, lidExact, surfaceFluxModel } from '../../src/concepts/advanced/surfaceFlux'
import { divergenceIntegral, exactFlux, fluxFields, makeSurfaces, quadratureFlux, riemann } from '../../src/concepts/advanced/lib/flux'
// Galton
import { galtonBoard, galtonModel } from '../../src/concepts/advanced/galton'
import { ballPosition, binX, galtonPaths, pegX, pegY, slotPosition } from '../../src/concepts/advanced/lib/galton'
// Dice
import { diceExperiment, diceModel, PHYSICAL } from '../../src/concepts/advanced/dice'
import { diceOutcomes, FACE_NORMALS, HALF, EDGE, qrot, supportHeight, theoretical, throwPose, topFace, type Q } from '../../src/concepts/advanced/lib/dice'
// Normal
import { normalDistribution, normalModel, sigmaArea, SAMPLES } from '../../src/concepts/advanced/normal'
import { bivariatePdf, binomialPmf, erf, erfc, integrate1, normalPdf, normalProb, Phi, PhiInv } from '../../src/concepts/advanced/lib/stats'
// Tesseract
import { tesseract, tesseractModel } from '../../src/concepts/advanced/tesseract'
import { CELLS, dist4, EDGES, FACES, PLANES, project, rotatePlane, SLICE_NORMALS, sliceAt, tilt, VERTICES, vertices4, type V4 } from '../../src/concepts/advanced/lib/hypercube'

const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}
const kindOf = (frame: { values: { label: string; kind: string }[] }, label: string) => frame.values.find((r) => r.label === label)?.kind
const stage = (m: { stages: { id: string; start: number; end: number }[] }, id: string) => m.stages.find((s) => s.id === id)!

// ───────────────────────────────── Vector fields ─────────────────────────────────
describe('vector field: div, curl and flow', { timeout: 60000 }, () => {
  const r = random(123)
  const pts: Vec3[] = Array.from({ length: 12 }, () => [(r() * 2 - 1) * 2, (r() * 2 - 1) * 2, (r() * 2 - 1) * 1.5])

  it('analytic divergence and curl match central finite differences for every preset', () => {
    const h = 1e-5
    for (const f of fieldPresets)
      for (const p of pts) {
        const J = f.J(...p)
        // Finite-difference Jacobian.
        const fd: number[] = []
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++) {
            const a = [...p] as Vec3,
              b = [...p] as Vec3
            a[j] += h
            b[j] -= h
            fd.push((f.F(...a)[i] - f.F(...b)[i]) / (2 * h))
          }
        for (let k = 0; k < 9; k++) expect(J[k], `${f.short} J${k}`).toBeCloseTo(fd[k], 6)
        expect(divergence(J)).toBeCloseTo(fd[0] + fd[4] + fd[8], 6)
        const c = curl(J)
        expect(c[0]).toBeCloseTo(fd[7] - fd[5], 6)
        expect(c[1]).toBeCloseTo(fd[2] - fd[6], 6)
        expect(c[2]).toBeCloseTo(fd[3] - fd[1], 6)
      }
  })

  it('reports the textbook values: rotation curl (0,0,2), source div 3, ABC curl F = F, bump div 2e^{-r²/2}(3 − r²)', () => {
    const rot = fieldPresets.find((f) => f.short === 'rotation')!
    expect(curl(rot.J(0.3, -1, 0.2))).toEqual([0, 0, 2])
    expect(divergence(fieldPresets.find((f) => f.short === 'source')!.J(1, 2, 3))).toBe(3)
    expect(divergence(fieldPresets.find((f) => f.short === 'sink')!.J(1, 2, 3))).toBe(-3)
    expect(curl(fieldPresets.find((f) => f.short === 'shear')!.J(0, 0, 0))).toEqual([0, 0, -1])
    const abc = fieldPresets.find((f) => f.short === 'ABC')!
    for (const p of pts) {
      const c = curl(abc.J(...p)),
        F = abc.F(...p)
      for (let i = 0; i < 3; i++) expect(c[i]).toBeCloseTo(F[i], 12)
      expect(divergence(abc.J(...p))).toBeCloseTo(0, 12)
    }
    const bump = fieldPresets.find((f) => f.short === 'bump')!
    for (const p of pts) {
      const r2 = p[0] ** 2 + p[1] ** 2 + p[2] ** 2
      expect(divergence(bump.J(...p))).toBeCloseTo(2 * Math.exp(-r2 / 2) * (3 - r2), 12)
      expect(Math.hypot(...curl(bump.J(...p)))).toBeLessThan(1e-12)
    }
  })

  it('the RK4 particle path is tangent to F and matches closed-form solutions', () => {
    for (const f of fieldPresets) {
      const tr = trajectory(f, [0.6, 0.35, -1.2])
      const s = tr.samples
      const h = tr.tauEnd / (s.length - 1)
      for (let i = 1; i < s.length - 1; i += Math.max(1, Math.floor(s.length / 40))) {
        const v = [0, 1, 2].map((k) => (s[i + 1].p[k] - s[i - 1].p[k]) / (2 * h))
        const F = f.F(...s[i].p)
        const m = Math.hypot(...F)
        if (m < 1e-6) continue
        const cos = (v[0] * F[0] + v[1] * F[1] + v[2] * F[2]) / (Math.hypot(...v) * m)
        expect(cos, f.short).toBeGreaterThan(1 - 1e-6)
        expect(Math.hypot(v[0] - F[0], v[1] - F[1], v[2] - F[2]) / m).toBeLessThan(1e-4)
      }
      // The path stays in the box (the exit point is located to within the integration error).
      for (const q of s) expect(Math.abs(q.p[0]) <= BOX[0] + 1e-4 && Math.abs(q.p[1]) <= BOX[1] + 1e-4 && Math.abs(q.p[2]) <= BOX[2] + 1e-4).toBe(true)
    }
    // Rotation: r(τ) = (r0 cos(τ+φ0), r0 sin(τ+φ0), z0) exactly.
    const rot = fieldPresets.find((f) => f.short === 'rotation')!
    const tr = trajectory(rot, [1, 0, 0.5])
    for (const tau of [0.5, 1.7, 3.1, 5.9]) {
      const p = sampleAt(tr, tau).p
      expect(p[0]).toBeCloseTo(Math.cos(tau), 6)
      expect(p[1]).toBeCloseTo(Math.sin(tau), 6)
      expect(p[2]).toBeCloseTo(0.5, 12)
    }
    // Source: r(τ) = r0 e^τ until it leaves the box.
    const src = trajectory(fieldPresets.find((f) => f.short === 'source')!, [0.5, 0.2, 0.1])
    expect(src.exited).toBe(true)
    expect(src.tauEnd).toBeCloseTo(Math.log(BOX[0] / 0.5), 6)
    const p = sampleAt(src, 1).p
    expect(p[0]).toBeCloseTo(0.5 * Math.E, 6)
  })

  it('parcel volume det D equals exp(∫ div F dτ) (Liouville) and rotation preserves the cube', () => {
    for (const f of fieldPresets) {
      const tr = trajectory(f, [0.6, 0.35, -1.2])
      for (const q of tr.samples.filter((_, i) => i % 37 === 0)) expect(det3(q.D), f.short).toBeCloseTo(Math.exp(q.divInt), 6)
    }
    const rot = trajectory(fieldPresets.find((f) => f.short === 'rotation')!, [1, 0, 0])
    const D = sampleAt(rot, 1.3).D
    // DᵀD = I for a rigid rotation.
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        let s = 0
        for (let k = 0; k < 3; k++) s += D[3 * k + i] * D[3 * k + j]
        expect(s).toBeCloseTo(i === j ? 1 : 0, 6)
      }
    const src = trajectory(fieldPresets.find((f) => f.short === 'source')!, [0.3, 0.2, 0.1])
    expect(det3(sampleAt(src, 0.6).D)).toBeCloseTo(Math.exp(3 * 0.6), 5)
  })

  it('streamlines are tangent to F', () => {
    for (const f of fieldPresets)
      for (const seed of seedPoints(4, f)) {
        const pts = streamline(f, seed)
        for (let i = 1; i < pts.length - 1; i += 7) {
          const d = [0, 1, 2].map((k) => pts[i + 1][k] - pts[i - 1][k])
          const F = f.F(...pts[i])
          const m = Math.hypot(...F)
          if (m < 1e-4 || Math.hypot(...d) < 1e-9) continue
          const cos = Math.abs(d[0] * F[0] + d[1] * F[1] + d[2] * F[2]) / (Math.hypot(...d) * m)
          expect(cos, f.short).toBeGreaterThan(0.999)
        }
      }
  })

  it('scene: particle sits at r(τ), paddle angle is ½∫curl·n̂ dτ, readouts are classified', () => {
    const v: Values = { ...defaults(vectorField), field: 1 } // rotation, curl·ẑ = 2
    const s = mount(vectorField, v)
    const curlStage = stage(s.model, 'curl')
    for (let k = 1; k <= 6; k++) {
      const t = curlStage.start + ((curlStage.end - curlStage.start) * k) / 7
      const f = s.update(t)
      const p = f.data.p
      const P = s.at('particle')
      expect(P.x).toBeCloseTo(p[0], 9)
      expect(P.y).toBeCloseTo(p[2], 9)
      expect(P.z).toBeCloseTo(-p[1], 9)
      // ω = ½·2 = 1, so the spinner angle equals the flow time.
      expect(f.data.paddleAngle).toBeCloseTo(f.data.tau, 6)
      const spin = s.get('paddleSpinner').quaternion
      const ang = 2 * Math.atan2(spin.y, spin.w)
      expect(Math.cos(ang)).toBeCloseTo(Math.cos(f.data.tau), 5)
      expect(Math.sin(ang)).toBeCloseTo(Math.sin(f.data.tau), 5)
      expect(num(f, 'div F')).toBe(0)
      expect(num(f, 'Paddle ω')).toBe(1)
    }
    expect(kindOf(s.frame, 'div F')).toBe('exact')
    expect(kindOf(s.frame, 'V/V₀ = det D')).toBe('simulation')
    expect(paddleAxis(3, [0, 0, 0])).toEqual([0, 0, 1])
    s.dispose()
  })

  it('scene: the deformed parcel has volume ratio det D', () => {
    const v: Values = { ...defaults(vectorField), field: 2 } // source
    const s = mount(vectorField, v)
    const d = stage(s.model, 'divergence')
    const f = s.update(d.start + 3)
    const pos = (s.get('parcel') as THREE.Mesh).geometry.getAttribute('position')
    // Signed volume of the closed triangle mesh.
    let vol = 0
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i),
        b = new THREE.Vector3().fromBufferAttribute(pos, i + 1),
        c = new THREE.Vector3().fromBufferAttribute(pos, i + 2)
      vol += a.dot(b.cross(c)) / 6
    }
    expect(Math.abs(vol) / 0.36 ** 3).toBeCloseTo(det3(f.data.D), 4)
    s.dispose()
  })
})

// ───────────────────────────────── Surface flux ─────────────────────────────────
describe('surface flux and the divergence theorem', { timeout: 60000 }, () => {
  it('F = (x, y, z) through the unit sphere: Riemann sums converge to 4π = ∭ 3 dV', () => {
    const sphere = makeSurfaces(1, 25)[4]
    const radial = fluxFields[0]
    let prev = Infinity
    for (const n of [4, 8, 16, 32, 64]) {
      const err = Math.abs(riemann(sphere, radial, 2 * n, n).total - 4 * Math.PI)
      expect(err).toBeLessThan(prev)
      prev = err
    }
    expect(prev).toBeLessThan(2e-3)
    expect(quadratureFlux(sphere, radial)).toBeCloseTo(4 * Math.PI, 10)
    expect(exactFlux(4, 0, 1, 25)).toBeCloseTo(4 * Math.PI, 14)
    expect(divergenceIntegral(sphere, radial)).toBeCloseTo(4 * Math.PI, 12)
  })

  it('closed forms agree with high-order quadrature (hemisphere 2πR³, plane patch, paraboloid, cylinder…)', { timeout: 120000 }, () => {
    for (const R of [0.8, 1.7])
      for (const tiltDeg of [0, 40]) {
        const surfaces = makeSurfaces(R, tiltDeg)
        surfaces.forEach((s, si) =>
          fluxFields.forEach((f, fi) => {
            const ex = exactFlux(si, fi, R, tiltDeg)
            if (ex === null) return
            expect(quadratureFlux(s, f, 12, 8), `${s.short}/${f.short} R=${R}`).toBeCloseTo(ex, 8)
          }),
        )
        expect(exactFlux(0, 0, R, tiltDeg)).toBeCloseTo(2 * Math.PI * R ** 3, 12)
      }
  })

  it('the midpoint rule is second order: halving the patches cuts the error about four times', () => {
    const s = makeSurfaces(1.4, 25)[0]
    const f = fluxFields[2]
    const ex = exactFlux(0, 2, 1.4, 25)!
    const e1 = Math.abs(riemann(s, f, 16, 8).total - ex),
      e2 = Math.abs(riemann(s, f, 32, 16).total - ex)
    expect(e1 / e2).toBeGreaterThan(3.5)
    expect(e1 / e2).toBeLessThan(4.5)
  })

  it('divergence theorem: surface flux + lid flux = ∭ div F dV for every closable surface and field', { timeout: 120000 }, () => {
    for (const R of [0.8, 2]) {
      const surfaces = makeSurfaces(R, 25)
      surfaces.forEach((s, si) => {
        if (!s.lids) return
        fluxFields.forEach((f, fi) => {
          const panels = f.charge ? 32 : 8
          const surfaceFluxQ = quadratureFlux(s, f, panels, 8)
          const lid = s.lids!.reduce((a, l) => a + quadratureFlux(l, f, panels, 8), 0)
          const div = divergenceIntegral(s, f)!
          expect(surfaceFluxQ + lid, `${s.short}/${f.short}`).toBeCloseTo(div, 6)
          const lx = lidExact(si, fi, R)
          if (lx !== null) expect(lid).toBeCloseTo(lx, 8)
        })
      })
    }
  })

  it('normals are r_u × r_v up to a consistent sign and point outward', () => {
    for (const s of makeSurfaces(1.3, 30)) {
      const h = 1e-6
      for (const [u, v] of [
        [0.3, 0.4],
        [2.1, 0.7],
        [4.4, 0.2],
      ]) {
        const uu = s.u[0] + ((s.u[1] - s.u[0]) * u) / 6.3,
          vv = s.v[0] + (s.v[1] - s.v[0]) * v
        const ru = [0, 1, 2].map((k) => (s.r(uu + h, vv)[k] - s.r(uu - h, vv)[k]) / (2 * h))
        const rv = [0, 1, 2].map((k) => (s.r(uu, vv + h)[k] - s.r(uu, vv - h)[k]) / (2 * h))
        const cr = [ru[1] * rv[2] - ru[2] * rv[1], ru[2] * rv[0] - ru[0] * rv[2], ru[0] * rv[1] - ru[1] * rv[0]]
        const N = s.N(uu, vv)
        const m = Math.hypot(...cr)
        expect(Math.abs(cr[0] * N[0] + cr[1] * N[1] + cr[2] * N[2]) / (m * Math.hypot(...N))).toBeCloseTo(1, 6)
        expect(Math.hypot(...N)).toBeCloseTo(m, 5)
        // Outward: away from an interior point (or upward for the open plane patch).
        const p = s.r(uu, vv)
        const inside = s.short === 'cylinder' ? [0, 0, p[2]] : [0, 0, s.short === 'sphere' ? 0 : -1]
        const out = [p[0] - inside[0], p[1] - inside[1], p[2] - inside[2]]
        expect(N[0] * out[0] + N[1] * out[1] + N[2] * out[2], s.short).toBeGreaterThan(0)
      }
    }
  })

  it('model: running sum ends at the full Riemann sum; readouts separate exact and numerical', () => {
    for (const [surface, field] of [
      [0, 0],
      [4, 4],
      [1, 4],
    ]) {
      const v: Values = { ...defaults(surfaceFlux), surface, field }
      const m = surfaceFluxModel(v)
      const acc = stage(m, 'accumulate')
      const end = m.at(acc.end - 0.01)
      const s = makeSurfaces(v.R, v.tilt)[surface]
      const [nu, nv] = s.counts(v.n)
      expect(num(end, 'Running Riemann sum')).toBeCloseTo(riemann(s, fluxFields[field], nu, nv).total, 10)
      expect(kindOf(end, 'Running Riemann sum')).toBe('numerical')
      const ex = exactFlux(surface, field, v.R, v.tilt)
      if (ex === null) expect(kindOf(end, 'Reference Φ (quadrature)')).toBe('numerical')
      else expect(num(end, 'Exact flux Φ')).toBeCloseTo(ex, 12)
    }
    // Gauss's law for the point charge on the sphere is exact: 4π.
    const g = surfaceFluxModel({ ...defaults(surfaceFlux), surface: 4, field: 4 })
    expect(num(g.at(g.duration), 'Exact flux Φ')).toBeCloseTo(4 * Math.PI, 12)
    expect(num(g.at(g.duration), '∭ div F dV')).toBeCloseTo(4 * Math.PI, 12)
  })

  it('scene: lit patches match the running count and normals point outward', () => {
    const s = mount(surfaceFlux)
    const acc = stage(s.model, 'accumulate')
    const f = s.update(acc.start + (acc.end - acc.start) * 0.6)
    const k = f.data.k[0]
    expect(k).toBeGreaterThan(0)
    const patches = s.get('patches0') as THREE.Mesh
    expect(patches.geometry.drawRange.count).toBe(k * 16 * 6)
    const normals = s.get('normals') as THREE.InstancedMesh
    const m4 = new THREE.Matrix4(),
      pos = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      sc = new THREE.Vector3()
    for (let i = 0; i < k; i += 5) {
      normals.getMatrixAt(i, m4)
      m4.decompose(pos, q, sc)
      const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
      const p = pos.clone() // hemisphere centred at the origin (world group lifted)
      expect(dir.dot(p.normalize())).toBeGreaterThan(0.99)
    }
    s.dispose()
  })
})

// ───────────────────────────────── Galton board ─────────────────────────────────
describe('galton board', { timeout: 60000 }, () => {
  it('is reproducible for a seed and differs between seeds', () => {
    const a = galtonPaths(10, 0.5, 200, 7),
      b = galtonPaths(10, 0.5, 200, 7),
      c = galtonPaths(10, 0.5, 200, 8)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
    const m1 = galtonModel({ ...defaults(galtonBoard), seed: 7 }),
      m2 = galtonModel({ ...defaults(galtonBoard), seed: 7 }),
      m3 = galtonModel({ ...defaults(galtonBoard), seed: 99 })
    expect(m1.at(30).data.sim.counts).toEqual(m2.at(30).data.sim.counts)
    expect(m1.at(30).data.sim.counts).not.toEqual(m3.at(30).data.sim.counts)
  })

  it('bin counts sum to the number of balls and every ball has landed by the end', () => {
    for (const balls of [20, 150, 400]) {
      const m = galtonModel({ ...defaults(galtonBoard), balls, rows: 12, p: 0.35 })
      const sim = m.at(0).data.sim
      expect(sim.counts.reduce((x, y) => x + y, 0)).toBe(balls)
      const end = m.at(m.duration)
      expect(num(end, 'Balls landed N')).toBe(balls)
      expect(stage(m, 'many').end).toBeGreaterThan(Math.max(...sim.lands))
      // Empirical mean readout equals the mean bin.
      expect(num(end, 'Empirical mean k̄')).toBeCloseTo(sim.balls.reduce((s, b) => s + b.bin, 0) / balls, 12)
      expect(kindOf(end, 'Empirical mean k̄')).toBe('simulation')
      expect(kindOf(end, 'Theoretical mean np')).toBe('exact')
    }
  })

  it('large runs: empirical mean within 3 standard errors of np, variance near np(1 − p)', () => {
    for (const [rows, p, seed] of [
      [10, 0.5, 1],
      [14, 0.3, 2],
      [6, 0.7, 3],
      [12, 0.55, 4],
    ]) {
      const N = 40000
      const bins = galtonPaths(rows, p, N, seed).map((path) => path.reduce((a, b) => a + b, 0))
      const mean = bins.reduce((a, b) => a + b, 0) / N
      const variance = bins.reduce((a, b) => a + (b - mean) ** 2, 0) / (N - 1)
      const se = Math.sqrt((rows * p * (1 - p)) / N)
      expect(Math.abs(mean - rows * p)).toBeLessThan(3 * se)
      expect(Math.abs(variance / (rows * p * (1 - p)) - 1)).toBeLessThan(0.04)
      // Frequencies agree with the binomial pmf.
      for (let k = 0; k <= rows; k++) {
        const pk = binomialPmf(rows, k, p)
        const fk = bins.filter((b) => b === k).length / N
        expect(Math.abs(fk - pk)).toBeLessThan(4 * Math.sqrt((pk * (1 - pk)) / N) + 1e-9)
      }
    }
  })

  it('balls bounce from peg to peg according to their path', () => {
    const m = galtonModel(defaults(galtonBoard))
    const sim = m.at(0).data.sim
    const L = sim.layout
    for (const b of [0, 3, 120]) {
      const ball = sim.balls[b]
      let j = 0
      for (let r = 0; r < L.rows; r++) {
        const at = ballPosition(sim, b, ball.release + ball.hop * (0.8 + r))!
        expect(at[0]).toBeCloseTo(pegX(L, r, j), 9)
        expect(at[1]).toBeCloseTo(pegY(L, r) + L.rPeg + L.rb, 9)
        j += ball.path[r]
      }
      const entry = ballPosition(sim, b, ball.enterBin)!
      expect(entry[0]).toBeCloseTo(binX(L, ball.bin), 9)
    }
  })

  it('scene: balls at rest sit exactly on their bin stacks, one ball per slot', () => {
    const v = { ...defaults(galtonBoard), balls: 260, rows: 9, p: 0.6, seed: 31 }
    const s = mount(galtonBoard, v)
    const f = s.update(s.model.duration)
    const sim = f.data.sim
    const L = sim.layout
    const balls = s.get('balls') as THREE.InstancedMesh
    const m4 = new THREE.Matrix4(),
      pos = new THREE.Vector3()
    const perBin = new Array(L.rows + 1).fill(0)
    const seen = new Set<string>()
    sim.balls.forEach((ball, i) => {
      balls.getMatrixAt(i, m4)
      pos.setFromMatrixPosition(m4)
      const [x, y] = slotPosition(L, ball.bin, ball.slot)
      // Instance matrices are stored in float32.
      expect(pos.x).toBeCloseTo(x, 6)
      expect(pos.y).toBeCloseTo(y, 6)
      const k = Math.round(pos.x / L.dx + L.rows / 2)
      perBin[k]++
      seen.add(`${pos.x.toFixed(6)},${pos.y.toFixed(6)}`)
      // Inside the bin walls and above the floor.
      expect(Math.abs(pos.x - binX(L, ball.bin))).toBeLessThan(L.dx / 2 - L.rb * 0.9)
      expect(pos.y - L.rb).toBeGreaterThanOrEqual(L.floor - 1e-9)
      expect(pos.y + L.rb).toBeLessThanOrEqual(L.binTop + 1e-9)
    })
    expect(perBin).toEqual(sim.counts)
    expect(seen.size).toBe(sim.balls.length)
    s.dispose()
  })
})

// ───────────────────────────────── Dice ─────────────────────────────────
describe('dice experiment', { timeout: 60000 }, () => {
  const faceUp = (q: THREE.Quaternion) => {
    let best = 0,
      y = -Infinity
    for (const [face, n] of Object.entries(FACE_NORMALS)) {
      const w = new THREE.Vector3(...n).applyQuaternion(q)
      if (w.y > y) {
        y = w.y
        best = +face
      }
    }
    return { face: best, y }
  }

  it('the die mesh lands with the PRNG outcome on top after every displayed throw (both modes)', () => {
    for (const mode of [0, 1]) {
      const v = { ...defaults(diceExperiment), mode, rolls: 300, seed: 5 }
      const s = mount(diceExperiment, v)
      const exp = s.model.at(0).data.exp
      for (const [d, name] of [
        [0, 'dieA'],
        [1, 'dieB'],
      ] as const) {
        if (d >= exp.outcomes.length) continue
        for (const th of exp.throws[d]) {
          s.update(th.start + th.duration + 1e-6)
          const q = s.get(name).getWorldQuaternion(new THREE.Quaternion())
          const up = faceUp(q)
          expect(up.face).toBe(exp.outcomes[d][th.index])
          expect(up.y).toBeCloseTo(1, 9) // lying flat
          expect(s.get(name).position.y).toBeCloseTo(HALF, 9)
          expect(topFace(th.final.q)).toBe(exp.outcomes[d][th.index])
        }
      }
      // At the end the dice show the last roll of the sequence.
      s.update(s.model.duration)
      expect(faceUp(s.get('dieA').getWorldQuaternion(new THREE.Quaternion())).face).toBe(exp.outcomes[0][v.rolls - 1])
      s.dispose()
    }
  })

  it('tumbling dice never sink into the felt (support height bound)', () => {
    const m = diceModel({ ...defaults(diceExperiment), mode: 1 })
    const exp = m.at(0).data.exp
    const corners: [number, number, number][] = []
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push([x * (HALF - EDGE), y * (HALF - EDGE), z * (HALF - EDGE)])
    for (const th of exp.throws[0].slice(0, PHYSICAL + 4))
      for (let k = 0; k <= 60; k++) {
        const pose = throwPose(th, th.start + (th.duration * k) / 60)
        const lowest = Math.min(...corners.map((c) => qrot(pose.q, c)[1])) - EDGE
        expect(pose.p[1] + lowest).toBeGreaterThan(-1e-9)
        expect(supportHeight(pose.q, HALF, EDGE)).toBeCloseTo(-lowest, 9)
      }
  })

  it('relative frequencies sum to 1 and counts sum to the rolls counted', () => {
    for (const mode of [0, 1]) {
      const m = diceModel({ ...defaults(diceExperiment), mode })
      const exp = m.at(0).data.exp
      for (let k = 1; k <= 20; k++) {
        const f = m.at((m.duration * k) / 20)
        const n = f.data.m
        const c = Array.from(exp.prefix[n])
        expect(c.reduce((a, b) => a + b, 0)).toBe(n)
        if (n) expect(c.reduce((a, b) => a + b / n, 0)).toBeCloseTo(1, 12)
        expect(num(f, 'Rolls counted n')).toBe(n)
      }
      expect(m.at(m.duration).data.m).toBe(exp.N)
    }
  })

  it('two-dice theory: P(S = s) = (6 − |s − 7|)/36 matches enumeration of the 36 outcomes', () => {
    const { categories, probs } = theoretical(true)
    const counts = new Map<number, number>()
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) counts.set(a + b, (counts.get(a + b) ?? 0) + 1)
    categories.forEach((s, k) => expect(probs[k]).toBeCloseTo(counts.get(s)! / 36, 15))
    expect(probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 14)
    expect(categories.reduce((a, s, k) => a + s * probs[k], 0)).toBeCloseTo(7, 14)
    const one = theoretical(false)
    expect(one.probs.every((p) => p === 1 / 6)).toBe(true)
  })

  it('seeded outcomes are reproducible, uniform and the frequencies converge (law of large numbers)', () => {
    expect(diceOutcomes(true, 50, 9)).toEqual(diceOutcomes(true, 50, 9))
    expect(diceOutcomes(true, 50, 9)).not.toEqual(diceOutcomes(true, 50, 10))
    const [a] = diceOutcomes(false, 60000, 3)
    const chi = [1, 2, 3, 4, 5, 6].reduce((s, k) => s + (a.filter((x) => x === k).length - 10000) ** 2 / 10000, 0)
    expect(chi).toBeLessThan(20.5) // χ²₅ 99.9th percentile
    const m = diceModel({ ...defaults(diceExperiment), rolls: 5000, seed: 2 })
    const early = num(m.at(stage(m, 'fast').start + 1), 'max |f̂ₖ − pₖ|')
    const late = num(m.at(m.duration), 'max |f̂ₖ − pₖ|')
    expect(late).toBeLessThan(early)
    expect(late).toBeLessThan(4 * Math.sqrt((1 / 6) * (5 / 6) / 5000) + 0.01)
  })

  it('scene: bars show relative frequencies once fast-forwarding has finished its fade', () => {
    const s = mount(diceExperiment)
    const f = s.update(s.model.duration)
    const bars = s.get('bars') as THREE.InstancedMesh
    const m4 = new THREE.Matrix4(),
      p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      sc = new THREE.Vector3()
    const exp = f.data.exp
    for (let k = 0; k < 6; k++) {
      bars.getMatrixAt(k, m4)
      m4.decompose(p, q, sc)
      expect(sc.y).toBeCloseTo((exp.prefix[f.data.m][k] / f.data.m) * 13.2, 5)
    }
    s.dispose()
  })
})

// ───────────────────────────────── Normal distribution ─────────────────────────────────
describe('normal distribution', { timeout: 60000 }, () => {
  it('±kσ areas are the erf values 68.27 / 95.45 / 99.73 % and match numerical integration', () => {
    const ref = [0.682689492137086, 0.954499736103642, 0.99730020393674]
    for (const k of [1, 2, 3]) {
      expect(sigmaArea(k)).toBeCloseTo(ref[k - 1], 12)
      for (const [mu, sigma] of [
        [0, 1],
        [1.3, 0.6],
        [-2, 2.4],
      ]) {
        const numeric = integrate1((x) => normalPdf(x, mu, sigma), mu - k * sigma, mu + k * sigma, 40, 10)
        expect(Math.abs(numeric - sigmaArea(k))).toBeLessThan(1e-6)
        expect(normalProb(mu - k * sigma, mu + k * sigma, mu, sigma)).toBeCloseTo(ref[k - 1], 12)
      }
    }
  })

  it('erf, erfc, Φ and Φ⁻¹ match reference values', () => {
    expect(erf(0.5)).toBeCloseTo(0.520499877813047, 14)
    expect(erf(1)).toBeCloseTo(0.842700792949715, 14)
    expect(erf(2.9)).toBeCloseTo(0.999958902121900, 13)
    expect(erfc(4) / 1.541725790028002e-8).toBeCloseTo(1, 10)
    expect(erf(-1.7)).toBeCloseTo(-erf(1.7), 15)
    expect(Phi(1.959963984540054)).toBeCloseTo(0.975, 12)
    expect(PhiInv(0.975)).toBeCloseTo(1.959963984540054, 10)
    expect(PhiInv(0.995)).toBeCloseTo(2.575829303548901, 10)
  })

  it('the density integrates to 1 for every μ, σ, and P(a ≤ X ≤ b) matches quadrature', () => {
    for (const [mu, sigma] of [
      [0, 1],
      [1.5, 0.45],
      [-1, 2.25],
    ]) {
      expect(integrate1((x) => normalPdf(x, mu, sigma), mu - 12 * sigma, mu + 12 * sigma)).toBeCloseTo(1, 12)
      expect(normalProb(-0.5, 1.5, mu, sigma)).toBeCloseTo(integrate1((x) => normalPdf(x, mu, sigma), -0.5, 1.5, 40, 10), 10)
    }
    const m = normalModel(defaults(normalDistribution))
    const sh = stage(m, 'shape')
    for (let k = 0; k <= 8; k++) {
      const f = m.at(sh.start + ((sh.end - sh.start) * k) / 8)
      expect(num(f, 'Area under curve ∫f dx')).toBeCloseTo(1, 10)
      expect(kindOf(f, 'Area under curve ∫f dx')).toBe('numerical')
      expect(num(f, 'Peak height 1/(σ√2π)')).toBeCloseTo(1 / (num(f, 'Standard deviation σ') * Math.sqrt(2 * Math.PI)), 12)
    }
  })

  it('bivariate density matches the matrix formula, integrates to 1 and has normal marginals', () => {
    const r = random(4)
    for (let i = 0; i < 20; i++) {
      const [x, y, mx, my] = [r() * 4 - 2, r() * 4 - 2, r() - 0.5, r() - 0.5]
      const sx = 0.5 + r(),
        sy = 0.5 + r(),
        rho = r() * 1.6 - 0.8
      const S = [sx * sx, rho * sx * sy, rho * sx * sy, sy * sy]
      const det = S[0] * S[3] - S[1] * S[2]
      const inv = [S[3] / det, -S[1] / det, -S[2] / det, S[0] / det]
      const dx = x - mx,
        dy = y - my
      const q = dx * (inv[0] * dx + inv[1] * dy) + dy * (inv[2] * dx + inv[3] * dy)
      expect(bivariatePdf(x, y, mx, my, sx, sy, rho)).toBeCloseTo(Math.exp(-q / 2) / (2 * Math.PI * Math.sqrt(det)), 13)
    }
    const total = integrate1((x) => integrate1((y) => bivariatePdf(x, y, 0.3, 0, 1.1, 0.8, 0.6), -9, 9, 18, 10), -9, 9, 18, 10)
    expect(total).toBeCloseTo(1, 9)
    for (const x of [-1.2, 0, 0.7, 2.1]) expect(integrate1((y) => bivariatePdf(x, y, 0.3, 0, 1.1, 0.8, 0.6), -9, 9, 18, 10)).toBeCloseTo(normalPdf(x, 0.3, 1.1), 10)
  })

  it('confidence intervals: z*·σ/√n half-widths and a coverage count consistent with the samples', () => {
    const v: Values = { ...defaults(normalDistribution), level: 1 }
    const m = normalModel(v)
    const f = m.at(m.duration)
    expect(f.data.samples.length).toBe(SAMPLES)
    for (const s of f.data.samples) {
      expect((s.hi - s.lo) / 2).toBeCloseTo((1.959963984540054 * v.sigma) / 5, 9)
      expect(s.covers).toBe(s.lo <= v.mu && v.mu <= s.hi)
    }
    const covered = f.data.samples.filter((s) => s.covers).length
    expect(f.values.find((r) => r.label === 'Intervals containing μ')?.value).toBe(`${covered} of ${SAMPLES}`)
    // The shaded region at the end is the central 95 % band.
    expect(normalProb(f.data.sa, f.data.sb, f.data.mu, f.data.sigma)).toBeCloseTo(0.95, 10)
  })

  it('scene: the wall profile follows f(x) and the mountain is the bivariate density', () => {
    const s = mount(normalDistribution)
    const f = s.update(stage(s.model, 'bands').end - 0.1)
    const curve = s.get('bellCurve') as THREE.Mesh
    const pos = curve.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i += 97) {
      const y = pos.getY(i)
      if (y > 0.01) expect(y).toBeCloseTo(Math.max(0.002, f.data.K1 * normalPdf(pos.getX(i), f.data.mu, f.data.sigma)), 5)
    }
    const mtn = s.get('mountain') as THREE.Mesh
    const mp = mtn.geometry.getAttribute('position')
    for (let i = 0; i < mp.count; i += 211) {
      const x = mp.getX(i),
        y = -mp.getZ(i)
      expect(mp.getY(i)).toBeCloseTo(0.02 + f.data.K2 * bivariatePdf(x, y, f.data.mu, 0, f.data.sigma, f.data.sy, f.data.rho), 4)
    }
    s.dispose()
  })
})

// ───────────────────────────────── Tesseract ─────────────────────────────────
describe('tesseract', { timeout: 60000 }, () => {
  it('has 16 vertices, 32 edges of length 2, 24 faces and 8 cells (Euler characteristic 0)', () => {
    expect(VERTICES.length).toBe(16)
    expect(new Set(VERTICES.map((v) => v.join())).size).toBe(16)
    expect(EDGES.length).toBe(32)
    for (const [a, b] of EDGES) expect(dist4(VERTICES[a], VERTICES[b])).toBe(2)
    for (let i = 0; i < 16; i++) expect(EDGES.filter((e) => e.includes(i)).length).toBe(4)
    expect(FACES.length).toBe(24)
    for (const f of FACES) for (let k = 0; k < 4; k++) expect(dist4(VERTICES[f[k]], VERTICES[f[(k + 1) % 4]])).toBe(2)
    expect(CELLS.length).toBe(8)
    expect(16 - 32 + 24 - 8).toBe(0)
  })

  it('rotations in every plane (and the tilt) preserve all 4D distances', () => {
    const r = random(77)
    for (let trial = 0; trial < 20; trial++) {
      const pose = { extrude: [1, 1, 1, 1] as V4, plane1: Math.floor(r() * 6), angle1: r() * 7, plane2: Math.floor(r() * 6), angle2: r() * 7, tiltN: SLICE_NORMALS[trial % 3].n, tilt: r() }
      const v = vertices4(pose)
      for (const [a, b] of EDGES) expect(dist4(v[a], v[b])).toBeCloseTo(2, 12)
      for (let i = 0; i < 16; i++) expect(Math.hypot(...v[i])).toBeCloseTo(2, 12)
    }
    expect(rotatePlane([1, 0, 0, 0], PLANES[0], Math.PI / 2)[3]).toBeCloseTo(1, 15)
    // The full tilt carries n̂ onto +w.
    for (const s of SLICE_NORMALS) {
      const n = s.n.map((x) => x / Math.hypot(...s.n)) as V4
      const t = tilt(n, s.n, 1)
      expect(t[3]).toBeCloseTo(1, 12)
    }
  })

  it('scene vertices are the perspective projection (x, y, z)·d/(d − w)', () => {
    const s = mount(tesseract)
    const rot = stage(s.model, 'rotate')
    for (const t of [rot.start + 1, rot.start + 4.4, stage(s.model, 'double').start + 2]) {
      const f = s.update(t)
      const v4 = vertices4(f.data.pose)
      const inst = s.get('vertices') as THREE.InstancedMesh
      const m4 = new THREE.Matrix4(),
        p = new THREE.Vector3()
      const g = s.get('tesseract')
      v4.forEach((v, i) => {
        inst.getMatrixAt(i, m4)
        p.setFromMatrixPosition(m4).applyMatrix4(g.matrixWorld)
        const k = f.data.d / (f.data.d - v[3])
        const P = project(v, f.data.d)
        expect(P[0]).toBeCloseTo(v[0] * k, 12)
        expect(p.x).toBeCloseTo(g.position.x + 0.8 * P[0], 6)
        expect(p.y).toBeCloseTo(g.position.y + 0.8 * P[1], 6)
        expect(p.z).toBeCloseTo(g.position.z + 0.8 * P[2], 6)
      })
      // Edge lengths before projection stay 2.
      expect(f.values.find((r) => r.label === '4D edge lengths')?.value).toBe('2 … 2')
    }
    s.dispose()
  })

  it('the cross-section w = 0 is the cube [−1,1]³ (8 vertices, 6 faces, volume 8)', () => {
    const s = sliceAt(VERTICES, 0)
    expect(s.points.length).toBe(8)
    expect(s.faces.length).toBe(6)
    expect(s.volume).toBeCloseTo(8, 12)
    for (const p of s.points) for (const x of p) expect(Math.abs(x)).toBeCloseTo(1, 12)
    for (const c of [-0.7, 0.4, 0.99]) expect(sliceAt(VERTICES, c).volume).toBeCloseTo(8, 12)
    expect(sliceAt(VERTICES, 1.2).points.length).toBe(0)
  })

  it('tilted slices: tetrahedron near the vertex, regular octahedron (volume 32/3) at the centre', () => {
    const v = vertices4({ extrude: [1, 1, 1, 1], plane1: 0, angle1: 0, plane2: 5, angle2: 0, tiltN: SLICE_NORMALS[0].n, tilt: 1 })
    const mid = sliceAt(v, 0)
    expect(mid.points.length).toBe(6)
    expect(mid.faces.length).toBe(8)
    expect(mid.volume).toBeCloseTo(32 / 3, 9)
    const near = sliceAt(v, 1.8)
    expect(near.points.length).toBe(4)
    expect(near.faces.length).toBe(4)
    // n̂·x = c with n̂ = (1,1,1,1)/2 means x+y+z+w = 2c: the cut is t = 4 − 2c along the 4 edges at (1,1,1,1),
    // a regular tetrahedron of edge t√2 and volume a³/(6√2).
    const a = (4 - 2 * 1.8) * Math.SQRT2
    expect(near.volume).toBeCloseTo(a ** 3 / (6 * Math.SQRT2), 9)
    const trunc = sliceAt(v, 0.5)
    expect([trunc.points.length, trunc.faces.length]).toEqual([12, 8])
  })

  it('model: slice stage readouts are measured from the generated slice and cube volume is exact', () => {
    const m = tesseractModel(defaults(tesseract))
    const sl = stage(m, 'slice')
    const f = m.at(sl.start + 3.9)
    expect(num(f, 'Slice level c')).toBeCloseTo(0, 9)
    expect(num(f, 'Slice volume')).toBeCloseTo(8, 9)
    expect(kindOf(f, 'Slice volume')).toBe('measured')
    expect(num(f, 'Cube slice volume (|c| < 1)')).toBe(8)
    expect(f.note).toMatch(/a cube/)
    const ti = stage(m, 'tilted')
    // Somewhere in the vertex-first sweep the slice is an octahedron.
    let sawOcta = false
    for (let k = 0; k <= 200; k++) if (/octahedron/.test(m.at(ti.start + ((ti.end - ti.start) * k) / 200).note ?? '')) sawOcta = true
    expect(sawOcta).toBe(true)
  })
})

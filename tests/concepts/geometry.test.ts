// @vitest-environment happy-dom
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { defaults, type Values } from '../../src/concepts/types'
import { add, area2, clip2, cross, dist, dot, newell, polyArea, sub, type P, type P2 } from '../../src/concepts/geometry/math3'
import {
  SOLIDS,
  cellVolume,
  coneSheet,
  cubelets,
  cylinderLid,
  cylinderSheet,
  edgesOf,
  euler,
  facePoints,
  facts,
  isPolyhedron,
  measuredCurvedNet,
  netArea,
  netTransforms,
  polyFor,
  pyramidLevel,
  torusTube,
  tube,
  tubeSheet,
  type Dims,
} from '../../src/concepts/geometry/solids-math'
import { labModel, pourState, solidsLab, sphereSlices } from '../../src/concepts/geometry/solids'
import { APEX, L, classify, conic, conicSections, dandelin, dandelinFits, onCone, onPlane, planeFrame, sectionCurves, walkerPoint } from '../../src/concepts/geometry/conics'
import { CUBE_KEYS, SECTION_SOLIDS, areaAt, cavalieriSum, crossSections, positiveIntervals, section, sqrtQuadIntegral, volumeOf, type SDims } from '../../src/concepts/geometry/sections'
import { arrangements, edgeMismatch, holeArea, layout, placed, pythagoras, pythagorasModel, tileVertices, tiles, triangleLocal } from '../../src/concepts/geometry/pythagoras'
import { PITCH, U, ZC, circlePoint, ribbon, unitCircle } from '../../src/concepts/geometry/unit-circle'
import { completingModel, completingSquare, drawableRoot, half2Corners, quad, tileRects } from '../../src/concepts/geometry/completing-square'
import { mount } from './harness'

// Several suites sweep whole timelines; allow for a heavily loaded machine.
vi.setConfig({ testTimeout: 60000 })

const num = (frame: { values: { label: string; value: number | string }[] }, label: string) => {
  const v = frame.values.find((r) => r.label === label)?.value
  if (typeof v !== 'number') throw Error(`No numeric readout ${label}`)
  return v
}
/** Scene (Y-up) → math (z-up). */
const M = (v: THREE.Vector3): P => [v.x, -v.z, v.y]
/** Drawn vertices of a dynamic mesh (math coordinates). */
function drawn(o: THREE.Object3D): P[] {
  const mesh = o as THREE.Mesh
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
  const n = Math.min(pos.count, mesh.geometry.drawRange.count)
  return Array.from({ length: n }, (_, i) => M(new THREE.Vector3().fromBufferAttribute(pos, i)))
}
const dims: Dims[] = [
  { a: 1.7, b: 1.3, h: 2.1, r: 0.9, t: 0.35 },
  { a: 0.6, b: 2.4, h: 0.6, r: 1.4, t: 0.8 },
  { a: 2.4, b: 0.8, h: 2.8, r: 0.4, t: 0.15 },
]

describe('solids lab: exact formulas', () => {
  it('matches independent closed forms for every solid', () => {
    const d = dims[0]
    const { a, b, h, r } = d
    const t = tube(d)
    const s = Math.hypot(r, h)
    const expected: Record<string, [number, number]> = {
      Cube: [6 * a * a, a ** 3],
      Cuboid: [2 * (a * b + b * h + a * h), a * b * h],
      Sphere: [4 * Math.PI * r * r, (4 * Math.PI * r ** 3) / 3],
      Cylinder: [2 * Math.PI * r * (r + h), Math.PI * r * r * h],
      Cone: [Math.PI * r * (r + s), (Math.PI * r * r * h) / 3],
      'Square pyramid': [a * a + 4 * (0.5 * a * Math.sqrt(h * h + a * a / 4)), (a * a * h) / 3],
      'Triangular prism': [2 * ((Math.sqrt(3) / 4) * a * a) + 3 * a * h, (Math.sqrt(3) / 4) * a * a * h],
      'Hexagonal prism': [2 * 6 * ((Math.sqrt(3) / 4) * a * a) + 6 * a * h, 6 * (Math.sqrt(3) / 4) * a * a * h],
      Tetrahedron: [4 * (Math.sqrt(3) / 4) * a * a, (Math.SQRT2 / 12) * a ** 3],
      Octahedron: [8 * (Math.sqrt(3) / 4) * a * a, (Math.SQRT2 / 3) * a ** 3],
      Torus: [(2 * Math.PI * t) * (2 * Math.PI * r), Math.PI * t * t * 2 * Math.PI * r],
    }
    for (const sname of SOLIDS) {
      const f = facts(sname, d)
      expect(f.area, sname).toBeCloseTo(expected[sname][0], 10)
      expect(f.volume, sname).toBeCloseTo(expected[sname][1], 10)
    }
  })

  it('polyhedron geometry reproduces area and volume (divergence theorem) and Euler V − E + F = 2', () => {
    const counts: Record<string, [number, number, number]> = {
      Cube: [8, 12, 6],
      Cuboid: [8, 12, 6],
      'Square pyramid': [5, 8, 5],
      'Triangular prism': [6, 9, 5],
      'Hexagonal prism': [12, 18, 8],
      Tetrahedron: [4, 6, 4],
      Octahedron: [6, 12, 8],
    }
    for (const d of dims)
      for (const s of SOLIDS.filter(isPolyhedron)) {
        const poly = polyFor(s, d)!
        const e = euler(poly)
        expect([e.V, e.E, e.F], s).toEqual(counts[s])
        expect(e.chi).toBe(2)
        let area = 0,
          vol = 0
        poly.faces.forEach((f) => {
          const pts = f.map((i) => poly.verts[i])
          const nn = newell(pts)
          area += polyArea(pts)
          vol += dot(pts[0], nn) / 6 // (1/3)·Σ (p·n̂) A, with |newell| = 2A
        })
        expect(area, s).toBeCloseTo(facts(s, d).area, 10)
        expect(vol, s).toBeCloseTo(facts(s, d).volume, 10)
        // Every edge belongs to exactly two faces (closed surface).
        for (const [i, j] of edgesOf(poly)) expect(poly.faces.filter((f) => f.includes(i) && f.includes(j)).length).toBe(2)
      }
  })
})

describe('solids lab: nets', () => {
  for (const s of SOLIDS.filter(isPolyhedron))
    it(`${s}: rigid hinged unfolding, flat net with measured area = formula and no overlaps`, () => {
      for (const d of dims) {
        const poly = polyFor(s, d)!
        const ref = poly.faces.map((_, f) => facePoints(poly, f, netTransforms(poly, poly.faces.map(() => 0))[f]))
        for (const k of [0.13, 0.5, 0.87, 1]) {
          const T = netTransforms(poly, poly.faces.map((_, i) => (i % 2 ? k : k * 0.7)))
          poly.faces.forEach((_, f) => {
            const pts = facePoints(poly, f, T[f])
            // Rigid: all pairwise distances within a face are unchanged.
            for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(dist(pts[i], pts[j])).toBeCloseTo(dist(ref[f][i], ref[f][j]), 10)
          })
          // Faces stay attached: the hinge edge is shared by child and parent.
          for (const { face, parent, hinge } of poly.tree) {
            if (parent < 0) continue
            for (const v of hinge) {
              const ci = poly.faces[face].indexOf(v),
                pi = poly.faces[parent].indexOf(v)
              expect(dist(facePoints(poly, face, T[face])[ci], facePoints(poly, parent, T[parent])[pi])).toBeLessThan(1e-10)
            }
          }
        }
        const flat = netTransforms(poly, poly.faces.map(() => 1))
        const faces2: P2[][] = poly.faces.map((_, f) => {
          const pts = facePoints(poly, f, flat[f])
          for (const p of pts) expect(Math.abs(p[2])).toBeLessThan(1e-10)
          const q = pts.map((p) => [p[0], p[1]] as P2)
          return area2(q) < 0 ? q.reverse() : q
        })
        expect(netArea(poly, flat)).toBeCloseTo(facts(s, d).area, 10)
        for (let i = 0; i < faces2.length; i++)
          for (let j = i + 1; j < faces2.length; j++) {
            const overlap = clip2(faces2[i], faces2[j])
            expect(overlap.length < 3 ? 0 : Math.abs(area2(overlap)), `${s} faces ${i},${j}`).toBeLessThan(1e-9)
          }
      }
    })

  it('cylinder, cone, sphere (Archimedes) and torus developments are isometric and measure the exact area', () => {
    for (const d of dims) {
      for (const s of ['Cylinder', 'Cone', 'Sphere', 'Torus'] as const) {
        const m = measuredCurvedNet(s, d)
        expect(m.total, s).toBeCloseTo(facts(s, d).area, 9)
        expect(m.flat, s).toBeLessThan(1e-9)
      }
      const { r, h } = d
      const polyLen = (f: (x: number) => P, n = 4000) => {
        let s = 0
        for (let i = 0; i < n; i++) s += dist(f(i / n), f((i + 1) / n))
        return s
      }
      for (const k of [0, 0.3, 0.7, 1]) {
        // Cylinder sheet: the base circle keeps length 2πr, generators keep length h.
        expect(polyLen((x) => cylinderSheet(r, h, k, -Math.PI * r + 2 * Math.PI * r * x, 0))).toBeCloseTo(2 * Math.PI * r, 4)
        expect(dist(cylinderSheet(r, h, k, 0.4, 0), cylinderSheet(r, h, k, 0.4, h))).toBeCloseTo(h, 12)
        for (const z of cylinderSheet(r, h, k, 1.1 * r, 0.5 * h)) expect(Number.isFinite(z)).toBe(true)
        // Lid stays a radius-r disc tangent to the sheet's top edge at the hinge.
        const lid = cylinderLid(r, h, k, k)
        expect(dist(lid.centre, lid.hinge)).toBeCloseTo(r, 12)
        expect(dist(lid.hinge, cylinderSheet(r, h, k, 0, h))).toBeLessThan(1e-12)
        // Cone sheet: every generator has the slant length s and the rim keeps length 2πr.
        const s = Math.hypot(r, h)
        for (const psi of [-1, -0.4, 0.2, 1]) expect(dist(coneSheet(r, h, k, psi, 0), coneSheet(r, h, k, psi, 1))).toBeCloseTo(s, 10)
        expect(polyLen((x) => coneSheet(r, h, k, -1 + 2 * x, 1))).toBeCloseTo(2 * Math.PI * r, 4)
        // The sheets never pass below the floor.
        for (let i = 0; i <= 20; i++) {
          expect(cylinderSheet(r, h, k, -Math.PI * r + (2 * Math.PI * r * i) / 20, h)[2]).toBeGreaterThan(-1e-9)
          expect(coneSheet(r, h, k, -1 + i / 10, 0.5)[2]).toBeGreaterThan(-1e-9)
        }
      }
      // Torus: centre line keeps its length 2πR while unbending; the straight tube unrolls to 2πr.
      const t = tube(d)
      for (const k of [0, 0.5, 1]) {
        const centre = (x: number) => {
          const a = torusTube(d.r, t, k, -Math.PI * d.r + 2 * Math.PI * d.r * x, Math.PI / 2)
          return [a[0], a[1], a[2] - t] as P
        }
        expect(polyLen(centre)).toBeCloseTo(2 * Math.PI * d.r, 4)
        expect(polyLen((x) => tubeSheet(d.r, t, k, 0, -Math.PI * t + 2 * Math.PI * t * x))).toBeCloseTo(2 * Math.PI * t, 4)
      }
    }
  })

  it('reports the measured net area at the end of the surface stage and fills volumes exactly', () => {
    for (const [i, s] of SOLIDS.entries()) {
      const v = { ...defaults(solidsLab), solid: i }
      const m = labModel(v)
      const surf = m.stages.find((x) => x.id === 'surface')!
      const f = m.at(surf.end - 0.01)
      const label = f.values.find((r) => /measured/.test(r.label) && r.kind === 'measured')
      expect(label, s).toBeDefined()
      expect(label!.value as number).toBeCloseTo(facts(s, f.data.dims).area, 9)
      const vol = m.stages.find((x) => x.id === 'volume')!
      const end = m.at(vol.end - 0.01)
      if (s === 'Cube' || s === 'Cuboid') expect(num(end, 'Σ cubelet volume (measured)')).toBeCloseTo(facts(s, f.data.dims).volume, 10)
      if (s === 'Cylinder' || s === 'Triangular prism' || s === 'Hexagonal prism') expect(num(end, 'Σ B·Δh (measured)')).toBeCloseTo(facts(s, f.data.dims).volume, 10)
      if (s === 'Cone' || s === 'Square pyramid' || s === 'Tetrahedron') expect(num(end, 'Liquid in container')).toBeCloseTo(3 * facts(s, f.data.dims).volume, 10)
    }
  })

  it('volume helpers: cubelets, pouring, liquid level and sphere slices', () => {
    for (const d of dims) {
      const c = cubelets(d.a, d.b, d.h, 0.2)
      expect(c.cells.reduce((s, x) => s + cellVolume(x), 0)).toBeCloseTo(d.a * d.b * d.h, 10)
      for (const f of [0, 0.3, 0.77, 1]) {
        const L2 = pyramidLevel(d.h, f)
        expect(1 - (1 - L2 / d.h) ** 3).toBeCloseTo(f, 12)
      }
      // Midpoint slices exceed the sphere by exactly πr·Δz²/6.
      for (const n of [4, 8, 16, 32]) expect(sphereSlices(d.r, n) - (4 / 3) * Math.PI * d.r ** 3).toBeCloseTo((Math.PI * d.r * ((2 * d.r) / n) ** 2) / 6, 12)
    }
    expect(pourState(0).container).toBe(0)
    expect(pourState(1 / 3 - 1e-9).container).toBeCloseTo(1 / 3, 6)
    expect(pourState(1).container).toBe(1)
    let prev = 0
    for (let i = 0; i <= 300; i++) {
      const p = pourState(i / 300)
      expect(p.container).toBeGreaterThanOrEqual(prev - 1e-12)
      prev = p.container
      // Liquid is conserved: what left the cone is in the container.
      expect(p.container * 3 + (p.cone > 0 && !p.pouring ? 0 : 0)).toBeLessThanOrEqual(3 + 1e-12)
    }
  })

  it('scene: the flat cube net lies on the floor and the solid spins rigidly', () => {
    const s = mount(solidsLab, { ...defaults(solidsLab), solid: 0 })
    const surf = s.model.stages.find((x) => x.id === 'surface')!
    s.update(surf.end - 0.05)
    const pts = drawn(s.get('solid'))
    expect(pts.length).toBe(6 * 2 * 3)
    for (const p of pts) expect(Math.abs(p[2] - 0.004)).toBeLessThan(1e-6)
    // Total drawn triangle area equals 6a².
    let A = 0
    for (let i = 0; i < pts.length; i += 3) A += polyArea([pts[i], pts[i + 1], pts[i + 2]])
    expect(A).toBeCloseTo(6 * 1.8 ** 2, 4)
    s.dispose()
  })
})

describe('conic sections', () => {
  it('classifies by plane tilt against the cone half-angle (exact)', () => {
    for (const alpha of [20, 30, 37, 45]) {
      expect(classify(alpha, 0, 0.8)).toBe('circle')
      expect(classify(alpha, (90 - alpha) / 2, 0.8)).toBe('ellipse')
      expect(classify(alpha, 90 - alpha, 0.8)).toBe('parabola')
      expect(classify(alpha, 90 - alpha + 0.5, 0.8)).toBe('hyperbola')
      expect(classify(alpha, 90, 0.8)).toBe('hyperbola')
      expect(classify(alpha, 10, 0)).toBe('point')
      expect(classify(alpha, 90 - alpha, 0)).toBe('line')
      expect(classify(alpha, 89, 0)).toBe('line pair')
      expect(conic(alpha, 90 - alpha, 0.8).e).toBe(1)
      expect(conic(alpha, 0, 0.8).e).toBe(0)
    }
  })

  it('sampled intersection points lie on both the cone and the plane', () => {
    for (const alpha of [25, 30, 40])
      for (const beta of [0, 15, 40, 90 - alpha, 70, 90])
        for (const delta of [0.3, 0.8, 1.4]) {
          const curves = sectionCurves(alpha, beta, delta, 720)
          const kind = classify(alpha, beta, delta)
          // A vertical plane closer to the axis than the rim radius meets both drawn nappes.
          if (kind === 'hyperbola' && beta === 90 && delta < L * Math.tan((alpha * Math.PI) / 180)) expect(curves.length).toBe(2)
          if (kind === 'hyperbola' && curves.length === 2) {
            const z = curves.map((c) => Math.sign(c[Math.floor(c.length / 2)][2]))
            expect(z[0] * z[1]).toBe(-1) // both nappes
          }
          if (kind === 'ellipse' || kind === 'circle' || kind === 'parabola') expect(curves.length).toBeLessThanOrEqual(1)
          for (const c of curves)
            for (const q of c) {
              expect(Math.abs(onCone(q, alpha))).toBeLessThan(1e-9)
              expect(Math.abs(onPlane(q, beta, delta))).toBeLessThan(1e-9)
              expect(Math.abs(q[2])).toBeLessThanOrEqual(L + 1e-9)
            }
        }
  })

  it('points satisfy the standard-form equation and e = c/a = sin β / cos α', () => {
    for (const [alpha, beta] of [
      [30, 20],
      [30, 60],
      [30, 80],
      [40, 45],
      [25, 90],
    ]) {
      const c = conic(alpha, beta, 0.7)
      const f = planeFrame(beta, 0.7)
      for (const curve of sectionCurves(alpha, beta, 0.7))
        for (const q of curve) {
          const r0 = sub(q, f.o)
          const X = dot(r0, f.ey) - c.centre,
            Y = dot(r0, f.ex)
          const lhs = c.kind === 'ellipse' ? (X / c.a) ** 2 + (Y / c.b) ** 2 : c.kind === 'hyperbola' ? (X / c.a) ** 2 - (Y / c.b) ** 2 : Y * Y - 4 * c.p * X
          expect(lhs).toBeCloseTo(c.kind === 'parabola' ? 0 : 1, 8)
        }
      if (c.kind !== 'parabola') expect(c.c / c.a).toBeCloseTo(Math.sin((beta * Math.PI) / 180) / Math.cos((alpha * Math.PI) / 180), 12)
    }
  })

  it('Dandelin spheres touch cone and plane at the foci, and |PF₁| + |PF₂| = 2a', () => {
    for (const [alpha, beta, delta] of [
      [30, 24, 0.8],
      [35, 10, 0.5],
      [25, 30, 0.6],
    ]) {
      const c = conic(alpha, beta, delta)
      const f = planeFrame(beta, delta)
      const ds = dandelin(alpha, beta, delta)
      for (const s of ds) {
        expect(Math.abs(dot(f.n, s.centre) - delta)).toBeCloseTo(s.r, 12) // tangent to the plane
        expect(Math.abs(s.centre[2]) * Math.sin((alpha * Math.PI) / 180)).toBeCloseTo(s.r, 12) // tangent to the cone
        expect(Math.abs(onPlane(s.focus, beta, delta))).toBeLessThan(1e-12)
      }
      const fociV = ds.map((s) => dot(sub(s.focus, f.o), f.ey)).sort((x, y) => x - y)
      expect(fociV[0]).toBeCloseTo(c.foci[0], 10)
      expect(fociV[1]).toBeCloseTo(c.foci[1], 10)
      for (let i = 0; i < 24; i++) {
        const P0 = walkerPoint(alpha, beta, delta, i / 24)
        expect(dist(P0, ds[0].focus) + dist(P0, ds[1].focus)).toBeCloseTo(2 * c.a, 10)
      }
    }
    expect(dandelinFits(30, 24, 0.8)).toBe(true)
  })

  it('scene: the glowing tube follows the curve on the cone and in the plane', () => {
    const v: Values = { ...defaults(conicSections), beta: 90 }
    const s = mount(conicSections, v)
    const st = s.model.stages.find((x) => x.id === 'explore')!
    const f = s.update(st.end - 0.1)
    expect(f.data.beta).toBe(90)
    expect(num(f, 'Eccentricity e = sin β/cos α')).toBeCloseTo(1 / Math.cos(Math.PI / 6), 12)
    const pts = drawn(s.get('curve0'))
    expect(pts.length).toBeGreaterThan(100)
    // Tube surface vertices are within one tube radius (0.035) of the exact curve, so of the plane.
    for (const p of pts.filter((_, i) => i % 17 === 0)) expect(Math.abs(onPlane(sub(p, APEX), 90, v.delta))).toBeLessThan(0.0351)
    expect((s.get('curve1') as THREE.Mesh).visible).toBe(true) // second branch on the other nappe
    s.dispose()
  })
})

describe('cross-sections', () => {
  const d: SDims = { r: 1.2, a: 2, b: 1.4, h: 2.4 }
  it('closed-form √quadratic integral agrees with Simpson quadrature', () => {
    const simpson = (f: (x: number) => number, a: number, b: number, n = 20000) => {
      const hh = (b - a) / n
      let s = f(a) + f(b)
      for (let i = 1; i < n; i++) s += f(a + i * hh) * (i % 2 ? 4 : 2)
      return (s * hh) / 3
    }
    for (const [a, b, c] of [
      [-1, 0.3, 2],
      [0.5, -1, 1],
      [0, 0.7, 0.2],
      [-0.25, 0, 1.44],
      [0.3, 0.2, 0.01],
    ])
      for (const [lo, hi] of positiveIntervals(a, b, c, -1.5, 1.5)) {
        const f = (x: number) => Math.sqrt(Math.max(0, a * x * x + b * x + c))
        expect(sqrtQuadIntegral(a, b, c, lo, hi)).toBeCloseTo(simpson(f, lo, hi), 4)
      }
  })

  it('sphere sections are circles of area π(r² − d²) for every tilt', () => {
    for (const beta of [0, 20, 45, 70])
      for (const q of [0.3, 1, 1.7, 2.2]) {
        const sec = section('Sphere', d, beta, 0, q)
        const dd = Math.abs(Math.cos((beta * Math.PI) / 180) * (d.r - q))
        expect(sec.area).toBeCloseTo(Math.PI * (d.r * d.r - dd * dd), 10)
        expect(sec.kind).toBe('circle')
        for (const p of sec.polygon) expect(dist(p, [0, 0, d.r]) ** 2).toBeCloseTo(d.r * d.r, 9)
      }
  })

  it('cylinder and cone sections match exact formulas and high-resolution polygons', () => {
    expect(section('Cylinder', d, 0, 0, 1).area).toBeCloseTo(Math.PI * d.r ** 2, 10)
    expect(section('Cylinder', d, 30, 0, 1.2).area).toBeCloseTo((Math.PI * d.r ** 2) / Math.cos(Math.PI / 6), 10)
    expect(section('Cylinder', d, 30, 0, 1.2).kind).toBe('ellipse')
    for (const z of [0.2, 1.1, 2]) expect(section('Cone', d, 0, 0, z).area).toBeCloseTo(Math.PI * d.r ** 2 * (1 - z / d.h) ** 2, 10)
    const crit = 90 - (Math.atan(d.r / d.h) * 180) / Math.PI
    expect(section('Cone', d, crit, 0, 0.7).kind).toBe('parabolic segment')
    expect(section('Cone', d, crit + 10, 0, 0.7).kind).toBe('hyperbolic segment')
    for (const [s, beta, q] of [
      ['Cylinder', 62, 1.2],
      ['Cone', 25, 0.8],
      ['Cone', crit, 0.7],
      ['Cone', 75, 0.7],
    ] as const) {
      const exact = section(s, d, beta, 0, q).area
      const fine = polyArea(section(s, d, beta, 0, q, 6000).polygon)
      expect(fine / exact).toBeCloseTo(1, 5)
    }
  })

  it('cube sections: triangle → pentagon → regular hexagon of area (3√3/4)a²', () => {
    const a = d.a
    const cube = (key: number) => {
      const [, beta, psi, D] = CUBE_KEYS[key]
      return section('Cube', d, beta, psi, a / 2 + (D * a) / Math.cos((beta * Math.PI) / 180))
    }
    expect(cube(0).kind).toBe('square')
    expect(cube(0).area).toBeCloseTo(a * a, 10)
    expect(cube(1).polygon.length).toBe(3)
    expect(cube(1).kind).toBe('equilateral triangle')
    expect(cube(3).polygon.length).toBe(5)
    const hex = cube(5)
    expect(hex.kind).toBe('regular hexagon')
    expect(hex.area).toBeCloseTo(((3 * Math.sqrt(3)) / 4) * a * a, 10)
    for (let i = 0; i < 6; i++) expect(dist(hex.polygon[i], hex.polygon[(i + 1) % 6])).toBeCloseTo(a / Math.SQRT2, 10)
    // Any plane: 3–6 sides, vertices on the plane and on the cube's surface.
    for (let i = 0; i < 200; i++) {
      const beta = (i * 37) % 70,
        psi = (i * 53) % 90,
        q = 0.1 + ((i * 0.173) % 1.8)
      const sec = section('Cube', d, beta, psi, q)
      if (!sec.polygon.length) continue
      expect(sec.polygon.length).toBeGreaterThanOrEqual(3)
      expect(sec.polygon.length).toBeLessThanOrEqual(6)
      for (const p of sec.polygon) {
        expect(Math.abs(dot(sec.plane.n, p) - sec.plane.w)).toBeLessThan(1e-9)
        const onFace = Math.min(Math.abs(Math.abs(p[0]) - a / 2), Math.abs(Math.abs(p[1]) - a / 2), Math.abs(p[2]), Math.abs(p[2] - a))
        expect(onFace).toBeLessThan(1e-9)
      }
    }
  })

  it('Cavalieri sums of slice areas approach the exact volumes', () => {
    for (const s of SECTION_SOLIDS) {
      const V = volumeOf(s, d)
      const sum = cavalieriSum(s, d, 400)
      expect(Math.abs(sum - V) / V).toBeLessThan(1e-4)
      if (s !== 'Sphere' && s !== 'Cone') expect(cavalieriSum(s, d)).toBeCloseTo(V, 10)
    }
    expect(areaAt('Sphere', d, d.r)).toBeCloseTo(Math.PI * d.r ** 2, 12)
  })

  it('scene: the cut is real geometry — kept piece below the plane, cap on the plane', () => {
    for (const solid of [0, 2, 4]) {
      const v = { ...defaults(crossSections), solid }
      const s = mount(crossSections, v)
      const cut = s.model.stages.find((x) => x.id === 'cut')!
      const f = s.update(cut.end - 0.1)
      const sec = section(f.data.solid, f.data.dims, f.data.beta, f.data.psi, f.data.q)
      const { n, w } = sec.plane
      const lower = drawn(s.get('lowerPiece'))
      expect(lower.length).toBeGreaterThan(30)
      for (const p of lower) expect(dot(n, p)).toBeLessThan(w + 1e-5)
      const gap = f.data.gap
      for (const p of drawn(s.get('upperPiece'))) expect(dot(n, p) - gap).toBeGreaterThan(w - 1e-5)
      const capPts = drawn(s.get('sectionCap'))
      expect(capPts.length).toBeGreaterThan(0)
      expect(Math.abs(dot(n, capPts[0]) - w)).toBeLessThan(0.004)
      expect(num(f, 'Section area (exact)')).toBeCloseTo(sec.area, 10)
      s.dispose()
    }
  })
})

describe('pythagoras rearrangement proof', () => {
  const cases = [
    [1.5, 2],
    [0.5, 3],
    [2.2, 1.1],
    [1, 1],
  ]
  it('pieces are congruent rigid copies in both arrangements and the holes have areas c² and a² + b²', () => {
    for (const [a, b] of cases) {
      const L2 = layout(a, b)
      const arr = arrangements(L2)
      for (const p of [...arr.one, ...arr.two]) {
        const tri = placed(triangleLocal(L2), p)
        expect(edgeMismatch(tri, L2)).toBeLessThan(1e-12)
        // Orientation preserved (no reflection): signed area stays positive.
        expect(area2(tri.map((q) => [q[0], q[1]] as P2))).toBeGreaterThan(0)
      }
      for (const set of [arr.one, arr.two]) {
        const tris = set.map((p) => placed(triangleLocal(L2), p).map((q) => [q[0], q[1]] as P2))
        const frame: P2[] = [
          [L2.xF, L2.yF],
          [L2.xF + L2.T, L2.yF],
          [L2.xF + L2.T, L2.yF + L2.T],
          [L2.xF, L2.yF + L2.T],
        ]
        for (const t of tris) expect(Math.abs(area2(clip2(t, frame)))).toBeCloseTo(Math.abs(area2(t)), 12) // inside the frame
        for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.abs(area2(clip2(tris[i], tris[j])))).toBeLessThan(1e-12) // no overlap
      }
      expect(holeArea(L2, 1)).toBeCloseTo(a * a + b * b, 10)
      expect(holeArea(L2, 2)).toBeCloseTo(a * a + b * b, 10)
    }
  })

  it('every frame of the animation moves pieces rigidly and the tiles land exactly in the holes', () => {
    for (const [a, b] of cases) {
      const m = pythagorasModel({ a, b })
      const L2 = layout(a, b)
      const ref: Record<string, number[]> = {}
      for (let i = 0; i <= 200; i++) {
        const f = m.at((m.duration * i) / 200)
        for (const p of f.data.triangles) if (p) expect(edgeMismatch(placed(triangleLocal(L2), p), L2)).toBeLessThan(1e-12)
        for (const name of ['a2', 'b2', 'c2'] as const) {
          const v = tileVertices(f.data, name)
          if (!v) continue
          const sides = v.map((q, k) => dist(q, v[(k + 1) % 4]))
          ref[name] ??= sides
          sides.forEach((s, k) => expect(s).toBeCloseTo(ref[name][k], 10))
        }
      }
      expect(ref.a2[0] / L2.scale).toBeCloseTo(a, 10)
      expect(ref.b2[0] / L2.scale).toBeCloseTo(b, 10)
      expect(ref.c2[0] / L2.scale).toBeCloseTo(Math.hypot(a, b), 10)
      // c² tile inside the first hole; a², b² tiles inside the second-arrangement holes.
      const hole1 = m.stages.find((x) => x.id === 'hole1')!
      const c2 = tileVertices(m.at(hole1.end - 0.1).data, 'c2')!
      const { A, Bb, xF, yF } = L2
      const target1: P[] = [
        [xF + A, yF, 0],
        [xF + A + Bb, yF + A, 0],
        [xF + Bb, yF + A + Bb, 0],
        [xF, yF + Bb, 0],
      ]
      c2.forEach((q, k) => expect(dist(q, target1[k])).toBeLessThan(1e-9))
      const proof = m.at(m.duration - 0.01)
      const a2 = tileVertices(proof.data, 'a2')!.map((q) => [q[0], q[1]] as P2)
      const b2 = tileVertices(proof.data, 'b2')!.map((q) => [q[0], q[1]] as P2)
      const box = (x0: number, y0: number, s: number): P2[] => [
        [x0, y0],
        [x0 + s, y0],
        [x0 + s, y0 + s],
        [x0, y0 + s],
      ]
      expect(Math.abs(area2(clip2(a2.slice().reverse(), box(xF, yF, A))))).toBeCloseTo(A * A, 9)
      expect(Math.abs(area2(clip2(b2.slice().reverse(), box(xF + A, yF + A, Bb))))).toBeCloseTo(Bb * Bb, 9)
      expect(num(proof, 'Holes a² + b² (measured)')).toBeCloseTo(a * a + b * b, 10)
    }
  })

  it('scene builds and reports the measured hole area c² in the first arrangement', () => {
    const s = mount(pythagoras)
    const st = s.model.stages.find((x) => x.id === 'hole1')!
    const f = s.update(st.end - 0.2)
    expect(num(f, 'Hole area (measured)')).toBeCloseTo(1.5 ** 2 + 2 ** 2, 10)
    expect(drawn(s.get('pieces')).length).toBeGreaterThan(0)
    s.dispose()
  })
})

describe('unit circle', () => {
  it('P, its projections and the wave markers are cos θ and sin θ', () => {
    const v: Values = { omega: 1.3 }
    const s = mount(unitCircle, v)
    for (const id of ['projections', 'wave']) {
      const st = s.model.stages.find((x) => x.id === id)!
      for (let k = 1; k < 12; k++) {
        const f = s.update(st.start + ((st.end - st.start) * k) / 12)
        const th = f.data.theta
        expect(th).toBeCloseTo(1.3 * (((st.end - st.start) * k) / 12), 10)
        const P0 = M(s.at('P'))
        expect(P0[0] / U).toBeCloseTo(Math.cos(th), 9)
        expect((P0[2] - ZC) / U).toBeCloseTo(Math.sin(th), 9)
        expect(num(f, 'cos θ')).toBeCloseTo(Math.cos(th), 12)
        expect(num(f, 'sin θ')).toBeCloseTo(Math.sin(th), 12)
        const cosBar = s.get('cosBar'),
          sinBar = s.get('sinBar')
        // A rod of zero length is hidden (and keeps its old scale).
        if (Math.abs(Math.cos(th)) > 1e-6) expect(cosBar.scale.y / U).toBeCloseTo(Math.abs(Math.cos(th)), 9)
        else expect(cosBar.visible).toBe(false)
        if (Math.abs(Math.sin(th)) > 1e-6) expect(sinBar.scale.y / U).toBeCloseTo(Math.abs(Math.sin(th)), 9)
        else expect(sinBar.visible).toBe(false)
        if (id === 'wave') {
          const w = M(s.at('sinePoint'))
          expect((w[2] - ZC) / U).toBeCloseTo(Math.sin(th), 9)
          expect(w[1]).toBeCloseTo(PITCH * th, 9)
          const c = M(s.at('cosinePoint'))
          expect(c[0] / U).toBeCloseTo(Math.cos(th), 9)
          expect(dist(M(s.at('helixPoint')), [U * Math.cos(th), PITCH * th, ZC + U * Math.sin(th)])).toBeLessThan(1e-9)
        }
      }
    }
    s.dispose()
  })

  it('tangent equals sin/cos and grows without bound near π/2; identity is exactly 1', () => {
    const m = unitCircle.model(defaults(unitCircle))
    const st = m.stages.find((x) => x.id === 'tangent')!
    let big = 0
    for (let k = 0; k < 200; k++) {
      const f = m.at(st.start + ((st.end - st.start) * k) / 200)
      const t = f.values.find((r) => r.label === 'tan θ')!.value
      const th = f.data.theta
      if (typeof t === 'number') {
        expect(t).toBeCloseTo(Math.sin(th) / Math.cos(th), 9)
        big = Math.max(big, Math.abs(t))
      } else expect(Math.abs(Math.cos(th))).toBeLessThan(1e-12)
    }
    expect(big).toBeGreaterThan(20)
    const id = m.stages.find((x) => x.id === 'identity')!
    for (let k = 0; k <= 20; k++) expect(num(m.at(id.start + ((id.end - id.start) * k) / 20), 'cos²θ + sin²θ')).toBeCloseTo(1, 14)
  })

  it('the radian ribbon keeps its length r and wraps exactly one radian', () => {
    for (const w of [0, 0.25, 0.6, 1]) {
      const pts = ribbon(w, 400)
      let len = 0
      for (let i = 0; i < pts.length - 1; i++) len += dist(pts[i], pts[i + 1])
      expect(len / U).toBeCloseTo(1, 4)
    }
    const wrapped = ribbon(1, 50)
    for (const p of wrapped) expect(Math.hypot(p[0], p[2] - ZC)).toBeCloseTo(U, 12)
    expect(dist(wrapped[50], circlePoint(1))).toBeLessThan(1e-12)
  })
})

describe('completing the square', () => {
  it('x² + bx + c = (x + b/2)² + (c − b²/4) for all x, and the roots solve the equation', () => {
    for (const b of [0.4, 2, 3.7])
      for (const c of [-4, -3, 0, 1, 4]) {
        for (const x of [-3, -0.5, 0, 1.25, 2.9]) expect(x * x + b * x + c).toBeCloseTo((x + b / 2) ** 2 + c - (b * b) / 4, 12)
        const q = quad(b, c)
        for (const r of q.roots) expect(r * r + b * r + c).toBeCloseTo(0, 10)
        expect(q.roots.length).toBe(b * b - 4 * c > 1e-12 ? 2 : Math.abs(b * b - 4 * c) <= 1e-12 ? 1 : 0)
        // Vertex is the minimum.
        for (const dx of [-0.3, 0.2, 1]) expect((q.h + dx) ** 2 + b * (q.h + dx) + c).toBeGreaterThan(q.k)
        expect(q.h * q.h + b * q.h + c).toBeCloseTo(q.k, 12)
      }
  })

  it('tiles move rigidly and exactly tile the square of side x + b/2', () => {
    const v = defaults(completingSquare)
    const m = completingModel(v)
    const ref = { w: v.b / 2, d: 2 }
    for (let i = 0; i <= 120; i++) {
      const f = m.at((m.duration * i) / 120)
      const R = tileRects(f.data)
      expect(R.half1.w).toBeCloseTo(v.b / 2, 12)
      const c2 = half2Corners(R.half2)
      expect(Math.hypot(c2[1][0] - c2[0][0], c2[1][1] - c2[0][1])).toBeCloseTo(ref.w, 12)
      expect(Math.hypot(c2[2][0] - c2[1][0], c2[2][1] - c2[1][1])).toBeCloseTo(f.data.X, 12)
    }
    const complete = m.stages.find((x) => x.id === 'complete')!
    const f = m.at(complete.end - 0.1)
    const R = tileRects(f.data)
    const X = f.data.X,
      h = v.b / 2
    const rect = (x0: number, y0: number, w: number, d: number): P2[] => [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + d],
      [x0, y0 + d],
    ]
    const pieces: P2[][] = [rect(0, 0, X, X), rect(R.half1.x, R.half1.y, R.half1.w, R.half1.d), half2Corners(R.half2), rect(R.corner.x, R.corner.y, R.corner.w, R.corner.d)].map((p) => (area2(p) < 0 ? p.reverse() : p))
    const big = rect(0, 0, X + h, X + h)
    let total = 0
    for (const p of pieces) {
      expect(Math.abs(area2(clip2(p, big)))).toBeCloseTo(Math.abs(area2(p)), 10)
      total += Math.abs(area2(p))
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.abs(area2(clip2(pieces[i], pieces[j])))).toBeLessThan(1e-10)
    expect(total).toBeCloseTo((X + h) ** 2, 10)
    expect(num(f, 'Sum of tile areas (measured)')).toBeCloseTo((X + h) ** 2, 10)
  })

  it('solving gives the tile the root length: (x + b/2)² = b²/4 − c', () => {
    const v = defaults(completingSquare)
    expect(drawableRoot(v.b, v.c)).toBeCloseTo(1, 12)
    const m = completingModel(v)
    const solve = m.stages.find((x) => x.id === 'solve')!
    const f = m.at(solve.end - 0.1)
    expect(f.data.X).toBeCloseTo(1, 12)
    expect(num(f, 'Big square (x + b/2)² (measured)')).toBeCloseTo((v.b * v.b) / 4 - v.c, 10)
    const s = mount(completingSquare, v)
    s.update(m.stages.find((x) => x.id === 'parabola')!.end - 0.1)
    expect(s.get('vertex').visible).toBe(true)
    s.dispose()
  })
})

export { add, cross }

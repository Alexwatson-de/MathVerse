import * as THREE from 'three'
import { ease, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { B, S, board } from './draw'
import { add, dist, dot, mul, rad, sub, type P } from './math3'

/** Half-length of each nappe along the axis and height of the apex above the floor. */
export const L = 2.4
export const APEX: P = [0, 0, L]

export type ConicKind = 'circle' | 'ellipse' | 'parabola' | 'hyperbola' | 'point' | 'line' | 'line pair'

/** Exact classification from the plane tilt β (from horizontal) against the cone half-angle α (degrees). */
export function classify(alphaDeg: number, betaDeg: number, delta: number): ConicKind {
  const crit = 90 - alphaDeg
  const tol = 1e-9
  if (delta <= tol) return betaDeg < crit - tol ? 'point' : Math.abs(betaDeg - crit) <= tol ? 'line' : 'line pair'
  if (Math.abs(betaDeg) <= tol) return 'circle'
  if (betaDeg < crit - tol) return 'ellipse'
  if (Math.abs(betaDeg - crit) <= tol) return 'parabola'
  return 'hyperbola'
}

/** Plane through the apex-relative point δn with normal n = (0, −sin β, cos β); in-plane axes ex, ey. */
export function planeFrame(betaDeg: number, delta: number) {
  const b = rad(betaDeg)
  const n: P = [0, -Math.sin(b), Math.cos(b)]
  const ex: P = [1, 0, 0]
  const ey: P = [0, Math.cos(b), Math.sin(b)]
  return { n, ex, ey, o: mul(n, delta) }
}
/** Apex-relative 3D point from in-plane coordinates (u along ex, v along ey). */
export const fromPlane = (betaDeg: number, delta: number, u: number, v: number): P => {
  const f = planeFrame(betaDeg, delta)
  return add(f.o, add(mul(f.ex, u), mul(f.ey, v)))
}

/**
 * The section in plane coordinates satisfies u² + A v² − 2Bv + C = 0.
 * Returns that quadric and the standard-form parameters.
 */
export function conic(alphaDeg: number, betaDeg: number, delta: number) {
  const k = Math.tan(rad(alphaDeg))
  const b = rad(betaDeg)
  const s = Math.sin(b),
    c = Math.cos(b)
  const kind = classify(alphaDeg, betaDeg, delta)
  const A = kind === 'parabola' || kind === 'line' ? 0 : c * c - k * k * s * s
  const Bq = delta * s * c * (1 + k * k)
  const C = delta * delta * (s * s - k * k * c * c)
  const e = s / Math.cos(rad(alphaDeg))
  // Standard form in panel coordinates X = v − centre (along the symmetry axis), Y = u.
  if (kind === 'circle' || kind === 'ellipse') {
    const K = (delta * delta * k * k) / A
    const a = Math.sqrt(K / A),
      bb = Math.sqrt(K)
    const cf = Math.sqrt(Math.max(0, a * a - bb * bb))
    return { kind, A, B: Bq, C, e: kind === 'circle' ? 0 : e, a, b: bb, c: cf, p: NaN, centre: Bq / A, foci: [Bq / A - cf, Bq / A + cf] }
  }
  if (kind === 'parabola') {
    const vertex = C / (2 * Bq)
    const p = Bq / 2
    return { kind, A, B: Bq, C, e: 1, a: NaN, b: NaN, c: NaN, p, centre: vertex, foci: [vertex + p] }
  }
  if (kind === 'hyperbola') {
    const K = (delta * delta * k * k) / A // negative
    const a = Math.sqrt(K / A),
      bb = Math.sqrt(-K)
    const cf = Math.hypot(a, bb)
    return { kind, A, B: Bq, C, e, a, b: bb, c: cf, p: NaN, centre: Bq / A, foci: [Bq / A - cf, Bq / A + cf] }
  }
  return { kind, A, B: Bq, C, e: kind === 'point' ? 0 : e, a: 0, b: 0, c: 0, p: NaN, centre: 0, foci: [] as number[] }
}

/** Residuals of a point (apex-relative) against the cone and the plane. */
export const onCone = (q: P, alphaDeg: number) => q[0] * q[0] + q[1] * q[1] - (Math.tan(rad(alphaDeg)) * q[2]) ** 2
export const onPlane = (q: P, betaDeg: number, delta: number) => dot(planeFrame(betaDeg, delta).n, q) - delta

/**
 * Sample the section of the finite double cone (|z| ≤ L about the apex) by
 * intersecting each generator g(φ) = (k cos φ, k sin φ, 1) with the plane:
 * t = δ / (n·g). Every returned point lies exactly on a generator and on the plane.
 */
export function sectionCurves(alphaDeg: number, betaDeg: number, delta: number, N = 720): P[][] {
  const k = Math.tan(rad(alphaDeg))
  const { n } = planeFrame(betaDeg, delta)
  const g = (phi: number): P => [k * Math.cos(phi), k * Math.sin(phi), 1]
  const kind = classify(alphaDeg, betaDeg, delta)
  if (kind === 'point') return [[[0, 0, 0]]]
  if (kind === 'line' || kind === 'line pair') {
    // Generators lying in the plane through the apex: n·g = 0.
    const s = n[2] / (k * -n[1]) // sin φ
    const p1 = Math.asin(Math.max(-1, Math.min(1, s)))
    const phis = kind === 'line' ? [p1] : [p1, Math.PI - p1]
    return phis.map((phi) => [mul(g(phi), -L), mul(g(phi), L)])
  }
  const tOf = (phi: number) => delta / dot(n, g(phi))
  const ok = (t: number) => Number.isFinite(t) && Math.abs(t) <= L
  const segs: { pts: P[]; start: number; end: number }[] = []
  let cur: P[] | null = null
  let startIdx = 0
  let prevPhi = 0,
    prevT = 0
  const edge = (pa: number, ta: number, pb: number) => {
    // Bisect for the generator where |t| reaches L on the side of ta.
    const sign = Math.sign(ta)
    const f = (phi: number) => sign * dot(n, g(phi)) - delta / L
    let lo = pa,
      hi = pb
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2
      if (f(mid) >= 0) lo = mid
      else hi = mid
    }
    const t = tOf(lo)
    return mul(g(lo), t)
  }
  for (let i = 0; i <= N; i++) {
    const phi = (2 * Math.PI * i) / N
    const t = tOf(phi)
    const valid = ok(t)
    if (valid) {
      if (!cur) {
        cur = []
        startIdx = i
        if (i > 0) cur.push(edge(phi, t, prevPhi))
      } else if (Math.sign(t) !== Math.sign(prevT)) {
        segs.push({ pts: cur, start: startIdx, end: i - 1 })
        cur = [mul(g(phi), t)]
        startIdx = i
        prevPhi = phi
        prevT = t
        continue
      }
      cur.push(mul(g(phi), t))
    } else if (cur) {
      cur.push(edge(prevPhi, prevT, phi))
      segs.push({ pts: cur, start: startIdx, end: i - 1 })
      cur = null
    }
    prevPhi = phi
    prevT = t
  }
  if (cur) segs.push({ pts: cur, start: startIdx, end: N })
  // Join the segment that crosses φ = 0.
  if (segs.length > 1 && segs[0].start === 0 && segs[segs.length - 1].end === N) {
    const last = segs.pop()!
    segs[0] = { pts: [...last.pts, ...segs[0].pts.slice(1)], start: last.start, end: segs[0].end }
  }
  return segs.map((s) => s.pts)
}

/** Dandelin spheres (ellipse case): centres on the axis (apex-relative z), radii and focal points. */
export function dandelin(alphaDeg: number, betaDeg: number, delta: number) {
  const a = rad(alphaDeg),
    b = rad(betaDeg)
  const { n } = planeFrame(betaDeg, delta)
  return [Math.cos(b) + Math.sin(a), Math.cos(b) - Math.sin(a)].map((den) => {
    const z = delta / den
    const r = z * Math.sin(a)
    const c: P = [0, 0, z]
    const F = sub(c, mul(n, dot(n, c) - delta))
    return { z, r, centre: c, focus: F, ringZ: z * Math.cos(a) ** 2, ringR: z * Math.cos(a) * Math.sin(a) }
  })
}
/** The spheres are drawn only when both fit reasonably inside the finite cone. */
export function dandelinFits(alphaDeg: number, betaDeg: number, delta: number) {
  const kind = classify(alphaDeg, betaDeg, delta)
  if (kind !== 'ellipse' && kind !== 'circle') return false
  const [, big] = dandelin(alphaDeg, betaDeg, delta)
  return big.z + big.r <= 1.5 * L && big.ringZ <= L
}

export type ConicData = { alpha: number; beta: number; delta: number; sweep: number; plane: number; curve: number; spheres: number; walker: number; parallel: number }

const eqTex = (c: ReturnType<typeof conic>) =>
  c.kind === 'circle'
    ? `x^2 + y^2 = ${tn(c.b, 3)}^2`
    : c.kind === 'ellipse'
      ? `\\frac{x^2}{${tn(c.a, 3)}^2} + \\frac{y^2}{${tn(c.b, 3)}^2} = 1`
      : c.kind === 'parabola'
        ? `y^2 = 4(${tn(c.p, 3)})\\,x`
        : c.kind === 'hyperbola'
          ? `\\frac{x^2}{${tn(c.a, 3)}^2} - \\frac{y^2}{${tn(c.b, 3)}^2} = 1`
          : c.kind === 'point'
            ? `x^2 + y^2 = 0`
            : c.kind === 'line'
              ? `y^2 = 0`
              : `x^2/a^2 - y^2/b^2 = 0`
const eqPlain = (c: ReturnType<typeof conic>) =>
  c.kind === 'circle'
    ? `x² + y² = ${fmt(c.b, 3)}²`
    : c.kind === 'ellipse'
      ? `x²/${fmt(c.a, 3)}² + y²/${fmt(c.b, 3)}² = 1`
      : c.kind === 'parabola'
        ? `y² = ${fmt(4 * c.p, 3)} x`
        : c.kind === 'hyperbola'
          ? `x²/${fmt(c.a, 3)}² − y²/${fmt(c.b, 3)}² = 1`
          : c.kind === 'point'
            ? 'a single point (apex)'
            : c.kind === 'line'
              ? 'one generator (double line)'
              : 'two crossing generators'

export function conicModel(v: Values) {
  const alpha = v.alpha,
    crit = 90 - alpha
  const delta = v.delta
  const betaE = Math.round(0.4 * crit * 2) / 2
  // Guided stages use an offset that keeps every section inside the drawn (finite)
  // cone; the "Your plane" stage then moves to the chosen offset.
  const demo = Math.round(Math.min(Math.max(delta, 0.3), 0.6 * L * Math.tan(rad(alpha))) * 1e6) / 1e6
  const stages = sequence([
    {
      id: 'cone',
      label: 'The double cone',
      duration: 4.5,
      simple: 'Spin a straight line about a vertical axis that it crosses: it sweeps out two cones joined at the tip — a double cone with two halves (nappes).',
      math: `Every generator makes the half-angle α = ${fmt(alpha, 1)}° with the axis: x² + y² = (z tan α)².`,
      advanced: 'The double cone is a quadric surface. Apollonius studied all its plane sections; the full (two-nappe) cone is needed to obtain both branches of a hyperbola.',
      tex: `\\textcolor{${palette.blue}}{x^2 + y^2 = z^2\\tan^2\\alpha}`,
    },
    {
      id: 'circle',
      label: 'Horizontal cut: circle',
      duration: 5,
      simple: 'A level cutting plane meets the cone in a circle: every point is the same distance from the axis.',
      math: `β = 0°: the plane z = δ gives x² + y² = (δ tan α)², a circle of radius ${fmt(demo * Math.tan(rad(alpha)), 3)} for δ = ${fmt(demo, 2)}. Eccentricity e = 0.`,
      advanced: 'A circle is the special ellipse with a = b and both foci at the centre. Its eccentricity e = sin β / cos α vanishes because β = 0.',
      tex: `\\beta = 0 \\Rightarrow \\textcolor{${palette.teal}}{x^2 + y^2 = r^2},\\ e = 0`,
    },
    {
      id: 'ellipse',
      label: 'Tilted cut: ellipse',
      duration: 7,
      view: 'dandelin',
      simple: 'Tilt the plane a little and the circle stretches into an ellipse. Two balls (Dandelin spheres) touch the cone and the plane; their touching points are the foci.',
      math: `0 < β < 90° − α: closed curve. For every point P, |PF₁| + |PF₂| = 2a — the distance between the two touching circles measured along the cone.`,
      advanced: 'Proof (Dandelin, 1822): tangents from P to a sphere have equal length, so PF₁ = PT₁ and PF₂ = PT₂ along the generator through P; PT₁ + PT₂ is the generator length between the two circles, the same for all P.',
      tex: `\\textcolor{${palette.amber}}{|PF_1| + |PF_2| = 2a},\\quad 0 < \\beta < 90^\\circ - \\alpha`,
    },
    {
      id: 'parabola',
      label: 'Parallel to a generator: parabola',
      duration: 5.5,
      view: 'profile',
      simple: 'When the plane is exactly as steep as the cone’s side, the curve never closes: it opens forever. That is a parabola.',
      math: `β = 90° − α = ${fmt(crit, 1)}°: the plane is parallel to one generator (highlighted), so e = sin β / cos α = 1.`,
      advanced: 'In plane coordinates the section is u² + A v² − 2Bv + C = 0 with A = cos²β − tan²α sin²β; A = 0 exactly when β = 90° − α, leaving a quadratic in u only: a parabola.',
      tex: `\\beta = 90^\\circ - \\alpha \\Rightarrow \\textcolor{${palette.rose}}{y^2 = 4px},\\ e = 1`,
    },
    {
      id: 'hyperbola',
      label: 'Steeper cut: hyperbola',
      duration: 6,
      simple: 'Make the plane steeper still and it slices both halves of the double cone. The section has two separate branches: a hyperbola.',
      math: 'β > 90° − α: A < 0 and the equation becomes x²/a² − y²/b² = 1 with e > 1.',
      advanced: 'The asymptote directions of the hyperbola are the two generators parallel to the plane; a vertical plane (β = 90°) gives e = 1/cos α.',
      tex: `\\beta > 90^\\circ - \\alpha \\Rightarrow \\textcolor{${palette.violet}}{\\frac{x^2}{a^2} - \\frac{y^2}{b^2} = 1},\\ e > 1`,
    },
    {
      id: 'explore',
      label: 'Your plane',
      duration: 6,
      simple: `The plane moves to the tilt and offset you chose (β = ${fmt(v.beta, 1)}°, δ = ${fmt(delta, 2)}). Compare β with 90° − α to predict the shape before it appears. (The earlier stages used δ = ${fmt(demo, 2)} so every curve stayed inside the drawn cone.)`,
      math: `Classification is exact: β ${v.beta === 0 ? '= 0 → circle' : v.beta < crit ? '< 90° − α → ellipse' : v.beta === crit ? '= 90° − α → parabola' : '> 90° − α → hyperbola'}${delta === 0 ? ' (degenerate because the plane passes through the apex)' : ''}.`,
      advanced: 'With δ = 0 the plane passes through the apex and the sections degenerate: a point (ellipse case), one generator (parabola case) or two crossing generators (hyperbola case).',
      tex: `e = \\frac{\\sin\\beta}{\\cos\\alpha}`,
    },
    {
      id: 'family',
      label: 'One family, one number',
      duration: 5,
      view: 'default',
      simple: 'Sweep the tilt from flat to vertical: circle, ellipses, one parabola, hyperbolas. One number, the eccentricity, tracks the whole family.',
      math: 'e = sin β / cos α grows from 0 (circle) through 1 (parabola) to 1/cos α (vertical plane).',
      advanced: 'Every conic is also the locus |PF| = e · dist(P, directrix); the directrix is where the plane meets the plane of a Dandelin sphere’s contact circle.',
      tex: `\\textcolor{${palette.teal}}{e<1}\\ \\text{ellipse},\\quad \\textcolor{${palette.rose}}{e=1}\\ \\text{parabola},\\quad \\textcolor{${palette.violet}}{e>1}\\ \\text{hyperbola}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const betaAt = (t: number) => {
    if (t < St.ellipse.start) return 0
    if (t < St.family.start)
      return keyframes(
        [
          [St.ellipse.start + 0.3, 0],
          [St.ellipse.start + 2.2, betaE],
          [St.parabola.start + 0.2, betaE],
          [St.parabola.start + 2.4, crit],
          [St.hyperbola.start + 0.2, crit],
          [St.hyperbola.start + 2.6, 90],
          [St.explore.start + 0.2, 90],
          [St.explore.start + 2.6, v.beta],
        ],
        t,
      )
    return keyframes(
      [
        [St.family.start, v.beta],
        [St.family.start + 0.8, 0],
        [St.family.end - 0.3, 90],
      ],
      t,
    )
  }
  // Snap to the exact critical angle while the parabola is held so the classification is exact.
  const beta = (t: number) => {
    const b = betaAt(t)
    if (t >= St.parabola.start + 2.4 && t < St.hyperbola.start + 0.2) return crit
    if (t >= St.explore.start + 2.6 && t < St.family.start) return v.beta
    return Math.round(b * 1e9) / 1e9
  }
  const deltaAt = (t: number) => {
    if (t < St.explore.start + 0.2 || t >= St.family.start + 0.8) return demo
    if (t >= St.explore.start + 2.6 && t < St.family.start) return delta
    if (t < St.family.start) return Math.round(keyframes([[St.explore.start + 0.2, demo], [St.explore.start + 2.6, delta]], t) * 1e9) / 1e9
    return Math.round(keyframes([[St.family.start, delta], [St.family.start + 0.8, demo]], t) * 1e9) / 1e9
  }
  return {
    duration: St.family.end,
    stages,
    charts: [
      {
        title: 'Eccentricity vs plane tilt',
        xLabel: 'β (°)',
        x: (t: number) => beta(t),
        series: [
          { label: 'e = sin β / cos α', color: palette.amber, points: sample((b) => Math.sin(rad(b)) / Math.cos(rad(alpha)), 0, 90, 90) },
          { label: 'e = 1', color: palette.rose, points: sample(() => 1, 0, 90, 2) },
        ],
      },
    ],
    at(t: number) {
      const b = beta(t)
      const d = deltaAt(t)
      const c = conic(alpha, b, d)
      const sweep = ease.inOut(phase(t, 0.2, 3.6))
      const data: ConicData = {
        alpha,
        beta: b,
        delta: d,
        sweep,
        plane: ease.out(phase(t, 3.4, 4.5)),
        curve: t < St.circle.start ? 0 : ease.out(phase(t, St.circle.start + 0.2, St.circle.start + 1.6)),
        spheres: t >= St.ellipse.start && t < St.parabola.start ? ease.out(phase(t, St.ellipse.start + 2.4, St.ellipse.start + 3.2)) * (1 - phase(t, St.parabola.start - 0.4, St.parabola.start)) : 0,
        walker: t >= St.ellipse.start + 3.2 && t < St.parabola.start ? phase(t, St.ellipse.start + 3.2, St.parabola.start - 0.2) : -1,
        parallel: t >= St.parabola.start + 2.4 && t < St.hyperbola.start + 0.2 ? 1 : 0,
      }
      const values: Readout[] = [
        { label: 'Cone half-angle α', value: alpha, unit: '°', kind: 'model', digits: 1 },
        { label: 'Plane tilt β', value: b, unit: '°', kind: 'model', digits: 2 },
        { label: 'Plane offset δ', value: d, kind: 'model', digits: 2 },
        { label: 'Parabola tilt 90° − α', value: crit, unit: '°', kind: 'exact', digits: 1 },
        { label: 'Section', value: c.kind, kind: 'exact', emphasis: c.kind === 'parabola' },
        { label: 'Eccentricity e = sin β/cos α', value: c.e, kind: 'exact', digits: 4, emphasis: c.kind === 'parabola' },
      ]
      if (c.kind === 'ellipse' || c.kind === 'circle' || c.kind === 'hyperbola') values.push({ label: 'a', value: c.a, kind: 'exact', digits: 4 }, { label: 'b', value: c.b, kind: 'exact', digits: 4 }, { label: 'c (centre to focus)', value: c.c, kind: 'exact', digits: 4 })
      if (c.kind === 'parabola') values.push({ label: 'p (vertex to focus)', value: c.p, kind: 'exact', digits: 4 })
      const curves = sectionCurves(alpha, b, d, 360)
      if (c.kind === 'ellipse' || c.kind === 'circle') {
        const closed = curves.length === 1 && dist(curves[0][0], curves[0][curves[0].length - 1]) < 1e-6
        if (closed) {
          // Semi-axes read from the sampled 3D curve in plane coordinates.
          const f = planeFrame(b, d)
          let maxU = 0,
            minV = Infinity,
            maxV = -Infinity
          for (const q of curves[0]) {
            const r0 = sub(q, f.o)
            maxU = Math.max(maxU, Math.abs(dot(r0, f.ex)))
            const vv = dot(r0, f.ey)
            minV = Math.min(minV, vv)
            maxV = Math.max(maxV, vv)
          }
          const am = (maxV - minV) / 2
          values.push({ label: 'e from sampled curve', value: Math.sqrt(Math.max(0, 1 - (maxU * maxU) / (am * am))), kind: 'measured', digits: 3 })
        }
      }
      if (data.walker >= 0 && dandelinFits(alpha, b, d)) {
        const [s1, s2] = dandelin(alpha, b, d)
        const P0 = walkerPoint(alpha, b, d, data.walker)
        values.push({ label: '|PF₁| + |PF₂| (measured)', value: dist(P0, s1.focus) + dist(P0, s2.focus), kind: 'measured', digits: 4, emphasis: true }, { label: '2a', value: 2 * c.a, kind: 'exact', digits: 4 })
      }
      const tex = c.kind === 'ellipse' || c.kind === 'circle' || c.kind === 'hyperbola' || c.kind === 'parabola' ? `${eqTex(c)},\\quad e = \\frac{\\sin ${tn(b, 1)}^\\circ}{\\cos ${tn(alpha, 1)}^\\circ} = ${tn(c.e, 3)}` : eqTex(c)
      let note = `β = ${fmt(b, 1)}° ${b < crit ? '<' : b === crit ? '=' : '>'} 90° − α = ${fmt(crit, 1)}°: ${c.kind}, e = ${fmt(c.e, 3)}.`
      if (t < St.circle.start) note = `A line through the apex at ${fmt(alpha, 1)}° to the axis sweeps out the double cone (${fmt(360 * sweep, 0)}°).`
      else if (data.walker >= 0 && dandelinFits(alpha, b, d)) note = `P moves on the ellipse: |PF₁| + |PF₂| stays ${fmt(2 * c.a, 4)} = 2a.`
      else if (data.walker >= 0) note = `Ellipse, e = ${fmt(c.e, 3)}. (With this offset the second Dandelin sphere would not fit inside the drawn cone; reduce δ to see it.)`
      else if (data.parallel) note = `The plane is parallel to the highlighted generator: the curve never closes — a parabola, e = 1.`
      else if (c.kind === 'hyperbola' && curves.length >= 2) note = `Both nappes are cut: two branches, e = ${fmt(c.e, 3)} > 1.`
      else if (c.kind === 'hyperbola' && curves.length === 1) note = `Hyperbola, e = ${fmt(c.e, 3)}: the second branch exists on the other nappe but lies beyond the drawn part of the cone (|z| > ${fmt(L, 1)}).`
      if (t >= St.circle.start && !curves.length && c.kind !== 'point') note = `With δ = ${fmt(d, 2)} the plane passes outside the drawn part of the cone; the infinite cone would still give a ${c.kind}.`
      return { values, tex, note, data }
    },
  }
}

/** Point on the ellipse at fraction w of a full turn (apex-relative), via its generator. */
export function walkerPoint(alphaDeg: number, betaDeg: number, delta: number, w: number): P {
  const k = Math.tan(rad(alphaDeg))
  const { n } = planeFrame(betaDeg, delta)
  const phi = -Math.PI / 2 + 2 * Math.PI * w
  const g: P = [k * Math.cos(phi), k * Math.sin(phi), 1]
  return mul(g, delta / dot(n, g))
}

export const conicSections: Concept<ConicData> = {
  id: 'conic-sections',
  title: 'Conic sections: slicing a double cone',
  category: 'Geometry',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Transformation',
  objective: 'See how one cone and one tilting plane produce the circle, ellipse, parabola and hyperbola, and why the tilt compared with the cone’s angle decides which.',
  summary: 'A glass double cone is cut by a glass plane that tilts through the critical angles. The exact intersection is drawn on both surfaces, flattened on a side panel with its equation and eccentricity; Dandelin spheres reveal the foci.',
  formula: 'e = \\frac{\\sin\\beta}{\\cos\\alpha}',
  expected: [
    'Every point of the glowing curve lies on the cone and on the plane.',
    'The section is a circle for β = 0, an ellipse for β < 90° − α, a parabola for β = 90° − α and a hyperbola (two branches) for β > 90° − α.',
    'For the ellipse, |PF₁| + |PF₂| = 2a where the foci are the Dandelin sphere contact points.',
  ],
  related: ['cross-sections', 'solids-lab', 'unit-circle'],
  keywords: ['slice a cone', 'slicing a cone', 'cut a cone', 'cutting a cone', 'cone slice', 'conic section', 'conic', 'conic sections', 'cone', 'double cone', 'ellipse', 'parabola', 'hyperbola', 'circle', 'eccentricity', 'focus', 'foci', 'dandelin', 'apollonius', 'quadric', 'plane section'],
  params: [
    { key: 'beta', label: 'Plane tilt β (from horizontal)', min: 0, max: 90, step: 0.5, value: 45, unit: '°', group: 'Cutting plane' },
    { key: 'delta', label: 'Plane offset δ from the apex', min: 0, max: 1.6, step: 0.05, value: 0.8, group: 'Cutting plane' },
    { key: 'alpha', label: 'Cone half-angle α', min: 20, max: 45, step: 1, value: 30, unit: '°', group: 'Cone' },
  ],
  views: {
    default: { position: [6.6, 4.6, 10.6], target: [1.7, 2.3, 0] },
    dandelin: { position: [4.4, 4.2, 7.4], target: [0.6, 2.6, 0] },
    profile: { position: [-9.6, 2.6, 2.4], target: [0.8, 2.4, 0] },
  },
  environment: { ground: 0, radius: 6.5 },
  rebuild: ['alpha'],
  model: conicModel,
  scene(kit, values) {
    const alpha = values.alpha
    const k = Math.tan(rad(alpha))
    const A = (p: P) => S(add(APEX, p))
    // Glass double cone with generator / parallel grid lines.
    const coneFn = (sweep: number) => (u: number, v: number) => {
      if (u > sweep + 1e-9) return null
      const phi = 2 * Math.PI * u - Math.PI / 2
      const z = L * v
      const p = A([k * z * Math.cos(phi), k * z * Math.sin(phi), z])
      return [p.x, p.y, p.z] as [number, number, number]
    }
    const cone = kit.surface(coneFn(1), { u: [0, 1], v: [-1, 1], nu: kit.high ? 96 : 48, nv: kit.high ? 48 : 24, opacity: 0.3, grid: 1, gridCoord: (u, v) => [u * 16, v * L * 2], color: () => '#7fb8ff' })
    cone.mesh.name = 'cone'
    cone.mesh.castShadow = false
    let coneSweep = 1
    const axis = kit.line(palette.steel, 1.2, { dashed: true, opacity: 0.7 })
    axis.set([A([0, 0, -L - 0.3]), A([0, 0, L + 0.5])])
    const generator = kit.rod(kit.mat.glow(palette.amber), 0.02)
    const rimMat = kit.mat.plastic('#cfe3ff', 0.3)
    const rims = [kit.tube(ring(L), 0.012, rimMat), kit.tube(ring(-L), 0.012, rimMat)]
    function ring(z: number) {
      return Array.from({ length: 97 }, (_, i) => A([k * Math.abs(z) * Math.cos((2 * Math.PI * i) / 96), k * Math.abs(z) * Math.sin((2 * Math.PI * i) / 96), z]))
    }
    // Cutting plane.
    const planeMat = kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.22, roughness: 0.05, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide })
    const plane = kit.mesh(new THREE.PlaneGeometry(5, 5), planeMat)
    plane.name = 'plane'
    plane.castShadow = false
    plane.receiveShadow = false
    const planeEdge = kit.line(palette.amber, 1.6, { opacity: 0.9 })
    // Intersection curve: up to two branches (plus a spare for clipped ellipses).
    const curveMat = kit.mat.fresh(palette.rose, { emissive: new THREE.Color(palette.rose), emissiveIntensity: 1.1, roughness: 0.3 })
    const curves = [0, 1, 2].map((i) => {
      const t = kit.tube([A([0, 0, 0]), A([0.01, 0, 0])], 0.035, curveMat)
      t.mesh.name = 'curve' + i
      t.mesh.castShadow = false
      return t
    })
    const parallel = kit.rod(kit.mat.glow(palette.lime), 0.025)
    const apexDot = kit.sphere(0.06, kit.mat.plastic(palette.white))
    apexDot.position.copy(A([0, 0, 0]))
    // Dandelin spheres, contact circles, foci and the walking point.
    const sphMats = [0, 1].map(() => kit.mat.fresh('#ffffff', { transparent: true, opacity: 0.25, roughness: 0.1, clearcoat: 1, depthWrite: false }))
    const spheres = sphMats.map((m, i) => {
      const s = kit.sphere(1, m)
      s.name = 'dandelin' + i
      s.castShadow = false
      return s
    })
    const contact = [kit.line(palette.lime, 2), kit.line(palette.lime, 2)]
    const foci = [0, 1].map((i) => {
      const f = kit.sphere(0.07, kit.mat.glow(palette.lime))
      f.name = 'focus' + i
      return f
    })
    const walker = kit.sphere(0.08, kit.mat.plastic(palette.white, 0.2))
    walker.name = 'P'
    const toF = [kit.rod(kit.mat.glow(palette.teal), 0.014), kit.rod(kit.mat.glow(palette.teal), 0.014)]
    const along = kit.line(palette.amber, 2, { dashed: true })
    const pLabel = kit.label('P', { kind: 'value' })
    const fLabels = [kit.label('F₁', { kind: 'value' }), kit.label('F₂', { kind: 'value' })]
    // Side panel: the section flattened in the plane's own coordinates.
    const W = 3.2,
      H = 2.7
    const panel = board(kit, W, H, palette.blue, 0.1)
    panel.group.position.copy(S([4.4, 0, L + 0.2]))
    panel.group.rotation.y = 0.3
    panel.group.name = 'panel'
    const pCurves = [0, 1, 2].map(() => kit.line(palette.rose, 3, { parent: panel.group }))
    const pAxisX = kit.line('#8c96a8', 1.2, { dashed: true, parent: panel.group })
    const pAxisY = kit.line('#8c96a8', 1.2, { dashed: true, parent: panel.group })
    const pFoci = [0, 1].map(() => kit.sphere(0.045, kit.mat.glow(palette.lime), panel.group))
    const pCentre = kit.sphere(0.035, kit.mat.glow(palette.white), panel.group)
    const eqLabel = kit.label('', { kind: 'note', parent: panel.group }).at(B(0, H / 2 + 0.28))
    const eLabel = kit.label('', { kind: 'value', parent: panel.group }).at(B(0, -H / 2 - 0.25))
    const kindLabel = kit.label('', { kind: 'label', parent: panel.group }).at(B(-W / 2 + 0.45, H / 2 - 0.2))
    const coneLabel = kit.label('', { kind: 'value' })
    let last = { kind: '', e: 0 }
    kit.inspect(plane, () => ({ name: 'Cutting plane', lines: [`Section: ${last.kind}`, `e = ${fmt(last.e, 4)}`, 'Tilt and offset are parameters.'] }))

    return {
      update({ data }, _v, opts) {
        const { beta, delta } = data
        // Cone reveal by a sweeping generator.
        if (data.sweep !== coneSweep) {
          coneSweep = data.sweep
          cone.set(coneFn(coneSweep))
        }
        cone.mesh.visible = coneSweep > 0
        generator.mesh.visible = coneSweep > 0 && coneSweep < 1
        if (generator.mesh.visible) {
          const phi = 2 * Math.PI * coneSweep - Math.PI / 2
          const g: P = [k * Math.cos(phi), k * Math.sin(phi), 1]
          generator.set(A(mul(g, -L)), A(mul(g, L)))
        }
        rims.forEach((r) => (r.mesh.visible = coneSweep >= 1))
        axis.line.visible = opts.helpers
        coneLabel.set(`α = ${fmt(alpha, 0)}°`).at(A([0.32, 0, -0.75])).show(opts.helpers && coneSweep > 0.5)

        // Plane pose.
        const f = planeFrame(beta, delta)
        plane.visible = data.plane > 0
        planeMat.opacity = 0.2 * data.plane
        plane.position.copy(A(f.o))
        const m = new THREE.Matrix4().makeBasis(S(f.ex), S(f.ey), S(f.n))
        plane.quaternion.setFromRotationMatrix(m)
        const hw = 2.5
        planeEdge.set(data.plane > 0 ? [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw], [-hw, -hw]].map(([u, v]) => A(add(f.o, add(mul(f.ex, u), mul(f.ey, v))))) : [])

        // Section curve.
        const c = conic(alpha, beta, delta)
        last = { kind: c.kind, e: c.e }
        const segs = data.curve > 0 ? sectionCurves(alpha, beta, delta, kit.high ? 720 : 360) : []
        curves.forEach((tube, i) => {
          const s = segs[i]
          if (!s || s.length < 2 || c.kind === 'point') return void (tube.mesh.visible = false)
          tube.set(s.map((q) => A(q)))
          tube.reveal(i === 0 ? data.curve : 1)
        })
        parallel.mesh.visible = data.parallel > 0
        if (data.parallel > 0) {
          // The generator parallel to the plane: n·g = 0.
          const sphi = f.n[2] / (k * -f.n[1])
          const phi = Math.asin(Math.max(-1, Math.min(1, sphi)))
          const g: P = [k * Math.cos(phi), k * Math.sin(phi), 1]
          parallel.set(A(mul(g, -L)), A(mul(g, L)))
        }
        apexDot.visible = c.kind === 'point'

        // Dandelin spheres.
        const showS = data.spheres > 0 && dandelinFits(alpha, beta, delta)
        const ds = showS ? dandelin(alpha, beta, delta) : []
        const fits = showS
        spheres.forEach((s, i) => {
          s.visible = !!fits
          if (!fits) return
          s.position.copy(A(ds[i].centre))
          s.scale.setScalar(ds[i].r)
          sphMats[i].opacity = 0.22 * data.spheres
        })
        contact.forEach((l, i) =>
          l.set(fits && opts.helpers ? Array.from({ length: 65 }, (_, j) => A([ds[i].ringR * Math.cos((2 * Math.PI * j) / 64), ds[i].ringR * Math.sin((2 * Math.PI * j) / 64), ds[i].ringZ])) : []),
        )
        foci.forEach((s, i) => {
          s.visible = !!fits
          if (fits) s.position.copy(A(ds[i].focus))
          fLabels[i].show(!!fits && data.spheres > 0.6)
          if (fits) fLabels[i].at(A(add(ds[i].focus, [0.18, 0, 0.12])))
        })
        const walking = fits && data.walker >= 0
        walker.visible = !!walking
        pLabel.show(!!walking)
        toF.forEach((r) => (r.mesh.visible = !!walking))
        if (walking) {
          const P0 = walkerPoint(alpha, beta, delta, data.walker)
          walker.position.copy(A(P0))
          pLabel.at(A(add(P0, [0, -0.2, 0.2])))
          toF[0].set(A(P0), A(ds[0].focus))
          toF[1].set(A(P0), A(ds[1].focus))
          // Generator through P between the two contact circles: its length is 2a for every P.
          const g = mul(P0, 1 / P0[2])
          along.set([A(mul(g, ds[0].ringZ)), A(mul(g, ds[1].ringZ))])
        } else along.set([])

        // Side panel.
        const pts2 = segs.map((s) => s.map((q) => {
          const r0 = sub(q, f.o)
          return [dot(r0, f.ey) - (c.kind === 'parabola' ? c.centre : c.kind === 'line' || c.kind === 'line pair' || c.kind === 'point' ? 0 : c.centre), dot(r0, f.ex)] as [number, number]
        }))
        let ext = 0.5
        for (const s of pts2) for (const [x, y] of s) ext = Math.max(ext, Math.abs(x) / (W / 2 - 0.2), Math.abs(y) / (H / 2 - 0.3))
        const sc = Math.min(0.9, 1 / ext)
        pCurves.forEach((l, i) => l.set(data.curve > 0 && pts2[i] && c.kind !== 'point' ? pts2[i].map(([x, y]) => B(x * sc, y * sc)) : []))
        pAxisX.set(data.curve > 0 ? [B(-W / 2 + 0.1, 0), B(W / 2 - 0.1, 0)] : [])
        pAxisY.set(data.curve > 0 ? [B(0, -H / 2 + 0.1), B(0, H / 2 - 0.1)] : [])
        const fx = c.foci.map((x) => x - c.centre)
        pFoci.forEach((s, i) => {
          const x = fx[i]
          s.visible = data.curve > 0 && x !== undefined && Math.abs(x * sc) < W / 2 - 0.1
          if (s.visible) s.position.copy(B(x * sc, 0))
        })
        pCentre.visible = data.curve > 0 && c.kind !== 'line pair' && c.kind !== 'line'
        pCentre.position.copy(B(0, 0))
        eqLabel.set(eqPlain(c)).show(data.curve > 0)
        eLabel.set(`e = ${fmt(c.e, 3)}${sc < 0.899 ? `   (drawn at ×${fmt(sc, 2)})` : ''}`).show(data.curve > 0)
        kindLabel.set(c.kind).show(data.curve > 0)
      },
    }
  },
}

import * as THREE from 'three'
import { ease, keyframes, phase, sample, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { along, arc, deg360, dynamicMesh, glass, memo, QUAD, ramp, rk4, Segments, simplify, type P2, type Seg2 } from './shared'
import { clampDisk, contourLevels, diskContour, gradientSurfaces, mapping, squareToDisk, type Surface } from './surfaces'

export type GradientData = {
  fn: number
  x: number
  y: number
  z: number
  /** Surface lift 0 → 1 (heights scaled from the lowest level). */
  rise: number
  opacity: number
  /** Height of the sweeping level plane, or null. */
  level: number | null
  /** Number of floor contour levels shown. */
  shown: number
  P: number
  slices: number
  plane: number
  grad: number
  theta: number | null
  /** Level of the contour through P. */
  c: number
  levelCurve: number
  walking: boolean
}

export const surfaceIndex = (v: number) => Math.max(0, Math.min(gradientSurfaces.length - 1, Math.round(v) || 0))

/** Display gain: gradient arrows are drawn at gain·∇f (math units) so the largest fits 0.5 R. */
export function gradientGain(s: Surface) {
  let g = 1e-9
  for (let i = 0; i <= 40; i++)
    for (let j = 0; j <= 40; j++) {
      const x = -s.R + (2 * s.R * i) / 40,
        y = -s.R + (2 * s.R * j) / 40
      if (x * x + y * y <= (0.9 * s.R) ** 2) g = Math.max(g, Math.hypot(s.fx(x, y), s.fy(x, y)))
    }
  return (0.5 * s.R) / g
}

/**
 * Path along the level curve through (x0, y0): r′ = (−f_y, f_x)/|∇f|, fixed-step RK4 with a
 * Newton projection back onto f = c after each step. Closed loops are detected and closed.
 */
export function levelWalk(s: Surface, x0: number, y0: number) {
  const c = s.f(x0, y0)
  const h = 0.01 * s.R
  if (Math.hypot(s.fx(x0, y0), s.fy(x0, y0)) < 1e-4) return { pts: [[x0, y0]] as P2[], closed: false, c }
  const field = (x: number, y: number): P2 => {
    const gx = s.fx(x, y),
      gy = s.fy(x, y),
      n = Math.hypot(gx, gy)
    return n < 1e-12 ? [NaN, NaN] : [-gy / n, gx / n]
  }
  const project = ([x, y]: P2): P2 => {
    for (let k = 0; k < 2; k++) {
      const gx = s.fx(x, y),
        gy = s.fy(x, y),
        n2 = gx * gx + gy * gy
      if (n2 < 1e-18) break
      const e = s.f(x, y) - c
      x -= (e * gx) / n2
      y -= (e * gy) / n2
    }
    return [x, y]
  }
  const lim = 0.96 * s.R
  const pts = rk4(field, [x0, y0], h, Math.ceil((2 * Math.PI * 0.92 * s.R) / h), (x, y) => x * x + y * y <= lim * lim, project)
  let closed = false
  for (let i = 25; i < pts.length; i++)
    if (Math.hypot(pts[i][0] - x0, pts[i][1] - y0) < 0.75 * h) {
      pts.length = i
      pts.push([x0, y0])
      closed = true
      break
    }
  return { pts, closed, c }
}

/** Angle in degrees between ∇f at (x, y) and the nearest contour segment (read from the contour geometry). */
export function contourAngle(segs: Seg2[], x: number, y: number, gx: number, gy: number) {
  let best = Infinity,
    seg: Seg2 | null = null
  for (const g of segs) {
    const mx = (g[0] + g[2]) / 2 - x,
      my = (g[1] + g[3]) / 2 - y
    const d = mx * mx + my * my
    if (d < best) {
      best = d
      seg = g
    }
  }
  if (!seg) return NaN
  const dx = seg[2] - seg[0],
    dy = seg[3] - seg[1]
  const cos = Math.abs(dx * gx + dy * gy) / (Math.hypot(dx, dy) * Math.hypot(gx, gy))
  return (Math.acos(Math.min(1, cos)) * 180) / Math.PI
}

const signed = (k: number, v: string, at: number) => `${k < 0 ? '-' : '+'} ${tn(Math.abs(k), 3)}(${v} ${at < 0 ? '+' : '-'} ${tn(Math.abs(at), 2)})`

export function gradientModel(values: Values) {
  const fi = surfaceIndex(values.fn)
  const s = gradientSurfaces[fi]
  const [x0, y0] = clampDisk(values.x0, values.y0, 0.9 * s.R)
  const levels = contourLevels(s)
  const g0x = s.fx(x0, y0),
    g0y = s.fy(x0, y0)
  const flat0 = Math.hypot(g0x, g0y) < 1e-6
  const phi = flat0 ? 0 : Math.atan2(g0y, g0x)
  const walk = levelWalk(s, x0, y0)
  const stages = sequence([
    {
      id: 'surface',
      label: 'A surface z = f(x, y)',
      duration: 3.5,
      simple: 'Every point (x, y) of the floor gets a height f(x, y). Lifting each point to its height makes a landscape; the colour also encodes height, from deep blue (low) to mint (high).',
      math: `z = f(x, y) = ${s.name} over the disk x² + y² ≤ ${s.R}². The two inputs are the floor coordinates, the output is the height.`,
      advanced: 'f is smooth: all partial derivatives exist and are continuous, so a tangent plane exists everywhere. All three axes use the same scale (a similarity map to the scene), so the slopes you see are the true slopes.',
      tex: `\\textcolor{${palette.teal}}{z = f(x,y) = ${s.tex}}`,
    },
    {
      id: 'contours',
      label: 'Level curves on the floor',
      duration: 5,
      view: 'high',
      simple: 'A horizontal sheet of glass rises through the landscape. Wherever it cuts the surface the height is the same; dropping that curve onto the floor gives a contour line, like on a hiking map.',
      math: `The level curve at height c is {(x, y) : f(x, y) = c}. Nine levels, evenly spaced between ${fmt(s.z[0], 2)} and ${fmt(s.z[1], 2)}, are drawn in the surface colour of their height.`,
      advanced: 'Curves are traced with marching squares on a grid over the disk; every vertex sits on a grid edge where f − c changes sign and is refined by regula falsi, so f equals c there to about 10⁻¹². Contours crowd together where the surface is steep; saddle cells are resolved by the centre value.',
      tex: `\\{(x,y) : f(x,y) = \\textcolor{${palette.white}}{c}\\}`,
    },
    {
      id: 'point',
      label: 'Choose a point P',
      duration: 2.5,
      simple: 'Pick one spot P on the surface. When paused, drag the white ball or the puck on the floor to move it.',
      math: `P = (x₀, y₀, f(x₀, y₀)) = (${fmt(x0, 2)}, ${fmt(y0, 2)}, ${fmt(s.f(x0, y0), 3)}). The dashed line drops to its input point on the floor.`,
      advanced: 'Everything that follows uses only the derivatives of f at (x₀, y₀): it describes f in an arbitrarily small neighbourhood of P.',
      tex: `P = (x_0,\\ y_0,\\ \\textcolor{${palette.white}}{f(x_0,y_0)})`,
    },
    {
      id: 'partials',
      label: 'Partial derivatives: two slices',
      duration: 5.5,
      view: 'slices',
      simple: 'Walk east from P keeping y fixed: the rose curve. Walk north keeping x fixed: the amber curve. Each walk has its own steepness at P, shown by the arrows.',
      math: `f_x = ∂f/∂x = ${s.fxPlain} is the slope of the curve z = f(x, y₀) (rose); f_y = ∂f/∂y = ${s.fyPlain} is the slope of z = f(x₀, y) (amber).`,
      advanced: 'f_x(x₀, y₀) = lim_{h→0} [f(x₀ + h, y₀) − f(x₀, y₀)]/h is an ordinary derivative of the one-variable function obtained by freezing y. The arrows are the tangent vectors (1, 0, f_x) and (0, 1, f_y), normalised to equal length; each curve lies exactly on the surface inside its glass slicing plane.',
      tex: `\\textcolor{${palette.rose}}{f_x = ${s.fxTex}}\\qquad \\textcolor{${palette.amber}}{f_y = ${s.fyTex}}`,
    },
    {
      id: 'plane',
      label: 'The tangent plane',
      duration: 4,
      view: 'close',
      simple: 'The two arrows span a flat glass sheet that just touches the surface at P. Close to P, the sheet and the surface are almost the same.',
      math: 'z = f(x₀, y₀) + f_x (x − x₀) + f_y (y − y₀). Its normal vector is (−f_x, −f_y, 1), drawn in white.',
      advanced: 'Differentiability means f(x₀ + Δx, y₀ + Δy) = f + f_x Δx + f_y Δy + o(√(Δx² + Δy²)). Existence of the partials alone does not guarantee this; continuity of the partials (true here) does.',
      tex: `z = f(x_0,y_0) + \\textcolor{${palette.rose}}{f_x}(x-x_0) + \\textcolor{${palette.amber}}{f_y}(y-y_0)`,
    },
    {
      id: 'gradient',
      label: 'The gradient',
      duration: 5,
      view: 'high',
      simple: 'Put the two slopes together into one arrow on the floor: the gradient. It points straight uphill, and it crosses the contour line through P at a right angle.',
      math: '∇f = (f_x, f_y). Its length |∇f| is the steepest slope available at P; the lime arrow on the tangent plane climbs in that direction with rise |∇f| per unit step.',
      advanced: 'Along a level curve r(s), f(r(s)) = c, so 0 = d/ds f(r(s)) = ∇f · r′(s): the gradient is orthogonal to the level curve wherever ∇f ≠ 0. The measured angle is read from the traced contour segment nearest P, so it is limited by the grid resolution.',
      tex: `\\textcolor{${palette.lime}}{\\nabla f = (f_x,\\ f_y)} \\perp \\{f = c\\}`,
    },
    {
      id: 'directional',
      label: 'Directional derivative',
      duration: 9,
      view: 'close',
      simple: 'Head off from P in any direction u. As the violet arrow turns, the readout shows how steeply you climb: most when u points along the gradient, zero along the contour, steepest downhill straight against the gradient.',
      math: 'D_u f = ∇f · u = f_x cos θ + f_y sin θ = |∇f| cos(θ − φ), with φ the gradient direction. The violet ellipse on the tangent plane shows D_u f for every θ at once (its height above P).',
      advanced: 'For a unit vector u, D_u f = d/ds f(P + s u) at s = 0 = ∇f · u by the chain rule (this needs differentiability, not just partials). The violet curve on the surface is s ↦ (x₀ + s u₁, y₀ + s u₂, f(…)); the lifted arrow is its tangent at P. By Cauchy–Schwarz |D_u f| ≤ |∇f|, with equality only for u = ±∇f/|∇f|.',
      tex: `D_{\\textcolor{${palette.violet}}{u}} f = \\nabla f\\cdot \\textcolor{${palette.violet}}{u} = |\\nabla f|\\cos(\\theta-\\varphi)`,
    },
    {
      id: 'walk',
      label: 'Walking a level curve',
      duration: 7,
      view: 'high',
      simple: 'P now walks along its own contour line. Its height never changes, and the gradient keeps pointing across the path, never along it.',
      math: 'The path solves r′(s) = (−f_y, f_x)/|∇f|, so ∇f · r′ = 0 and f(r(s)) = c for every s.',
      advanced: 'The path is integrated once with fixed-step RK4 (step 0.01 R) plus a Newton projection onto f = c, then interpolated; the drift readout is the residual |f(P) − c|. At a critical point (∇f = 0) the direction field is undefined and level sets can branch, so the walk is skipped there.',
      tex: `\\nabla f\\cdot \\textcolor{${palette.white}}{r'(s)} = 0 \\;\\Rightarrow\\; f(r(s)) = c`,
    },
  ])
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const q = Math.PI / 2
  const d0 = S.directional.start
  const thetaKeys: [number, number][] = [
    [d0, phi - q],
    [d0 + 0.6, phi - q],
    [d0 + 2.2, phi],
    [d0 + 3.2, phi],
    [d0 + 4.6, phi + q],
    [d0 + 5.4, phi + q],
    [d0 + 6.9, phi + 2 * q],
    [d0 + 7.5, phi + 2 * q],
    [d0 + 9, phi + 3 * q],
  ]
  const opacityKeys: [number, number][] = [
    [0, 1],
    [S.contours.start + 0.4, 1],
    [S.contours.start + 1.2, 0.42],
    [S.contours.end - 0.3, 0.42],
    [S.point.start + 0.6, 0.94],
    [S.gradient.start, 0.94],
    [S.gradient.start + 0.8, 0.55],
    [S.directional.start, 0.55],
    [S.directional.start + 0.8, 0.86],
    [S.walk.start, 0.86],
    [S.walk.start + 0.8, 0.6],
  ]
  let cache: { c: number; segs: Seg2[] } | null = null
  const segsAt = (c: number) => {
    if (!cache || cache.c !== c) cache = { c, segs: diskContour(s, c, 140) }
    return cache.segs
  }
  return {
    duration: S.walk.end,
    stages,
    charts: [
      {
        title: 'Directional derivative vs direction',
        xLabel: 'θ (°)',
        x: (t: number) => deg360(keyframes(thetaKeys, t)),
        series: [
          { label: 'D_u f', color: palette.violet, points: sample((d) => g0x * Math.cos((d * Math.PI) / 180) + g0y * Math.sin((d * Math.PI) / 180), 0, 360, 120) },
          { label: '|∇f|', color: palette.lime, points: sample(() => Math.hypot(g0x, g0y), 0, 360, 2) },
        ],
      },
    ],
    at(t: number) {
      const walking = t >= S.walk.start && walk.pts.length > 1
      let x = x0,
        y = y0
      if (walking) {
        const w = phase(t, S.walk.start + 0.3, S.walk.end - 0.3)
        const k = walk.closed ? ease.inOut(w) : w < 0.5 ? ease.inOut(w * 2) : ease.inOut(2 - w * 2)
        ;[x, y] = along(walk.pts, k)
      }
      const z = s.f(x, y)
      const fx = s.fx(x, y),
        fy = s.fy(x, y)
      const gn = Math.hypot(fx, fy)
      const flat = gn < 1e-6
      const inDir = t >= S.directional.start && t < S.directional.end
      const theta = inDir ? keyframes(thetaKeys, t) : null
      const level = t >= S.contours.start && t < S.contours.end ? s.z[0] + (s.z[1] - s.z[0]) * ease.inOut(phase(t, S.contours.start + 0.5, S.contours.end - 0.5)) : null
      const shown = t < S.contours.start ? 0 : level === null ? levels.length : levels.filter((c) => c <= level).length
      const values: Readout[] = []
      if (t >= S.point.start)
        values.push({ label: walking ? 'P (x, y) on RK4 path' : 'P (x₀, y₀)', value: `${fmt(x, 3)}, ${fmt(y, 3)}`, kind: walking ? 'simulation' : 'model' })
      if (level !== null) values.push({ label: 'Level c', value: level, kind: 'model', digits: 3 })
      if (t >= S.point.start) values.push({ label: 'f(P)', value: z, kind: 'exact', digits: 4, emphasis: walking })
      if (t >= S.partials.start)
        values.push(
          { label: '∂f/∂x (rose slope)', value: fx, kind: 'exact', digits: 4, emphasis: t < S.plane.start },
          { label: '∂f/∂y (amber slope)', value: fy, kind: 'exact', digits: 4, emphasis: t < S.plane.start },
        )
      let measured = NaN
      if (t >= S.gradient.start) {
        values.push({ label: '|∇f|', value: gn, kind: 'exact', digits: 4, emphasis: t < S.directional.start })
        if (!flat) {
          // P always lies on the level curve f = c through its starting point (c = f(x₀, y₀)).
          measured = contourAngle(segsAt(walk.c), x, y, fx, fy)
          values.push({ label: 'Angle ∇f to level curve', value: measured, unit: '°', kind: 'measured', digits: 2 })
        }
      }
      let D = 0
      if (theta !== null) {
        D = fx * Math.cos(theta) + fy * Math.sin(theta)
        const aligned = !flat && Math.abs(D - gn) < 1e-9 * Math.max(1, gn)
        const zero = !flat && Math.abs(D) < 1e-9
        values.push(
          { label: 'θ (direction of u)', value: deg360(theta), unit: '°', kind: 'model', digits: 1 },
          { label: 'D_u f = ∇f·u', value: D, kind: 'exact', digits: 4, emphasis: aligned || zero },
        )
      }
      if (walking) values.push({ label: 'Drift |f(P) − c|', value: Math.abs(z - walk.c), kind: 'simulation', digits: 3 })

      let tex = `z = f(x,y) = ${s.tex}`
      let note = t < 2.8 ? 'Lifting every floor point (x, y) to its height f(x, y).' : 'Colour encodes height: deep blue is low, mint is high.'
      const P = `(${tn(x)},\\,${tn(y)})`
      if (level !== null) {
        tex = `f(x,y) = c = ${tn(level, 3)}`
        note = `Glass plane at height c = ${fmt(level, 3)}: where it cuts the surface, f = c. That curve drops to the floor as a contour line.`
      } else if (t >= S.point.start && t < S.partials.start) {
        tex = `P = (${tn(x)},\\ ${tn(y)},\\ ${tn(z, 3)})`
        note = `P sits above (${fmt(x, 2)}, ${fmt(y, 2)}) at height f = ${fmt(z, 3)}. Pause and drag it to explore.`
      } else if (t >= S.partials.start && t < S.plane.start) {
        tex = `f_x${P} = ${tn(fx, 3)},\\qquad f_y${P} = ${tn(fy, 3)}`
        note = `With y = ${fmt(y, 2)} frozen the rose curve ${fx >= 0 ? 'rises' : 'falls'} ${fmt(Math.abs(fx), 3)} per unit x; with x = ${fmt(x, 2)} frozen the amber curve ${fy >= 0 ? 'rises' : 'falls'} ${fmt(Math.abs(fy), 3)} per unit y.`
      } else if (t >= S.plane.start && t < S.gradient.start) {
        tex = `z = ${tn(z, 3)} ${signed(fx, 'x', x)} ${signed(fy, 'y', y)}`
        note = `The tangent plane touches the surface only at P and contains both slice tangents. Normal ∝ (${fmt(-fx, 2)}, ${fmt(-fy, 2)}, 1).`
      } else if (t >= S.gradient.start && t < S.directional.start) {
        tex = `\\nabla f${P} = (${tn(fx, 3)},\\ ${tn(fy, 3)}),\\quad |\\nabla f| = ${tn(gn, 3)}`
        note = flat
          ? '∇f = 0 here: P is a critical point, the tangent plane is horizontal and no direction is uphill.'
          : `∇f points uphill with steepest slope ${fmt(gn, 3)}; it meets the white contour through P at ${fmt(measured, 1)}°.`
      } else if (theta !== null) {
        const td = deg360(theta)
        tex = `D_u f = (${tn(fx, 3)})\\cos ${tn(td, 1)}^\\circ + (${tn(fy, 3)})\\sin ${tn(td, 1)}^\\circ = ${tn(D, 3)}`
        const rel = ((((theta - phi) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / q
        note = flat
          ? 'At a critical point every directional derivative is 0.'
          : Math.abs(rel) < 1e-6 || Math.abs(rel - 4) < 1e-6
            ? `u is aligned with ∇f: D_u f = |∇f| = ${fmt(gn, 3)}, the maximum rate of climb.`
            : Math.abs(rel - 1) < 1e-6 || Math.abs(rel - 3) < 1e-6
              ? 'u runs along the contour: D_u f = 0, the height does not change to first order.'
              : Math.abs(rel - 2) < 1e-6
                ? `u points against ∇f: D_u f = −|∇f| = ${fmt(-gn, 3)}, steepest descent.`
                : `θ = ${fmt(td, 1)}°: moving along u climbs at ${fmt(D, 3)} per unit step (|∇f| = ${fmt(gn, 3)} is the cap).`
      } else if (walking) {
        tex = `f${P} = ${tn(z, 4)} = c`
        note = `Walking the level curve f = ${fmt(walk.c, 3)}: the height stays fixed while ∇f stays perpendicular to the path.`
      } else if (t >= S.walk.start) note = '∇f = 0 at P, so there is no level curve direction to follow.'

      const data: GradientData = {
        fn: fi,
        x,
        y,
        z,
        rise: ease.out(phase(t, 0.2, 2.8)),
        opacity: keyframes(opacityKeys, t),
        level,
        shown,
        P: ease.out(phase(t, S.point.start, S.point.start + 0.6)),
        slices: ease.inOut(phase(t, S.partials.start, S.partials.start + 1.6)),
        plane: ease.out(phase(t, S.plane.start, S.plane.start + 1.2)),
        grad: ease.out(phase(t, S.gradient.start, S.gradient.start + 1)),
        theta,
        c: walk.c,
        levelCurve: t >= S.gradient.start + 0.6 ? 1 : 0,
        walking,
      }
      return { values, tex, note, data }
    },
  }
}

export const gradient: Concept<GradientData> = {
  id: 'gradient',
  title: 'Partial derivatives, gradient and directional derivatives',
  category: 'Multivariable Mathematics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Read the slopes of a surface z = f(x, y): partial derivatives as slices, the tangent plane, the gradient as the uphill direction perpendicular to contours, and directional derivatives.',
  summary: 'A landscape with its contour map on the floor. A movable point carries slice curves, the tangent plane, the gradient arrow and a rotating direction whose rate of climb is ∇f·u.',
  formula: 'D_{u}f = \\nabla f\\cdot u = f_x\\cos\\theta + f_y\\sin\\theta',
  expected: [
    'The tangent plane passes through P and its normal is parallel to (−f_x, −f_y, 1).',
    'Both slice curves lie on the surface; their tangent arrows have slopes f_x and f_y.',
    'The gradient arrow on the floor points along (f_x, f_y) and is perpendicular to the contour through P.',
    'D_u f reaches |∇f| when u is aligned with ∇f and is zero along the contour.',
    'Floor contour vertices satisfy f(x, y) = c.',
  ],
  related: ['critical-points', 'implicit-differentiation', 'derivative', 'chain-rule'],
  keywords: [
    'gradient',
    'partial derivative',
    'partial derivatives',
    'directional derivative',
    'tangent plane',
    'contour',
    'contour map',
    'level curve',
    'level set',
    'steepest ascent',
    'steepest descent',
    'surface',
    'multivariable',
    'two variables',
    'nabla',
    'del',
    'hill',
    'landscape',
    'topographic map',
    'paraboloid',
    'saddle',
    'gaussian',
    'slope of a surface',
    'linear approximation',
  ],
  params: [
    { key: 'fn', label: 'Surface', min: 0, max: gradientSurfaces.length - 1, step: 1, value: 0, options: gradientSurfaces.map((s) => s.name), group: 'Surface' },
    { key: 'x0', label: 'Point P: x₀ (clamped to the disk)', min: -2.7, max: 2.7, step: 0.01, value: 0.9, group: 'Point P' },
    { key: 'y0', label: 'Point P: y₀ (clamped to the disk)', min: -2.7, max: 2.7, step: 0.01, value: -0.6, group: 'Point P' },
  ],
  views: {
    default: { position: [7.4, 6.2, 8.6], target: [0, 1.6, 0] },
    high: { position: [4.4, 10.6, 6.9], target: [0, 0.9, 0] },
    slices: { position: [6.6, 3.5, 8], target: [0.6, 1.5, 0.3] },
    close: { position: [6.3, 5, 7.5], target: [0.9, 1.4, 0.4] },
  },
  environment: { ground: -0.09, radius: 6 },
  rebuild: ['fn'],
  model: gradientModel,
  scene(kit, values) {
    const fi = surfaceIndex(values.fn)
    const s = gradientSurfaces[fi]
    const M = mapping(s)
    const { S, W, F } = M
    const R = s.R
    const zr = s.z
    const colour = (z: number) => ramp((z - zr[0]) / (zr[1] - zr[0]))
    const topY = W(0, 0, zr[1]).y
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

    // Floor plate (the xy-domain) with rim and axes.
    const floorR = S * R + 0.45
    // Low specular so the plate stays dark at grazing angles and contours read clearly.
    const floor = kit.mesh(new THREE.CylinderGeometry(floorR, floorR * 1.01, 0.08, kit.high ? 128 : 64), kit.mat.fresh('#121821', { roughness: 0.92, clearcoat: 0, specularIntensity: 0.15, envMapIntensity: 0.3 }))
    floor.position.y = -0.04
    floor.castShadow = false
    floor.name = 'floor'
    const rim = kit.mesh(new THREE.TorusGeometry(floorR, 0.03, 12, kit.high ? 160 : 80), kit.mat.metal('#6a7484', 0.32))
    rim.rotation.x = Math.PI / 2
    kit.line('#334052', 1.2).set(arc(V(0, 0.006, 0), V(1, 0, 0), V(0, 0, -1), S * R, 0, Math.PI * 2, 128))
    const axisMat = kit.mat.matte('#8c96a8', 0.6)
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(-floorR - 0.15, 0.012, 0), V(floorR + 0.55, 0.012, 0))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(0, 0.012, floorR + 0.15), V(0, 0.012, -floorR - 0.55))
    kit.arrow(axisMat, { radius: 0.014, head: 0.16 }).set(V(0, 0, 0), V(0, topY + 0.7, 0))
    kit.label('x', { kind: 'axis' }).at(V(floorR + 0.85, 0.02, 0))
    kit.label('y', { kind: 'axis' }).at(V(0, 0.02, -floorR - 0.85))
    kit.label('z', { kind: 'axis' }).at(V(0, topY + 0.95, 0))

    // The surface, parametrised over the unit square mapped onto the disk.
    let rise = 1
    const disk = (u: number, v: number): [number, number] => {
      const [a, b] = squareToDisk(u, v)
      return [a * R, b * R]
    }
    const surf = kit.surface(
      (u, v) => {
        const [x, y] = disk(u, v)
        const p = W(x, y, zr[0] + rise * (s.f(x, y) - zr[0]))
        return [p.x, p.y, p.z]
      },
      { u: [-1, 1], v: [-1, 1], nu: kit.high ? 120 : 64, nv: kit.high ? 120 : 64, grid: 4 / R, opacity: 0.999, gridCoord: disk, color: (x, _y, z) => colour(s.f(x / S, -z / S)) },
    )
    surf.mesh.name = 'surface'
    surf.mesh.renderOrder = 1
    const surfMat = surf.material
    const setRise = memo((k: number) => {
      rise = k
      surf.set()
    })
    kit.inspect(surf.mesh, () => ({ name: `z = ${s.name}`, lines: [`Domain: disk of radius ${R}`, `Range on the disk: [${fmt(zr[0], 3)}, ${fmt(zr[1], 3)}]`, 'Equal scale on x, y and z'] }))
    const fLabel = kit.label(`z = ${s.plain}`, { kind: 'note' })
    const lp = [-0.78 * R, -0.62 * R] as const
    fLabel.at(W(lp[0], lp[1], s.f(lp[0], lp[1])).add(V(-0.3, 0.5, 0)))

    // Floor contours: one instanced draw for every level, ordered by level.
    const levels = contourLevels(s)
    const minSeg = 0.03 * R
    const byLevel = levels.map((c) => simplify(diskContour(s, c, kit.high ? 160 : 120), minSeg))
    const prefix = [0]
    for (const g of byLevel) prefix.push(prefix[prefix.length - 1] + g.length)
    const floorLines = new Segments(kit, kit.mat.plastic('#ffffff', 0.45), Math.max(1, prefix[prefix.length - 1]), 0.017)
    const fsegs: [THREE.Vector3, THREE.Vector3][] = []
    const fcols: THREE.Color[] = []
    byLevel.forEach((segs, i) => {
      const col = colour(levels[i]).offsetHSL(0, 0.12, 0.05)
      for (const g of segs) {
        fsegs.push([F(g[0], g[1], 0.022), F(g[2], g[3], 0.022)])
        fcols.push(col)
      }
    })
    floorLines.set(fsegs, fcols)
    floorLines.mesh.name = 'floorContours'
    floorLines.mesh.userData.levels = levels
    floorLines.mesh.userData.segments = byLevel

    // Sweeping level plane and its intersection with the surface.
    const sweepMat = glass(kit, '#cfe0ff', 0.16)
    const sweep = kit.mesh(new THREE.CircleGeometry(S * R + 0.3, 96), sweepMat)
    sweep.rotation.x = -Math.PI / 2
    sweep.renderOrder = 2
    sweep.castShadow = sweep.receiveShadow = false
    sweep.name = 'levelPlane'
    const sweepCurve = new Segments(kit, kit.mat.plastic('#ffffff', 0.3), 2400, 0.026)
    sweepCurve.mesh.name = 'levelCut'
    const sweepSegs = memo((c: number) => simplify(diskContour(s, c, 96), minSeg))
    const levelLabel = kit.label('', { kind: 'value' })

    // Level curve through P (floor and surface).
    const pFloor = new Segments(kit, kit.mat.plastic('#f2f5fa', 0.4), 2000, 0.022)
    const pSurf = new Segments(kit, kit.mat.plastic('#f2f5fa', 0.4), 2000, 0.024)
    pFloor.mesh.name = 'levelThroughP'
    const pLevel = memo((c: number) => {
      const segs = simplify(diskContour(s, c, kit.high ? 150 : 110), minSeg)
      pFloor.mesh.userData.segments = segs
      pFloor.set(segs.map((g) => [F(g[0], g[1], 0.05), F(g[2], g[3], 0.05)] as [THREE.Vector3, THREE.Vector3]))
      pSurf.set(segs.map((g) => [W(g[0], g[1], c).add(V(0, 0.012, 0)), W(g[2], g[3], c).add(V(0, 0.012, 0))] as [THREE.Vector3, THREE.Vector3]))
      return segs
    })

    // Point P, its floor puck and the drop line.
    const P = kit.sphere(0.12, kit.mat.plastic(palette.white, 0.15))
    P.name = 'P'
    const puck = kit.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 32), kit.mat.metal('#c9d2df', 0.3))
    puck.name = 'Pfloor'
    const drop = kit.line(palette.steel, 1.3, { dashed: true, opacity: 0.85 })
    const pLabel = kit.label('P', { kind: 'value' })
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const move = (p: THREE.Vector3) => {
      const [x, y] = clampDisk(p.x / S, -p.z / S, 0.9 * R)
      kit.setParam('x0', Math.round(x * 100) / 100)
      kit.setParam('y0', Math.round(y * 100) / 100)
    }
    kit.draggable(P, { plane: dragPlane, move })
    kit.draggable(puck, { plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.025), move })

    // Slice curves (x varies with y fixed → rose; y varies with x fixed → amber) and their planes.
    const chord = (c: number) => Math.sqrt(Math.max(0, R * R - c * c))
    const slicePath = (axis: 'x' | 'y', x: number, y: number) => {
      const h = chord(axis === 'x' ? y : x)
      return Array.from({ length: 97 }, (_, i) => {
        const a = -h + (2 * h * i) / 96
        return axis === 'x' ? W(a, y, s.f(a, y)) : W(x, a, s.f(x, a))
      })
    }
    const sx0 = slicePath('x', 0, 0),
      sy0 = slicePath('y', 0, 0)
    const sliceX = kit.tube(sx0, 0.03, kit.mat.plastic(palette.rose, 0.3))
    const sliceY = kit.tube(sy0, 0.03, kit.mat.plastic(palette.amber, 0.3))
    sliceX.mesh.name = 'sliceX'
    sliceY.mesh.name = 'sliceY'
    const setSlices = memo((key: string) => {
      const [x, y] = key.split(',').map(Number)
      const a = slicePath('x', x, y),
        b = slicePath('y', x, y)
      sliceX.set(a)
      sliceY.set(b)
      sliceX.mesh.userData.path = a
      sliceY.mesh.userData.path = b
    })
    const planeXMat = glass(kit, palette.rose, 0.1),
      planeYMat = glass(kit, palette.amber, 0.1)
    const slicePlaneX = dynamicMesh(kit, planeXMat, 4, QUAD)
    const slicePlaneY = dynamicMesh(kit, planeYMat, 4, QUAD)
    slicePlaneX.mesh.renderOrder = slicePlaneY.mesh.renderOrder = 2
    const tanX = kit.arrow(palette.rose, { radius: 0.032, head: 0.2 })
    const tanY = kit.arrow(palette.amber, { radius: 0.032, head: 0.2 })
    tanX.group.name = 'tangentX'
    tanY.group.name = 'tangentY'
    const fxLabel = kit.label('', { kind: 'value' })
    const fyLabel = kit.label('', { kind: 'value' })

    // Tangent plane (glass) with a metal rim and the normal vector.
    const tpMat = glass(kit, '#d6e2ff', 0.3)
    const tp = dynamicMesh(kit, tpMat, 4, QUAD)
    tp.mesh.name = 'tangentPlane'
    tp.mesh.renderOrder = 3
    const rimMat = kit.mat.metal('#dfe6f2', 0.25)
    const rims = [0, 1, 2, 3].map(() => kit.rod(rimMat, 0.012))
    const normal = kit.arrow(palette.white, { radius: 0.022, head: 0.14 })
    normal.group.name = 'normal'
    const planeLabel = kit.label('tangent plane', { kind: 'label' })

    // Gradient on the floor, steepest ascent on the surface, right-angle mark.
    const gain = gradientGain(s)
    const gradArrow = kit.arrow(palette.lime, { radius: 0.042, head: 0.24 })
    gradArrow.group.name = 'gradArrow'
    const ascent = kit.arrow(palette.lime, { radius: 0.03, head: 0.19 })
    ascent.group.name = 'ascent'
    const gradLabel = kit.label('', { kind: 'value' })
    const perpMat = kit.mat.matte('#e8edf5', 0.5)
    const perp = [kit.rod(perpMat, 0.008), kit.rod(perpMat, 0.008)]

    // Directional derivative: floor direction u, lifted arrow, D-ellipse, surface curve.
    const rho = 0.4 * R
    const uFloor = kit.arrow(palette.violet, { radius: 0.034, head: 0.2 })
    uFloor.group.name = 'uFloor'
    const uLift = kit.arrow(palette.violet, { radius: 0.03, head: 0.18 })
    uLift.group.name = 'uLift'
    const ellipse = kit.line(palette.violet, 2.2, { opacity: 0.9 })
    const thetaArc = kit.line(palette.violet, 1.6, { opacity: 0.8 })
    const dirCurve = kit.tube(sx0, 0.026, kit.mat.plastic(palette.violet, 0.3))
    dirCurve.mesh.name = 'dirCurve'
    const setDir = memo((key: string) => {
      const [x, y, th] = key.split(',').map(Number)
      const ux = Math.cos(th),
        uy = Math.sin(th)
      const b = x * ux + y * uy
      const disc = Math.sqrt(Math.max(0, b * b - (x * x + y * y) + R * R * 0.995))
      const s0 = Math.max(-b - disc, -0.6 * R),
        s1 = Math.min(-b + disc, 0.6 * R)
      const pts = Array.from({ length: 49 }, (_, i) => {
        const a = s0 + ((s1 - s0) * i) / 48
        return W(x + a * ux, y + a * uy, s.f(x + a * ux, y + a * uy))
      })
      dirCurve.set(pts)
      dirCurve.mesh.userData.path = pts
    })
    const maxDot = kit.sphere(0.055, kit.mat.plastic(palette.lime, 0.2))
    const zeroDots = [kit.sphere(0.05, kit.mat.plastic(palette.white, 0.2)), kit.sphere(0.05, kit.mat.plastic(palette.white, 0.2))]
    const uLabel = kit.label('', { kind: 'value' })
    const dLabel = kit.label('', { kind: 'value' })

    let cur = { x: 0, y: 0, z: 0, fx: 0, fy: 0 }
    kit.inspect(P, () => ({
      name: 'Point P',
      lines: [`(x, y) = (${fmt(cur.x, 3)}, ${fmt(cur.y, 3)})`, `f = ${fmt(cur.z, 4)}`, `∇f = (${fmt(cur.fx, 4)}, ${fmt(cur.fy, 4)})`, 'Drag to move P (pause first).'],
    }))
    kit.inspect(tp.mesh, () => ({ name: 'Tangent plane', lines: [`z = ${fmt(cur.z, 3)} + ${fmt(cur.fx, 3)}(x − ${fmt(cur.x, 2)}) + ${fmt(cur.fy, 3)}(y − ${fmt(cur.y, 2)})`, `normal ∝ (${fmt(-cur.fx, 3)}, ${fmt(-cur.fy, 3)}, 1)`] }))
    kit.inspect(gradArrow.group, () => ({ name: 'Gradient ∇f', lines: [`(${fmt(cur.fx, 4)}, ${fmt(cur.fy, 4)})`, `|∇f| = ${fmt(Math.hypot(cur.fx, cur.fy), 4)}`, `drawn at ${fmt(gain, 3)} × ∇f`] }))

    return {
      update({ data: d }, _v, o) {
        const { x, y, z } = d
        const fx = s.fx(x, y),
          fy = s.fy(x, y)
        const gn = Math.hypot(fx, fy)
        cur = { x, y, z, fx, fy }
        setRise(d.rise)
        surfMat.opacity = d.opacity
        surfMat.depthWrite = d.opacity > 0.97

        // Contours on the floor (prefix by level).
        floorLines.mesh.count = prefix[d.shown]
        floorLines.mesh.visible = d.shown > 0

        // Sweeping plane.
        const sweeping = d.level !== null
        sweep.visible = sweeping
        sweepCurve.mesh.visible = false
        levelLabel.show(sweeping)
        if (d.level !== null) {
          const c = d.level
          sweep.position.set(0, W(0, 0, c).y, 0)
          const segs = sweepSegs(c)
          sweepCurve.set(segs.map((g) => [W(g[0], g[1], c), W(g[2], g[3], c)] as [THREE.Vector3, THREE.Vector3]))
          levelLabel.set(`c = ${fmt(c, 2)}`).at(V(S * R + 0.55, W(0, 0, c).y + 0.05, 0))
        }

        // P.
        const Pp = W(x, y, z)
        const showP = d.P > 0
        P.visible = puck.visible = showP
        P.scale.setScalar(0.12 * Math.max(0.001, d.P))
        P.position.copy(Pp)
        puck.position.copy(F(x, y, 0.025))
        dragPlane.constant = -Pp.y
        drop.set(d.P > 0.5 && o.helpers ? [Pp, F(x, y, 0.05)] : [])
        pLabel.show(d.P > 0.5).at(Pp.clone().add(V(-0.2, 0.34, 0)))

        // Slices.
        const sl = d.slices > 0
        if (sl) setSlices(`${x},${y}`)
        sliceX.reveal(d.slices)
        sliceY.reveal(d.slices)
        sliceX.mesh.visible = sliceY.mesh.visible = sl
        slicePlaneX.mesh.visible = slicePlaneY.mesh.visible = sl
        const L = 0.42 * S * R
        const dx = M.dir(1, 0, fx).normalize(),
          dy = M.dir(0, 1, fy).normalize()
        if (sl) {
          const hx = chord(y),
            hy = chord(x)
          const top = topY + 0.35
          slicePlaneX.set([V(-S * hx, 0.03, -S * y), V(S * hx, 0.03, -S * y), V(S * hx, top, -S * y), V(-S * hx, top, -S * y)])
          slicePlaneY.set([V(S * x, 0.03, S * hy), V(S * x, 0.03, -S * hy), V(S * x, top, -S * hy), V(S * x, top, S * hy)])
          planeXMat.opacity = planeYMat.opacity = 0.1 * d.slices
        }
        // The slice tangents step aside once the directional arrow takes over, to keep P readable.
        const arrows = d.slices > 0.6 && d.theta === null && !d.walking
        tanX.set(Pp, Pp.clone().addScaledVector(dx, L))
        tanY.set(Pp, Pp.clone().addScaledVector(dy, L))
        tanX.group.visible = tanY.group.visible = arrows
        fxLabel.show(arrows).set(`∂f/∂x = ${fmt(fx, 3)}`).at(Pp.clone().addScaledVector(dx, L + 0.3))
        fyLabel.show(arrows).set(`∂f/∂y = ${fmt(fy, 3)}`).at(Pp.clone().addScaledVector(dy, L + 0.3))

        // Tangent plane.
        const pl = d.plane > 0
        tp.mesh.visible = pl
        const a = 0.42 * R * Math.max(0.001, d.plane)
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([i, j]) => W(x + a * i, y + a * j, z + fx * a * i + fy * a * j))
        if (pl) {
          tp.set(corners)
          tpMat.opacity = 0.3 * Math.min(1, d.plane * 1.5)
        }
        rims.forEach((r, i) => {
          r.set(corners[i], corners[(i + 1) % 4])
          r.mesh.visible = pl
        })
        normal.set(Pp, Pp.clone().addScaledVector(M.dir(-fx, -fy, 1).normalize(), 0.32 * S * R))
        normal.group.visible = pl && o.helpers
        planeLabel.show(d.plane > 0.9 && d.grad === 0).at(corners[2].clone().add(V(0, 0.22, 0)))
        // The surface name is shown while the surface is introduced; later the equation panel carries it.
        fLabel.show(d.slices === 0)

        // Gradient.
        const showG = d.grad > 0 && gn > 1e-9
        const base = F(x, y, 0.08)
        const tip = F(x + gain * fx * d.grad, y + gain * fy * d.grad, 0.08)
        gradArrow.set(base, tip)
        gradArrow.group.visible = showG
        const up = M.dir(fx / (gn || 1), fy / (gn || 1), gn).normalize()
        ascent.set(Pp, Pp.clone().addScaledVector(up, L * d.grad))
        ascent.group.visible = showG && d.theta === null
        gradLabel.show(showG).set(`∇f = (${fmt(fx, 2)}, ${fmt(fy, 2)})`).at(tip.clone().add(M.dir(fx, fy, 0).normalize().multiplyScalar(0.42)).add(V(0, 0.12, 0)))
        const showPerp = showG && o.helpers && d.levelCurve > 0
        const e1 = M.dir(fx, fy, 0).normalize().multiplyScalar(0.17),
          e2 = M.dir(-fy, fx, 0).normalize().multiplyScalar(0.17)
        perp[0].set(base.clone().add(e1), base.clone().add(e1).add(e2))
        perp[1].set(base.clone().add(e2), base.clone().add(e1).add(e2))
        perp[0].mesh.visible = perp[1].mesh.visible = showPerp

        // Level curve through P.
        const lc = d.levelCurve > 0
        if (lc) pLevel(d.c)
        pFloor.show(lc)
        pSurf.show(lc)

        // Directional derivative.
        const th = d.theta
        const dir = th !== null
        uFloor.group.visible = uLift.group.visible = dirCurve.mesh.visible = dir
        maxDot.visible = zeroDots[0].visible = zeroDots[1].visible = dir && gn > 1e-6
        uLabel.show(dir)
        dLabel.show(dir)
        if (th !== null) {
          const ux = Math.cos(th),
            uy = Math.sin(th)
          const D = fx * ux + fy * uy
          const b2 = F(x, y, 0.11)
          const uTip = F(x + rho * ux, y + rho * uy, 0.11)
          uFloor.set(b2, uTip)
          const lift = W(x + rho * ux, y + rho * uy, z + rho * D)
          uLift.set(Pp, lift)
          setDir(`${x},${y},${th}`)
          const ring = Array.from({ length: 73 }, (_, i) => {
            const p = (i / 72) * Math.PI * 2
            return W(x + rho * Math.cos(p), y + rho * Math.sin(p), z + rho * (fx * Math.cos(p) + fy * Math.sin(p)))
          })
          ellipse.set(ring)
          const g = Math.atan2(fy, fx)
          maxDot.position.copy(W(x + rho * Math.cos(g), y + rho * Math.sin(g), z + rho * gn))
          zeroDots[0].position.copy(W(x - rho * Math.sin(g), y + rho * Math.cos(g), z))
          zeroDots[1].position.copy(W(x + rho * Math.sin(g), y - rho * Math.cos(g), z))
          const r0 = 0.24 * R
          thetaArc.set(o.helpers ? Array.from({ length: 33 }, (_, i) => F(x + r0 * Math.cos((th * i) / 32), y + r0 * Math.sin((th * i) / 32), 0.1)) : [])
          uLabel.set(`u, θ = ${fmt(deg360(th), 1)}°`).at(uTip.clone().add(M.dir(ux, uy, 0).multiplyScalar(0.45)))
          dLabel.set(`D_u f = ${fmt(D, 3)}`).at(lift.clone().add(V(0, 0.32, 0)))
        } else {
          ellipse.set([])
          thetaArc.set([])
        }
      },
    }
  },
}

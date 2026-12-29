import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { Blocks, Dim, Dots, Dyn, Rods, S, glassy, prismGeometry } from './draw'
import { add, apply, dist, identity, mul, regularPolygon, sub, unit, type P, type P2, type Rigid } from './math3'
import {
  SOLIDS,
  cellVolume,
  coneSheet,
  cubelets,
  cylinderLid,
  cylinderSheet,
  euler,
  facePoints,
  faceNormal,
  faceProgress,
  facts,
  isPolyhedron,
  measuredCurvedNet,
  netArea,
  netTransforms,
  polyFor,
  pyramidLevel,
  torusStretch,
  torusTube,
  tube,
  tubeSheet,
  type Dims,
  type Poly,
  type SolidName,
} from './solids-math'

export type LabData = {
  solid: SolidName
  dims: Dims
  spin: number
  build: number
  measure: number[]
  diag: number
  callouts: boolean
  /** Polyhedra: net schedule progress. Curved: development of the lateral surface. */
  unfold: number
  /** Cylinder lid hinge / torus second phase (unrolling the straight tube) / sphere: unroll of Archimedes' cylinder. */
  unfold2: number
  arch: number
  band: number
  fill: number
  method: VolumeMethod
}
export type VolumeMethod = 'cubes' | 'slabs' | 'pour' | 'split' | 'slices' | 'unbend'
export const volumeMethod = (s: SolidName): VolumeMethod =>
  s === 'Cube' || s === 'Cuboid'
    ? 'cubes'
    : s === 'Cylinder' || s === 'Triangular prism' || s === 'Hexagonal prism'
      ? 'slabs'
      : s === 'Cone' || s === 'Square pyramid' || s === 'Tetrahedron'
        ? 'pour'
        : s === 'Octahedron'
          ? 'split'
          : s === 'Sphere'
            ? 'slices'
            : 'unbend'

export const CELL = 0.2
/** Pouring schedule: three cone/pyramid fills, each emptied into the prism/cylinder. */
export function pourState(fill: number) {
  const x = Math.min(0.999999, Math.max(0, fill)) * 3
  const cycle = Math.min(2, Math.floor(x))
  const k = x - cycle
  const filling = k < 0.55
  const cone = filling ? ease.inOut(k / 0.55) : 1 - ease.inOut((k - 0.55) / 0.45)
  const poured = filling ? 0 : ease.inOut((k - 0.55) / 0.45)
  const container = fill >= 1 ? 1 : (cycle + poured) / 3
  return { cycle: fill >= 1 ? 3 : cycle + (poured >= 1 ? 1 : 0), cone: fill >= 1 ? 0 : cone, container, pouring: !filling && fill < 1 }
}
export const sliceCount = (fill: number) => (fill < 0.22 ? 4 : fill < 0.44 ? 8 : fill < 0.66 ? 16 : 32)
export const slabCount = (h: number) => Math.max(6, Math.min(24, Math.round(h / 0.12)))
/** Midpoint Riemann sum of sphere slices. */
export const sphereSlices = (r: number, n: number) => {
  const dz = (2 * r) / n
  let s = 0
  for (let i = 0; i < n; i++) {
    const z = -r + (i + 0.5) * dz
    s += Math.PI * (r * r - z * z) * dz
  }
  return s
}
/** Base polygon (math plane) used for volumes of prisms/pyramids. */
export function basePolygon(s: SolidName, d: Dims, segments = 48): P2[] {
  switch (s) {
    case 'Cube':
      return sq(d.a, d.a)
    case 'Cuboid':
      return sq(d.a, d.b)
    case 'Square pyramid':
      return sq(d.a, d.a)
    case 'Triangular prism':
    case 'Tetrahedron':
      return regularPolygon(3, d.a)
    case 'Hexagonal prism':
      return regularPolygon(6, d.a)
    default:
      return Array.from({ length: segments }, (_, i) => {
        const t = (2 * Math.PI * i) / segments
        return [d.r * Math.cos(t), d.r * Math.sin(t)] as P2
      })
  }
}
const sq = (w: number, d: number): P2[] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
]
export const heightOf = (s: SolidName, d: Dims) =>
  s === 'Cube' ? d.a : s === 'Tetrahedron' ? d.a * Math.sqrt(2 / 3) : s === 'Octahedron' ? d.a * Math.sqrt(2 / 3) : s === 'Sphere' ? 2 * d.r : s === 'Torus' ? 2 * tube(d) : d.h
export const halfWidth = (s: SolidName, d: Dims) =>
  s === 'Cuboid' ? Math.max(d.a, d.b) / 2 : s === 'Cube' || s === 'Square pyramid' ? d.a / 2 : s === 'Hexagonal prism' ? d.a : s === 'Triangular prism' || s === 'Tetrahedron' || s === 'Octahedron' ? d.a / Math.sqrt(3) : s === 'Torus' ? d.r + tube(d) : d.r
/** Centre x of the comparison container used by the pouring experiment. */
export const containerX = (s: SolidName, d: Dims) => 2 * halfWidth(s, d) + 0.9

const PROFILE: Record<string, string> = { Sphere: 'semicircle', Cylinder: 'rectangle', Cone: 'right triangle', Torus: 'circle' }
const NET: Record<SolidName, string> = {
  Cube: 'six congruent squares in a cross',
  Cuboid: 'three pairs of congruent rectangles',
  Sphere: '—',
  Cylinder: 'a rectangle 2πr × h with two discs touching its long sides',
  Cone: 'a circular sector of radius s and angle 2πr/s plus the base disc',
  'Square pyramid': 'a square with four congruent isosceles triangles (a star)',
  'Triangular prism': 'two equilateral triangles and three rectangles',
  'Hexagonal prism': 'two regular hexagons and six rectangles fanned around the base',
  Tetrahedron: 'four equilateral triangles forming one large triangle',
  Octahedron: 'eight equilateral triangles',
  Torus: '—',
}

export function labModel(values: Values) {
  const solid = SOLIDS[values.solid] ?? 'Cube'
  const dims: Dims = { a: values.a, b: values.b, h: values.h, r: values.r, t: values.t }
  const poly = polyFor(solid, dims)
  const fx = facts(solid, dims)
  const method = volumeMethod(solid)
  const curved = !poly
  const counts = poly ? euler(poly) : null
  const name = solid.toLowerCase()
  const eulerTex = counts ? `V - E + F = ${counts.V} - ${counts.E} + ${counts.F} = \\textcolor{${palette.teal}}{${counts.chi}}` : ''
  const netSimple =
    solid === 'Sphere'
      ? 'A sphere cannot be flattened without stretching, so instead we wrap it in a cylinder (Archimedes). Each horizontal band of the sphere has exactly the same area as the band of the cylinder beside it.'
      : solid === 'Torus'
        ? 'A torus has no flat net either. Cut it once and straighten it into a tube: the outside stretches and the inside squeezes by the same amount, so the area is the tube’s.'
        : `Cut along some edges and open the ${name} flat. The pieces hinge about their real edges and lie down as ${NET[solid]}.`
  const netMath =
    solid === 'Sphere'
      ? 'A band between heights z₁ and z₂ has area 2πr(z₂ − z₁) on the sphere and on the cylinder. Adding every band: A = 2πr · 2r = 4πr², the unrolled cylinder rectangle.'
      : solid === 'Torus'
        ? 'Pappus: area = (length of the profile circle 2πr) × (distance travelled by its centre 2πR) = 4π²Rr — the rectangle the straight tube unrolls into.'
        : curved
          ? `Total area = sum of the flat pieces: ${solid === 'Cylinder' ? 'rectangle 2πr·h plus two discs πr²' : 'sector ½s²·(2πr/s) = πrs plus the base disc πr²'}.`
          : `The surface area is the sum of the face areas; unfolding moves each face rigidly, so the net has exactly the same area.`
  const netAdvanced =
    solid === 'Sphere' || solid === 'Torus'
      ? 'Gauss’s Theorema Egregium: a surface can be flattened without distortion only if its Gaussian curvature is zero everywhere. The sphere has K = 1/r² > 0; the torus has K > 0 outside and K < 0 inside (the colour shows the stretch 1 + κr cos ψ), so neither has a true net.'
      : curved
        ? 'Cylinders and cones are developable (zero Gaussian curvature): their lateral surfaces unroll isometrically, keeping every length along the surface. The animation bends the sheet with decreasing curvature while preserving arc length.'
        : 'Each face turns about its hinge by the exterior dihedral angle π − θ, composed along a spanning tree of the face graph. Rigid motions preserve lengths and areas, which the measured net area confirms.'
  const volText = {
    cubes: {
      simple: 'Fill the box with little cubes, layer by layer. Volume counts how many cubes fit.',
      math: `Cubelets of side ${CELL} (volume ${fmt(CELL ** 3, 4)}) stack in layers of a×b; partial cubelets at the far faces are cut exactly. Σ cubelet volumes = a·b·h.`,
      advanced: 'Volume is additive and translation invariant; fixing the unit cube to volume 1 forces V = abh for any box (first for integers, then rationals, then reals by monotonicity).',
    },
    slabs: {
      simple: 'Stack thin copies of the base like a pile of coins. Every slab has the same area, so the volume is the base area times the height.',
      math: 'V = Σ B·Δh = B·h for a right prism or cylinder, where B is the base area.',
      advanced: 'This is Cavalieri’s principle in its simplest form: equal cross-sections at every height give equal volumes, so any prism or cylinder (even oblique) has V = B h.',
    },
    pour: {
      simple: `Fill the ${name} with water and pour it into a ${solid === 'Cone' ? 'cylinder' : 'prism'} with the same base and height. It takes exactly three pours to fill it.`,
      math: 'V = ⅓·B·h: the pointed solid holds one third of the matching prism or cylinder.',
      advanced: 'A cube splits into three congruent square pyramids, which proves ⅓ for one shape; Cavalieri (cross-sections scale like (1 − z/h)² for every pointed solid) extends it to any base, and ∫₀ʰ B(1 − z/h)² dz = Bh/3.',
    },
    split: {
      simple: 'An octahedron is two square pyramids glued along a square. Pull them apart to see.',
      math: 'Each pyramid has base a² and height a/√2, so V = 2 · ⅓ · a² · a/√2 = (√2/3) a³.',
      advanced: 'The square cross-section through four vertices is a symmetry plane; the pyramid volume formula ⅓Bh follows from Cavalieri’s principle.',
    },
    slices: {
      simple: 'Slice the sphere into thin discs and add up their volumes. More slices give a better answer.',
      math: 'A slice at height z has radius √(r² − z²), so V ≈ Σ π(r² − z_i²)Δz → ∫ π(r² − z²) dz = 4/3 πr³.',
      advanced: 'For this quadratic integrand the midpoint sum exceeds the true volume by exactly π r Δz²/6, so halving Δz quarters the error. Archimedes showed the sphere is ⅔ of its circumscribed cylinder (2πr³).',
    },
    unbend: {
      simple: 'Straighten the torus into a tube of length 2πR. Its volume does not change.',
      math: 'Pappus: V = (area of the profile disc πr²) × (distance its centre travels 2πR) = 2π²Rr².',
      advanced: 'Bending a tube keeps the centre line length and squeezes the inner half exactly as much as it stretches the outer half, because ∫(1 + κ r cos ψ) dψ is independent of κ.',
    },
  }[method]
  const stages = sequence([
    {
      id: 'build',
      label: curved ? 'Sweep the solid' : 'Assemble face by face',
      duration: 5,
      simple: curved
        ? `A ${name} is a solid of revolution: turning the highlighted ${PROFILE[solid]} once around the vertical axis sweeps out its whole surface.`
        : `The ${name} is put together face by face: ${counts!.F} flat polygons close up into a solid with no gaps.`,
      math: curved
        ? 'Rotating the profile curve (ρ(z), z) through φ ∈ [0, 2π] traces the surface (ρ cos φ, ρ sin φ, z).'
        : 'Each face is a flat polygon with an outward normal. Neighbouring faces meet along an edge, and every edge belongs to exactly two faces.',
      advanced: curved
        ? 'For a surface of revolution, area = 2π∫ρ ds and volume = π∫ρ² dz. These integrals give the exact formulas shown later.'
        : 'A convex polyhedron is the boundary of an intersection of finitely many half-spaces. Consistent outward orientation is what makes the net and the volume calculations correct.',
      tex: curved ? `\\textcolor{${palette.violet}}{(\\rho\\cos\\varphi,\\ \\rho\\sin\\varphi,\\ z)},\\ \\varphi\\in[0,2\\pi]` : `\\textcolor{${palette.violet}}{F = ${counts!.F}}\\ \\text{faces}`,
    },
    {
      id: 'inspect',
      label: 'Rotate to inspect',
      duration: 5.5,
      simple: curved
        ? `The ${name} turns once. Its surface is curved everywhere, so it has no corners and no straight edges${solid === 'Cylinder' || solid === 'Cone' ? ' — only circular rims' : ''}.`
        : 'The solid turns once so you can see every side. White dots are vertices, bright rods are edges.',
      math: counts ? `V = ${counts.V} vertices, E = ${counts.E} edges, F = ${counts.F} faces, and V − E + F = ${counts.chi}.` : 'Euler’s V − E + F counts polyhedra; a curved solid can be subdivided into polygons and the same count applies.',
      advanced: counts
        ? 'Euler’s formula V − E + F = 2 holds for every convex polyhedron (indeed for any polygonal subdivision of a sphere-like surface). It is a topological invariant: the Euler characteristic χ of the sphere is 2.'
        : solid === 'Torus'
          ? 'Any polygonal subdivision of a torus satisfies V − E + F = 0: its Euler characteristic is 0, not 2, because the torus has a hole (genus 1, χ = 2 − 2g).'
          : 'Subdivide the surface into polygons (for example along meridians and parallels) and V − E + F = 2, because the surface is topologically a sphere.',
      tex: counts ? eulerTex : solid === 'Torus' ? `\\chi(\\text{torus}) = 2 - 2g = \\textcolor{${palette.teal}}{0}` : `\\chi = V - E + F = \\textcolor{${palette.teal}}{2}`,
    },
    {
      id: 'measure',
      label: 'Measure',
      duration: 6,
      simple: 'Dimension arrows show the measurements that determine the solid. Everything else (diagonals, slant heights) follows from them.',
      math: fx.lengths.map((l) => `${l.label} = ${fmt(l.value, 3)}`).join('; ') + '.',
      advanced:
        solid === 'Cube' || solid === 'Cuboid'
          ? 'The space diagonal uses Pythagoras twice: first across the base (√(a² + b²)), then up the height: d = √(a² + b² + h²).'
          : solid === 'Cone' || solid === 'Square pyramid'
            ? 'The slant height is the hypotenuse of the right triangle formed by the height and the base radius (or half the base edge).'
            : 'Lengths are read from the constructed geometry; for regular solids every length is a fixed multiple of the edge a.',
      tex:
        solid === 'Cube' || solid === 'Cuboid'
          ? `\\textcolor{${palette.amber}}{d = \\sqrt{a^2 + b^2 + h^2}}`
          : solid === 'Cone'
            ? `\\textcolor{${palette.amber}}{s = \\sqrt{r^2 + h^2}}`
            : solid === 'Square pyramid'
              ? `\\textcolor{${palette.amber}}{\\ell = \\sqrt{h^2 + (a/2)^2}}`
              : `\\textcolor{${palette.amber}}{${fx.lengths[0].label.split(' ').pop()} = ${tn(fx.lengths[0].value)}}`,
    },
    {
      id: 'surface',
      label: solid === 'Sphere' ? 'Surface area: Archimedes’ cylinder' : solid === 'Torus' ? 'Surface area: no flat net' : 'Surface area: unfold the net',
      duration: 11.5,
      view: curved ? 'unroll' : 'net',
      simple: netSimple,
      math: netMath,
      advanced: netAdvanced,
      tex: `\\textcolor{${palette.amber}}{${fx.areaTex}}`,
    },
    {
      id: 'volume',
      label: { cubes: 'Volume: unit cubes', slabs: 'Volume: stacked layers', pour: 'Volume: the one-third relation', split: 'Volume: two pyramids', slices: 'Volume: slices', unbend: 'Volume: Pappus' }[method],
      duration: 11,
      view: method === 'pour' ? 'volume' : solid === 'Torus' ? 'unroll' : 'default',
      ...volText,
      tex: `\\textcolor{${palette.blue}}{${fx.volumeTex}}`,
    },
    {
      id: 'summary',
      label: 'Formulas together',
      duration: 4,
      view: 'default',
      simple: `Surface area measures the wrapping paper; volume measures how much it holds. For this ${name}: A = ${fmt(fx.area, 3)}, V = ${fmt(fx.volume, 3)}.`,
      math: `${fx.areaTex.replace(/\\/g, '')} and ${fx.volumeTex.replace(/\\/g, '')}. Doubling every length multiplies area by 4 and volume by 8.`,
      advanced: 'Area scales with the square and volume with the cube of length, so the ratio A/V ∝ 1/length. Among all solids of a given volume the sphere has the least area (isoperimetric inequality).',
      tex: `${fx.areaTex},\\quad ${fx.volumeTex}`,
    },
  ])
  const St = Object.fromEntries(stages.map((s) => [s.id, s]))
  const net = poly ? netArea(poly, netTransforms(poly, poly.faces.map(() => 1))) : 0
  const curvedNet = curved ? measuredCurvedNet(solid, dims) : null
  const cells = method === 'cubes' ? cubelets(dims.a, solid === 'Cube' ? dims.a : dims.b, solid === 'Cube' ? dims.a : dims.h, CELL) : null
  const nSlabs = slabCount(heightOf(solid, dims))
  const B = method === 'slabs' ? (solid === 'Cylinder' ? Math.PI * dims.r ** 2 : solid === 'Triangular prism' ? (Math.sqrt(3) / 4) * dims.a ** 2 : ((3 * Math.sqrt(3)) / 2) * dims.a ** 2) : 0

  return {
    duration: St.summary.end,
    stages,
    at(t: number) {
      const sv = St.surface.start,
        vo = St.volume.start
      const back = ease.inOut(phase(t, vo, vo + 1.4))
      let unfold = 0,
        unfold2 = 0,
        arch = 0,
        band = -2
      if (t >= sv) {
        if (poly) unfold = phase(t, sv + 0.8, sv + 8)
        else if (solid === 'Cylinder') {
          unfold = ease.inOut(phase(t, sv + 0.8, sv + 6.5))
          unfold2 = ease.inOut(phase(t, sv + 4.6, sv + 8.2))
        } else if (solid === 'Cone') unfold = ease.inOut(phase(t, sv + 0.8, sv + 7.6))
        else if (solid === 'Sphere') {
          arch = ease.out(phase(t, sv + 0.3, sv + 1.5))
          band = t < sv + 1.5 ? -2 : -1 + 1.8 * ease.inOut(phase(t, sv + 1.5, sv + 6))
          unfold2 = ease.inOut(phase(t, sv + 6.6, sv + 9.6))
        } else if (solid === 'Torus') {
          unfold = ease.inOut(phase(t, sv + 0.8, sv + 5))
          unfold2 = ease.inOut(phase(t, sv + 5.8, sv + 9.2))
        }
        if (t >= vo) {
          unfold *= 1 - back
          unfold2 *= 1 - back
          arch *= 1 - back
          if (back > 0.5) band = -2
        }
      }
      const fill = t < vo ? 0 : phase(t, vo + 1.6, vo + 10)
      const spin = t >= St.inspect.start && t < St.measure.start ? 2 * Math.PI * ease.inOut(phase(t, St.inspect.start + 0.2, St.inspect.end - 0.3)) : t >= St.summary.start ? Math.PI * 0.5 * ease.inOut(phase(t, St.summary.start + 0.3, St.summary.end)) : 0
      const callouts = (t >= St.measure.start && t < sv + 0.6) || t >= St.summary.start
      const measure = [0, 1, 2, 3].map((i) => (t >= St.summary.start ? 1 : ease.out(phase(t, St.measure.start + 0.3 + i * 1.0, St.measure.start + 1.1 + i * 1.0))))
      const diag = t >= St.summary.start ? 1 : ease.inOut(phase(t, St.measure.start + 4.1, St.measure.start + 5.4))
      const data: LabData = { solid, dims, spin, build: ease.linear(phase(t, 0.2, 4.6)), measure, diag, callouts, unfold, unfold2, arch, band, fill, method }

      const out: Readout[] = [{ label: 'Solid', value: solid, kind: 'model' }]
      const dimsUsed: [string, number][] =
        solid === 'Cuboid'
          ? [
              ['a (width)', dims.a],
              ['b (depth)', dims.b],
              ['h (height)', dims.h],
            ]
          : solid === 'Sphere'
            ? [['r', dims.r]]
            : solid === 'Cylinder' || solid === 'Cone'
              ? [
                  ['r', dims.r],
                  ['h', dims.h],
                ]
              : solid === 'Torus'
                ? [
                    ['R (major)', dims.r],
                    ['r (tube)', tube(dims)],
                  ]
                : solid === 'Square pyramid' || solid === 'Triangular prism' || solid === 'Hexagonal prism'
                  ? [
                      ['a (base edge)', dims.a],
                      ['h', dims.h],
                    ]
                  : [['a (edge)', dims.a]]
      for (const [l, v] of dimsUsed) out.push({ label: l, value: v, kind: 'model', digits: 2 })
      out.push({ label: 'Surface area A', value: fx.area, kind: 'exact', digits: 4, emphasis: t >= sv && t < vo })
      out.push({ label: 'Volume V', value: fx.volume, kind: 'exact', digits: 4, emphasis: fill >= 1 && t < St.summary.start })
      if (counts) {
        const hot = t >= St.inspect.start && t < St.measure.start
        out.push(
          { label: 'Faces F (counted)', value: counts.F, kind: 'measured', digits: 0 },
          { label: 'Edges E (counted)', value: counts.E, kind: 'measured', digits: 0 },
          { label: 'Vertices V (counted)', value: counts.V, kind: 'measured', digits: 0 },
          { label: 'Euler V − E + F', value: counts.chi, kind: 'measured', digits: 0, emphasis: hot },
        )
      }
      if (t >= St.measure.start) for (const l of fx.lengths) out.push({ label: l.label, value: l.value, kind: 'exact', digits: 4, emphasis: t < sv && /Space diagonal|Slant height/.test(l.label) && t >= St.measure.start + 4.2 })

      let tex = counts ? eulerTex : `${fx.areaLive}`
      let note = curved ? `Sweeping the ${PROFILE[solid]} around the axis: ${fmt(360 * data.build, 0)}°.` : `Faces in place: ${Math.min(counts!.F, Math.floor(data.build * counts!.F * 1.02))} of ${counts!.F}.`
      if (t >= St.inspect.start) note = counts ? `V − E + F = ${counts.V} − ${counts.E} + ${counts.F} = ${counts.chi}.` : solid === 'Torus' ? 'A torus has a hole: its Euler characteristic is 0.' : `A ${name} has no vertices: its surface is smooth except along the rims.`
      if (t >= St.measure.start) {
        const main = fx.lengths.find((l) => /Space diagonal|Slant height/.test(l.label)) ?? fx.lengths[0]
        tex =
          solid === 'Cube' || solid === 'Cuboid'
            ? `d = \\sqrt{${tn(dims.a)}^2 + ${tn(solid === 'Cube' ? dims.a : dims.b)}^2 + ${tn(solid === 'Cube' ? dims.a : dims.h)}^2} = ${tn(main.value, 3)}`
            : solid === 'Cone'
              ? `s = \\sqrt{${tn(dims.r)}^2 + ${tn(dims.h)}^2} = ${tn(main.value, 3)}`
              : solid === 'Square pyramid'
                ? `\\ell = \\sqrt{${tn(dims.h)}^2 + (${tn(dims.a)}/2)^2} = ${tn(main.value, 3)}`
                : `\\text{${main.label}} = ${tn(main.value, 3)}`
        note = `${main.label} = ${fmt(main.value, 3)}.`
      }
      if (t >= sv) {
        tex = fx.areaLive
        if (poly) {
          const flat = unfold >= 1
          if (flat) out.push({ label: 'Net area (measured)', value: net, kind: 'measured', digits: 4, emphasis: true })
          note = flat ? `Net flat: sum of the ${counts!.F} face areas = ${fmt(net, 4)} = ${fmt(fx.area, 4)}.` : unfold > 0 ? 'Faces hinge open about their true edges; lengths and angles are unchanged.' : 'Cutting along edges so the surface can open flat.'
        } else if (curvedNet) {
          const done = solid === 'Cone' ? unfold >= 1 : unfold2 >= 1
          if (done) out.push({ label: solid === 'Sphere' ? 'Unrolled cylinder 2πr·2r (measured)' : solid === 'Torus' ? 'Unrolled tube rectangle (measured)' : 'Net area (measured)', value: curvedNet.total, kind: 'measured', digits: 4, emphasis: true })
          if (solid === 'Sphere' && band > -1.5) {
            const z1 = (band + 1) * dims.r,
              z2 = z1 + 0.2 * dims.r
            out.push({ label: 'Band area on sphere 2πr·Δz', value: 2 * Math.PI * dims.r * (z2 - z1), kind: 'exact', digits: 4 })
          }
          note =
            solid === 'Sphere'
              ? unfold2 > 0
                ? `The cylinder unrolls into a ${fmt(2 * Math.PI * dims.r, 3)} × ${fmt(2 * dims.r, 3)} rectangle: area 4πr² = ${fmt(fx.area, 4)}.`
                : band > -1.5
                  ? 'Radial projection: each sphere band and the cylinder band beside it have equal area 2πr·Δz.'
                  : 'A sphere has no flat net. Wrap it in the cylinder that just touches it.'
              : solid === 'Torus'
                ? unfold2 > 0
                  ? `The straight tube unrolls to a ${fmt(2 * Math.PI * dims.r, 3)} × ${fmt(2 * Math.PI * tube(dims), 3)} rectangle.`
                  : unfold > 0
                    ? 'Straightening the tube: red regions stretch, blue regions shrink, and the average stretch is exactly 1.'
                    : 'Cut the torus once to straighten it.'
                : done
                  ? `Net flat: ${solid === 'Cylinder' ? 'rectangle + 2 discs' : 'sector + disc'} = ${fmt(curvedNet.total, 4)}.`
                  : 'The curved sheet unrolls without stretching: every length along the surface is kept.'
        }
      }
      if (t >= vo) {
        tex = fx.volumeLive
        if (method === 'cubes' && cells) {
          const N = cells.cells.length
          let landed = 0,
            vol = 0
          cells.cells.forEach((c, i) => {
            if (fill >= cellTime(i, N) + 0.06) {
              landed++
              vol += cellVolume(c)
            }
          })
          out.push({ label: `Cubelets (side ${CELL}) placed`, value: `${landed} / ${N}`, kind: 'measured' }, { label: 'Σ cubelet volume (measured)', value: vol, kind: 'measured', digits: 4, emphasis: landed === N })
          note = landed === N ? `${N} cubelets (some cut at the far faces) fill the box exactly: ${fmt(vol, 4)}.` : `Layer ${Math.min(cells.layers, Math.floor(landed / cells.perLayer) + 1)} of ${cells.layers} filling…`
        } else if (method === 'slabs') {
          const landed = Array.from({ length: nSlabs }, (_, i) => i).filter((i) => fill >= slabTime(i, nSlabs) + 0.08).length
          const dz = heightOf(solid, dims) / nSlabs
          out.push({ label: 'Base area B', value: B, kind: 'exact', digits: 4 }, { label: `Slabs Δh = ${fmt(dz, 3)}`, value: `${landed} / ${nSlabs}`, kind: 'measured' }, { label: 'Σ B·Δh (measured)', value: landed * B * dz, kind: 'measured', digits: 4, emphasis: landed === nSlabs })
          note = `${landed} slabs of area ${fmt(B, 3)} and thickness ${fmt(dz, 3)}: volume so far ${fmt(landed * B * dz, 4)}.`
        } else if (method === 'pour') {
          const p = pourState(fill)
          const container = 3 * fx.volume
          out.push(
            { label: `${solid === 'Cone' ? 'Cylinder' : 'Prism'} volume B·h`, value: container, kind: 'exact', digits: 4 },
            { label: 'Pours completed', value: Math.min(3, p.cycle), kind: 'model', digits: 0 },
            { label: 'Liquid in container', value: p.container * container, kind: 'exact', digits: 4, emphasis: fill >= 1 },
          )
          note = fill >= 1 ? `Three full ${name}s exactly fill the ${solid === 'Cone' ? 'cylinder' : 'prism'}: V = ⅓·B·h = ${fmt(fx.volume, 4)}.` : p.pouring ? `Pour ${p.cycle + 1}: emptying the ${name} into the container.` : `Filling the ${name} (pour ${Math.min(3, p.cycle + 1)} of 3).`
        } else if (method === 'split') {
          const pyr = (dims.a * dims.a * (dims.a / Math.SQRT2)) / 3
          out.push({ label: 'One pyramid ⅓·a²·(a/√2)', value: pyr, kind: 'exact', digits: 4 }, { label: 'Two pyramids', value: 2 * pyr, kind: 'exact', digits: 4, emphasis: fill > 0.4 })
          note = `Two square pyramids, each ⅓ · ${fmt(dims.a * dims.a, 3)} · ${fmt(dims.a / Math.SQRT2, 3)} = ${fmt(pyr, 4)}.`
        } else if (method === 'slices') {
          const n = sliceCount(fill)
          const sum = sphereSlices(dims.r, n)
          out.push({ label: 'Slices n', value: n, kind: 'model', digits: 0 }, { label: 'Σ π(r² − zᵢ²)Δz', value: sum, kind: 'numerical', digits: 5, emphasis: n === 32 }, { label: 'Error vs ⁴⁄₃πr³', value: Math.abs(sum - fx.volume), kind: 'numerical', digits: 5 })
          tex = `\\sum_{i=1}^{${n}} \\pi(r^2 - z_i^2)\\,\\Delta z = ${tn(sum, 4)} \\to \\tfrac43\\pi r^3 = ${tn(fx.volume, 4)}`
          note = `${n} slices: the sum ${fmt(sum, 4)} approaches the exact volume ${fmt(fx.volume, 4)} as the slices thin.`
        } else {
          const k = ease.inOut(phase(fill, 0.05, 0.6))
          out.push({ label: 'Disc area πr²', value: Math.PI * tube(dims) ** 2, kind: 'exact', digits: 4 }, { label: 'Centre-line length 2πR', value: 2 * Math.PI * dims.r, kind: 'exact', digits: 4 }, { label: 'Straightened', value: `${fmt(100 * k, 0)} %`, kind: 'model' })
          note = k >= 1 ? `Straight tube: πr² × 2πR = ${fmt(fx.volume, 4)}, the torus volume.` : 'Straightening the torus keeps its volume (Pappus).'
        }
      }
      if (t >= St.summary.start) {
        tex = `A = ${tn(fx.area, 3)},\\quad V = ${tn(fx.volume, 3)},\\quad \\frac{A}{V} = ${tn(fx.area / fx.volume, 3)}`
        note = `${solid}: surface area ${fmt(fx.area, 4)}, volume ${fmt(fx.volume, 4)}.`
      }
      return { values: out, tex, note, data }
    },
  }
}
export const cellTime = (i: number, N: number) => (0.9 * i) / N
export const slabTime = (i: number, N: number) => (0.85 * i) / N

export const solidsLab: Concept<LabData> = {
  id: 'solids-lab',
  title: 'Geometric solids laboratory',
  category: 'Geometry',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Construction',
  objective: 'Build, measure, unfold and fill eleven solids, connecting each picture to its exact surface-area and volume formula.',
  summary: 'Polyhedra assemble face by face and unfold into nets that hinge about their true edges; curved solids are swept, unrolled or compared with Archimedes’ cylinder; volumes fill with cubes, slabs or poured liquid.',
  formula: 'V - E + F = 2,\\quad A = \\sum A_{\\text{faces}},\\quad V = \\tfrac13 B h \\ \\text{(pointed)},\\ V = Bh\\ \\text{(prisms)}',
  expected: [
    'The measured area of the flat net equals the exact surface-area formula.',
    'Faces move rigidly: every edge keeps its length while the net opens.',
    'V − E + F = 2 for every polyhedron.',
    'Three pyramid/cone volumes exactly fill the prism/cylinder with the same base and height.',
  ],
  related: ['cross-sections', 'conic-sections', 'pythagoras'],
  keywords: ['area of a sphere', 'surface area of a sphere', 'volume of a sphere', 'volume of a cone', 'radius squared', 'radius cubed', 'solid', 'solids', 'net', 'unfold', 'volume', 'surface area', 'cube', 'cuboid', 'box', 'sphere', 'cylinder', 'cone', 'pyramid', 'prism', 'tetrahedron', 'octahedron', 'torus', 'donut', 'polyhedron', 'euler', 'faces edges vertices', 'archimedes', 'pappus', 'diagonal', 'mensuration'],
  params: [
    { key: 'solid', label: 'Solid', min: 0, max: SOLIDS.length - 1, step: 1, value: 0, options: [...SOLIDS], group: 'Solid' },
    { key: 'a', label: 'Edge / width a (cube, cuboid, prisms, pyramid, tetra/octahedron)', min: 0.6, max: 2.4, step: 0.1, value: 1.8, group: 'Dimensions' },
    { key: 'b', label: 'Depth b (cuboid only)', min: 0.6, max: 2.4, step: 0.1, value: 1.3, group: 'Dimensions' },
    { key: 'h', label: 'Height h (cuboid, prisms, pyramid, cylinder, cone)', min: 0.6, max: 2.8, step: 0.1, value: 2, group: 'Dimensions' },
    { key: 'r', label: 'Radius r (sphere, cylinder, cone) · major radius R (torus)', min: 0.4, max: 1.4, step: 0.05, value: 1, group: 'Dimensions' },
    { key: 't', label: 'Tube radius (torus only, ≤ 0.8 R)', min: 0.15, max: 0.8, step: 0.05, value: 0.35, group: 'Dimensions' },
  ],
  views: {
    default: { position: [4.4, 3.7, 6.3], target: [0.1, 0.95, 0.3] },
    net: { position: [0.8, 9.6, 8.4], target: [0, 0, 1.4] },
    unroll: { position: [0.4, 10.8, 10.4], target: [0, 0, 2.1] },
    volume: { position: [4.4, 4.4, 8.4], target: [1.5, 1.0, 0] },
  },
  environment: { ground: 0, radius: 7 },
  rebuild: ['solid'],
  model: labModel,
  scene(kit, values) {
    const solid = SOLIDS[values.solid] ?? 'Cube'
    const curved = !isPolyhedron(solid)
    const method = volumeMethod(solid)
    const high = kit.high
    const world = kit.add(new THREE.Group())
    world.name = 'solidGroup'
    const roleColor = { base: new THREE.Color(palette.blue), side: new THREE.Color(palette.violet), top: new THREE.Color(palette.teal) }
    const faceMat = glassy(kit, 0.5)
    const nu = high ? 72 : 40,
      nv = high ? 28 : 16
    const faces = new Dyn(kit, faceMat, curved ? nu * nv * 2 + nu * 6 + 400 : 64, true, world)
    faces.mesh.name = 'solid'
    const edgeMat = kit.mat.plastic('#e7ecf4', 0.3)
    const edgeHot = kit.mat.glow(palette.amber)
    const edges = new Rods(kit, edgeMat, curved ? 3 * 96 : 48, 0.016, world)
    edges.mesh.name = 'edges'
    const corners = new Dots(kit, kit.mat.plastic(palette.white, 0.2), 16, 0.055, world)
    corners.mesh.name = 'vertices'
    const dimsUI = [0, 1, 2, 3].map(() => new Dim(kit, palette.amber, world))
    const diag = kit.rod(kit.mat.glow(palette.rose), 0.02, world)
    diag.mesh.name = 'diagonal'
    const diagLabel = kit.label('', { kind: 'value', parent: world })
    const eulerLabel = kit.label('', { kind: 'note', parent: world })
    const netLabel = kit.label('', { kind: 'value' })
    const profile = kit.line(palette.amber, 3)
    // Archimedes' cylinder (sphere) and the highlighted bands.
    const archMat = glassy(kit, 0.22)
    const archDyn = new Dyn(kit, archMat, nu * 8 + 8, true, world)
    archDyn.mesh.castShadow = false
    const bandMat = glassy(kit, 0.85, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.35 })
    const bands = new Dyn(kit, bandMat, nu * 8, true, world)
    bands.mesh.castShadow = false
    const rays = new Rods(kit, kit.mat.glow(palette.amber, 0.8), 12, 0.008, world)
    // Volume apparatus.
    const liquidMat = glassy(kit, 0.72, { roughness: 0.05 })
    const liquid = new Dyn(kit, liquidMat, 400, true, world)
    liquid.mesh.name = 'liquid'
    const container = new Dyn(kit, glassy(kit, 0.2), 400, true, world)
    container.mesh.castShadow = false
    const containerEdges = new Rods(kit, edgeMat, 120, 0.012, world)
    const containerLabel = kit.label('', { kind: 'value', parent: world })
    const volLabel = kit.label('', { kind: 'note', parent: world })
    const pyrLabels = [kit.label('', { kind: 'value', parent: world }), kit.label('', { kind: 'value', parent: world })]
    const cutFace = new Dyn(kit, glassy(kit, 0.75, { emissive: new THREE.Color(palette.amber), emissiveIntensity: 0.4 }), 8, true, world)
    const blockMat = kit.mat.own(new THREE.MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.4, side: THREE.DoubleSide }))
    const base0 = basePolygon(solid, { ...values, a: 1, b: 1, r: 1 } as Dims, 48)
    const blocks =
      method === 'cubes'
        ? new Blocks(kit, 'box', blockMat, 2600, world)
        : method === 'slabs'
          ? new Blocks(kit, kit.track(prismGeometry(solid === 'Cylinder' ? base0 : basePolygon(solid, { a: 1, b: 1, h: 1, r: 1, t: 0.3 }), solid === 'Cylinder')), blockMat, 32, world)
          : method === 'slices'
            ? new Blocks(kit, kit.track(prismGeometry(basePolygon('Sphere', { a: 1, b: 1, h: 1, r: 1, t: 0.3 }, 48), true)), blockMat, 32, world)
            : null
    if (blocks) blocks.mesh.name = 'fill'
    const layerColors = [new THREE.Color('#63b4ff'), new THREE.Color('#4ce7c2')]
    const tmpColor = new THREE.Color()

    let polyKey = ''
    let poly: Poly | null = null
    const getPoly = (d: Dims) => {
      const key = `${d.a},${d.b},${d.h}`
      if (key !== polyKey) {
        polyKey = key
        poly = polyFor(solid, d)
      }
      return poly
    }
    let info = { area: 0, volume: 0 }
    kit.inspect(faces.mesh, () => ({ name: solid, lines: [`Surface area ${fmt(info.area, 4)}`, `Volume ${fmt(info.volume, 4)}`, curved ? 'Curved solid' : 'Convex polyhedron'] }))

    const ringPts = (c: P, R: number, x: P, w: P, n: number, a0 = -Math.PI, a1 = Math.PI) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const th = a0 + ((a1 - a0) * i) / n
        return add(c, add(mul(x, R * Math.sin(th)), mul(w, -R * Math.cos(th))))
      })
    const disc = (dyn: Dyn, c: P, R: number, x: P, w: P, n: number, a0 = -Math.PI, a1 = Math.PI) => {
      const pts = ringPts(c, R, x, w, n, a0, a1)
      const nrm = unit(cross3(x, w))
      for (let i = 0; i < n; i++) dyn.tri(c, pts[i], pts[i + 1], nrm, nrm, nrm)
    }

    return {
      update({ data }, _v, opts) {
        // Octahedron-only labels; hidden unless the split below shows them.
        pyrLabels.forEach((l) => l.show(false))
        const d = data.dims
        const f = facts(solid, d)
        info = f
        world.rotation.y = data.spin
        const h = heightOf(solid, d)
        const folded = data.unfold <= 0 && data.unfold2 <= 0
        faceMat.opacity = folded ? 0.5 : 0.72
        faces.begin()
        edges.begin()
        corners.begin()
        edges.mesh.material = data.spin > 0.01 && data.spin < 2 * Math.PI - 0.01 && data.build >= 1 && data.measure[0] === 0 ? edgeHot : edgeMat
        const profilePts: THREE.Vector3[] = []

        if (!curved) {
          const p = getPoly(d)!
          const N = p.faces.length
          const T: Rigid[] = data.unfold > 0 ? netTransforms(p, faceProgress(p, data.unfold)) : p.faces.map(() => identity())
          // Octahedron split: faces through the vertex opposite vertex 0 lift away.
          let opp = -1
          let liftDir: P = [0, 0, 0]
          const split = method === 'split' ? ease.inOut(phase(data.fill, 0.05, 0.4)) : 0
          if (split > 0) {
            let best = 0
            p.verts.forEach((v, i) => {
              const dd = dist(v, p.verts[0])
              if (dd > best) ((best = dd), (opp = i))
            })
            liftDir = mul(unit(sub(p.verts[opp], p.verts[0])), 0.9 * split)
          }
          p.tree.forEach(({ face }, order) => {
            const s0 = (0.75 * order) / N
            const k = data.build >= 1 ? 1 : ease.out(phase(data.build, s0, s0 + 0.25))
            if (k <= 0) return
            const n = faceNormal(p, face)
            const off = mul(unit(add(n, [0, 0, 1.2])), 1.6 * (1 - k))
            let pts = facePoints(p, face, T[face]).map((q) => add(q, off))
            if (opp >= 0 && p.faces[face].includes(opp)) pts = pts.map((q) => add(q, liftDir))
            pts = pts.map((q) => [q[0], q[1], q[2] + (data.unfold > 0 ? 0.004 : 0)] as P)
            faces.color(roleColor[p.role[face]]).fan(pts)
            edges.loop(pts)
          })
          const assembled = data.build >= 1 && folded && split === 0
          if (assembled) for (const v of p.verts) corners.add(v)
          // Split plane: the square through the four vertices adjacent to both apexes.
          cutFace.begin()
          if (split > 0) {
            const sqv = p.verts.filter((_, i) => i !== 0 && i !== opp)
            const c = sqv.reduce((s, q) => add(s, q), [0, 0, 0] as P).map((x) => x / 4) as P
            const ax = unit(sub(p.verts[opp], p.verts[0]))
            const e1 = unit(sub(sqv[0], c))
            const e2 = cross3(ax, e1)
            const ordered = sqv.slice().sort((A, B2) => Math.atan2(dot3(sub(A, c), e2), dot3(sub(A, c), e1)) - Math.atan2(dot3(sub(B2, c), e2), dot3(sub(B2, c), e1)))
            cutFace.color(palette.amber).fan(ordered)
            cutFace.fan(ordered.map((q) => add(q, liftDir)))
            pyrLabels[0].set(`⅓·a²·a/√2 = ${fmt((d.a ** 3 / Math.SQRT2) / 3, 3)}`).at(S(add(p.verts[0], [0, 0, -0.05])).add(new THREE.Vector3(0, 0, 0)))
            pyrLabels[1].set(`⅓·a²·a/√2 = ${fmt((d.a ** 3 / Math.SQRT2) / 3, 3)}`).at(S(add(p.verts[opp], add(liftDir, [0, 0, 0.3]))))
          }
          cutFace.end()
          pyrLabels.forEach((l) => l.show(split > 0.3))
        } else {
          const r = d.r
          const sweep = data.build
          if (solid === 'Sphere') {
            const c: P = [0, 0, r]
            const ph = 2 * Math.PI * sweep
            if (sweep > 0)
              faces.color(roleColor.side).grid((u, v) => {
                const th = Math.PI * v,
                  phi = -Math.PI / 2 + ph * u
                return add(c, [r * Math.sin(th) * Math.cos(phi), r * Math.sin(th) * Math.sin(phi), -r * Math.cos(th)])
              }, nu, nv)
            if (sweep < 1) for (let i = 0; i <= 40; i++) profilePts.push(S(add(c, [r * Math.sin((Math.PI * i) / 40) * Math.cos(-Math.PI / 2 + ph), r * Math.sin((Math.PI * i) / 40) * Math.sin(-Math.PI / 2 + ph), -r * Math.cos((Math.PI * i) / 40)])))
            edges.path(ringPts(c, r, [1, 0, 0], [0, 1, 0], 64), 0.008)
          } else if (solid === 'Cylinder') {
            const k = data.unfold
            const u0 = -Math.PI * r,
              u1 = u0 + 2 * Math.PI * r * sweep
            if (sweep > 0) {
              faces.color(roleColor.side).grid((u, v) => cylinderSheet(r, d.h, k, u0 + (u1 - u0) * u, d.h * v), nu, 2)
              const a0 = -Math.PI,
                a1 = -Math.PI + 2 * Math.PI * sweep
              faces.color(roleColor.base)
              disc(faces, [0, 0, 0.002], r, [1, 0, 0], [0, 1, 0], nu, a0, a1)
              const lid = cylinderLid(r, d.h, k, data.unfold2)
              faces.color(roleColor.top)
              disc(faces, lid.centre, r, lid.x, lid.w, nu, a0, a1)
              edges.path(ringPts([0, 0, 0.002], r, [1, 0, 0], [0, 1, 0], 64, a0, a1), 0.012)
              edges.path(ringPts(lid.centre, r, lid.x, lid.w, 64, a0, a1), 0.012)
              const top = Array.from({ length: 65 }, (_, i) => cylinderSheet(r, d.h, k, u0 + ((u1 - u0) * i) / 64, d.h))
              const bot = Array.from({ length: 65 }, (_, i) => cylinderSheet(r, d.h, k, u0 + ((u1 - u0) * i) / 64, 0))
              if (k > 0) edges.path(top, 0.012).path(bot, 0.012).add(top[0], bot[0], 0.012).add(top[64], bot[64], 0.012)
            }
            if (sweep < 1) {
              const ph = -Math.PI + 2 * Math.PI * sweep
              const e: P = [Math.sin(ph), -Math.cos(ph), 0]
              for (const q of [[0, 0, 0], mul(e, r), add(mul(e, r), [0, 0, d.h]), [0, 0, d.h]] as P[]) profilePts.push(S(q))
            }
          } else if (solid === 'Cone') {
            const k = data.unfold
            const p0 = -1,
              p1 = -1 + 2 * sweep
            if (sweep > 0) {
              faces.color(roleColor.side).grid((u, v) => coneSheet(r, d.h, k, p0 + (p1 - p0) * u, Math.max(1e-4, v)), nu, nv / 2)
              faces.color(roleColor.base)
              disc(faces, [0, 0, 0.002], r, [1, 0, 0], [0, 1, 0], nu, -Math.PI, -Math.PI + 2 * Math.PI * sweep)
              edges.path(ringPts([0, 0, 0.002], r, [1, 0, 0], [0, 1, 0], 64, -Math.PI, -Math.PI + 2 * Math.PI * sweep), 0.012)
              if (k > 0) {
                const rim = Array.from({ length: 65 }, (_, i) => coneSheet(r, d.h, k, p0 + ((p1 - p0) * i) / 64, 1))
                const apex = coneSheet(r, d.h, k, 0, 0)
                edges.path(rim, 0.012).add(apex, rim[0], 0.012).add(apex, rim[64], 0.012)
              }
            }
            if (sweep < 1) {
              const ph = -Math.PI + 2 * Math.PI * sweep
              const e: P = [Math.sin(ph), -Math.cos(ph), 0]
              for (const q of [[0, 0, 0], mul(e, r), [0, 0, d.h], [0, 0, 0]] as P[]) profilePts.push(S(q))
            }
          } else {
            const tt = tube(d)
            const s0 = -Math.PI * r,
              s1 = s0 + 2 * Math.PI * r * sweep
            if (sweep > 0) {
              if (data.unfold2 <= 0) {
                const k = data.unfold
                const paint = k > 0 ? (_u: number, v: number) => stretchColor(torusStretch(r, tt, k, 2 * Math.PI * v), tmpColor) : undefined
                faces.color(roleColor.side).grid((u, v) => torusTube(r, tt, k, s0 + (s1 - s0) * u, 2 * Math.PI * v), nu, nv, false, paint)
              } else
                faces.color(roleColor.side).grid((u, v) => tubeSheet(r, tt, data.unfold2, s0 + (s1 - s0) * u, -Math.PI * tt + 2 * Math.PI * tt * v), nu, nv)
            }
            if (sweep < 1) {
              const ph = -Math.PI + 2 * Math.PI * sweep
              const e: P = [Math.sin(ph), -Math.cos(ph), 0]
              for (let i = 0; i <= 40; i++) {
                const ps = (2 * Math.PI * i) / 40
                profilePts.push(S(add(mul(e, r + tt * Math.cos(ps)), [0, 0, tt + tt * Math.sin(ps)])))
              }
            }
          }
        }
        faces.end()
        edges.end()
        corners.end()
        profile.set(curved && data.build > 0 && data.build < 1 ? profilePts : [])

        // Euler label above the solid.
        const cnt = !curved ? euler(getPoly(d)!) : null
        eulerLabel
          .set(cnt ? `V − E + F = ${cnt.V} − ${cnt.E} + ${cnt.F} = ${cnt.chi}` : solid === 'Torus' ? 'χ = 0 (one hole)' : 'smooth surface, χ = 2')
          .at(S([0, 0, h + 0.55]))
          .show(data.spin > 0.05 && data.spin < 2 * Math.PI - 0.05 && data.measure[0] === 0)

        // Measurement callouts.
        const callouts = calloutsFor(solid, d)
        dimsUI.forEach((dm, i) => {
          const c = callouts[i]
          if (!c || !data.callouts) return void dm.hide()
          dm.set(c.p, c.q, c.off, c.text, data.measure[i], c.lab)
        })
        const dg = diagonalFor(solid, d)
        const showDiag = !!dg && data.callouts && data.diag > 0
        diag.mesh.visible = showDiag
        diagLabel.show(showDiag && data.diag > 0.9)
        if (dg && showDiag) {
          const end = add(dg.p, mul(sub(dg.q, dg.p), data.diag))
          diag.set(S(dg.p), S(end))
          diagLabel.set(dg.text).at(S(add(mul(add(dg.p, dg.q), 0.5), [0.15, 0, 0.2])))
        }

        // Surface-area extras.
        archDyn.begin()
        bands.begin()
        rays.begin()
        if (solid === 'Sphere' && data.arch > 0) {
          const r = d.r
          archMat.opacity = 0.22 * data.arch
          archDyn.color('#7fd7ff').grid((u, v) => cylinderSheet(r, 2 * r, data.unfold2, -Math.PI * r + 2 * Math.PI * r * u, 2 * r * v), nu, 2)
          if (data.band > -1.5) {
            const z1 = (data.band + 1) * r,
              z2 = z1 + 0.2 * r
            bands.color(palette.amber).grid((u, v) => cylinderSheet(r, 2 * r, data.unfold2, -Math.PI * r + 2 * Math.PI * r * u, z1 + (z2 - z1) * v), nu, 1)
            if (data.unfold2 <= 0) {
              const c: P = [0, 0, r]
              bands.grid((u, v) => {
                const z = z1 + (z2 - z1) * v - r
                const rho = Math.sqrt(Math.max(0, r * r - z * z))
                const phi = -Math.PI + 2 * Math.PI * u
                return add(c, [rho * Math.sin(phi) * 1.002, -rho * Math.cos(phi) * 1.002, z])
              }, nu, 2)
              for (let i = 0; i < 12; i++) {
                const phi = (2 * Math.PI * i) / 12
                const z = (z1 + z2) / 2 - r
                const rho = Math.sqrt(Math.max(0, r * r - z * z))
                rays.add([rho * Math.sin(phi), -rho * Math.cos(phi), z + r], [r * Math.sin(phi), -r * Math.cos(phi), z + r])
              }
            }
          }
        }
        archDyn.end()
        bands.end()
        rays.end()

        const curvedNet = curved ? measuredCurvedNet(solid, d) : null
        const netDone = !curved ? data.unfold >= 1 : solid === 'Cone' ? data.unfold >= 1 : data.unfold2 >= 1
        netLabel.show(netDone)
        if (netDone) {
          const val = curved ? curvedNet!.total : netArea(getPoly(d)!, netTransforms(getPoly(d)!, getPoly(d)!.faces.map(() => 1)))
          netLabel.set(`${solid === 'Sphere' ? '2πr · 2r' : 'net area'} = ${fmt(val, 3)}`).at(S(solid === 'Sphere' ? [0, -d.r - d.r, 0.15] : solid === 'Torus' ? [0, -d.r, 0.2] : solid === 'Cylinder' ? [0, -d.r - d.h / 2, 0.15] : solid === 'Cone' ? [0, -d.r - Math.hypot(d.r, d.h) * 0.6, 0.15] : [0, 0, 0.25]))
        }

        // Volume apparatus.
        liquid.begin()
        container.begin()
        containerEdges.begin()
        blocks?.begin()
        volLabel.show(false)
        containerLabel.show(false)
        if (data.fill > 0) {
          if (method === 'cubes') {
            const B2 = solid === 'Cube' ? d.a : d.b,
              H = solid === 'Cube' ? d.a : d.h
            const cells = cubelets(d.a, B2, H, CELL)
            const N = cells.cells.length
            cells.cells.forEach((c, i) => {
              const t0 = cellTime(i, N)
              const k = phase(data.fill, t0, t0 + 0.06)
              if (k <= 0) return
              const drop = 0.7 * (1 - ease.out(k))
              const ctr: P = [(c.lo[0] + c.hi[0]) / 2, (c.lo[1] + c.hi[1]) / 2, (c.lo[2] + c.hi[2]) / 2 + drop]
              tmpColor.copy(layerColors[c.layer % 2]).lerp(new THREE.Color(palette.white), ((i % cells.perLayer) % 3) * 0.06)
              blocks!.add(ctr, (c.hi[0] - c.lo[0]) * 0.9, (c.hi[1] - c.lo[1]) * 0.9, (c.hi[2] - c.lo[2]) * 0.9, 0, tmpColor)
            })
          } else if (method === 'slabs') {
            const n = slabCount(h)
            const dz = h / n
            const scale = solid === 'Cylinder' ? d.r : d.a
            for (let i = 0; i < n; i++) {
              const t0 = slabTime(i, n)
              const k = phase(data.fill, t0, t0 + 0.08)
              if (k <= 0) continue
              const z = (i + 0.5) * dz + 0.9 * (1 - ease.out(k))
              tmpColor.copy(layerColors[i % 2])
              blocks!.add([0, 0, z], scale * 0.995, scale * 0.995, dz * 0.92, 0, tmpColor)
            }
          } else if (method === 'slices') {
            const n = sliceCount(data.fill)
            const dz = (2 * d.r) / n
            for (let i = 0; i < n; i++) {
              const z = -d.r + (i + 0.5) * dz
              const rho = Math.sqrt(d.r * d.r - z * z)
              tmpColor.copy(layerColors[i % 2])
              blocks!.add([0, 0, z + d.r], rho, rho, dz * 0.94, 0, tmpColor)
            }
          } else if (method === 'pour') {
            const ps = pourState(data.fill)
            const base = basePolygon(solid, d)
            const X = containerX(solid, d)
            const shifted = base.map(([x, y]) => [x + X, y] as P2)
            // Container walls (open top) and its liquid.
            extrude(container.color('#9fdcff'), shifted, 0, h, true)
            containerEdges.loop(shifted.map(([x, y]) => [x, y, 0] as P), 0.01).loop(shifted.map(([x, y]) => [x, y, h] as P), 0.01)
            if (base.length <= 6) for (const [x, y] of shifted) containerEdges.add([x, y, 0], [x, y, h], 0.01)
            if (ps.container > 0) extrude(liquid.color('#3d8bff'), shifted.map(([x, y]) => [x + (x - X) * -0.01, y * 0.99] as P2), 0.004, ps.container * h, false)
            // Liquid inside the pointed solid.
            const level = pyramidLevel(h, ps.cone)
            if (level > 0.002) frustum(liquid.color('#3d8bff'), base.map(([x, y]) => [x * 0.985, y * 0.985] as P2), h, level)
            // Pouring stream.
            if (ps.pouring && ps.cone > 0.02) {
              const top: P = [0, 0, h + 0.1],
                mouth: P = [X - halfWidth(solid, d) * 0.4, 0, h + 0.35]
              liquid.color('#3d8bff')
              streamTube(liquid, top, mouth, [X - halfWidth(solid, d) * 0.4, 0, Math.max(0.05, ps.container * h)], 0.05 + 0.04 * ps.cone)
            }
            containerLabel.set(`${solid === 'Cone' ? 'cylinder' : 'prism'}: B·h = ${fmt(3 * f.volume, 3)}`).at(S([X, 0, h + 0.45])).show(true)
            volLabel.set(`${Math.min(3, ps.cycle)} × ${fmt(f.volume, 3)} poured`).at(S([0, 0, h + 0.5])).show(ps.cycle > 0)
          } else if (method === 'unbend') {
            // Straightening the torus (rendered through the main solid below).
          }
        }
        if (method === 'unbend' && data.fill > 0) {
          const k = ease.inOut(phase(data.fill, 0.05, 0.6))
          const tt = tube(d)
          faces.begin()
          faces.color(roleColor.side).grid((u, v) => torusTube(d.r, tt, k, -Math.PI * d.r + 2 * Math.PI * d.r * u, 2 * Math.PI * v), nu, nv)
          // End caps show the disc πr² being carried along the centre line.
          const capA = Array.from({ length: 33 }, (_, i) => torusTube(d.r, tt, k, -Math.PI * d.r, (2 * Math.PI * i) / 32))
          const capB = Array.from({ length: 33 }, (_, i) => torusTube(d.r, tt, k, Math.PI * d.r, (2 * Math.PI * i) / 32))
          faces.color(palette.amber).fan(capA.slice(0, 32)).fan(capB.slice(0, 32))
          faces.end()
          volLabel.set(`πr² × 2πR = ${fmt(f.volume, 3)}`).at(S([0, -d.r, 2 * tt + 0.45])).show(k > 0.95)
        }
        if (method === 'slices' && data.fill > 0) faceMat.opacity = 0.16
        if (method === 'cubes' && data.fill > 0) faceMat.opacity = 0.18
        if (method === 'slabs' && data.fill > 0) faceMat.opacity = 0.2
        liquid.end()
        container.end()
        containerEdges.end()
        blocks?.end()
        if (blocks) blocks.mesh.visible = blocks.mesh.count > 0
        void opts
      },
    }
  },
}

const cross3 = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot3 = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function stretchColor(s: number, out: THREE.Color) {
  // 1 → violet, >1 (stretched) → rose, <1 (compressed) → blue.
  const k = Math.max(-1, Math.min(1, (s - 1) * 1.6))
  return k >= 0 ? out.set(palette.violet).lerp(new THREE.Color(palette.rose), k) : out.set(palette.violet).lerp(new THREE.Color(palette.blue), -k)
}

/** Prism walls (and optional floor) over a polygon from z0 to z1. */
function extrude(dyn: Dyn, base: P2[], z0: number, z1: number, open: boolean) {
  const n = base.length
  for (let i = 0; i < n; i++) {
    const [x1, y1] = base[i],
      [x2, y2] = base[(i + 1) % n]
    dyn.quad([x1, y1, z0], [x2, y2, z0], [x2, y2, z1], [x1, y1, z1])
  }
  dyn.fan(base.map(([x, y]) => [x, y, z0] as P).reverse())
  if (!open) dyn.fan(base.map(([x, y]) => [x, y, z1] as P))
}
/** Liquid in a pointed solid (apex above the origin at height h) up to `level`. */
function frustum(dyn: Dyn, base: P2[], h: number, level: number) {
  const s = 1 - level / h
  const n = base.length
  const lo = base.map(([x, y]) => [x, y, 0.004] as P)
  const hi = base.map(([x, y]) => [x * s, y * s, level] as P)
  for (let i = 0; i < n; i++) dyn.quad(lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])
  dyn.fan(lo.slice().reverse()).fan(hi)
}
/** A thin falling stream: an arc from the tip of the solid to the container. */
function streamTube(dyn: Dyn, a: P, b: P, c: P, r: number) {
  const path: P[] = []
  for (let i = 0; i <= 10; i++) {
    const k = i / 10
    path.push([a[0] + (b[0] - a[0]) * k, 0, a[2] + (b[2] - a[2]) * k + 0.35 * Math.sin(Math.PI * k)])
  }
  path.push(c)
  for (let i = 0; i + 1 < path.length; i++) {
    const p = path[i],
      q = path[i + 1]
    const dir = unit(sub(q, p))
    const side = unit(cross3(dir, [0, 1, 0]))
    const up = cross3(side, dir)
    for (let j = 0; j < 6; j++) {
      const a1 = (2 * Math.PI * j) / 6,
        a2 = (2 * Math.PI * (j + 1)) / 6
      const o1 = add(mul(side, r * Math.cos(a1)), mul(up, r * Math.sin(a1))),
        o2 = add(mul(side, r * Math.cos(a2)), mul(up, r * Math.sin(a2)))
      dyn.quad(add(p, o1), add(p, o2), add(q, o2), add(q, o1))
    }
  }
}

type Callout = { p: P; q: P; off: P; text: string; lab?: P }
export function calloutsFor(s: SolidName, d: Dims): Callout[] {
  const { a, b, h, r } = d
  switch (s) {
    case 'Cube':
    case 'Cuboid': {
      const B2 = s === 'Cube' ? a : b,
        H = s === 'Cube' ? a : h
      return [
        { p: [-a / 2, -B2 / 2, 0], q: [a / 2, -B2 / 2, 0], off: [0, -0.32, 0], text: `a = ${fmt(a, 2)}` },
        { p: [a / 2, -B2 / 2, 0], q: [a / 2, B2 / 2, 0], off: [0.32, 0, 0], text: `${s === 'Cube' ? 'a' : 'b'} = ${fmt(B2, 2)}` },
        { p: [a / 2, -B2 / 2, 0], q: [a / 2, -B2 / 2, H], off: [0.22, -0.22, 0], text: `${s === 'Cube' ? 'a' : 'h'} = ${fmt(H, 2)}`, lab: [0.32, 0, 0] },
      ]
    }
    case 'Triangular prism':
    case 'Hexagonal prism': {
      const base = regularPolygon(s === 'Triangular prism' ? 3 : 6, a)
      const v1 = base[1]
      const out = unit([v1[0], v1[1], 0])
      return [
        { p: [base[0][0], base[0][1], 0], q: [v1[0], v1[1], 0], off: [0, -0.32, 0], text: `a = ${fmt(a, 2)}` },
        { p: [v1[0], v1[1], 0], q: [v1[0], v1[1], h], off: mul(out, 0.3), text: `h = ${fmt(h, 2)}`, lab: [0.3, 0, 0] },
      ]
    }
    case 'Square pyramid':
      return [
        { p: [-a / 2, -a / 2, 0], q: [a / 2, -a / 2, 0], off: [0, -0.32, 0], text: `a = ${fmt(a, 2)}` },
        { p: [0, 0, 0.01], q: [0, 0, h], off: [0, 0, 0], text: `h = ${fmt(h, 2)}`, lab: [0.3, 0, 0] },
        { p: [0, -a / 2, 0.01], q: [0, 0, h], off: [0, -0.18, 0.18 * (a / 2 / h)], text: `ℓ = ${fmt(Math.hypot(h, a / 2), 3)}`, lab: [0, -0.35, 0] },
      ]
    case 'Tetrahedron': {
      const base = regularPolygon(3, a)
      const H = a * Math.sqrt(2 / 3)
      return [
        { p: [base[0][0], base[0][1], 0], q: [base[1][0], base[1][1], 0], off: [0, -0.32, 0], text: `a = ${fmt(a, 2)}` },
        { p: [0, 0, 0.01], q: [0, 0, H], off: [0, 0, 0], text: `H = ${fmt(H, 3)}`, lab: [0.32, 0, 0] },
      ]
    }
    case 'Octahedron': {
      const R = a / Math.sqrt(3)
      const p0: P = [R * Math.cos(-Math.PI / 2), R * Math.sin(-Math.PI / 2), 0]
      const p1: P = [R * Math.cos(-Math.PI / 2 + (2 * Math.PI) / 3), R * Math.sin(-Math.PI / 2 + (2 * Math.PI) / 3), 0]
      const H = a * Math.sqrt(2 / 3)
      return [
        { p: p0, q: p1, off: mul(unit([p0[0] + p1[0], p0[1] + p1[1], 0]), 0.32), text: `a = ${fmt(a, 2)}` },
        { p: [0, 0, 0.01], q: [0, 0, H], off: [0, 0, 0], text: `face to face ${fmt(H, 3)}`, lab: [0.5, 0, 0] },
      ]
    }
    case 'Sphere':
      return [
        { p: [0, 0, r], q: [r * 0.7071, -r * 0.7071, r], off: [0, 0, 0], text: `r = ${fmt(r, 2)}`, lab: [0, 0, 0.18] },
        { p: [r, 0, 0], q: [r, 0, 2 * r], off: [0.35, 0, 0], text: `2r = ${fmt(2 * r, 2)}`, lab: [0.3, 0, 0] },
      ]
    case 'Cylinder':
      return [
        { p: [0, 0, h + 0.01], q: [r * 0.7071, -r * 0.7071, h + 0.01], off: [0, 0, 0], text: `r = ${fmt(r, 2)}`, lab: [0, 0, 0.2] },
        { p: [r, 0, 0], q: [r, 0, h], off: [0.35, 0, 0], text: `h = ${fmt(h, 2)}`, lab: [0.3, 0, 0] },
      ]
    case 'Cone': {
      const sl = Math.hypot(r, h)
      return [
        { p: [0, 0, 0.012], q: [r * 0.7071, -r * 0.7071, 0.012], off: [0, 0, 0], text: `r = ${fmt(r, 2)}`, lab: [0, -0.1, 0.18] },
        { p: [0, 0, 0.012], q: [0, 0, h], off: [0, 0, 0], text: `h = ${fmt(h, 2)}`, lab: [-0.35, 0, 0] },
        { p: [r, 0, 0], q: [0, 0, h], off: mul([h / sl, 0, r / sl], 0.25), text: `s = ${fmt(sl, 3)}`, lab: [0.3, 0, 0] },
      ]
    }
    case 'Torus': {
      const t = tube(d)
      return [
        { p: [0, 0, t], q: [r, 0, t], off: [0, 0, 0], text: `R = ${fmt(r, 2)}`, lab: [0, 0, 0.25 + t] },
        { p: [-r, 0, t], q: [-r, 0, 2 * t], off: [0, 0, 0], text: `r = ${fmt(t, 2)}`, lab: [-0.3, 0, 0.3] },
      ]
    }
  }
}
export function diagonalFor(s: SolidName, d: Dims) {
  if (s !== 'Cube' && s !== 'Cuboid') return null
  const B2 = s === 'Cube' ? d.a : d.b,
    H = s === 'Cube' ? d.a : d.h
  return { p: [-d.a / 2, -B2 / 2, 0] as P, q: [d.a / 2, B2 / 2, H] as P, text: `d = ${fmt(Math.hypot(d.a, B2, H), 3)}` }
}
export { apply }

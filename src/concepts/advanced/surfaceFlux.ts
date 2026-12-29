import * as THREE from 'three'
import { clamp01, ease, phase, sequence, stageIndex } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { texFallbackText as readableTeX } from '../../video/texText'
import { divergenceIntegral, exactFlux, fluxFields, makeSurfaces, quadratureFlux, riemann, type FluxField, type Surface, type Vec3 } from './lib/flux'
import { arrowGeometry, arrowMatrix, diverging, hidden, toScene } from './lib/scene'

export type SurfaceFluxData = {
  surface: number
  normals: number
  arrows: number
  focus: number
  focusIndex: number
  k: [number, number, number]
  gridLevel: number
  theorem: number
}

/** Closed-form flux through the lids that close each surface (outward from the region), or null. */
export function lidExact(surface: number, field: number, R: number): number | null {
  const pi = Math.PI,
    H = R
  const table: (number | null)[][] = [
    [0, -pi * R * R, 0, 0, null], // hemisphere: disk z = 0, normal −z
    [null, null, null, null, null], // plane: open patch, no lid
    [0, -pi * R * R, 0, 0, null], // paraboloid: disk z = 0, normal −z
    [pi * R * R * H, 0, pi * R * R * H, 0, null], // cylinder: bottom (z = 0) + top (z = H)
    [0, 0, 0, 0, 0], // sphere: already closed
  ]
  return table[surface]?.[field] ?? null
}

/** Patch chosen for the single-element close-up (faces the default camera). */
export function focusPatch(surface: Surface, nu: number, nv: number) {
  if (surface.short === 'plane') return Math.floor(nv * 0.3) * nu + Math.floor(nu * 0.6)
  const j = surface.short === 'cylinder' ? Math.floor(nv * 0.55) : Math.floor(nv * 0.42)
  return j * nu + Math.floor(nu * 0.9)
}

export function surfaceFluxModel(values: Values) {
  const R = values.R,
    tilt = values.tilt
  const si = values.surface | 0,
    fi = values.field | 0
  const surf = makeSurfaces(R, tilt)[si] ?? makeSurfaces(R, tilt)[0]
  const field = fluxFields[fi] ?? fluxFields[0]
  const n = values.n | 0
  const [nu, nv] = surf.counts(n)
  const levels = [1, 2, 4].map((m) => riemann(surf, field, nu * m, nv * m))
  const exact = exactFlux(si, fi, R, tilt)
  const reference = exact ?? quadratureFlux(surf, field, 32, 8)
  const refKind = exact === null ? 'numerical' : 'exact'
  const divInt = divergenceIntegral(surf, field)
  const lidX = lidExact(si, fi, R)
  const lidNum = surf.lids && surf.lids.length ? surf.lids.reduce((acc, l) => acc + quadratureFlux(l, field, 32, 8), 0) : surf.lids ? 0 : null
  const lid = lidX ?? lidNum
  const lidKind = lidX === null ? 'numerical' : 'exact'
  const N0 = levels[0].patches.length
  const focusIndex = focusPatch(surf, nu, nv)
  const fp = levels[0].patches[focusIndex]
  const isOpen = surf.lids === null
  const stages = sequence([
    {
      id: 'surface',
      label: 'The surface and its parameter grid',
      duration: 4,
      simple: `This is a ${surf.name.toLowerCase()}. The grid lines come from its two parameters, like latitude and longitude on a globe: they cut it into small curved patches.`,
      math: `r(${surf.uName}, ${surf.vName}) maps a rectangle of parameters onto the surface. The grid divides it into ${nu} × ${nv} = ${N0} patches (resolution n = ${n}).`,
      advanced: `Each patch has area ≈ |r_${surf.uName} × r_${surf.vName}| Δ${surf.uName} Δ${surf.vName}. The cross product of the two tangent vectors is perpendicular to the surface; its length is the local area-stretching factor of the parameterization.`,
      tex: `\\textcolor{${palette.blue}}{${surf.tex}}`,
    },
    {
      id: 'normals',
      label: 'Orientation: unit normals',
      duration: 4,
      simple: `Flux needs a direction for "through": the white arrows point ${surf.closed || surf.lids ? 'outward' : 'to the chosen side'} at every patch. Flow along them counts as positive, flow against them as negative.`,
      math: 'n̂ = (r_u × r_v)/|r_u × r_v| at each patch centre. Swapping the order of u and v would flip every normal and change the sign of the flux.',
      advanced: 'An orientable surface admits a continuous choice of unit normal. Closed surfaces are oriented outward by convention, which is the orientation the divergence theorem uses. (A Möbius strip has no such choice, so flux through it is undefined.)',
      tex: `\\hat{\\mathbf n} = \\textcolor{${palette.white}}{\\frac{\\mathbf r_u\\times\\mathbf r_v}{|\\mathbf r_u\\times\\mathbf r_v|}}`,
    },
    {
      id: 'field',
      label: 'The field passes through',
      duration: 4,
      simple: 'Arrows of the vector field cross the surface. Amber arrows go out through the surface (along n̂), blue arrows come in; arrows lying along the surface carry nothing through it.',
      math: `F = ${field.name.split('F = ')[1] ?? field.name}. At each point only the normal component F·n̂ moves fluid through the surface; the tangential part slides along it.`,
      advanced: 'Think of F as the velocity field of a fluid with unit density. The volume crossing a small patch per unit time is the volume of the slanted prism with base ΔA and slant F, which is (F·n̂) ΔA.',
      tex: `\\textcolor{${palette.amber}}{\\mathbf F} = ${field.tex}`,
    },
    {
      id: 'element',
      label: 'One surface element',
      duration: 5,
      view: 'patch',
      simple: 'Zoom in on one patch. Multiply how strongly the flow goes straight through it (F·n̂) by its area: that is the amount of flow through this small piece.',
      math: `At this patch F·n̂ = ${fmt(fp.Fn, 4)} and ΔA ≈ ${fmt(fp.dA, 4)}, so ΔΦ ≈ ${fmt(fp.flux, 5)}.`,
      advanced: `With the midpoint rule the patch contributes F(r(u_i, v_j))·(r_u × r_v) Δu Δv, sampled at the patch centre. Here dA = ${readableTeX(surf.dA)}.`,
      tex: `\\Delta\\Phi \\approx \\textcolor{${palette.amber}}{\\mathbf F}\\cdot\\textcolor{${palette.white}}{\\hat{\\mathbf n}}\\;\\textcolor{${palette.teal}}{\\Delta A}`,
    },
    {
      id: 'accumulate',
      label: 'Adding up the patches',
      duration: 9,
      simple: 'Now every patch lights up in turn, coloured by its contribution: warm for outward flow, blue for inward. The running total grows toward the total flux.',
      math: `Riemann sum Σ F·n̂ ΔA over ${N0} patches = ${fmt(levels[0].total, 5)}; ${exact === null ? 'reference value (high-resolution Gauss–Legendre quadrature, numerical)' : 'exact flux'} = ${fmt(reference, 6)}.`,
      advanced: 'The midpoint rule on a smooth parameterization has error O(Δu² + Δv²): halving the patch size cuts the error by about four. Colours show the flux density F·n̂ (independent of patch size); the readout shows each patch’s ΔΦ.',
      tex: `\\Phi \\approx \\textcolor{${palette.amber}}{\\sum_{i,j}} \\mathbf F(\\mathbf r_{ij})\\cdot\\hat{\\mathbf n}_{ij}\\,\\Delta A_{ij}`,
    },
    {
      id: 'refine',
      label: 'Refining the grid',
      duration: 7,
      simple: 'Cut every patch into four smaller ones, then again. The sum gets closer and closer to the true flux.',
      math: `Sums: ${levels.map((l) => `${l.nu}×${l.nv}: ${fmt(l.total, 5)}`).join(' · ')}. Target ${fmt(reference, 6)}.`,
      advanced: 'In the limit of vanishing patch size the Riemann sums converge to the surface integral ∬ F·n̂ dA = ∬ F(r(u,v))·(r_u × r_v) du dv, independent of the (orientation-preserving) parameterization chosen.',
      tex: `\\iint_S \\mathbf F\\cdot d\\mathbf S = \\textcolor{${palette.teal}}{\\lim_{\\Delta A\\to 0}}\\sum \\mathbf F\\cdot\\hat{\\mathbf n}\\,\\Delta A`,
    },
    {
      id: 'theorem',
      label: 'The divergence theorem',
      duration: 6,
      view: 'wide',
      simple: isOpen
        ? 'An open patch has no inside, so there is nothing to compare with. For the closed sphere (or a hemisphere plus its lid) the total outflow equals everything produced inside.'
        : surf.closed
          ? 'For a closed surface, the total outward flow equals the total amount of fluid produced inside: add up the divergence (the glowing sources) over the whole ball.'
          : 'Add the lid to close the surface. Outflow through the surface plus outflow through the lid equals everything produced inside the closed region.',
      math: isOpen
        ? 'The divergence theorem needs a closed surface bounding a solid region. Select the closed sphere, hemisphere, paraboloid or cylinder to see the comparison.'
        : `∭ div F dV = ${divInt === null ? '—' : fmt(divInt, 5)}. Lid flux = ${lid === null ? '—' : fmt(lid, 5)}. Hence surface flux = ${divInt === null || lid === null ? '—' : fmt(divInt - lid, 5)}, matching ${fmt(reference, 5)}.`,
      advanced: field.charge
        ? 'The point-charge field has div F = 0 everywhere except at q, where it is a delta of mass 4π: any closed surface enclosing q has flux 4π (Gauss’s law with ε₀-free units), regardless of its shape.'
        : 'Gauss–Ostrogradsky: ∯_∂V F·dS = ∭_V ∇·F dV for a C¹ field on a bounded region with piecewise smooth boundary, oriented outward. It turns a surface sum into a volume sum of local sources.',
      tex: `\\oint_{\\partial V}\\mathbf F\\cdot d\\mathbf S = \\iiint_V \\textcolor{${palette.amber}}{\\nabla\\cdot\\mathbf F}\\,dV,\\quad \\nabla\\cdot\\mathbf F = ${field.divTex}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const kAt = (t: number) => (t < S.accumulate.start ? 0 : Math.round(N0 * phase(t, S.accumulate.start + 0.3, S.accumulate.end - 0.8) ** 1.4))
  const r0 = S.refine.start
  const k1At = (t: number) => Math.round(levels[1].patches.length * ease.inOut(phase(t, r0 + 0.5, r0 + 2.5)))
  const k2At = (t: number) => Math.round(levels[2].patches.length * ease.inOut(phase(t, r0 + 3.6, r0 + 5.6)))
  const activeLevel = (t: number) => (t < r0 + 0.5 ? 0 : t < r0 + 3.6 ? 1 : 2)
  // Error of the midpoint sum on a log scale, against the O(n⁻²) rate.
  const convergence: [number, number][] = []
  const rate: [number, number][] = []
  for (const m of [2, 3, 4, 6, 8, 11, 16, 23, 32, 45, 64]) {
    const [a, b] = surf.counts(m)
    const err = Math.max(1e-16, Math.abs(riemann(surf, field, a, b).total - reference))
    convergence.push([Math.log2(m), Math.log10(err)])
    rate.push([Math.log2(m), convergence[0][1] - 2 * Math.log10(m / 2)])
  }
  return {
    duration: S.theorem.end,
    stages,
    charts: [
      {
        title: 'Running Riemann sum',
        xLabel: 'patches',
        x: (t: number) => kAt(t),
        series: [
          { label: 'Σ ΔΦ', color: palette.amber, points: levels[0].prefix.map((v, i) => [i, v] as [number, number]).filter((_, i, a) => a.length < 400 || i % Math.ceil(a.length / 400) === 0 || i === a.length - 1) },
          { label: refKind === 'exact' ? 'exact Φ' : 'reference Φ', color: palette.teal, points: [[0, reference], [N0, reference]] as [number, number][] },
        ],
      },
      {
        title: 'log₁₀ |Riemann sum − Φ|',
        xLabel: 'log₂ n',
        x: (t: number) => Math.log2(t < r0 ? n : n * 2 ** activeLevel(t)),
        series: [
          { label: 'midpoint-sum error', color: palette.amber, points: convergence },
          { label: 'slope −2 (error ∝ 1/n²)', color: palette.steel, points: rate },
        ],
      },
    ],
    at(t: number) {
      const k = kAt(t)
      const L = activeLevel(t)
      const inRefine = t >= r0 && t < S.theorem.start
      const lvl = inRefine ? levels[L] : levels[0]
      const kk = inRefine ? (L === 0 ? N0 : L === 1 ? k1At(t) : k2At(t)) : k
      const running = lvl.prefix[kk]
      const cur = t >= S.accumulate.start && t < S.refine.start && k > 0 ? levels[0].patches[k - 1] : t >= S.element.start && t < S.accumulate.start ? fp : null
      const stage = stages[stageIndex(stages, t)].id
      const values: Readout[] = [
        { label: 'Surface', value: surf.name, kind: 'model' },
        { label: 'Field', value: field.name, kind: 'model' },
        { label: 'Patches counted', value: `${t >= S.accumulate.start ? kk : 0} of ${lvl.patches.length} (${lvl.nu}×${lvl.nv})`, kind: 'model' },
      ]
      if (cur) {
        values.push(
          { label: 'Patch F·n̂ (centre)', value: cur.Fn, kind: 'exact', digits: 4 },
          { label: 'Patch ΔA ≈ |r_u×r_v|ΔuΔv', value: cur.dA, kind: 'numerical', digits: 5 },
          { label: 'Patch ΔΦ ≈ F·n̂ ΔA', value: cur.flux, kind: 'numerical', digits: 5, emphasis: stage === 'element' },
        )
      }
      values.push(
        { label: 'Running Riemann sum', value: t >= S.accumulate.start ? running : 0, kind: 'numerical', digits: 6, emphasis: stage === 'accumulate' || stage === 'refine' },
        { label: refKind === 'exact' ? 'Exact flux Φ' : 'Reference Φ (quadrature)', value: reference, kind: refKind, digits: 6 },
        { label: '|sum − Φ|', value: Math.abs((t >= S.accumulate.start ? running : 0) - reference), kind: 'numerical', digits: 6 },
      )
      if (t >= S.theorem.start && !isOpen) {
        values.push(
          { label: '∭ div F dV', value: divInt ?? NaN, kind: 'exact', digits: 6, emphasis: true },
          { label: surf.closed ? 'Lid flux (closed: none)' : 'Lid flux', value: lid ?? NaN, kind: lidKind, digits: 6 },
          { label: 'Φ = ∭ div F dV − lid', value: divInt === null || lid === null ? NaN : divInt - lid, kind: lidKind === 'exact' ? 'exact' : 'numerical', digits: 6 },
        )
      }
      let tex = `\\Phi = \\iint_S \\mathbf F\\cdot\\hat{\\mathbf n}\\,dA ${refKind === 'exact' ? '=' : '\\approx'} ${tn(reference, 5)}`
      let note = `${surf.name}, ${field.name}. ${N0} patches at resolution n = ${n}.`
      if (stage === 'normals') note = 'White arrows are unit normals at the patch centres: they fix which way counts as "through".'
      if (stage === 'field') note = 'Amber arrows leave through the surface (F·n̂ > 0), blue arrows enter (F·n̂ < 0).'
      if (cur && stage === 'element') {
        tex = `\\Delta\\Phi \\approx ${tn(cur.Fn, 4)} \\times ${tn(cur.dA, 4)} = ${tn(cur.flux, 5)}`
        note = `This patch: F·n̂ = ${fmt(cur.Fn, 3)} (${cur.Fn > 1e-9 ? 'outward' : cur.Fn < -1e-9 ? 'inward' : 'tangential'}), area ${fmt(cur.dA, 4)}, contribution ${fmt(cur.flux, 5)}.`
      }
      if (stage === 'accumulate') {
        tex = `\\sum_{${kk}\\ \\text{patches}} \\mathbf F\\cdot\\hat{\\mathbf n}\\,\\Delta A = ${tn(running, 5)} \\;\\to\\; ${tn(reference, 5)}`
        note = cur ? `Patch ${kk} of ${N0}: ΔΦ = ${fmt(cur.flux, 5)}; running sum ${fmt(running, 5)}.` : 'Patches light up one by one; the running sum accumulates their contributions.'
      }
      if (stage === 'refine') {
        tex = `S_{${lvl.nu}\\times${lvl.nv}} = ${tn(running, 6)},\\quad |S-\\Phi| = ${tn(Math.abs(running - reference), 6)}`
        note = `${lvl.nu} × ${lvl.nv} patches: sum ${fmt(running, 6)}; error ${fmt(Math.abs(running - reference), 6)} (${refKind === 'exact' ? 'vs exact' : 'vs numerical reference'}).`
      }
      if (stage === 'theorem') {
        if (isOpen) {
          note = 'A plane patch is open: it bounds no solid region, so the divergence theorem does not apply to it.'
        } else {
          tex = `${tn(reference, 4)} ${surf.closed ? '' : `+ (${tn(lid ?? NaN, 4)})`} = ${tn(divInt ?? NaN, 4)} = \\iiint_V \\nabla\\cdot\\mathbf F\\,dV`
          note = field.charge
            ? `div F = 0 away from q, but q lies inside: the closed surface carries 4π of flux (Gauss’s law).`
            : `div F = ${field.divTex} everywhere inside; volume ${fmt(surf.volume ?? 0, 4)} ⇒ ∭ div F dV = ${fmt(divInt ?? 0, 5)}.`
        }
      }
      const data: SurfaceFluxData = {
        surface: ease.out(phase(t, 0, 1.4)),
        normals: t < S.accumulate.start ? ease.out(phase(t, S.normals.start, S.normals.start + 1.6)) : 0,
        arrows: t < S.accumulate.start ? ease.out(phase(t, S.field.start, S.field.start + 1.4)) : stage === 'theorem' ? 0.7 : 0,
        focus: stage === 'element' ? ease.out(phase(t, S.element.start, S.element.start + 0.6)) : 0,
        focusIndex: stage === 'element' ? focusIndex : k - 1,
        k: [t >= r0 ? N0 : k, t >= r0 ? k1At(t) : 0, t >= r0 ? k2At(t) : 0],
        gridLevel: t >= r0 && t < S.theorem.start ? L : 0,
        theorem: ease.out(phase(t, S.theorem.start, S.theorem.start + 1.2)),
      }
      return { values, tex, note, data }
    },
  }
}

export const surfaceFlux: Concept<SurfaceFluxData> = {
  id: 'surface-flux',
  title: 'Flux through a surface',
  category: 'Multivariable Mathematics',
  difficulty: 'Advanced',
  dimension: '3D',
  kind: 'Accumulation',
  objective: 'Build the surface integral ∬ F·n̂ dA as a sum over small oriented patches, watch the Riemann sum converge, and connect it to the divergence theorem.',
  summary: 'A parameterized surface is cut into patches that light up with their normals and flux contributions; the running sum converges to the exact (or high-resolution numerical) flux and matches ∭ div F dV.',
  formula: '\\Phi = \\iint_S \\mathbf F\\cdot\\hat{\\mathbf n}\\,dA = \\iint_D \\mathbf F(\\mathbf r(u,v))\\cdot(\\mathbf r_u\\times\\mathbf r_v)\\,du\\,dv',
  expected: [
    'F = (x, y, z) through the unit sphere has flux 4π = ∭ 3 dV; through a hemisphere of radius R it is 2πR³.',
    'Each patch is coloured by the sign of F·n̂; the running sum ends at the full midpoint Riemann sum.',
    'Riemann sums approach the exact flux as the grid is refined (error roughly ÷4 per halving).',
    'Surface flux + lid flux = ∭ div F dV for every closable surface.',
  ],
  related: ['vector-field', 'gradient', 'riemann'],
  keywords: ['flux', 'surface integral', 'divergence theorem', 'gauss', 'normal vector', 'parametric surface', 'riemann sum', 'vector field', 'divergence', 'gauss law', 'point charge', 'hemisphere', 'sphere', 'paraboloid', 'cylinder', 'orientation'],
  params: [
    { key: 'surface', label: 'Surface', min: 0, max: 4, step: 1, value: 0, options: ['Hemisphere', 'Tilted plane patch', 'Paraboloid cap', 'Cylinder side', 'Closed sphere'], group: 'Surface' },
    { key: 'R', label: 'Size R', min: 0.8, max: 2, step: 0.05, value: 1.4, group: 'Surface' },
    { key: 'tilt', label: 'Plane tilt α', min: 0, max: 60, step: 1, value: 25, unit: '°', group: 'Surface' },
    { key: 'n', label: 'Grid resolution n', min: 3, max: 16, step: 1, value: 7, group: 'Surface' },
    { key: 'field', label: 'Vector field', min: 0, max: 4, step: 1, value: 0, options: fluxFields.map((f) => f.name), group: 'Field' },
  ],
  views: {
    default: { position: [5.2, 4.3, 6.6], target: [0, 1.15, 0] },
    patch: { position: [3.6, 3.0, 4.6], target: [0.5, 1.2, 0.3] },
    wide: { position: [6.4, 5.6, 8.2], target: [0, 1.4, 0] },
    top: { position: [0.01, 9.5, 1.2], target: [0, 0.8, 0] },
  },
  environment: { ground: 0, radius: 6 },
  rebuild: ['surface', 'R', 'tilt', 'n', 'field'],
  model: surfaceFluxModel,
  scene(kit, values) {
    const R = values.R
    const si = values.surface | 0
    const surf = makeSurfaces(R, values.tilt)[si] ?? makeSurfaces(R, values.tilt)[0]
    const field: FluxField = fluxFields[values.field | 0] ?? fluxFields[0]
    const [nu, nv] = surf.counts(values.n | 0)
    const levels = [1, 2, 4].map((m) => riemann(surf, field, nu * m, nv * m))
    const lift = surf.short === 'sphere' ? R + 0.45 : 0.12
    const world = kit.add(new THREE.Group())
    world.position.y = lift
    const tmp = new THREE.Vector3()
    const Sx = (p: Vec3, out = new THREE.Vector3()) => toScene(out, p[0], p[1], p[2])

    // Pedestal / stand.
    const metal = kit.mat.metal('#3a424e', 0.4)
    if (surf.short === 'sphere') {
      const stand = kit.mesh(new THREE.CylinderGeometry(0.05, 0.05, lift - R + 0.02, 16), metal)
      stand.position.y = (lift - R) / 2
      const base = kit.mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.12, 40), metal)
      base.position.y = 0.06
    } else {
      const base = kit.mesh(new THREE.CylinderGeometry(R + 0.4, R + 0.48, 0.11, 72), kit.mat.metal('#2a313b', 0.5))
      base.position.y = 0.055
    }
    const axes = kit.axes({ x: [-R - 0.6, R + 0.9], y: [-R - 0.6, R + 0.9], z: [surf.short === 'sphere' ? -R - 0.3 : 0, R + 0.9], math: true, radius: 0.011 })
    world.add(axes)

    // The surface with a parameter grid aligned with the level-0 patches.
    const du0 = (surf.u[1] - surf.u[0]) / nu,
      dv0 = (surf.v[1] - surf.v[0]) / nv
    const res = (k: number) => Math.min(kit.high ? 160 : 80, Math.max(24, k * 6))
    const surface = kit.surface(
      (u, v) => {
        const p = surf.r(u, v)
        return [p[0], p[2], -p[1]]
      },
      { u: surf.u, v: surf.v, nu: res(nu), nv: res(nv), opacity: 0.42, grid: 1, color: () => '#8fb3ea', gridCoord: (u, v) => [(u - surf.u[0]) / du0, (v - surf.v[0]) / dv0] },
      world,
    )
    surface.mesh.name = 'surface'
    surface.mesh.castShadow = false
    const surfMat = surface.material
    const gridUniforms = surfMat.userData.grid as { gridScale: { value: number }; gridStrength: { value: number } }
    gridUniforms.gridStrength.value = 0.7
    kit.inspect(surface.mesh, () => ({ name: surf.name, lines: [`${surf.uName} ∈ [${fmt(surf.u[0], 2)}, ${fmt(surf.u[1], 2)}], ${surf.vName} ∈ [${fmt(surf.v[0], 2)}, ${fmt(surf.v[1], 2)}]`, `${nu} × ${nv} patches at level 0`] }))

    // Patch meshes, one per refinement level (non-indexed tiles slightly above the surface).
    const fnScale = (() => {
      const a = levels[2].patches.map((p) => Math.abs(p.Fn)).sort((x, y) => x - y)
      return Math.max(1e-6, a[Math.floor(a.length * 0.92)] ?? 1)
    })()
    const unitN = (u: number, v: number, fallback: Vec3): Vec3 => {
      const N = surf.N(u, v)
      const m = Math.hypot(...N)
      return m > 1e-9 ? [N[0] / m, N[1] / m, N[2] / m] : fallback
    }
    const col = new THREE.Color()
    const patchMeshes = levels.map((lvl, L) => {
      const sub = surf.short === 'plane' ? 1 : [4, 2, 1][L]
      const per = sub * sub * 6
      const pos = new Float32Array(lvl.patches.length * per * 3)
      const cols = new Float32Array(lvl.patches.length * per * 3)
      const off = 0.006 + 0.007 * L
      let o = 0
      for (const p of lvl.patches) {
        diverging(p.Fn / fnScale, col)
        const g = 0.07
        const ua = p.u - p.du / 2 + g * p.du,
          ub = p.u + p.du / 2 - g * p.du
        const va = p.v - p.dv / 2 + g * p.dv,
          vb = p.v + p.dv / 2 - g * p.dv
        const corner = (a: number, b: number) => {
          const u = ua + ((ub - ua) * a) / sub,
            v = va + ((vb - va) * b) / sub
          const q = surf.r(u, v),
            nn = unitN(u, v, p.n)
          return [q[0] + nn[0] * off, q[2] + nn[2] * off, -(q[1] + nn[1] * off)]
        }
        for (let a = 0; a < sub; a++)
          for (let b = 0; b < sub; b++) {
            const c00 = corner(a, b),
              c10 = corner(a + 1, b),
              c01 = corner(a, b + 1),
              c11 = corner(a + 1, b + 1)
            for (const c of [c00, c10, c11, c00, c11, c01]) {
              pos.set(c, o * 3)
              cols.set([col.r, col.g, col.b], o * 3)
              o++
            }
          }
      }
      const geom = new THREE.BufferGeometry()
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geom.setAttribute('color', new THREE.BufferAttribute(cols, 3))
      geom.computeVertexNormals()
      const mat = kit.mat.fresh('#ffffff', { vertexColors: true, roughness: 0.42, clearcoat: 0.6, side: THREE.DoubleSide, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.06, transparent: true })
      const mesh = kit.mesh(geom, mat, world)
      mesh.name = `patches${L}`
      mesh.castShadow = false
      return { mesh, mat, per, count: lvl.patches.length }
    })

    // Unit normals and field arrows at the level-0 patch centres.
    const P0 = levels[0].patches
    const scale = Math.max(0.75, R / 1.4)
    const geomArrow = arrowGeometry(kit, kit.high ? 10 : 6)
    const normals = kit.instanced(geomArrow, kit.mat.plastic('#eef1f6', 0.3), P0.length, world)
    normals.name = 'normals'
    const stride = Math.max(1, Math.ceil(P0.length / 170))
    const fieldIdx = P0.map((_, i) => i).filter((i) => i % stride === 0)
    const fieldArrows = kit.instanced(geomArrow, kit.mat.fresh('#ffffff', { roughness: 0.35, clearcoat: 0.4 }), fieldIdx.length, world)
    fieldArrows.name = 'fieldArrows'
    const mags = fieldIdx.map((i) => Math.hypot(...field.F(...P0[i].p)))
    const fRef = Math.max(1e-6, [...mags].sort((a, b) => a - b)[Math.floor(mags.length / 2)] ?? 1)
    fieldIdx.forEach((i, k) => fieldArrows.setColorAt(k, diverging(Math.sign(P0[i].Fn) * Math.min(1, 0.35 + Math.abs(P0[i].Fn) / fnScale), col)))
    // Point charge marker.
    const charge = kit.sphere(0.07, kit.mat.glow('#fff1a8'), world)
    charge.name = 'charge'
    charge.visible = !!field.charge
    if (field.charge) Sx(field.charge, charge.position)
    const qLabel = kit.label('q', { kind: 'label', parent: world })
    qLabel.show(!!field.charge)
    if (field.charge) qLabel.at(Sx(field.charge).add(new THREE.Vector3(0.12, 0.14, 0)))

    // Close-up of one patch: outline, F, n̂.
    const outline = kit.line(palette.white, 2.6, { parent: world })
    const fArrow = kit.arrow(kit.mat.plastic(palette.amber, 0.25), { radius: 0.022, head: 0.13 }, world)
    const nArrow = kit.arrow(kit.mat.plastic(palette.white, 0.25), { radius: 0.02, head: 0.12 }, world)
    fArrow.group.name = 'focusF'
    nArrow.group.name = 'focusN'
    const fLabel = kit.label('F', { kind: 'label', parent: world })
    const nLabel = kit.label('n̂', { kind: 'label', parent: world })
    const aLabel = kit.label('', { kind: 'value', parent: world })
    const sumLabel = kit.label('', { kind: 'value' })

    // Divergence theorem: lids and interior sources.
    const lids = (surf.lids ?? []).map((l) => {
      const s = kit.surface(
        (u, v) => {
          const p = l.r(u, v)
          return [p[0], p[2] + (l.N(1, 1)[2] < 0 ? -0.004 : 0.004), -p[1]]
        },
        { u: l.u, v: l.v, nu: 48, nv: 12, opacity: 0.4, grid: 0, color: () => palette.teal },
        world,
      )
      s.mesh.castShadow = false
      s.mesh.name = 'lid'
      return s
    })
    const sources: THREE.Vector3[] = []
    const divVal = field.charge ? 0 : field.div(0, 0, 0)
    if (surf.volume !== null && Math.abs(divVal) > 1e-9) {
      const h = R / 3.4
      for (let x = -R; x <= R + 1e-9; x += h)
        for (let y = -R; y <= R + 1e-9; y += h)
          for (let z = -R; z <= R + 1e-9; z += h) {
            const p: Vec3 = [x + h * 0.25, y + h * 0.15, z + h * 0.35]
            if (surf.contains(p)) sources.push(Sx(p))
          }
    }
    const dots = kit.instanced('sphere', kit.mat.glow(divVal >= 0 ? palette.amber : palette.blue, 0.9), Math.max(1, sources.length), world)
    dots.name = 'sources'
    const m4 = new THREE.Matrix4()
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      nvec = new THREE.Vector3()

    return {
      update({ data }, _v, opts) {
        surface.mesh.visible = data.surface > 0
        surfMat.opacity = 0.42 * data.surface
        gridUniforms.gridScale.value = 2 ** data.gridLevel
        axes.visible = opts.helpers

        // Patch tiles (draw ranges are pure functions of the lit counts).
        patchMeshes.forEach((pm, L) => {
          const k = data.k[L]
          pm.mesh.visible = k > 0
          pm.mesh.geometry.setDrawRange(0, k * pm.per)
          // Fade the tiles in the theorem stage so the interior sources show through.
          pm.mat.opacity = 1 - 0.74 * data.theorem
          pm.mat.depthWrite = data.theorem < 0.05
        })

        // Normals grow in the normals stage and give way to the field arrows; during accumulation only lit patches keep one.
        const lit = data.k[0]
        const nScale = data.normals > 0 ? data.normals * (1 - data.arrows) : 0.75
        const nShow = data.normals > 0 ? (nScale > 0.02 ? P0.length : 0) : data.k[1] > 0 ? 0 : lit
        P0.forEach((p, i) => {
          if (i >= nShow) return normals.setMatrixAt(i, hidden)
          const len = 0.3 * scale * nScale
          Sx(p.p, a)
          nvec.set(p.n[0], p.n[2], -p.n[1])
          b.copy(a).addScaledVector(nvec, len)
          normals.setMatrixAt(i, arrowMatrix(m4, a, b, 0.022 * scale))
        })
        normals.count = P0.length
        normals.instanceMatrix.needsUpdate = true
        normals.visible = nShow > 0

        // Field arrows centred on the surface so they visibly pass through it.
        fieldArrows.visible = data.arrows > 0
        fieldIdx.forEach((i, k) => {
          const p = P0[i]
          const F = field.F(...p.p)
          const m = Math.hypot(...F)
          if (m < 1e-9 || data.arrows <= 0) return fieldArrows.setMatrixAt(k, hidden)
          const len = 0.55 * scale * Math.tanh(m / fRef) * data.arrows
          nvec.set(F[0] / m, F[2] / m, -F[1] / m)
          Sx(p.p, a).addScaledVector(nvec, -len * 0.45)
          b.copy(a).addScaledVector(nvec, len)
          fieldArrows.setMatrixAt(k, arrowMatrix(m4, a, b, 0.026 * scale))
        })
        fieldArrows.count = fieldIdx.length
        fieldArrows.instanceMatrix.needsUpdate = true

        // Current patch highlight.
        const fp = data.focusIndex >= 0 && data.k[1] === 0 && (data.focus > 0 || data.k[0] > 0) ? P0[data.focusIndex] : null
        if (fp) {
          const pts: THREE.Vector3[] = []
          const ua = fp.u - fp.du / 2,
            ub = fp.u + fp.du / 2,
            va = fp.v - fp.dv / 2,
            vb = fp.v + fp.dv / 2
          const ring: [number, number][] = []
          const m = 8
          for (let s = 0; s <= m; s++) ring.push([ua + ((ub - ua) * s) / m, va])
          for (let s = 1; s <= m; s++) ring.push([ub, va + ((vb - va) * s) / m])
          for (let s = 1; s <= m; s++) ring.push([ub - ((ub - ua) * s) / m, vb])
          for (let s = 1; s <= m; s++) ring.push([ua, vb - ((vb - va) * s) / m])
          for (const [u, v] of ring) {
            const q = surf.r(u, v),
              nn = unitN(u, v, fp.n)
            pts.push(new THREE.Vector3(q[0] + nn[0] * 0.03, q[2] + nn[2] * 0.03, -(q[1] + nn[1] * 0.03)))
          }
          outline.set(pts)
        } else outline.set([])
        const showVec = !!fp && data.focus > 0
        fArrow.group.visible = nArrow.group.visible = showVec
        fLabel.show(showVec)
        nLabel.show(showVec)
        aLabel.show(!!fp)
        if (fp) {
          Sx(fp.p, a)
          nvec.set(fp.n[0], fp.n[2], -fp.n[1])
          aLabel.set(`ΔΦ = ${fmt(fp.flux, 4)}`).at(tmp.copy(a).addScaledVector(nvec, 0.5 * scale + 0.15))
          if (showVec) {
            nArrow.set(a, b.copy(a).addScaledVector(nvec, 0.75 * scale * data.focus))
            nLabel.at(b.clone().addScaledVector(nvec, 0.12))
            const F = field.F(...fp.p)
            const fm = Math.hypot(...F)
            const len = 0.9 * scale * Math.tanh(fm / fRef) * data.focus
            if (fm > 1e-9) {
              const dir = new THREE.Vector3(F[0] / fm, F[2] / fm, -F[1] / fm)
              fArrow.set(a, b.copy(a).addScaledVector(dir, len))
              fLabel.at(b.clone().addScaledVector(dir, 0.14))
            } else fArrow.group.visible = false
          }
        }
        const running = data.k[2] > 0 ? levels[2].prefix[data.k[2]] : data.k[1] > 0 ? levels[1].prefix[data.k[1]] : levels[0].prefix[data.k[0]]
        sumLabel
          .show(data.k[0] > 0)
          .set(`Σ ΔΦ = ${fmt(running, 4)}`)
          .at(new THREE.Vector3(R + 0.9, lift + (surf.short === 'sphere' ? R : R * 0.8) + 0.3, 0))

        // Theorem stage.
        for (const l of lids) {
          l.mesh.visible = data.theorem > 0
          l.material.opacity = 0.42 * data.theorem
        }
        dots.visible = data.theorem > 0 && sources.length > 0
        sources.forEach((p, i) => dots.setMatrixAt(i, m4.compose(p, new THREE.Quaternion(), new THREE.Vector3().setScalar(0.045 * scale * clamp01(data.theorem * 1.4 - (i % 7) * 0.05)))))
        dots.count = sources.length
        dots.instanceMatrix.needsUpdate = true
        charge.scale.setScalar(data.theorem > 0 ? 0.07 * (1 + 0.8 * data.theorem) : 0.07)
      },
    }
  },
}

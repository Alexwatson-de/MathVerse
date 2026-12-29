// Parametric surfaces, fields and flux integrals for the surface-flux concept.
// Mathematical coordinates (z up). Pure functions, no Three.js.
import { integrate2 } from './stats'

export type Vec3 = [number, number, number]

export type Surface = {
  name: string
  short: string
  closed: boolean
  u: [number, number]
  v: [number, number]
  uName: string
  vName: string
  r: (u: number, v: number) => Vec3
  /** Normal vector N = ±(r_u × r_v), oriented outward/upward; |N| du dv = dA. */
  N: (u: number, v: number) => Vec3
  /** Patch counts (along u, along v) for a resolution n. */
  counts: (n: number) => [number, number]
  /** Surfaces that close the region with this one (outward oriented); null if not closable. */
  lids: Surface[] | null
  /** Volume of the enclosed region (closed or closed by lids). */
  volume: number | null
  contains: (p: Vec3) => boolean
  tex: string
  dA: string
}

export type FluxField = {
  name: string
  short: string
  tex: string
  F: (x: number, y: number, z: number) => Vec3
  div: (x: number, y: number, z: number) => number
  divTex: string
  /** Point source location (div is a delta of mass 4π there). */
  charge?: Vec3
}

export const CHARGE: Vec3 = [0.3, 0.2, 0.35]

export const fluxFields: FluxField[] = [
  { name: 'Radial F = (x, y, z)', short: 'radial', tex: '(x,\\ y,\\ z)', F: (x, y, z) => [x, y, z], div: () => 3, divTex: '3' },
  { name: 'Uniform F = (0, 0, 1)', short: 'uniform', tex: '(0,\\ 0,\\ 1)', F: () => [0, 0, 1], div: () => 0, divTex: '0' },
  { name: 'Vertical stretch F = (0, 0, z)', short: 'stretch', tex: '(0,\\ 0,\\ z)', F: (_x, _y, z) => [0, 0, z], div: () => 1, divTex: '1' },
  { name: 'Swirl F = (−y, x, 0)', short: 'swirl', tex: '(-y,\\ x,\\ 0)', F: (x, y) => [-y, x, 0], div: () => 0, divTex: '0' },
  {
    name: 'Point charge F = (r − q)/|r − q|³',
    short: 'charge',
    tex: '\\frac{\\mathbf r-\\mathbf q}{|\\mathbf r-\\mathbf q|^3}',
    F: (x, y, z) => {
      const dx = x - CHARGE[0],
        dy = y - CHARGE[1],
        dz = z - CHARGE[2]
      const r3 = Math.max(1e-9, (dx * dx + dy * dy + dz * dz) ** 1.5)
      return [dx / r3, dy / r3, dz / r3]
    },
    div: () => 0,
    divTex: '4\\pi\\,\\delta(\\mathbf r-\\mathbf q)',
    charge: CHARGE,
  },
]

const TWO_PI = 2 * Math.PI

function disk(R: number, z0: number, up: boolean): Surface {
  return {
    name: up ? 'Top disk' : 'Bottom disk',
    short: 'disk',
    closed: false,
    u: [0, TWO_PI],
    v: [0, R],
    uName: 'θ',
    vName: 'ρ',
    r: (u, v) => [v * Math.cos(u), v * Math.sin(u), z0],
    N: (_u, v) => [0, 0, up ? v : -v],
    counts: (n) => [2 * n, n],
    lids: null,
    volume: null,
    contains: () => false,
    tex: '',
    dA: 'ρ\\,dρ\\,dθ',
  }
}

/** The surface family for a size R and plane tilt (degrees). */
export function makeSurfaces(R: number, tiltDeg: number): Surface[] {
  const al = (tiltDeg * Math.PI) / 180
  const ca = Math.cos(al),
    sa = Math.sin(al)
  const a = 0.85 * R,
    cz = 0.6
  const H = R
  const ball = (p: Vec3) => p[0] ** 2 + p[1] ** 2 + p[2] ** 2 < R * R
  return [
    {
      name: 'Hemisphere',
      short: 'hemisphere',
      closed: false,
      u: [0, TWO_PI],
      v: [0, Math.PI / 2],
      uName: 'θ',
      vName: 'φ',
      r: (u, v) => [R * Math.sin(v) * Math.cos(u), R * Math.sin(v) * Math.sin(u), R * Math.cos(v)],
      N: (u, v) => {
        const k = R * R * Math.sin(v)
        return [k * Math.sin(v) * Math.cos(u), k * Math.sin(v) * Math.sin(u), k * Math.cos(v)]
      },
      counts: (n) => [2 * n, n],
      lids: [disk(R, 0, false)],
      volume: (2 / 3) * Math.PI * R ** 3,
      contains: (p) => p[2] > 0 && ball(p),
      tex: `\\mathbf r(\\theta,\\varphi) = ${fmtR(R)}(\\sin\\varphi\\cos\\theta,\\ \\sin\\varphi\\sin\\theta,\\ \\cos\\varphi)`,
      dA: 'R^2\\sin\\varphi\\,d\\varphi\\,d\\theta',
    },
    {
      name: 'Tilted plane patch',
      short: 'plane',
      closed: false,
      u: [-a, a],
      v: [-a, a],
      uName: 'u',
      vName: 'v',
      r: (u, v) => [u * ca, v, cz + u * sa],
      N: () => [-sa, 0, ca],
      counts: (n) => [n, n],
      lids: null,
      volume: null,
      contains: () => false,
      tex: `\\mathbf r(u,v) = (u\\cos\\alpha,\\ v,\\ ${cz} + u\\sin\\alpha)`,
      dA: 'du\\,dv',
    },
    {
      name: 'Paraboloid cap',
      short: 'paraboloid',
      closed: false,
      u: [0, TWO_PI],
      v: [0, R],
      uName: 'θ',
      vName: 'ρ',
      r: (u, v) => [v * Math.cos(u), v * Math.sin(u), H * (1 - (v * v) / (R * R))],
      N: (u, v) => {
        const k = (2 * H * v * v) / (R * R)
        return [k * Math.cos(u), k * Math.sin(u), v]
      },
      counts: (n) => [2 * n, n],
      lids: [disk(R, 0, false)],
      volume: (Math.PI * H * R * R) / 2,
      contains: (p) => p[2] > 0 && p[2] < H * (1 - (p[0] ** 2 + p[1] ** 2) / (R * R)),
      tex: `\\mathbf r(\\theta,\\rho) = (\\rho\\cos\\theta,\\ \\rho\\sin\\theta,\\ ${fmtR(H)}(1-\\rho^2/${fmtR(R * R)}))`,
      dA: '|\\mathbf r_\\rho\\times\\mathbf r_\\theta|\\,d\\rho\\,d\\theta',
    },
    {
      name: 'Cylinder side',
      short: 'cylinder',
      closed: false,
      u: [0, TWO_PI],
      v: [0, H],
      uName: 'θ',
      vName: 'z',
      r: (u, v) => [R * Math.cos(u), R * Math.sin(u), v],
      N: (u) => [R * Math.cos(u), R * Math.sin(u), 0],
      counts: (n) => [2 * n, n],
      lids: [disk(R, 0, false), disk(R, H, true)],
      volume: Math.PI * R * R * H,
      contains: (p) => p[0] ** 2 + p[1] ** 2 < R * R && p[2] > 0 && p[2] < H,
      tex: `\\mathbf r(\\theta,z) = (${fmtR(R)}\\cos\\theta,\\ ${fmtR(R)}\\sin\\theta,\\ z)`,
      dA: 'R\\,d\\theta\\,dz',
    },
    {
      name: 'Closed sphere',
      short: 'sphere',
      closed: true,
      u: [0, TWO_PI],
      v: [0, Math.PI],
      uName: 'θ',
      vName: 'φ',
      r: (u, v) => [R * Math.sin(v) * Math.cos(u), R * Math.sin(v) * Math.sin(u), R * Math.cos(v)],
      N: (u, v) => {
        const k = R * R * Math.sin(v)
        return [k * Math.sin(v) * Math.cos(u), k * Math.sin(v) * Math.sin(u), k * Math.cos(v)]
      },
      counts: (n) => [2 * n, n],
      lids: [],
      volume: (4 / 3) * Math.PI * R ** 3,
      contains: ball,
      tex: `\\mathbf r(\\theta,\\varphi) = ${fmtR(R)}(\\sin\\varphi\\cos\\theta,\\ \\sin\\varphi\\sin\\theta,\\ \\cos\\varphi)`,
      dA: 'R^2\\sin\\varphi\\,d\\varphi\\,d\\theta',
    },
  ]
}
function fmtR(x: number) {
  return (+x.toFixed(3)).toString()
}

/**
 * Closed-form flux of field f through surface s (outward), or null when none is used
 * (point charge through an open surface, which is evaluated numerically instead).
 */
export function exactFlux(surface: number, field: number, R: number, tiltDeg: number): number | null {
  const al = (tiltDeg * Math.PI) / 180
  const a = 0.85 * R,
    cz = 0.6,
    area = 4 * a * a,
    H = R,
    pi = Math.PI
  const table: (number | null)[][] = [
    // radial, uniform, stretch, swirl, charge
    [2 * pi * R ** 3, pi * R * R, (2 * pi * R ** 3) / 3, 0, null], // hemisphere
    [cz * Math.cos(al) * area, Math.cos(al) * area, cz * Math.cos(al) * area, 0, null], // plane
    [1.5 * pi * H * R * R, pi * R * R, (pi * H * R * R) / 2, 0, null], // paraboloid cap
    [2 * pi * R * R * H, 0, 0, 0, null], // cylinder side
    [4 * pi * R ** 3, 0, (4 / 3) * pi * R ** 3, 0, 4 * pi], // sphere (Gauss's law for the charge)
  ]
  return table[surface]?.[field] ?? null
}

/** ∭ div F dV over the region bounded by the surface (and its lids); null for an open patch. */
export function divergenceIntegral(s: Surface, f: FluxField): number | null {
  if (s.volume === null) return null
  if (f.charge) return s.contains(f.charge) ? 4 * Math.PI : 0
  // All non-singular fields here have constant divergence.
  return f.div(0, 0, 0) * s.volume
}

export const fluxDensity = (s: Surface, f: FluxField, u: number, v: number) => {
  const p = s.r(u, v),
    N = s.N(u, v)
  const F = f.F(...p)
  return F[0] * N[0] + F[1] * N[1] + F[2] * N[2]
}

/** High-accuracy flux by composite Gauss–Legendre quadrature in (u, v). */
export function quadratureFlux(s: Surface, f: FluxField, panels = 24, order = 8) {
  return integrate2((u, v) => fluxDensity(s, f, u, v), s.u[0], s.u[1], s.v[0], s.v[1], panels, order)
}

export type Patch = {
  i: number
  j: number
  u: number
  v: number
  du: number
  dv: number
  /** Unit normal at the patch centre. */
  n: Vec3
  p: Vec3
  dA: number
  /** F·n̂ at the centre (flux density). */
  Fn: number
  /** Midpoint contribution F·N Δu Δv. */
  flux: number
}

/** Midpoint Riemann sum. Order: rings/rows along v, sweeping u inside each row. */
export function riemann(s: Surface, f: FluxField, nu: number, nv: number) {
  const du = (s.u[1] - s.u[0]) / nu,
    dv = (s.v[1] - s.v[0]) / nv
  const patches: Patch[] = []
  let total = 0
  const prefix: number[] = [0]
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const u = s.u[0] + (i + 0.5) * du,
        v = s.v[0] + (j + 0.5) * dv
      const p = s.r(u, v),
        N = s.N(u, v)
      const m = Math.hypot(...N)
      const F = f.F(...p)
      const dA = m * du * dv
      const n: Vec3 = m > 0 ? [N[0] / m, N[1] / m, N[2] / m] : [0, 0, 1]
      const Fn = F[0] * n[0] + F[1] * n[1] + F[2] * n[2]
      const flux = Fn * dA
      total += flux
      patches.push({ i, j, u, v, du, dv, n, p, dA, Fn, flux })
      prefix.push(total)
    }
  return { patches, total, prefix, nu, nv }
}

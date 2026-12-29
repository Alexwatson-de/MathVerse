// Surfaces z = f(x, y) with exact first and second partial derivatives.
import * as THREE from 'three'
import { contour, type Box, type F2, type Seg2 } from './shared'

export type Surface = {
  name: string
  /** Plain-text formula, e.g. for scene labels. */
  plain: string
  tex: string
  fxTex: string
  fyTex: string
  fxPlain: string
  fyPlain: string
  f: F2
  fx: F2
  fy: F2
  fxx: F2
  fxy: F2
  fyy: F2
  /** Domain: disk of radius R (gradient) or the box (critical points). */
  R: number
  box?: Box
  /** Exact range of f over the drawn domain. */
  z: [number, number]
}

const gauss = (x: number, y: number) => Math.exp(-(x * x + y * y))

export const gradientSurfaces: Surface[] = [
  {
    name: 'Paraboloid ½(x² + y²)',
    plain: '½(x² + y²)',
    tex: '\\tfrac12(x^2+y^2)',
    fxTex: 'x',
    fyTex: 'y',
    fxPlain: 'x',
    fyPlain: 'y',
    f: (x, y) => 0.5 * (x * x + y * y),
    fx: (x) => x,
    fy: (_x, y) => y,
    fxx: () => 1,
    fxy: () => 0,
    fyy: () => 1,
    R: 2,
    z: [0, 2],
  },
  {
    name: 'Saddle ½(x² − y²)',
    plain: '½(x² − y²)',
    tex: '\\tfrac12(x^2-y^2)',
    fxTex: 'x',
    fyTex: '-y',
    fxPlain: 'x',
    fyPlain: '−y',
    f: (x, y) => 0.5 * (x * x - y * y),
    fx: (x) => x,
    fy: (_x, y) => -y,
    fxx: () => 1,
    fxy: () => 0,
    fyy: () => -1,
    R: 2,
    z: [-2, 2],
  },
  {
    name: 'Gaussian hill 2e^(−x²−y²)',
    plain: '2e^(−x²−y²)',
    tex: '2e^{-(x^2+y^2)}',
    fxTex: '-4x\\,e^{-(x^2+y^2)}',
    fyTex: '-4y\\,e^{-(x^2+y^2)}',
    fxPlain: '−4x·e^(−x²−y²)',
    fyPlain: '−4y·e^(−x²−y²)',
    f: (x, y) => 2 * gauss(x, y),
    fx: (x, y) => -4 * x * gauss(x, y),
    fy: (x, y) => -4 * y * gauss(x, y),
    fxx: (x, y) => (8 * x * x - 4) * gauss(x, y),
    fxy: (x, y) => 8 * x * y * gauss(x, y),
    fyy: (x, y) => (8 * y * y - 4) * gauss(x, y),
    R: 2,
    z: [2 * Math.exp(-4), 2],
  },
  {
    name: 'Waves sin x · cos y',
    plain: 'sin x · cos y',
    tex: '\\sin x\\cos y',
    fxTex: '\\cos x\\cos y',
    fyTex: '-\\sin x\\sin y',
    fxPlain: 'cos x · cos y',
    fyPlain: '−sin x · sin y',
    f: (x, y) => Math.sin(x) * Math.cos(y),
    fx: (x, y) => Math.cos(x) * Math.cos(y),
    fy: (x, y) => -Math.sin(x) * Math.sin(y),
    fxx: (x, y) => -Math.sin(x) * Math.cos(y),
    fxy: (x, y) => -Math.cos(x) * Math.sin(y),
    fyy: (x, y) => -Math.sin(x) * Math.cos(y),
    R: 3,
    z: [-1, 1],
  },
]

/** Scene height of the domain disk above the floor plate. */
export const GAP = 0.55

/**
 * Similarity map from mathematical (x, y, z) (z up) to scene coordinates (Y up):
 * one uniform scale S plus a vertical offset, so angles, slopes and normals are preserved.
 */
export function mapping(s: Surface) {
  const S = Math.min(3 / s.R, 5 / (s.z[1] - s.z[0]))
  const zmin = s.z[0]
  return {
    S,
    zmin,
    W: (x: number, y: number, z: number) => new THREE.Vector3(S * x, S * (z - zmin) + GAP, -S * y),
    /** Point on the floor plate below (x, y). */
    F: (x: number, y: number, lift = 0) => new THREE.Vector3(S * x, lift, -S * y),
    /** Scene → mathematical coordinates. */
    inv: (p: THREE.Vector3): [number, number, number] => [p.x / S, -p.z / S, (p.y - GAP) / S + zmin],
    /** Mathematical direction (dx, dy, dz) → scene direction (unscaled). */
    dir: (dx: number, dy: number, dz: number) => new THREE.Vector3(dx, dz, -dy),
  }
}

/** Evenly spaced contour levels strictly inside the range of f. */
export function contourLevels(s: Surface, n = 9) {
  return Array.from({ length: n }, (_, i) => s.z[0] + ((s.z[1] - s.z[0]) * (i + 1)) / (n + 1))
}

export const diskBox = (R: number): Box => ({ x: [-R, R], y: [-R, R] })

/** Level set of f inside the drawn disk. */
export function diskContour(s: Surface, level: number, n = 140): Seg2[] {
  const R = s.R
  return contour(s.f, diskBox(R), n, level, (x, y) => x * x + y * y <= R * R * 1.0000001)
}

/** Clamp a point into the disk of radius r. */
export function clampDisk(x: number, y: number, r: number): [number, number] {
  const d = Math.hypot(x, y)
  return d > r ? [(x * r) / d, (y * r) / d] : [x, y]
}

/** Elliptical-grid map of the square [−1, 1]² onto the unit disk (no singular centre). */
export const squareToDisk = (u: number, v: number): [number, number] => [u * Math.sqrt(1 - (v * v) / 2), v * Math.sqrt(1 - (u * u) / 2)]

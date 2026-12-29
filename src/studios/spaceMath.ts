export const shapes = ['Sphere', 'Cone', 'Cylinder', 'Cuboid', 'Torus'] as const
export type Shape = (typeof shapes)[number]
export type V = [number, number, number]
export type Field = (x: number, y: number) => number
export const rippleText = 'z = 2.5 cos(2.4 sqrt(x^2+y^2))/(1+0.14(x^2+y^2))'
export const ripple: Field = (x, y) => (2.5 * Math.cos(2.4 * Math.hypot(x, y))) / (1 + 0.14 * (x * x + y * y))

export function sample(f: Field, x: number, y: number) {
  try {
    const z = f(x, y)
    return Number.isFinite(z) && Math.abs(z) <= 6 ? z : NaN
  } catch {
    return NaN
  }
}

export function tangent(f: Field, x: number, y: number) {
  const z = sample(f, x, y),
    e = 1e-5
  function slope(a: number, b: number) {
    const l = (z - a) / e,
      r = (b - z) / e
    return Math.abs(l - r) < 0.001 * (1 + Math.abs(l)) ? (l + r) / 2 : NaN
  }
  const dx = slope(sample(f, x - e, y), sample(f, x + e, y)),
    dy = slope(sample(f, x, y - e), sample(f, x, y + e))
  if ([z, dx, dy].every(Number.isFinite)) return { x, y, z, dx, dy }
}

// Horizontal plane, t measured from the bottom. For a ring torus w is the major radius.
export function solid(name: Shape, r: number, h: number, w: number, d: number, t: number) {
  const pi = Math.PI,
    disk = pi * r * r,
    box = name === 'Cuboid',
    ring = name === 'Torus'
  const z = (t - 0.5) * (ring || name === 'Sphere' ? 2 * r : h)
  const chord = Math.sqrt(Math.max(0, r * r - z * z))
  const [area, volume, outer, reason] = {
    Sphere: [4 * disk, (4 * disk * r) / 3, chord, 'Disk · radius √(r² − z²) by Pythagoras'],
    Cone: [
      pi * r * (r + Math.hypot(r, h)),
      (disk * h) / 3,
      r * (1 - t),
      'Disk · radius r(½ − z/h) by similar triangles',
    ],
    Cylinder: [2 * pi * r * (r + h), disk * h, r, 'Disk · radius r is constant at every height'],
    Cuboid: [2 * (w * d + w * h + h * d), w * d * h, 0, 'Rectangle · width × depth at every height'],
    Torus: [
      4 * pi * pi * w * r,
      2 * pi * w * disk,
      w + chord,
      'Annulus · radii R ± √(r² − z²); subtract the inner disk',
    ],
  }[name] as [number, number, number, string]
  const inner = ring ? w - chord : 0
  return {
    name,
    r,
    h,
    w,
    d,
    box,
    ring,
    z,
    area,
    volume,
    outer,
    inner,
    reason,
    section: box ? w * d : pi * (outer - inner) * (outer + inner),
  }
}

// Rotate in xw before the perspective divide from the fourth axis.
export function tesseract(angle: number): V[] {
  return Array.from({ length: 16 }, (_, i) => {
    const sign = (bit: number) => (i & bit ? 1 : -1),
      c = Math.cos(angle),
      s = Math.sin(angle)
    const k = 6 / (3 - sign(1) * s - sign(8) * c)
    return [k * (sign(1) * c - sign(8) * s), k * sign(2), k * sign(4)]
  })
}

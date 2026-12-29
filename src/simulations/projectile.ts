/** Drag-free projectile with constant gravity, launched from height h0 ≥ 0 above flat ground. */
export function projectile(v0: number, degrees: number, h0: number, g: number) {
  const theta = (degrees * Math.PI) / 180
  const vx = v0 * Math.cos(theta),
    vy0 = v0 * Math.sin(theta)
  // Positive root of h0 + vy0 t − g t²/2 = 0.
  const flight = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * h0)) / g
  const apexTime = Math.max(0, vy0 / g)
  const apexHeight = h0 + (vy0 > 0 ? (vy0 * vy0) / (2 * g) : 0)
  const at = (t: number) => {
    const s = Math.min(Math.max(t, 0), flight)
    return { t: s, x: vx * s, y: Math.max(0, h0 + vy0 * s - 0.5 * g * s * s), vx, vy: s < flight ? vy0 - g * s : vy0 - g * flight }
  }
  return { theta, vx, vy0, flight, apexTime, apexHeight, range: vx * flight, impactSpeed: Math.hypot(vx, vy0 - g * flight), at }
}
export type Projectile = ReturnType<typeof projectile>

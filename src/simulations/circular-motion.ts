/**
 * Ball whirled on a string in a horizontal circle (a conical pendulum), then released.
 * Coordinates: X, Z horizontal, Y up; the circle's centre is on the Y axis at height h.
 *
 * Uniform circular motion at angular speed ω and radius r: v = ωr, a = v²/r = ω²r toward the centre.
 * The string from a pivot on the axis supplies both: T sin φ = m ω² r and T cos φ = m g, so the pivot
 * sits Δ = g/ω² above the circle and T = m ω² ℓ with ℓ = √(r² + Δ²).
 */
export function conical(r: number, omega: number, g: number, m: number) {
  const drop = g / (omega * omega)
  const length = Math.hypot(r, drop)
  return {
    v: omega * r,
    ac: omega * omega * r,
    period: (2 * Math.PI) / omega,
    drop,
    length,
    tension: m * omega * omega * length,
    /** String angle from the vertical. */
    angle: Math.atan2(r, drop),
  }
}

export type Vec = [number, number, number]

/**
 * Position, velocity and acceleration at time t. Before tCut the ball moves on the circle
 * (angle φ = ωt from +X toward −Z, i.e. counter-clockwise seen from above). After tCut it is a
 * projectile with the tangential velocity it had at the cut; it lands (and stops) when Y = 0.
 */
export function whirl(o: { r: number; omega: number; h: number; g: number; tCut: number }) {
  const { r, omega, h, g, tCut } = o
  const ring = (t: number) => {
    const p = omega * t
    const c = Math.cos(p),
      s = Math.sin(p)
    return {
      phase: p,
      p: [r * c, h, -r * s] as Vec,
      v: [-omega * r * s, 0, -omega * r * c] as Vec,
      a: [-omega * omega * r * c, 0, omega * omega * r * s] as Vec,
    }
  }
  const cut = ring(tCut)
  const flight = Math.sqrt((2 * h) / g)
  const landing: Vec = [cut.p[0] + cut.v[0] * flight, 0, cut.p[2] + cut.v[2] * flight]
  const at = (t: number) => {
    if (t <= tCut) return { ...ring(t), state: 'circle' as const, since: 0 }
    const s = Math.min(t - tCut, flight)
    const landed = t - tCut >= flight
    return {
      phase: cut.phase,
      p: [cut.p[0] + cut.v[0] * s, h - 0.5 * g * s * s, cut.p[2] + cut.v[2] * s] as Vec,
      v: landed ? ([0, 0, 0] as Vec) : ([cut.v[0], -g * s, cut.v[2]] as Vec),
      a: landed ? ([0, 0, 0] as Vec) : ([0, -g, 0] as Vec),
      state: landed ? ('landed' as const) : ('flight' as const),
      since: t - tCut,
    }
  }
  return { at, cut, flight, landing, impactSpeed: Math.hypot(omega * r, g * flight), travel: omega * r * flight }
}

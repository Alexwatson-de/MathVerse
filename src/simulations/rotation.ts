/** Fixed-axis rotation of a rigid wheel: τ = I α, with uniform α while the torque acts. */

export const wheelShapes = ['Solid disc (½MR²)', 'Ring / rim (MR²)', 'Disc + 4 point masses'] as const

/** Moment of inertia about the axle. Spokes and hub are treated as massless; point masses as particles. */
export function momentOfInertia(shape: number, M: number, R: number, mp = 0, rp = 0, count = 4) {
  if (shape === 1) return M * R * R
  if (shape === 2) return 0.5 * M * R * R + count * mp * rp * rp
  return 0.5 * M * R * R
}

/**
 * A mass m on a light inextensible string wound on a hub of radius r:
 *   m g − T = m a,  T r = I α,  a = r α  ⇒  α = m g r / (I + m r²),  T = m g I / (I + m r²).
 */
export function stringDrive(I: number, m: number, r: number, g: number) {
  const alpha = (m * g * r) / (I + m * r * r)
  return { alpha, tension: (m * g * I) / (I + m * r * r), accel: alpha * r, torque: ((m * g * I) / (I + m * r * r)) * r }
}

/**
 * Uniform angular acceleration α from rest until tOff, then free coasting (no friction):
 * θ = ½ α t², ω = α t for t ≤ tOff; afterwards ω stays α tOff.
 */
export function spinUp(alpha: number, tOff: number) {
  return (t: number) => {
    const s = Math.max(0, t)
    if (s <= tOff) return { theta: 0.5 * alpha * s * s, omega: alpha * s, alpha }
    const w = alpha * tOff
    return { theta: 0.5 * alpha * tOff * tOff + w * (s - tOff), omega: w, alpha: 0 }
  }
}

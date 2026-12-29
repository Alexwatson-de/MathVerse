import { parsePlots } from '../engine/parser'
import type { Point } from '../engine/types'

export function bounded(v: unknown, fallback: number, min: number, max: number) {
  return typeof v === 'number' && v >= min && v <= max ? v : fallback
}

export function slope(rhs: string) {
  const [p] = parsePlots(
    [{ text: 'z=' + rhs, id: 'dyn', name: '', color: 'var(--accent)', group: '', visible: true }],
    {},
  )
  const error =
    p.error || (p.params.length || p.kind !== 'surface' ? 'Use only x, y and numeric constants.' : '')
  return { p, error }
}

// Each branch starts at the seed. Shorten only the final step, and never
// join across a failed stage, even when the next sample would be finite.
export function solve(
  f: (x: number, y: number) => number,
  x0: number,
  y0: number,
  h: number,
  span: number,
  euler = false,
) {
  let warning = ''
  const safe = (y: number) => Number.isFinite(y) && Math.abs(y) <= 1e7
  const rate = (x: number, y: number) => (safe(y) ? f(x, y) : NaN)
  function branch(sign: number) {
    const points: Point[] = []
    let x = x0,
      y = y0,
      a = rate(x, y)
    const n = Math.ceil(span / h)
    if (!(h > 0 && span > 0 && n <= 2000)) {
      warning = 'Use at most 2,000 steps per side.'
      return points
    }
    for (let i = 1; i <= n; i++) {
      const next = x0 + sign * Math.min(i * h, span),
        d = next - x
      if (d === 0) break
      if (euler) y += d * a
      else {
        const b = rate(x + d / 2, y + (d * a) / 2),
          c = rate(x + d / 2, y + (d * b) / 2),
          k = rate(next, y + d * c)
        y += (d * (a + 2 * b + 2 * c + k)) / 6
      }
      x = next
      a = rate(x, y)
      if (!Number.isFinite(a) || !safe(y)) {
        warning = 'Stopped at an undefined slope or |y| > 10⁷. Check the domain or reduce h.'
        break
      }
      points.push([x, y])
    }
    return points
  }
  const left = branch(-1),
    right = branch(1)
  return { points: [...left.reverse(), [x0, y0] as Point, ...right], zero: left.length, warning }
}

export function launch(speed: number, degrees: number, height: number, g: number) {
  const a = (degrees * Math.PI) / 180,
    vx = degrees === 90 ? 0 : speed * Math.cos(a),
    vy = speed * Math.sin(a)
  const duration = (vy + Math.sqrt(vy * vy + 2 * g * height)) / g
  return {
    duration,
    range: vx * duration,
    peak: height + (vy * vy) / (2 * g),
    at: (t: number) => ({
      x: vx * t,
      y: Math.max(0, height + vy * t - (g * t * t) / 2),
      speed: Math.hypot(vx, vy - g * t),
    }),
  }
}

export const tau = 2 * Math.PI
export function harmonic(amplitude: number, omega: number, t: number) {
  return { x: amplitude * Math.cos(omega * t), v: -omega * amplitude * Math.sin(omega * t) }
}

export function wave(x: number, phase: number, standing: boolean) {
  return standing ? Math.sin(x) * Math.cos(phase) : Math.sin(x - phase)
}

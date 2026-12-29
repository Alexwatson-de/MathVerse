import type { Frame, Model } from '../concepts/types'

// Helpers for lesson builders. Every number a narrator says is read from the concept's
// verified model (its readouts or stage boundaries) and only formatted here.

/** Written number with sensible precision: trailing zeros dropped, a true minus sign. */
export function num(x: number, digits = 2): string {
  if (!Number.isFinite(x)) throw Error(`Lesson fact is not a finite number: ${x}`)
  const s = (+x.toFixed(digits)).toString()
  return s === '-0' ? '0' : s.replace('-', '−')
}

/** A numeric readout of a frame, by its label. Throws when a lesson refers to a value the model does not provide. */
export function read(frame: Frame, label: string): number {
  const r = frame.values.find((v) => v.label === label)
  if (!r) throw Error(`Readout "${label}" not found (have: ${frame.values.map((v) => v.label).join(', ')})`)
  if (typeof r.value !== 'number' || !Number.isFinite(r.value)) throw Error(`Readout "${label}" is not numeric: ${r.value}`)
  return r.value
}
export function readText(frame: Frame, label: string): string {
  const r = frame.values.find((v) => v.label === label)
  if (!r) throw Error(`Readout "${label}" not found`)
  return String(r.value)
}

export function stage(model: Model, id: string) {
  const s = model.stages.find((x) => x.id === id)
  if (!s) throw Error(`Stage "${id}" not found`)
  return s
}

/** Frame at a fraction of a stage. */
export function at(model: Model, id: string, k = 1) {
  const s = stage(model, id)
  return model.at(Math.min(s.end - 1e-6, s.start + (s.end - s.start) * k))
}

/** First concept time in [from, to] where f changes sign (refined by bisection), or null. */
export function crossing(model: Model, f: (fr: Frame) => number, from: number, to: number, step = 0.005): number | null {
  let a = from,
    fa = f(model.at(a))
  for (let t = from + step; t <= to + 1e-9; t += step) {
    const fb = f(model.at(t))
    if (fa === 0) return a
    if (Math.sign(fa) !== Math.sign(fb)) {
      let lo = a,
        hi = t,
        flo = fa
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2,
          fm = f(model.at(mid))
        if (Math.sign(fm) === Math.sign(flo)) (lo = mid), (flo = fm)
        else hi = mid
      }
      return (lo + hi) / 2
    }
    a = t
    fa = fb
  }
  return null
}

/** Concept time → fraction of a stage, for anchors. */
export function fraction(model: Model, id: string, t: number) {
  const s = stage(model, id)
  return Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start)))
}

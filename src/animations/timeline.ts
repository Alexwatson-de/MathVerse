// Deterministic timeline primitives. A scene state is always a pure function of
// (parameters, time), so scrubbing, reversing and restarting never depend on the
// previously rendered frame.

export const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x)
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k

export const ease = {
  linear: (x: number) => clamp01(x),
  in: (x: number) => clamp01(x) ** 3,
  out: (x: number) => 1 - (1 - clamp01(x)) ** 3,
  inOut: (x: number) => {
    const k = clamp01(x)
    return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
  },
  smooth: (x: number) => {
    const k = clamp01(x)
    return k * k * (3 - 2 * k)
  },
}
export type Easing = (x: number) => number

/** Normalized progress of t through [a, b]; a zero-length interval is a step. */
export function phase(t: number, a: number, b: number) {
  if (b <= a) return t >= b ? 1 : 0
  return clamp01((t - a) / (b - a))
}

/** Piecewise interpolation through sorted [time, value] keys. */
export function keyframes(keys: readonly (readonly [number, number])[], t: number, curve: Easing = ease.inOut) {
  if (!keys.length) return NaN
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [b, vb] = keys[i]
    if (t < b) {
      const [a, va] = keys[i - 1]
      return lerp(va, vb, curve(phase(t, a, b)))
    }
  }
  return keys[keys.length - 1][1]
}

/** Geometric interpolation, for quantities such as h that shrink over decades. */
export function geometric(a: number, b: number, k: number) {
  return a * (b / a) ** clamp01(k)
}

export type StageText = {
  id: string
  label: string
  /** Everyday-language explanation. */
  simple: string
  /** Equation, variables and the operation being visualised. */
  math: string
  /** Derivation, assumptions, conditions and limitations. */
  advanced: string
  /** Formula with the part relevant to this stage highlighted (KaTeX). */
  tex?: string
  /** Name of a concept camera view to move to when this stage begins. */
  view?: string
}
export type Stage = StageText & { start: number; end: number }

/** Lay out stages back to back from their durations. */
export function sequence(stages: (StageText & { duration: number })[]): Stage[] {
  let start = 0
  return stages.map(({ duration, ...s }) => {
    const stage = { ...s, start, end: start + Math.max(0, duration) }
    start = stage.end
    return stage
  })
}

export function stageIndex(stages: readonly Stage[], t: number) {
  let index = 0
  for (let i = 0; i < stages.length; i++) if (t >= stages[i].start) index = i
  return index
}

export type Playback = { t: number; playing: boolean; speed: number; loop: boolean }
export const speeds = [0.25, 0.5, 1, 1.5, 2] as const

/** Advance a playback state by a wall-clock interval (seconds). */
export function advance(s: Playback, dt: number, duration: number): Playback {
  if (!s.playing || !(duration > 0)) return s
  const t = s.t + Math.max(0, Math.min(dt, 0.1)) * s.speed
  if (t < duration) return { ...s, t }
  if (s.loop) return { ...s, t: t % duration }
  return { ...s, t: duration, playing: false }
}

/** Sample f over [a, b] for small inline charts. */
export function sample(f: (t: number) => number, a: number, b: number, n = 160): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const t = a + ((b - a) * i) / n
    out.push([t, f(t)])
  }
  return out
}

/** Small deterministic PRNG (mulberry32) for reproducible experiments. */
export function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let r = Math.imul(a ^ (a >>> 15), 1 | a)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

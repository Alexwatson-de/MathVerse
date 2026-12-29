// Closed-form wave mathematics shared by the Waves and Oscillations concepts.
// Everything here is a pure function of its arguments (no Three.js, no state).

export const TAU = Math.PI * 2

// ─── Travelling sinusoid ────────────────────────────────────────────────────

export type Wave = { A: number; lambda: number; f: number; k: number; omega: number; v: number; T: number }

/** Sinusoidal wave A sin(kx − ωt) with wavelength λ and frequency f. */
export function wave(A: number, lambda: number, f: number): Wave {
  const k = TAU / lambda,
    omega = TAU * f
  return { A, lambda, f, k, omega, v: omega / k, T: 1 / f }
}

/**
 * Wave launched at x = 0 when τ = 0 into a medium at rest: y(x, τ) = g(τ − x/v) with
 * g(s) = −A sin(ωs) for s > 0 and 0 before. Behind the front (x ≤ vτ) this is exactly
 * A sin(kx − ωτ); ahead of the front the medium has not been disturbed yet.
 */
export function launched(w: Wave, x: number, tau: number, A = w.A) {
  return x <= w.v * tau ? A * Math.sin(w.k * x - w.omega * tau) : 0
}
/** ∂y/∂τ of `launched`. */
export function launchedVelocity(w: Wave, x: number, tau: number, A = w.A) {
  return x <= w.v * tau ? -A * w.omega * Math.cos(w.k * x - w.omega * tau) : 0
}
/** Density ratio ρ/ρ₀ = 1/(1 + ∂s/∂x₀) for the longitudinal displacement s = A sin(kx₀ − ωτ). */
export function densityRatio(w: Wave, x0: number, tau: number, A = w.A) {
  return x0 <= w.v * tau ? 1 / (1 + A * w.k * Math.cos(w.k * x0 - w.omega * tau)) : 1
}
/** Positive remainder. */
export const mod = (a: number, n: number) => ((a % n) + n) % n
/**
 * Position of one tracked feature of the travelling pattern: the crest family
 * x = x₀ + vτ + mλ, wrapped by a whole number of wavelengths into [0, span).
 * Wrapping by multiples of λ keeps the marker on the same family of crests.
 */
export function trackedFeature(w: Wave, offset: number, tau: number, length: number) {
  const span = w.lambda * Math.max(1, Math.floor(length / w.lambda))
  return mod(offset + w.v * tau, span)
}

// ─── Standing waves on a string fixed at x = 0 and x = L ───────────────────

export const waveSpeed = (tension: number, mu: number) => Math.sqrt(tension / mu)
export const harmonicFrequency = (n: number, v: number, L: number) => (n * v) / (2 * L)

export function standingWave(A: number, L: number, n: number, v: number) {
  const k = (n * Math.PI) / L
  const omega = k * v
  return {
    k,
    omega,
    f: omega / TAU,
    lambda: (2 * L) / n,
    /** Right-moving component A sin(kx − ωt). */
    right: (x: number, t: number) => A * Math.sin(k * x - omega * t),
    /** Left-moving component A sin(kx + ωt) (the inverted reflection of the right-moving one). */
    left: (x: number, t: number) => A * Math.sin(k * x + omega * t),
    /** Their sum 2A sin(kx) cos(ωt). */
    y: (x: number, t: number) => 2 * A * Math.sin(k * x) * Math.cos(omega * t),
    nodes: Array.from({ length: n + 1 }, (_, m) => (m * L) / n),
    antinodes: Array.from({ length: n }, (_, m) => ((m + 0.5) * L) / n),
  }
}

// Minimal complex arithmetic for the damped, driven string.
export type C = [number, number]
const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const cdiv = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1]
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]
}
const csin = (a: C): C => [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])]
function csqrt([a, b]: C): C {
  const r = Math.hypot(a, b)
  const re = Math.sqrt((r + a) / 2)
  const im = Math.sign(b || 1) * Math.sqrt(Math.max(0, (r - a) / 2))
  return [re, im]
}

/**
 * Steady state of the damped wave equation y_tt + γ y_t = v² y_xx on 0 ≤ x ≤ L with the
 * end x = 0 driven, y(0, t) = a cos ωt, and the end x = L fixed (Melde's experiment):
 *   y(x, t) = Re[ a · sin(κ(L − x)) / sin(κL) · e^{iωt} ],   κ² = (ω² − iγω)/v².
 * |sin κL| is smallest (resonance) when Re κ·L ≈ nπ, i.e. f ≈ n v / 2L.
 */
export function drivenString(v: number, L: number, gamma: number, omega: number) {
  const kappa = csqrt([(omega * omega) / (v * v), (-gamma * omega) / (v * v)])
  const den = csin([kappa[0] * L, kappa[1] * L])
  const shape = (x: number): C => cdiv(csin([kappa[0] * (L - x), kappa[1] * (L - x)]), den)
  return {
    kappa,
    /** Complex amplitude Y(x) per unit drive amplitude. */
    shape,
    /** |Y(x)|: steady-state amplitude per unit drive amplitude. */
    gain: (x: number) => Math.hypot(...shape(x)),
    /** Displacement for drive amplitude a at time t (drive phase ωt, or an explicit phase). */
    y: (x: number, a: number, phase: number) => {
      const [re] = cmul(shape(x), [Math.cos(phase), Math.sin(phase)])
      return a * re
    },
  }
}
/** Largest |Y(x)| along the string (dense sampling of the closed form). */
export function peakGain(v: number, L: number, gamma: number, omega: number, samples = 240) {
  const s = drivenString(v, L, gamma, omega)
  let best = 0
  for (let i = 0; i <= samples; i++) best = Math.max(best, s.gain((L * i) / samples))
  return best
}

// ─── Two-source interference (ripple tank) ──────────────────────────────────

/** Amplitude of one circular ripple at distance r: 2D spreading A/√(r + r₀). */
export const rippleAmplitude = (A: number, r: number, r0: number) => A / Math.sqrt(r + r0)
/**
 * Steady-state amplitude of A₁ sin(kr₁ − ωt) + A₂ sin(kr₂ − ωt + φ):
 * |A₁ + A₂ e^{iδ}| with δ = k(r₂ − r₁) + φ.
 */
export function twoSourceAmplitude(A1: number, A2: number, delta: number) {
  return Math.sqrt(Math.max(0, A1 * A1 + A2 * A2 + 2 * A1 * A2 * Math.cos(delta)))
}
/**
 * Path differences r₂ − r₁ (in (−d, d)) of the antinodal (constructive) or nodal (destructive)
 * lines for sources at (∓d/2, 0) with source 2 leading by phase φ: k(r₂ − r₁) + φ = 2πm (+π).
 */
export function fringePathDifferences(d: number, lambda: number, phi: number, kind: 'antinodal' | 'nodal') {
  const shift = (-phi / TAU) * lambda + (kind === 'nodal' ? lambda / 2 : 0)
  const out: number[] = []
  const m0 = Math.ceil((-d - shift) / lambda),
    m1 = Math.floor((d - shift) / lambda)
  for (let m = m0; m <= m1; m++) {
    const c = m * lambda + shift
    if (Math.abs(c) < d * 0.999) out.push(c)
  }
  return out
}
/**
 * Points (x, y ≥ 0) of the hyperbola branch r₂ − r₁ = c with foci S₁ = (−d/2, 0), S₂ = (d/2, 0).
 * |c| < d. The branch lies on the side of the nearer source (x < 0 when c > 0).
 */
export function hyperbola(d: number, c: number, yMax: number, n = 48): [number, number][] {
  const a = Math.abs(c) / 2
  const b = Math.sqrt(Math.max(1e-12, (d / 2) ** 2 - a * a))
  const sMax = Math.asinh(yMax / b)
  const sign = c > 0 ? -1 : 1
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (sMax * i) / n
    return [c === 0 ? 0 : sign * a * Math.cosh(s), b * Math.sinh(s)] as [number, number]
  })
}

// ─── Beats ──────────────────────────────────────────────────────────────────

export const beatFrequency = (f1: number, f2: number) => Math.abs(f1 - f2)
/** Envelope |A₁ e^{iθ₁} + A₂ e^{iθ₂}| of two sinusoids with instantaneous phases θ₁, θ₂. */
export const envelope = (A1: number, A2: number, dTheta: number) => twoSourceAmplitude(A1, A2, dTheta)
/**
 * Phase Φ(s) = 2π∫₀ˢ f(u) du of a source whose frequency is f₀ until s₀, glides linearly
 * to f₁ at s₁, then stays at f₁ (closed form, valid for negative s too).
 */
export function glidePhase(f0: number, f1: number, s0: number, s1: number, s: number) {
  if (s <= s0) return TAU * f0 * s
  const D = Math.max(1e-9, s1 - s0)
  const u = Math.min(s, s1) - s0
  let phase = TAU * (f0 * s0 + f0 * u + ((f1 - f0) * u * u) / (2 * D))
  if (s > s1) phase += TAU * f1 * (s - s1)
  return phase
}
export function glideFrequency(f0: number, f1: number, s0: number, s1: number, s: number) {
  if (s <= s0) return f0
  if (s >= s1) return f1
  return f0 + ((f1 - f0) * (s - s0)) / (s1 - s0)
}

// ─── Fourier series of standard waveforms (period 2π, amplitude 1) ─────────

export const waveforms = ['Square', 'Sawtooth', 'Triangle'] as const
export type Waveform = 0 | 1 | 2

/** Target waveform: square = sign(sin x), sawtooth = x/π on (−π, π), triangle = (2/π) arcsin(sin x). */
export function target(kind: number, x: number) {
  if (kind === 1) return (mod(x + Math.PI, TAU) - Math.PI) / Math.PI
  if (kind === 2) return (2 / Math.PI) * Math.asin(Math.max(-1, Math.min(1, Math.sin(x))))
  const s = Math.sin(x)
  return Math.abs(s) < 1e-12 ? 0 : Math.sign(s)
}
/** Sine coefficient b_n (all a_n vanish: the three waveforms are odd). */
export function coefficient(kind: number, n: number) {
  if (kind === 1) return (2 * (n % 2 ? 1 : -1)) / (n * Math.PI)
  if (n % 2 === 0) return 0
  if (kind === 2) return (((n - 1) / 2) % 2 === 0 ? 8 : -8) / (Math.PI * Math.PI * n * n)
  return 4 / (n * Math.PI)
}
export const coefficientTex = ['b_n=\\frac{4}{n\\pi}\\ (n\\text{ odd}),\\ 0\\ (n\\text{ even})', 'b_n=\\frac{2(-1)^{n+1}}{n\\pi}', 'b_n=\\frac{8(-1)^{(n-1)/2}}{\\pi^2 n^2}\\ (n\\text{ odd})']
/** Compact forms for narrow readouts. */
export const coefficientShort = ['4/(nπ), n odd', '2(−1)ⁿ⁺¹/(nπ)', '±8/(π²n²), n odd']
export const coefficientPlain = ['bₙ = 4/(nπ) for odd n, 0 for even n', 'bₙ = 2(−1)ⁿ⁺¹/(nπ)', 'bₙ = 8(−1)^((n−1)/2)/(π²n²) for odd n, 0 for even n']
/** Mean of f² over one period (for Parseval checks). */
export const meanSquare = [1, 1 / 3, 1 / 3]
/** Harmonic numbers n ≤ N with b_n ≠ 0. */
export function harmonics(kind: number, N: number) {
  const out: number[] = []
  for (let n = 1; n <= N; n++) if (coefficient(kind, n) !== 0) out.push(n)
  return out
}
/** S_N(x) = Σ_{n≤N} w_n b_n sin(nx); optional weights fade terms in. */
export function partialSum(kind: number, N: number, x: number, weight?: (n: number) => number) {
  let s = 0
  for (let n = 1; n <= N; n++) {
    const b = coefficient(kind, n)
    if (b) s += (weight ? weight(n) : 1) * b * Math.sin(n * x)
  }
  return s
}
/** RMS of S_N − f over one period by the midpoint rule (numerical). */
export function rmsError(kind: number, N: number, samples = 4096) {
  let acc = 0
  for (let i = 0; i < samples; i++) {
    const x = -Math.PI + (TAU * (i + 0.5)) / samples
    const e = partialSum(kind, N, x) - target(kind, x)
    acc += e * e
  }
  return Math.sqrt(acc / samples)
}
/** Numerical b_n = (1/π)∫ f(x) sin(nx) dx by the midpoint rule (used to verify the formulas). */
export function numericalCoefficient(kind: number, n: number, samples = 20000) {
  let acc = 0
  for (let i = 0; i < samples; i++) {
    const x = -Math.PI + (TAU * (i + 0.5)) / samples
    acc += target(kind, x) * Math.sin(n * x)
  }
  return (acc * TAU) / samples / Math.PI
}
/** Location of the jump discontinuity used for the Gibbs analysis (square: 0, sawtooth: π). */
export const jumpAt = [0, Math.PI, NaN]
/**
 * Largest value of S_N just to the side of the jump where the target is +1 (numerical: dense
 * sampling then golden-section refinement). Returns the position relative to the jump.
 */
export function gibbsPeak(kind: number, N: number) {
  const j = Number.isNaN(jumpAt[kind]) ? Math.PI / 2 : jumpAt[kind]
  // Square: target is +1 to the right of 0. Sawtooth: target → +1 to the left of π.
  const dir = kind === 1 ? -1 : 1
  const span = kind === 2 ? Math.PI / 2 : Math.min(Math.PI / 2, (6 * Math.PI) / (N + 1))
  const f = (u: number) => partialSum(kind, N, j + dir * u)
  let bestU = 0,
    best = -Infinity
  const n = 240
  for (let i = 1; i <= n; i++) {
    const u = (span * i) / n
    const y = f(u)
    if (y > best) {
      best = y
      bestU = u
    }
  }
  let a = Math.max(0, bestU - span / n),
    b = bestU + span / n
  const g = (Math.sqrt(5) - 1) / 2
  for (let it = 0; it < 48; it++) {
    const c = b - g * (b - a),
      d = a + g * (b - a)
    if (f(c) > f(d)) b = d
    else a = c
  }
  const u = (a + b) / 2
  return { offset: dir * u, value: f(u), ratio: (f(u) + 1) / 2 }
}

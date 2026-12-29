// Pure DSP on mono Float32Array audio. No Web Audio, no allocation beyond the
// returned buffers, so everything here runs in tests, workers and the exporter.

const EPS = 1e-12

/** RMS level in dBFS (−Infinity for silence). */
export function rmsDb(samples: Float32Array): number {
  if (!samples.length) return -Infinity
  let s = 0
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i]
  const r = Math.sqrt(s / samples.length)
  return r > 0 ? 20 * Math.log10(r) : -Infinity
}

export function peak(samples: Float32Array): number {
  let p = 0
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i])
    if (a > p) p = a
  }
  return p
}

// ————————————————————————————————————————— resampling

function besselI0(x: number): number {
  let sum = 1
  let term = 1
  const q = (x * x) / 4
  for (let k = 1; k < 50; k++) {
    term *= q / (k * k)
    sum += term
    if (term < sum * 1e-12) break
  }
  return sum
}

const KERNEL_ZEROS = 24 // zero crossings each side at the output rate's cutoff
const KERNEL_RES = 256 // table points per zero crossing
const KAISER_BETA = 8.6
let kernelTable: Float32Array | undefined

/** Kaiser-windowed sinc, tabulated on [0, KERNEL_ZEROS]. */
function kernel(): Float32Array {
  if (kernelTable) return kernelTable
  const n = KERNEL_ZEROS * KERNEL_RES + 2
  const t = new Float32Array(n)
  const i0b = besselI0(KAISER_BETA)
  for (let i = 0; i < n; i++) {
    const x = i / KERNEL_RES
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
    const r = x / KERNEL_ZEROS
    const w = r >= 1 ? 0 : besselI0(KAISER_BETA * Math.sqrt(1 - r * r)) / i0b
    t[i] = sinc * w
  }
  kernelTable = t
  return t
}

/**
 * Band-limited resampling with a Kaiser-windowed sinc (≈ 80 dB stop band). When
 * downsampling the cutoff follows the new Nyquist frequency, so nothing aliases.
 */
export function resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (!(fromRate > 0) || !(toRate > 0)) throw new RangeError('Sample rates must be positive')
  if (fromRate === toRate || samples.length === 0) return samples.slice()
  const ratio = toRate / fromRate
  const outLen = Math.max(1, Math.round(samples.length * ratio))
  const out = new Float32Array(outLen)
  const table = kernel()
  // Cutoff slightly below the lower Nyquist to leave room for the transition band.
  const cutoff = Math.min(1, ratio) * 0.94
  const halfWidth = KERNEL_ZEROS / cutoff // in input samples
  const step = 1 / ratio
  const n = samples.length
  const tableScale = cutoff * KERNEL_RES
  for (let o = 0; o < outLen; o++) {
    const center = o * step
    const lo = Math.max(0, Math.ceil(center - halfWidth))
    const hi = Math.min(n - 1, Math.floor(center + halfWidth))
    let acc = 0
    for (let i = lo; i <= hi; i++) {
      const pos = Math.abs(i - center) * tableScale
      const k = pos | 0
      const f = pos - k
      const w = table[k] + (table[k + 1] - table[k]) * f
      acc += samples[i] * w
    }
    out[o] = acc * cutoff
  }
  return out
}

// ————————————————————————————————————————— time stretching (WSOLA)

/**
 * Pitch-preserving time stretch (waveform-similarity overlap-add).
 * factor > 1 makes the result longer (slower speech); factor 1 returns a copy.
 * The output length is round(samples.length × factor).
 */
export function timeStretch(samples: Float32Array, sampleRate: number, factor: number): Float32Array {
  if (!(factor > 0) || !Number.isFinite(factor)) throw new RangeError('Stretch factor must be a positive number')
  if (Math.abs(factor - 1) < 1e-6 || samples.length === 0) return samples.slice()
  const n = samples.length
  const outLen = Math.max(1, Math.round(n * factor))
  // ~30 ms frames, 50 % overlap; search ±10 ms for the most similar continuation.
  let N = Math.max(64, Math.round(sampleRate * 0.03))
  if (N % 2) N++
  const Hs = N / 2
  const Ha = Hs / factor
  const tol = Math.max(8, Math.round(sampleRate * 0.01))
  if (n < N * 2) return resampleLength(samples, outLen) // too short to stretch: fall back to plain interpolation
  const win = new Float32Array(N)
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)
  const acc = new Float32Array(outLen + N)
  const norm = new Float32Array(outLen + N)
  const get = (i: number) => (i >= 0 && i < n ? samples[i] : 0)
  let prev = 0 // input position of the previous frame
  const frames = Math.ceil(outLen / Hs) + 1
  for (let k = 0; k < frames; k++) {
    const outPos = k * Hs
    let pos: number
    if (k === 0) pos = 0
    else {
      const nominal = Math.round(k * Ha)
      const natural = prev + Hs // where the previous frame would naturally continue
      const lo = Math.max(-tol, -nominal)
      const hi = Math.min(tol, n - N - nominal)
      if (hi < lo) pos = Math.min(Math.max(0, nominal), Math.max(0, n - N))
      else {
        // Coarse search (every 3rd lag, every 4th sample), then refine ±2 lags at full resolution.
        let best = lo
        let bestScore = -Infinity
        const score = (lag: number, stride: number) => {
          const p = nominal + lag
          let c = 0
          let e = EPS
          for (let i = 0; i < N; i += stride) {
            const a = get(p + i)
            c += a * get(natural + i) * win[i]
            e += a * a * win[i]
          }
          return c / Math.sqrt(e)
        }
        for (let lag = lo; lag <= hi; lag += 3) {
          const s = score(lag, 4)
          if (s > bestScore) {
            bestScore = s
            best = lag
          }
        }
        const c0 = best
        bestScore = -Infinity
        for (let lag = Math.max(lo, c0 - 2); lag <= Math.min(hi, c0 + 2); lag++) {
          const s = score(lag, 2)
          if (s > bestScore) {
            bestScore = s
            best = lag
          }
        }
        pos = nominal + best
      }
    }
    for (let i = 0; i < N; i++) {
      const o = outPos + i
      if (o >= acc.length) break
      acc[o] += get(pos + i) * win[i]
      norm[o] += win[i]
    }
    prev = pos
  }
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) out[i] = norm[i] > 1e-3 ? acc[i] / norm[i] : acc[i]
  return out
}

/** Linear interpolation to an exact length (used only for clips shorter than two frames). */
function resampleLength(samples: Float32Array, len: number): Float32Array {
  const out = new Float32Array(len)
  const k = (samples.length - 1) / Math.max(1, len - 1)
  for (let i = 0; i < len; i++) {
    const x = i * k
    const j = Math.floor(x)
    const f = x - j
    out[i] = samples[j] * (1 - f) + (samples[Math.min(samples.length - 1, j + 1)] ?? 0) * f
  }
  return out
}

/** Shift pitch by `semitones` while keeping the duration (WSOLA stretch, then resample). */
export function pitchShift(samples: Float32Array, sampleRate: number, semitones: number): Float32Array {
  if (!Number.isFinite(semitones) || Math.abs(semitones) < 1e-3 || samples.length === 0) return samples.slice()
  const r = 2 ** (semitones / 12)
  const stretched = timeStretch(samples, sampleRate, r)
  // Playing the stretched clip r× faster restores the length and multiplies every frequency by r.
  const out = resample(stretched, sampleRate * r, sampleRate)
  if (out.length === samples.length) return out
  const fixed = new Float32Array(samples.length)
  fixed.set(out.subarray(0, Math.min(out.length, fixed.length)))
  return fixed
}

// ————————————————————————————————————————— levels and edges

/** Remove leading/trailing silence below `thresholdDb` (10 ms frames), keeping `padMs` of margin. */
export function trimSilence(samples: Float32Array, sampleRate: number, opts: { thresholdDb?: number; padMs?: number } = {}): Float32Array {
  const thresholdDb = opts.thresholdDb ?? -45
  const padMs = opts.padMs ?? 40
  const frame = Math.max(1, Math.round(sampleRate * 0.01))
  const limit = 10 ** (thresholdDb / 20)
  const frames = Math.ceil(samples.length / frame)
  const loud = (f: number) => {
    let s = 0
    const a = f * frame
    const b = Math.min(samples.length, a + frame)
    for (let i = a; i < b; i++) s += samples[i] * samples[i]
    return Math.sqrt(s / Math.max(1, b - a)) >= limit
  }
  let first = 0
  while (first < frames && !loud(first)) first++
  if (first === frames) return new Float32Array(0)
  let last = frames - 1
  while (last > first && !loud(last)) last--
  const pad = Math.round((padMs / 1000) * sampleRate)
  const start = Math.max(0, first * frame - pad)
  const end = Math.min(samples.length, (last + 1) * frame + pad)
  return samples.slice(start, end)
}

/**
 * Loudness normalisation for speech: scale so the RMS of the voiced part reaches
 * `targetRmsDb`, but never let the peak exceed `peakDb`.
 */
export function normalize(samples: Float32Array, opts: { targetRmsDb?: number; peakDb?: number } = {}): Float32Array {
  const target = opts.targetRmsDb ?? -20
  const peakDb = opts.peakDb ?? -1
  const out = samples.slice()
  if (!out.length) return out
  // RMS over 20 ms frames louder than −50 dBFS (ignores pauses between words).
  const frame = 441
  let sum = 0
  let count = 0
  let all = 0
  for (let a = 0; a < out.length; a += frame) {
    const b = Math.min(out.length, a + frame)
    let s = 0
    for (let i = a; i < b; i++) s += out[i] * out[i]
    all += s
    if (Math.sqrt(s / (b - a)) > 0.00316) {
      sum += s
      count += b - a
    }
  }
  const rms = Math.sqrt((count ? sum / count : all / out.length) || 0)
  if (rms <= 1e-9) return out
  let gain = 10 ** (target / 20) / rms
  const p = peak(out)
  const maxPeak = 10 ** (peakDb / 20)
  if (p * gain > maxPeak) gain = maxPeak / p
  for (let i = 0; i < out.length; i++) out[i] *= gain
  return out
}

/** Raised-cosine fade in/out (in place on a copy). */
export function fade(samples: Float32Array, sampleRate: number, inMs: number, outMs: number): Float32Array {
  const out = samples.slice()
  const fi = Math.min(out.length, Math.round((Math.max(0, inMs) / 1000) * sampleRate))
  const fo = Math.min(out.length, Math.round((Math.max(0, outMs) / 1000) * sampleRate))
  for (let i = 0; i < fi; i++) out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi)
  for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo)
  return out
}

/** Concatenate clips with silence gaps (ms) between them. */
export function concat(parts: Float32Array[], sampleRate: number, gapMs = 0): Float32Array {
  const gap = Math.round((gapMs / 1000) * sampleRate)
  const total = parts.reduce((s, p) => s + p.length, 0) + gap * Math.max(0, parts.length - 1)
  const out = new Float32Array(total)
  let o = 0
  parts.forEach((p, i) => {
    out.set(p, o)
    o += p.length + (i < parts.length - 1 ? gap : 0)
  })
  return out
}

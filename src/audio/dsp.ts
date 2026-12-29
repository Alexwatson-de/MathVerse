// Small, pure DSP helpers shared by the music, sfx, mixer and player modules.
// Everything here is deterministic: no Math.random, no clocks.

/** Seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stable 32-bit string hash (FNV-1a), used to derive per-track seeds. */
export function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export const dbToGain = (db: number) => Math.pow(10, db / 20)
export const gainToDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity)
export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

/** Mean square over [from, to) samples of all channels. */
export function meanSquare(channels: Float32Array[], from = 0, to?: number): number {
  let sum = 0
  let n = 0
  for (const ch of channels) {
    const end = Math.min(to ?? ch.length, ch.length)
    for (let i = Math.max(0, from); i < end; i++) sum += ch[i] * ch[i]
    n += Math.max(0, end - Math.max(0, from))
  }
  return n ? sum / n : 0
}

export function peakOf(channels: Float32Array[]): number {
  let p = 0
  for (const ch of channels)
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i])
      if (a > p) p = a
    }
  return p
}

export function scale(channels: Float32Array[], g: number) {
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g
}

export function channelsOf(buf: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = []
  for (let c = 0; c < buf.numberOfChannels; c++) out.push(buf.getChannelData(c))
  return out
}

/** Create a standalone AudioBuffer (usable in any context) from channel data. */
export function toAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const length = Math.max(1, channels[0]?.length ?? 1)
  const buf = new AudioBuffer({ length, sampleRate, numberOfChannels: Math.max(1, channels.length) })
  channels.forEach((ch, c) => buf.getChannelData(c).set(ch))
  return buf
}

/** Write processed data back into an AudioBuffer (getChannelData may be a copy in some implementations). */
export function writeBack(buf: AudioBuffer, channels: Float32Array[]) {
  channels.forEach((ch, c) => {
    const live = buf.getChannelData(c)
    if (live !== ch) live.set(ch)
  })
}

/** Fold a rendered signal onto one period so that tails past the end wrap to the start:
 *  the result loops seamlessly and equals the steady state of the repeating score. */
export function fold(channels: Float32Array[], period: number): Float32Array[] {
  return channels.map((ch) => {
    const out = new Float32Array(period)
    for (let i = 0; i < ch.length; i++) out[i % period] += ch[i]
    return out
  })
}

/** In-place iterative radix-2 complex FFT (length must be a power of two). */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  const sign = inverse ? 1 : -1
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const ang = (sign * 2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = i + k
        const b = a + half
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        // Recompute the twiddle every 64 steps to stop rounding drift.
        if ((k & 63) === 63) {
          const th = ang * (k + 1)
          cr = Math.cos(th)
          ci = Math.sin(th)
        } else {
          const t = cr * wr - ci * wi
          ci = cr * wi + ci * wr
          cr = t
        }
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] /= n
      im[i] /= n
    }
}

/** Steady-state (circular) reverb of a periodic mono signal through a stereo impulse response:
 *  returns [left, right] of the same period. One complex FFT carries both IR channels and one
 *  inverse FFT returns both outputs (both are real). */
export function periodicConvolve(x: Float32Array, ir: Float32Array[]): [Float32Array, Float32Array] {
  const P = x.length
  let n = 1
  while (n < P + Math.max(ir[0].length, ir[1].length)) n <<= 1
  const xr = new Float64Array(n)
  const xi = new Float64Array(n)
  xr.set(x)
  fft(xr, xi)
  const hr = new Float64Array(n)
  const hi = new Float64Array(n)
  hr.set(ir[0])
  hi.set(ir[1])
  fft(hr, hi)
  // Split H = FFT(irL + i·irR) into HL, HR by conjugate symmetry; form YL + i·YR (both real in time).
  const yr = new Float64Array(n)
  const yi = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    const m = (n - k) & (n - 1)
    const lr = (hr[k] + hr[m]) / 2
    const li = (hi[k] - hi[m]) / 2
    const rr = (hi[k] + hi[m]) / 2
    const ri = -(hr[k] - hr[m]) / 2
    const aR = xr[k] * lr - xi[k] * li
    const aI = xr[k] * li + xi[k] * lr
    const bR = xr[k] * rr - xi[k] * ri
    const bI = xr[k] * ri + xi[k] * rr
    yr[k] = aR - bI
    yi[k] = aI + bR
  }
  fft(yr, yi, true)
  const L = new Float32Array(P)
  const R = new Float32Array(P)
  for (let i = 0; i < n; i++) {
    L[i % P] += yr[i]
    R[i % P] += yi[i]
  }
  return [L, R]
}

/** Seeded stereo noise impulse response: exponential decay, damped highs, short pre-delay. */
export function reverbImpulse(
  sampleRate: number,
  seconds: number,
  seed: number,
  damping = 0.55,
): Float32Array[] {
  const rnd = prng(seed)
  const n = Math.max(1, Math.round(seconds * sampleRate))
  const pre = Math.round(0.012 * sampleRate)
  const tau = (seconds * sampleRate) / 6.9 // −60 dB at the end
  const out: Float32Array[] = []
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(n)
    let lp = 0
    let energy = 0
    for (let i = pre; i < n; i++) {
      const x = rnd() * 2 - 1
      // Damping grows with time: the tail gets darker, as in a real room.
      const k = Math.min(0.92, damping + (0.35 * (i - pre)) / n)
      lp = lp * k + x * (1 - k)
      const env = Math.exp(-(i - pre) / tau) * Math.min(1, (i - pre) / (0.004 * sampleRate))
      d[i] = lp * env
      energy += d[i] * d[i]
    }
    const g = 1 / Math.sqrt(energy || 1)
    for (let i = 0; i < n; i++) d[i] *= g
    out.push(d)
  }
  return out
}

/** Gentle feed-forward compressor (RMS-ish detector, soft knee, no make-up gain). In place. */
export function compress(
  channels: Float32Array[],
  sampleRate: number,
  o: { thresholdDb?: number; ratio?: number; kneeDb?: number; attack?: number; release?: number } = {},
) {
  const T = o.thresholdDb ?? -18
  const R = o.ratio ?? 2
  const W = o.kneeDb ?? 6
  const aA = Math.exp(-1 / ((o.attack ?? 0.012) * sampleRate))
  const aR = Math.exp(-1 / ((o.release ?? 0.25) * sampleRate))
  const n = channels[0]?.length ?? 0
  let env = 0
  for (let i = 0; i < n; i++) {
    let x2 = 0
    for (const ch of channels) x2 = Math.max(x2, ch[i] * ch[i])
    const a = x2 > env ? aA : aR
    env = a * env + (1 - a) * x2
    const lvl = 10 * Math.log10(env + 1e-12)
    const over = lvl - T
    let red = 0
    if (2 * over > W) red = over * (1 - 1 / R)
    else if (2 * Math.abs(over) <= W) red = ((1 - 1 / R) * (over + W / 2) ** 2) / (2 * W)
    if (red > 0) {
      const g = dbToGain(-red)
      for (const ch of channels) ch[i] *= g
    }
  }
}

/** Look-ahead peak limiter that guarantees |x| ≤ ceiling. In place. */
export function limit(
  channels: Float32Array[],
  sampleRate: number,
  ceilingDb = -1,
  lookahead = 0.004,
  release = 0.12,
) {
  const ceil = dbToGain(ceilingDb)
  const n = channels[0]?.length ?? 0
  if (!n) return
  const need = new Float32Array(n)
  let any = false
  for (let i = 0; i < n; i++) {
    let a = 0
    for (const ch of channels) a = Math.max(a, Math.abs(ch[i]))
    need[i] = a > ceil ? ceil / a : 1
    if (need[i] < 1) any = true
  }
  if (!any) return
  const L = Math.max(1, Math.round(lookahead * sampleRate))
  // Running minimum over [i-L, i+L] (monotonic deque).
  const m = new Float32Array(n)
  const dq = new Int32Array(n)
  let h = 0
  let t = 0
  let j = 0
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + L)
    while (j <= hi) {
      while (t > h && need[dq[t - 1]] >= need[j]) t--
      dq[t++] = j++
    }
    while (dq[h] < i - L) h++
    m[i] = need[dq[h]]
  }
  // Centred moving average of width L+1 inside the ±L window keeps g ≤ need everywhere.
  const half = Math.floor(L / 2)
  const s = new Float32Array(n)
  let acc = 0
  const prefix = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + m[i]
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half)
    const b = Math.min(n, i + half + 1)
    acc = (prefix[b] - prefix[a]) / (b - a)
    s[i] = acc
  }
  const aR = Math.exp(-1 / (release * sampleRate))
  let g = 1
  for (let i = 0; i < n; i++) {
    g = Math.min(s[i], aR * g + (1 - aR) * 1)
    for (const ch of channels) {
      let v = ch[i] * g
      if (v > ceil) v = ceil
      else if (v < -ceil) v = -ceil
      ch[i] = v
    }
  }
}

/** Active-speech RMS of mono PCM: 20 ms blocks above −50 dBFS are averaged (silence is ignored). */
export function activeRms(samples: Float32Array, sampleRate: number): number {
  const B = Math.max(1, Math.round(0.02 * sampleRate))
  const gate = dbToGain(-50) ** 2
  let sum = 0
  let n = 0
  for (let i = 0; i < samples.length; i += B) {
    let s = 0
    const end = Math.min(samples.length, i + B)
    for (let k = i; k < end; k++) s += samples[k] * samples[k]
    const ms = s / (end - i)
    if (ms > gate) {
      sum += s
      n += end - i
    }
  }
  return n ? Math.sqrt(sum / n) : 0
}

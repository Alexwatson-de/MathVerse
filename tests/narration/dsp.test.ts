import { describe, expect, it } from 'vitest'
import { concat, fade, normalize, peak, pitchShift, resample, rmsDb, timeStretch, trimSilence } from '../../src/narration/dsp'

const SR = 22050
function sine(freq: number, seconds: number, sr = SR, amp = 0.5): Float32Array {
  const n = Math.round(seconds * sr)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr)
  return out
}
function chirp(f0: number, f1: number, seconds: number, sr = SR): Float32Array {
  const n = Math.round(seconds * sr)
  const out = new Float32Array(n)
  const k = (f1 - f0) / seconds
  for (let i = 0; i < n; i++) {
    const t = i / sr
    out[i] = 0.4 * Math.sin(2 * Math.PI * (f0 * t + (k * t * t) / 2))
  }
  return out
}
/** Frequency from upward zero crossings with sub-sample interpolation, ignoring the edges. */
function frequency(x: Float32Array, sr: number, from = 0.15, to = 0.85): number {
  const a = Math.floor(x.length * from)
  const b = Math.floor(x.length * to)
  const crossings: number[] = []
  for (let i = a + 1; i < b; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) crossings.push(i - 1 + -x[i - 1] / (x[i] - x[i - 1]))
  }
  if (crossings.length < 2) return 0
  return ((crossings.length - 1) * sr) / (crossings.at(-1)! - crossings[0])
}
const finite = (x: Float32Array) => x.every((v) => Number.isFinite(v))

describe('resample', () => {
  it('preserves frequency when upsampling and downsampling', () => {
    const x = sine(440, 1)
    const up = resample(x, SR, 48000)
    expect(up.length).toBe(Math.round(x.length * (48000 / SR)))
    expect(frequency(up, 48000)).toBeCloseTo(440, 0)
    const down = resample(sine(300, 1, 48000), 48000, 16000)
    expect(frequency(down, 16000)).toBeCloseTo(300, 0)
    expect(finite(up) && finite(down)).toBe(true)
  })
  it('keeps the level of an in-band tone', () => {
    const x = sine(1000, 0.5)
    const y = resample(x, SR, 44100)
    expect(Math.abs(rmsDb(y.subarray(1000, -1000)) - rmsDb(x))).toBeLessThan(0.3)
  })
  it('suppresses content above the new Nyquist (no aliasing)', () => {
    // 7 kHz cannot be represented at 8 kHz: it would alias to 1 kHz. It must be removed instead.
    const y = resample(sine(7000, 0.5, 22050), 22050, 8000)
    expect(rmsDb(y.subarray(200, -200))).toBeLessThan(rmsDb(sine(7000, 0.5)) - 50)
  })
  it('copies when rates are equal', () => {
    const x = sine(100, 0.1)
    const y = resample(x, SR, SR)
    expect(y).not.toBe(x)
    expect(Array.from(y)).toEqual(Array.from(x))
  })
})

describe('timeStretch', () => {
  it.each([0.6, 0.8, 1.25, 1.6, 2])('factor %s: length within 1 %% and pitch within 2 %%', (factor) => {
    const x = sine(220, 1.5)
    const y = timeStretch(x, SR, factor)
    expect(Math.abs(y.length / (x.length * factor) - 1)).toBeLessThan(0.01)
    expect(Math.abs(frequency(y, SR) / 220 - 1)).toBeLessThan(0.02)
    expect(finite(y)).toBe(true)
    expect(peak(y)).toBeLessThanOrEqual(1)
  })
  it('preserves a high tone and keeps the level', () => {
    const x = sine(1000, 1)
    const y = timeStretch(x, SR, 1.3)
    expect(Math.abs(frequency(y, SR) / 1000 - 1)).toBeLessThan(0.02)
    expect(Math.abs(rmsDb(y.subarray(2000, -2000)) - rmsDb(x))).toBeLessThan(1.5)
  })
  it('slows a chirp without changing the local frequency at the same relative position', () => {
    const x = chirp(200, 600, 2)
    const y = timeStretch(x, SR, 1.5)
    // Halfway through, the chirp is at 400 Hz in both.
    const fx = frequency(x, SR, 0.48, 0.52)
    const fy = frequency(y, SR, 0.48, 0.52)
    expect(Math.abs(fy / fx - 1)).toBeLessThan(0.03)
  })
  it('factor 1 returns a copy; invalid factors throw', () => {
    const x = sine(100, 0.2)
    const y = timeStretch(x, SR, 1)
    expect(y).not.toBe(x)
    expect(Array.from(y)).toEqual(Array.from(x))
    expect(() => timeStretch(x, SR, 0)).toThrow()
    expect(() => timeStretch(x, SR, Number.NaN)).toThrow()
  })
  it('handles very short and empty input', () => {
    expect(timeStretch(new Float32Array(0), SR, 1.5).length).toBe(0)
    const tiny = timeStretch(sine(100, 0.01), SR, 2)
    expect(tiny.length).toBe(Math.round(Math.round(0.01 * SR) * 2))
  })
})

describe('pitchShift', () => {
  it.each([-6, -3, 2, 5])('%s semitones: ratio within 2 %%, duration within 1 %%', (semi) => {
    const x = sine(300, 1.2)
    const y = pitchShift(x, SR, semi)
    expect(Math.abs(y.length / x.length - 1)).toBeLessThan(0.01)
    const ratio = frequency(y, SR) / 300
    expect(Math.abs(ratio / 2 ** (semi / 12) - 1)).toBeLessThan(0.02)
    expect(finite(y)).toBe(true)
    expect(peak(y)).toBeLessThanOrEqual(1)
  })
  it('0 semitones is a copy', () => {
    const x = sine(300, 0.2)
    expect(Array.from(pitchShift(x, SR, 0))).toEqual(Array.from(x))
  })
})

describe('levels and edges', () => {
  it('trims silence with padding', () => {
    const tone = sine(300, 0.5)
    const x = new Float32Array(SR * 2)
    x.set(tone, SR / 2)
    const y = trimSilence(x, SR)
    const pad = Math.round(0.04 * SR)
    expect(Math.abs(y.length - (tone.length + 2 * pad))).toBeLessThan(0.012 * SR)
    expect(trimSilence(new Float32Array(1000), SR).length).toBe(0)
  })
  it('normalizes RMS with a peak ceiling', () => {
    const quiet = sine(200, 0.5, SR, 0.01)
    const y = normalize(quiet, { targetRmsDb: -20, peakDb: -1 })
    expect(rmsDb(y)).toBeCloseTo(-20, 0)
    // A spiky signal is limited by the peak, not the RMS target.
    const spike = new Float32Array(SR)
    spike[100] = 0.9
    spike.set(sine(200, 0.2, SR, 0.001), 1000)
    const z = normalize(spike)
    expect(peak(z)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6)
    expect(normalize(new Float32Array(10)).every((v) => v === 0)).toBe(true)
  })
  it('fades both ends to zero', () => {
    const x = new Float32Array(SR).fill(0.5)
    const y = fade(x, SR, 8, 8)
    expect(y[0]).toBe(0)
    expect(y[y.length - 1]).toBeCloseTo(0, 3)
    expect(y[SR / 2]).toBe(0.5)
    expect(x[0]).toBe(0.5)
  })
  it('reports dBFS', () => {
    expect(rmsDb(new Float32Array(10).fill(1))).toBeCloseTo(0, 6)
    expect(rmsDb(sine(100, 1, SR, 1))).toBeCloseTo(-3.01, 1)
    expect(rmsDb(new Float32Array(10))).toBe(-Infinity)
  })
  it('concatenates with gaps', () => {
    const y = concat([new Float32Array(10).fill(1), new Float32Array(5).fill(1)], 1000, 10)
    expect(y.length).toBe(25)
    expect(y[12]).toBe(0)
  })
})

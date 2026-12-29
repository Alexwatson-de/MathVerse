export const shapes = ['Sine', 'Cosine', 'Square', 'Triangle', 'Sawtooth', 'Fourier square']
export type Voice = { shape: string; level: number; multiple: number; phase: number; terms: number }
const tau = 2 * Math.PI
export function wave(v: Voice, t: number, max = Infinity) {
  let x = (t * v.multiple + v.phase / 360) % 1
  if (x < 0) x++
  const s = Math.sin(tau * x)
  switch (v.shape) {
    case 'Cosine':
      return v.level * Math.cos(tau * x)
    case 'Square':
      return v.level * (x < 0.5 ? 1 : -1)
    case 'Triangle':
      return (v.level * 2 * Math.asin(s)) / Math.PI
    case 'Sawtooth':
      return v.level * (2 * x - 1)
    case 'Fourier square': {
      let a = 0
      for (let k = 1; k < 2 * v.terms && k * v.multiple < max; k += 2) a += Math.sin(tau * x * k) / k
      return ((a * 4) / Math.PI) * v.level
    }
    default:
      return v.level * s
  }
}
export function spectrum(f: (x: number) => number) {
  const samples = Array.from({ length: 512 }, (_, i) => f(i / 512))
  return Array.from({ length: 32 }, (_, j) => {
    let s = 0,
      c = 0
    for (let i = 0; i < 512; i++) {
      const a = ((j + 1) * tau * i) / 512
      s += samples[i] * Math.sin(a)
      c += samples[i] * Math.cos(a)
    }
    return Math.hypot(s, c) / 256
  })
}
export function renderAudio(v: Voice[], hz: number, volume: number) {
  const samples = new Float32Array(48000)
  for (let i = 0; i < samples.length; i++) {
    const u = v.reduce((sum, a) => sum + wave(a, (i * hz) / 48000, 24000 / hz), 0)
    samples[i] = Math.min(0.08, Math.max(0, volume)) * Math.tanh(u)
  }
  return samples
}
export function wav(samples: Float32Array) {
  const data = new ArrayBuffer(44 + 2 * samples.length),
    d = new DataView(data)
  const str = (i: number, s: string) => [...s].forEach((c, j) => d.setUint8(i + j, c.charCodeAt(0)))
  str(0, 'RIFF')
  d.setUint32(4, data.byteLength - 8, true)
  str(8, 'WAVEfmt ')
  d.setUint32(16, 16, true)
  ;[1, 1].forEach((n, i) => d.setUint16(20 + i * 2, n, true))
  d.setUint32(24, 48000, true)
  d.setUint32(28, 96000, true)
  d.setUint16(32, 2, true)
  d.setUint16(34, 16, true)
  str(36, 'data')
  d.setUint32(40, 2 * samples.length, true)
  samples.forEach((s, i) => d.setInt16(44 + i * 2, Math.round(s * 32767), true))
  return new Blob([data], { type: 'audio/wav' })
}

// Voice analysis for narration samples: pitch (F0) median and spread from voiced frames, and how
// "rough" the voice is (frame-to-frame pitch jitter, which is high for creaky or synthetic novelty voices).
// Usage: node scripts/voice-stats.mjs file.wav [...]
import { readFileSync } from 'node:fs'

function read(file) {
  const buf = readFileSync(file)
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let off = 12, sr = 0, bits = 16, ch = 1, data = null
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = v.getUint32(off + 4, true)
    if (id === 'fmt ') (ch = v.getUint16(off + 10, true)), (sr = v.getUint32(off + 12, true)), (bits = v.getUint16(off + 22, true))
    if (id === 'data') data = { off: off + 8, size }
    off += 8 + size + (size & 1)
  }
  const n = Math.floor(data.size / (bits / 8) / ch), x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = v.getInt16(data.off + i * ch * 2, true) / 32768
  return { x, sr }
}

function stats(x, sr) {
  const frame = Math.round(sr * 0.04), hop = Math.round(sr * 0.01)
  const minLag = Math.floor(sr / 400), maxLag = Math.ceil(sr / 60)
  let peak = 0
  for (const s of x) peak = Math.max(peak, Math.abs(s))
  const f0 = []
  for (let s = 0; s + frame + maxLag < x.length; s += hop) {
    let e = 0
    for (let i = 0; i < frame; i++) e += x[s + i] * x[s + i]
    if (Math.sqrt(e / frame) < peak * 0.06) { f0.push(0); continue }
    let best = 0, lag = 0
    for (let L = minLag; L <= maxLag; L++) {
      let c = 0, a = 0, b = 0
      for (let i = 0; i < frame; i++) (c += x[s + i] * x[s + i + L]), (a += x[s + i] ** 2), (b += x[s + i + L] ** 2)
      const r = c / Math.sqrt(a * b + 1e-12)
      if (r > best) (best = r), (lag = L)
    }
    f0.push(best > 0.6 ? sr / lag : 0)
  }
  const voiced = f0.filter((f) => f > 0).sort((a, b) => a - b)
  const q = (p) => voiced[Math.floor(p * (voiced.length - 1))]
  // Jitter: relative change between consecutive voiced frames (octave jumps excluded).
  let j = 0, k = 0
  for (let i = 1; i < f0.length; i++) if (f0[i] && f0[i - 1]) { const r = Math.abs(f0[i] - f0[i - 1]) / f0[i - 1]; if (r < 0.4) (j += r), k++ }
  return { seconds: x.length / sr, voiced: voiced.length / f0.length, f0: q(0.5), range: [q(0.1), q(0.9)], jitter: j / Math.max(1, k) }
}

for (const file of process.argv.slice(2)) {
  const { x, sr } = read(file)
  const s = stats(x, sr)
  console.log(`${file.split('/').pop().padEnd(28)} ${s.seconds.toFixed(1)} s  pitch ${s.f0.toFixed(0)} Hz (10–90 %: ${s.range[0].toFixed(0)}–${s.range[1].toFixed(0)})  voiced ${(s.voiced * 100).toFixed(0)} %  frame jitter ${(s.jitter * 100).toFixed(1)} %`)
}

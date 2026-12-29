// Minimal RIFF/WAVE codec: decode PCM 8/16/24/32-bit integer or 32/64-bit float,
// any channel count (mixed down to mono); encode mono 16-bit PCM.

import type { Pcm } from './types'

export class WavError extends Error {}

function tag(v: DataView, o: number) {
  return String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3))
}

/** Decode a WAV file to mono float samples in [−1, 1]. */
export function decodeWav(data: ArrayBuffer | ArrayBufferView): Pcm {
  const buf = data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  const v = new DataView(buf as ArrayBuffer)
  if (v.byteLength < 12 || tag(v, 0) !== 'RIFF' || tag(v, 8) !== 'WAVE') throw new WavError('Not a WAV file (missing RIFF/WAVE header)')
  let o = 12
  let format = 0
  let channels = 0
  let sampleRate = 0
  let bits = 0
  let dataOffset = -1
  let dataLength = 0
  while (o + 8 <= v.byteLength) {
    const id = tag(v, o)
    let size = v.getUint32(o + 4, true)
    const body = o + 8
    if (id === 'fmt ') {
      format = v.getUint16(body, true)
      channels = v.getUint16(body + 2, true)
      sampleRate = v.getUint32(body + 4, true)
      bits = v.getUint16(body + 14, true)
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true) // WAVE_FORMAT_EXTENSIBLE sub-format
    } else if (id === 'data') {
      dataOffset = body
      // Streaming servers sometimes write 0 or 0xFFFFFFFF as the data size.
      if (size === 0 || size === 0xffffffff || body + size > v.byteLength) size = v.byteLength - body
      dataLength = size
      break
    }
    o = body + size + (size & 1)
  }
  if (!channels || !sampleRate) throw new WavError('WAV file has no format chunk')
  if (dataOffset < 0) throw new WavError('WAV file has no data chunk')
  const bytes = bits / 8
  if (!(format === 1 && [8, 16, 24, 32].includes(bits)) && !(format === 3 && (bits === 32 || bits === 64)))
    throw new WavError(`Unsupported WAV encoding (format ${format}, ${bits}-bit)`)
  const frame = bytes * channels
  const frames = Math.floor(dataLength / frame)
  const out = new Float32Array(frames)
  const read = (p: number): number => {
    if (format === 3) return bits === 32 ? v.getFloat32(p, true) : v.getFloat64(p, true)
    switch (bits) {
      case 8:
        return (v.getUint8(p) - 128) / 128
      case 16:
        return v.getInt16(p, true) / 32768
      case 24: {
        const x = v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)
        return x / 8388608
      }
      default:
        return v.getInt32(p, true) / 2147483648
    }
  }
  for (let i = 0; i < frames; i++) {
    let s = 0
    const base = dataOffset + i * frame
    for (let c = 0; c < channels; c++) s += read(base + c * bytes)
    const x = s / channels
    out[i] = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0
  }
  return { samples: out, sampleRate }
}

/** Encode mono float samples as a 16-bit PCM WAV. */
export function encodeWavBytes(samples: Float32Array, sampleRate: number): Uint8Array {
  const n = samples.length
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const w = (o: number, s: string) => {
    for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  w(0, 'RIFF')
  v.setUint32(4, 36 + n * 2, true)
  w(8, 'WAVE')
  w(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  w(36, 'data')
  v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const x = Math.max(-1, Math.min(1, samples[i] || 0))
    v.setInt16(44 + i * 2, x < 0 ? Math.round(x * 32768) : Math.round(x * 32767), true)
  }
  return new Uint8Array(buf)
}

/** Encode mono float samples as a 16-bit PCM WAV Blob. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  return new Blob([encodeWavBytes(samples, sampleRate) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' })
}

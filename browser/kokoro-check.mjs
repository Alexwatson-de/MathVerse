// Kokoro speed and sound check in Chromium against the dev server (port 5273).
// Writes artifacts/voice-samples/<voice>.wav and prints real-time factors.
// Usage: node browser/kokoro-check.mjs [voice,voice…]
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

const base = process.env.MV_URL || 'http://127.0.0.1:5273'
const voices = (process.argv[2] || 'af_heart,am_michael').split(',')
const text = [
  'Welcome to MathVerse. Today we will see what a derivative really means.',
  'The derivative of x squared is 2 x, so at x equals 1 the slope is 2.',
  'A ball is launched at 18 meters per second, 52 degrees above the horizontal, from a height of 2 meters.',
]
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(base + '/')
const result = await page.evaluate(
  async ({ voices, text }) => {
    const w = new Worker('/src/narration/engines/kokoro.worker.ts', { type: 'module' })
    let seq = 1
    const pending = new Map()
    w.onmessage = (e) => {
      const p = pending.get(e.data.id)
      pending.delete(e.data.id)
      e.data.type === 'error' ? p.reject(new Error(e.data.message)) : p.resolve(e.data)
    }
    w.onerror = (e) => console.error('worker error', e.message)
    const call = (m, t = []) => new Promise((resolve, reject) => {
      const id = seq++
      pending.set(id, { resolve, reject })
      w.postMessage({ ...m, id }, t)
    })
    const tts = new URL('tts/', document.baseURI).href
    let t0 = performance.now()
    await call({ type: 'init', ortBase: tts + 'ort/', threads: crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1 })
    const model = await (await fetch(tts + 'kokoro/model_quantized.onnx')).arrayBuffer()
    await call({ type: 'load-model', model }, [model])
    const load = performance.now() - t0
    const out = {}
    for (const v of voices) {
      const pack = await (await fetch(tts + `kokoro/voices/${v}.bin`)).arrayBuffer()
      await call({ type: 'load-voice', voice: v, pack }, [pack])
      const clips = []
      for (const s of text) {
        t0 = performance.now()
        const r = await call({ type: 'synthesize', voice: v, text: s, american: v.startsWith('a'), speed: 1 })
        const ms = performance.now() - t0
        clips.push({ ms, seconds: r.samples.length / r.sampleRate, tokens: r.tokens, samples: Array.from(r.samples) })
      }
      out[v] = clips
    }
    return { load, out, isolated: crossOriginIsolated }
  },
  { voices, text },
)
await mkdir('artifacts/voice-samples', { recursive: true })
console.log('isolated', result.isolated, `model load ${(result.load / 1000).toFixed(1)} s`)
for (const [v, clips] of Object.entries(result.out)) {
  const gap = new Array(Math.round(24000 * 0.45)).fill(0)
  const all = clips.flatMap((c, i) => (i ? [...gap, ...c.samples] : c.samples))
  const pcm = Int16Array.from(all, (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767))))
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.byteLength, 4); head.write('WAVE', 8); head.write('fmt ', 12)
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(24000, 24)
  head.writeUInt32LE(48000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.byteLength, 40)
  await writeFile(`artifacts/voice-samples/kokoro-${v}.wav`, Buffer.concat([head, Buffer.from(pcm.buffer)]))
  for (const c of clips) console.log(v, `${c.seconds.toFixed(2)} s audio in ${(c.ms / 1000).toFixed(2)} s → RTF ${(c.ms / 1000 / c.seconds).toFixed(2)} (${c.tokens} tokens)`)
}
await browser.close()

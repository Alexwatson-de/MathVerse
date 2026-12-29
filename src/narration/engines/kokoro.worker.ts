// Kokoro-82M (Apache-2.0) neural TTS in a module worker: espeak-ng phonemes (phonemizer, WebAssembly)
// → token ids → ONNX model in onnxruntime-web → 24 kHz audio. Model and voices are self-hosted and
// handed over by the main thread; onnxruntime-web is imported from the self-hosted copy at runtime.
import type * as OrtModule from 'onnxruntime-web/wasm'
import { phonemizeKokoro, styleRow, tokenize } from './kokoro.text'

export type KokoroToWorker =
  | { type: 'init'; id: number; ortBase: string; threads: number }
  | { type: 'load-model'; id: number; model: ArrayBuffer }
  | { type: 'load-voice'; id: number; voice: string; pack: ArrayBuffer }
  | { type: 'synthesize'; id: number; voice: string; text: string; american: boolean; speed: number }
  | { type: 'cancel'; id: number }
export type KokoroFromWorker =
  | { type: 'ok'; id: number }
  | { type: 'audio'; id: number; samples: Float32Array; sampleRate: number; tokens: number; ms: number }
  | { type: 'error'; id: number; message: string }
  | { type: 'cancelled'; id: number }

type WorkerScope = { postMessage(m: KokoroFromWorker, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<KokoroToWorker>) => void) | null }
const scope = self as unknown as WorkerScope
const post = (m: KokoroFromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer)

let ort: typeof OrtModule
let session: OrtModule.InferenceSession | undefined
const packs = new Map<string, Float32Array>()
let phonemize: ((text: string, lang: string) => Promise<string[]>) | undefined

const queue: Extract<KokoroToWorker, { type: 'synthesize' }>[] = []
const cancelled = new Set<number>()
let busy = false

async function espeak() {
  phonemize ??= (await import('phonemizer')).phonemize
  return phonemize
}

async function synthesize(req: Extract<KokoroToWorker, { type: 'synthesize' }>) {
  if (!session) throw new Error('The Kokoro model is not loaded')
  const pack = packs.get(req.voice)
  if (!pack) throw new Error(`Voice ${req.voice} is not loaded`)
  const t0 = performance.now()
  const phonemes = await phonemizeKokoro(req.text, req.american, await espeak())
  if (cancelled.has(req.id)) return undefined
  const ids = tokenize(phonemes)
  const feeds = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (x) => BigInt(x)), [1, ids.length]),
    style: new ort.Tensor('float32', styleRow(pack, ids.length - 2), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.from([req.speed]), [1]),
  }
  const out = await session.run(feeds)
  const wave = (out.waveform ?? Object.values(out)[0]).data as Float32Array
  return { samples: Float32Array.from(wave), sampleRate: 24000, tokens: ids.length - 2, ms: performance.now() - t0 }
}

async function pump() {
  if (busy) return
  busy = true
  try {
    while (queue.length) {
      const req = queue.shift()!
      if (cancelled.delete(req.id)) {
        post({ type: 'cancelled', id: req.id })
        continue
      }
      try {
        const r = await synthesize(req)
        if (!r || cancelled.delete(req.id)) post({ type: 'cancelled', id: req.id })
        else post({ type: 'audio', id: req.id, ...r }, [r.samples.buffer])
      } catch (e) {
        cancelled.delete(req.id)
        post({ type: 'error', id: req.id, message: e instanceof Error ? e.message : String(e) })
      }
    }
  } finally {
    busy = false
  }
}

scope.onmessage = async (e: MessageEvent<KokoroToWorker>) => {
  const m = e.data
  try {
    switch (m.type) {
      case 'init':
        ort ??= (await import(/* @vite-ignore */ m.ortBase + 'ort.wasm.min.mjs')) as typeof OrtModule
        ort.env.wasm.wasmPaths = m.ortBase
        ort.env.wasm.numThreads = m.threads
        ort.env.wasm.proxy = false
        ort.env.logLevel = 'error'
        void espeak().catch(() => undefined)
        post({ type: 'ok', id: m.id })
        break
      case 'load-model':
        session ??= await ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
        await espeak()
        post({ type: 'ok', id: m.id })
        break
      case 'load-voice':
        packs.set(m.voice, new Float32Array(m.pack))
        post({ type: 'ok', id: m.id })
        break
      case 'synthesize':
        queue.push(m)
        void pump()
        break
      case 'cancel': {
        const i = queue.findIndex((q) => q.id === m.id)
        if (i >= 0) {
          queue.splice(i, 1)
          post({ type: 'cancelled', id: m.id })
        } else if (busy) cancelled.add(m.id)
        break
      }
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: err instanceof Error ? err.message : String(err) })
  }
}

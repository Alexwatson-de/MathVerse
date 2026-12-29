// Piper neural TTS in a module worker: espeak-ng phonemizer (WebAssembly, piper_phonemize)
// followed by the VITS voice model in onnxruntime-web (WebAssembly backend).
// All files are self-hosted; URLs are absolute and supplied by the main thread.

// onnxruntime-web is loaded at runtime from the self-hosted copy (public/tts/ort/ort.wasm.min.mjs) instead of
// being bundled: a bundled ORT makes Vite emit a second 15 MB copy of its .wasm that would never be used.
import type * as OrtModule from 'onnxruntime-web/wasm'
import type { FromWorker, PiperVoiceConfig, ToWorker } from './piper.protocol'

type WorkerScope = { postMessage(m: FromWorker, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null }
const scope = self as unknown as WorkerScope

type EmscriptenModule = { callMain(args: string[]): number }
type PhonemizeFactory = (opts: Record<string, unknown>) => Promise<EmscriptenModule>

type Ort = typeof OrtModule
let ort: Ort
let piperBase = ''
let phonemizer: { factory: PhonemizeFactory; wasm: ArrayBuffer; data: ArrayBuffer } | undefined
let phonemizerLoading: Promise<NonNullable<typeof phonemizer>> | undefined
const voices = new Map<string, { session: OrtModule.InferenceSession; config: PiperVoiceConfig }>()

// Requests run one at a time in arrival order; cancel removes queued work or discards a running result.
const queue: Extract<ToWorker, { type: 'synthesize' }>[] = []
const cancelled = new Set<number>()
let busy = false

const post = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer)

async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`Could not load ${url} (HTTP ${r.status})`)
  return r.arrayBuffer()
}

/** Load piper_phonemize.js (UMD, no ES export) and its .wasm/.data once. */
function loadPhonemizer() {
  if (phonemizer) return Promise.resolve(phonemizer)
  phonemizerLoading ??= (async () => {
    const [js, wasm, data] = await Promise.all([
      fetch(piperBase + 'piper_phonemize.js').then((r) => {
        if (!r.ok) throw new Error(`Could not load the phonemizer (HTTP ${r.status})`)
        return r.text()
      }),
      fetchBuffer(piperBase + 'piper_phonemize.wasm'),
      fetchBuffer(piperBase + 'piper_phonemize.data'),
    ])
    // The script declares `var createPiperPhonemize`; evaluate it in a function scope and return it.
    // `importScripts` is shadowed so Emscripten picks its worker code path inside a module worker.
    const factory = new Function(`var importScripts = function () {};\n${js}\nreturn createPiperPhonemize;`)() as PhonemizeFactory
    phonemizer = { factory, wasm, data }
    return phonemizer
  })()
  return phonemizerLoading
}

/** Text → Piper phoneme ids. The Emscripten program exits after main(), so a fresh instance runs per call. */
async function phonemize(text: string, espeakVoice: string): Promise<number[]> {
  const p = await loadPhonemizer()
  let stdout = ''
  const errors: string[] = []
  const mod = await p.factory({
    print: (s: string) => {
      stdout += s + '\n'
    },
    printErr: (s: string) => {
      errors.push(s)
    },
    wasmBinary: p.wasm,
    getPreloadedPackage: () => p.data,
    locateFile: (f: string) => piperBase + f,
    noInitialRun: true,
  })
  mod.callMain(['-l', espeakVoice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data'])
  const line = stdout.trim().split('\n').find((l) => l.startsWith('{'))
  if (!line) throw new Error(`Phonemizer produced no output${errors.length ? ': ' + errors.join(' ') : ''}`)
  const ids = (JSON.parse(line) as { phoneme_ids?: number[] }).phoneme_ids
  if (!ids?.length) throw new Error('Phonemizer returned no phonemes')
  return ids
}

async function synthesize(req: Extract<ToWorker, { type: 'synthesize' }>) {
  const v = voices.get(req.voice)
  if (!v) throw new Error(`Voice ${req.voice} is not loaded`)
  const t0 = performance.now()
  const ids = await phonemize(req.text, v.config.espeak?.voice || 'en-us')
  if (cancelled.has(req.id)) return undefined
  const inf = v.config.inference
  const feeds: Record<string, OrtModule.Tensor> = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, (x) => BigInt(x)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([req.noiseScale ?? inf.noise_scale, req.lengthScale ?? inf.length_scale, req.noiseW ?? inf.noise_w]), [3]),
  }
  if (v.config.speaker_id_map && Object.keys(v.config.speaker_id_map).length) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(req.speaker ?? 0)]), [1])
  const result = await v.session.run(feeds)
  const out = result.output ?? Object.values(result)[0]
  const samples = Float32Array.from(out.data as Float32Array)
  return { samples, sampleRate: v.config.audio.sample_rate, phonemes: ids.length, ms: performance.now() - t0 }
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

scope.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  try {
    switch (m.type) {
      case 'init': {
        piperBase = m.piperBase
        ort ??= (await import(/* @vite-ignore */ m.ortBase + 'ort.wasm.min.mjs')) as Ort
        ort.env.wasm.wasmPaths = m.ortBase
        ort.env.wasm.numThreads = m.threads
        ort.env.wasm.proxy = false
        ort.env.logLevel = 'error'
        post({ type: 'ready', id: m.id, threads: m.threads })
        // Warm the phonemizer in the background.
        loadPhonemizer().catch(() => undefined)
        break
      }
      case 'load-voice': {
        const t0 = performance.now()
        if (!voices.has(m.voice)) {
          const session = await ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
          voices.set(m.voice, { session, config: m.config })
        }
        await loadPhonemizer()
        post({ type: 'loaded', id: m.id, voice: m.voice, ms: performance.now() - t0 })
        break
      }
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

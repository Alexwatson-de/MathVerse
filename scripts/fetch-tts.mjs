#!/usr/bin/env node
// Self-host the local neural narrators under public/tts/:
//   public/tts/ort/      onnxruntime-web WebAssembly runtime (copied from node_modules)
//   public/tts/kokoro/   Kokoro-82M model (the default natural voice) and its voice packs (downloaded, SHA-256 pinned)
//   public/tts/piper/    piper_phonemize.{js,wasm,data} (espeak-ng phonemizer, copied from node_modules)
//   public/tts/voices/   Piper voice model (smaller fallback voice, downloaded once, verified by SHA-256)
//   public/tts/voices/index.json, public/tts/LICENSES.txt
// Idempotent: files already present with the right hash are skipped. No dependencies (Node ≥ 20).
// The app never fetches models from Hugging Face at runtime; only this build step does.

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'tts')
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main'
const KOKORO_HF = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main'

// Kokoro-82M v1.0 (hexgrad, Apache-2.0), 8-bit quantized ONNX export (onnx-community, Apache-2.0).
export const KOKORO_MODEL = { file: 'model_quantized.onnx', sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' }
// English voice packs with the authors' quality grades; af_heart is the default narrator.
export const KOKORO_VOICES = [
  { id: 'af_heart', name: 'Heart', gender: 'female', lang: 'en-US', grade: 'A', sha256: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b' },
  { id: 'af_bella', name: 'Bella', gender: 'female', lang: 'en-US', grade: 'A-', sha256: 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b' },
  { id: 'af_nicole', name: 'Nicole', gender: 'female', lang: 'en-US', grade: 'B-', sha256: 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a' },
  { id: 'am_michael', name: 'Michael', gender: 'male', lang: 'en-US', grade: 'C+', sha256: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1' },
  { id: 'am_fenrir', name: 'Fenrir', gender: 'male', lang: 'en-US', grade: 'C+', sha256: 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43' },
  { id: 'am_puck', name: 'Puck', gender: 'male', lang: 'en-US', grade: 'C+', sha256: 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0' },
  { id: 'bf_emma', name: 'Emma', gender: 'female', lang: 'en-GB', grade: 'B-', sha256: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73' },
  { id: 'bf_isabella', name: 'Isabella', gender: 'female', lang: 'en-GB', grade: 'C', sha256: '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f' },
  { id: 'bm_george', name: 'George', gender: 'male', lang: 'en-GB', grade: 'C', sha256: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc' },
  { id: 'bm_fable', name: 'Fable', gender: 'male', lang: 'en-GB', grade: 'C', sha256: 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1' },
]

// Pinned voice files. Hashes were computed from the first download (see report); a mismatch fails the build.
export const VOICES = [
  {
    id: 'en_US-kristin-medium',
    name: 'Kristin',
    gender: 'female',
    lang: 'en-US',
    quality: 'medium',
    path: 'en/en_US/kristin/medium',
    licence: 'Public domain (LibriVox recording); Piper model MIT',
    sha256: {
      onnx: '5849957f929cbf720c258f8458692d6103fff2f0e3d3b19c8259474bb06a18d4',
      json: '5681426d4aead22195de70531eeeeddb46493cfaffc5764b2ea3db73428b651c',
    },
  },
]
// Voices removed from earlier builds (deleted from public/tts if present).
const RETIRED = ['en_US-norman-medium.onnx', 'en_US-norman-medium.onnx.json', 'en_US-norman-medium.MODEL_CARD.txt']

// ort.wasm.min.mjs is the WebAssembly-only ORT API (imported at runtime by the worker); it loads the
// ort-wasm-simd-threaded.{mjs,wasm} pair (single- and multi-threaded) from the same folder.
const ORT_FILES = ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']
const PIPER_FILES = ['piper_phonemize.js', 'piper_phonemize.wasm', 'piper_phonemize.data']

const log = (...a) => console.log('[tts]', ...a)
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`

async function sha256(file) {
  const h = createHash('sha256')
  await pipeline(createReadStream(file), h)
  return h.digest('hex')
}

async function copyIfChanged(src, dst) {
  if (!existsSync(src)) throw new Error(`Missing ${src} — run npm install first`)
  if (existsSync(dst)) {
    const [a, b] = await Promise.all([stat(src), stat(dst)])
    if (a.size === b.size && (await sha256(src)) === (await sha256(dst))) return false
  }
  await mkdir(dirname(dst), { recursive: true })
  await copyFile(src, dst)
  return true
}

async function download(url, dst, expected) {
  if (existsSync(dst)) {
    const h = await sha256(dst)
    if (!expected || h === expected) return { hash: h, fetched: false }
    log(`hash mismatch for existing ${dst}; downloading again`)
  }
  await mkdir(dirname(dst), { recursive: true })
  const tmp = `${dst}.part`
  let lastErr
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`)
      const total = Number(res.headers.get('content-length')) || 0
      let loaded = 0
      let shown = 0
      const body = Readable.fromWeb(res.body)
      body.on('data', (chunk) => {
        loaded += chunk.length
        if (process.stdout.isTTY && total && loaded - shown > 4 * 1048576) {
          shown = loaded
          process.stdout.write(`\r[tts]   ${mb(loaded)} / ${mb(total)}   `)
        }
      })
      await pipeline(body, createWriteStream(tmp))
      if (process.stdout.isTTY && total) process.stdout.write('\n')
      const h = await sha256(tmp)
      if (expected && h !== expected) {
        await rm(tmp, { force: true })
        throw new Error(`SHA-256 mismatch for ${url}\n  expected ${expected}\n  got      ${h}`)
      }
      await rename(tmp, dst)
      return { hash: h, fetched: true }
    } catch (e) {
      lastErr = e
      if (String(e.message).includes('SHA-256 mismatch')) throw e
      log(`download failed (attempt ${attempt}): ${e.message}`)
      await new Promise((r) => setTimeout(r, 1500 * attempt))
    }
  }
  throw lastErr
}

async function main() {
  const unpinned = []
  // 1. Runtime files from node_modules.
  const ortDir = join(root, 'node_modules', 'onnxruntime-web', 'dist')
  const ortVersion = JSON.parse(await readFile(join(root, 'node_modules', 'onnxruntime-web', 'package.json'), 'utf8')).version
  for (const f of ORT_FILES) if (await copyIfChanged(join(ortDir, f), join(out, 'ort', f))) log(`copied ort/${f}`)
  const piperDir = join(root, 'node_modules', '@diffusionstudio', 'piper-wasm', 'build')
  for (const f of PIPER_FILES) if (await copyIfChanged(join(piperDir, f), join(out, 'piper', f))) log(`copied piper/${f}`)

  // 2. Kokoro (default natural voice).
  const kdir = join(out, 'kokoro')
  const model = await download(`${KOKORO_HF}/onnx/${KOKORO_MODEL.file}`, join(kdir, KOKORO_MODEL.file), KOKORO_MODEL.sha256)
  const kokoroVoices = []
  for (const v of KOKORO_VOICES) {
    await download(`${KOKORO_HF}/voices/${v.id}.bin`, join(kdir, 'voices', `${v.id}.bin`), v.sha256)
    kokoroVoices.push({ id: v.id, name: v.name, gender: v.gender, lang: v.lang, grade: v.grade, file: `voices/${v.id}.bin`, bytes: 522240 })
  }
  const modelBytes = (await stat(join(kdir, KOKORO_MODEL.file))).size
  await writeFile(
    join(kdir, 'index.json'),
    JSON.stringify({ version: 1, model: KOKORO_MODEL.file, modelBytes, sampleRate: 24000, sha256: model.hash, voices: kokoroVoices }, null, 2) + '\n',
  )
  log(`kokoro ready (${mb(modelBytes)} model, ${kokoroVoices.length} voices)`)

  // 3. Piper voices.
  for (const f of RETIRED) await rm(join(out, 'voices', f), { force: true })
  const index = []
  const cards = []
  for (const v of VOICES) {
    const base = `${HF}/${v.path}`
    const dir = join(out, 'voices')
    const onnx = await download(`${base}/${v.id}.onnx`, join(dir, `${v.id}.onnx`), v.sha256.onnx)
    const json = await download(`${base}/${v.id}.onnx.json`, join(dir, `${v.id}.onnx.json`), v.sha256.json)
    if (!v.sha256.onnx) unpinned.push(`${v.id}.onnx ${onnx.hash}`)
    if (!v.sha256.json) unpinned.push(`${v.id}.onnx.json ${json.hash}`)
    // The model card is documentation only (not hashed: Hugging Face may reformat it).
    const cardFile = join(dir, `${v.id}.MODEL_CARD.txt`)
    if (!existsSync(cardFile)) {
      try {
        const r = await fetch(`${base}/MODEL_CARD`)
        if (r.ok) await writeFile(cardFile, await r.text())
      } catch {
        /* optional */
      }
    }
    const config = JSON.parse(await readFile(join(dir, `${v.id}.onnx.json`), 'utf8'))
    const bytes = (await stat(join(dir, `${v.id}.onnx`))).size + (await stat(join(dir, `${v.id}.onnx.json`))).size
    index.push({
      id: v.id,
      name: v.name,
      gender: v.gender,
      lang: v.lang,
      quality: v.quality,
      bytes,
      licence: v.licence,
      sampleRate: config.audio?.sample_rate ?? 22050,
      model: `${v.id}.onnx`,
      config: `${v.id}.onnx.json`,
      sha256: onnx.hash,
    })
    cards.push(`--- ${v.id} (${v.name}, ${v.gender}) ---\nSource: ${base}/\n${existsSync(cardFile) ? (await readFile(cardFile, 'utf8')).trim() : v.licence}\n`)
    log(`voice ${v.id} ready (${mb(bytes)})`)
  }
  await writeFile(join(out, 'voices', 'index.json'), JSON.stringify({ version: 1, voices: index }, null, 2) + '\n')

  // 4. Licences.
  const licences = `MathVerse self-hosted speech synthesis components
=================================================

These files are served from this folder so narration works offline with no external service.

onnxruntime-web ${ortVersion} (ort/)
  Copyright (c) Microsoft Corporation. MIT License.
  https://github.com/microsoft/onnxruntime

Kokoro-82M v1.0 (kokoro/), the default narrator
  Model and voice packs: Copyright hexgrad, Apache License 2.0. https://huggingface.co/hexgrad/Kokoro-82M
  ONNX export (8-bit quantized): onnx-community/Kokoro-82M-v1.0-ONNX, Apache License 2.0.
  Text front end ported from kokoro-js 1.2.1 (Apache License 2.0). Phonemes come from the phonemizer
  package 1.2.1 (Apache License 2.0), which contains espeak-ng compiled to WebAssembly (GPL-3.0-or-later;
  source https://github.com/espeak-ng/espeak-ng); it is bundled into the speech worker.

piper-phonemize WebAssembly build (piper/piper_phonemize.js, .wasm, .data)
  @diffusionstudio/piper-wasm (MIT), built from rhasspy/piper-phonemize (MIT)
  https://github.com/diffusion-studio/piper-wasm  https://github.com/rhasspy/piper-phonemize
  Contains espeak-ng and its language data (piper_phonemize.data), licensed GPL-3.0-or-later.
  espeak-ng source code: https://github.com/espeak-ng/espeak-ng (fork used by Piper:
  https://github.com/rhasspy/espeak-ng). The phonemizer runs as a separate program
  (its own WebAssembly module, invoked with command-line arguments).

Piper text-to-speech (https://github.com/rhasspy/piper), MIT License. Voice models:
${cards.join('\n')}`
  await writeFile(join(out, 'LICENSES.txt'), licences)

  if (unpinned.length) {
    log('WARNING: these files have no pinned SHA-256 yet. Add them to scripts/fetch-tts.mjs:')
    for (const u of unpinned) log('  ' + u)
    if (process.env.CI) throw new Error('Unpinned TTS downloads in CI')
  }
  log('done')
}

main().catch((e) => {
  console.error('[tts] FAILED:', e.message)
  process.exit(1)
})

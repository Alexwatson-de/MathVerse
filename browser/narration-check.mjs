// Browser verification of the narration engine against the running dev server.
//   npm run dev   (port 5273)   then   node browser/narration-check.mjs
// Installs the Kristin Piper voice, synthesizes three sentences, reports duration,
// RMS and real-time factor, saves artifacts/tmp-narration.wav, and lists system voices.

import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.MV_URL ?? 'http://127.0.0.1:5273/'

const browser = await chromium.launch()
const page = await browser.newPage()
const external = []
const requested = []
page.on('request', (r) => {
  const u = new URL(r.url())
  if (u.origin !== new URL(BASE).origin && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(r.url())
  if (u.pathname.includes('/tts/')) requested.push(u.pathname)
})
const logs = []
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`))
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
// 1. The app itself loads.
await page.goto(BASE, { waitUntil: 'load' })
await page.waitForTimeout(3000)
const appTitle = await page.title()
// 2. Run the engine from a same-origin page without the Vite HMR client, so edits made by
//    other people to the app during the run cannot reload the page mid-synthesis.
await page.goto(new URL('tts/LICENSES.txt', BASE).href, { waitUntil: 'load' })

// Vite may reload the page once when it first discovers onnxruntime-web (dependency optimisation).
const check = () => page.evaluate(async () => {
  const m = await import('/src/narration/service.ts')
  const { defaultVoiceSettings } = await import('/src/narration/types.ts')
  const { rmsDb } = await import('/src/narration/dsp.ts')
  const { concat } = await import('/src/narration/dsp.ts')
  const svc = new m.NarrationService({ ttsBase: location.origin + '/tts/' })
  const settings = { ...defaultVoiceSettings, engine: 'auto', voice: 'en_US-kristin-medium' }
  const out = { progress: [], clips: [], system: [], errors: [] }
  out.statusBefore = await svc.voiceStatus('en_US-kristin-medium')
  out.canRenderBefore = await svc.canRender(settings)
  const t0 = performance.now()
  let last = 0
  await svc.installVoice('en_US-kristin-medium', (p) => {
    if (p.stage !== 'download' || p.loaded - last > 16e6 || p.loaded === p.total) {
      last = p.loaded
      out.progress.push(`${p.stage} ${Math.round(p.loaded / 1e6)}/${Math.round(p.total / 1e6)} MB`)
    }
  })
  out.installSeconds = (performance.now() - t0) / 1000
  out.statusAfter = await svc.voiceStatus('en_US-kristin-medium')
  out.canRenderAfter = await svc.canRender(settings)
  out.engine = (await svc.engine(settings)).id
  const sentences = [
    'The derivative of x² is 2x.',
    'Launched at 18 m/s and 52°, the ball reaches 10.3 m and lands after 2.95 s, 32.7 m away, with g = 9.81 m/s².',
    'As h → 0 the secant slope (f(x + h) − f(x))/h approaches f′(x).',
  ]
  const parts = []
  for (const text of sentences) {
    const s = performance.now()
    const clip = await svc.clip(text, settings)
    const wall = (performance.now() - s) / 1000
    const t = svc.piper.lastTiming
    out.clips.push({
      text,
      spoken: clip.spoken,
      duration: +clip.duration.toFixed(3),
      rawSeconds: t ? +(t.samples / t.sampleRate).toFixed(3) : null,
      rmsDb: +rmsDb(clip.samples).toFixed(1),
      synthSeconds: t ? +(t.ms / 1000).toFixed(3) : null,
      wallSeconds: +wall.toFixed(3),
      rtf: t ? +(t.ms / 1000 / (t.samples / t.sampleRate)).toFixed(3) : null,
      estimate: +svc.estimate(text, settings).toFixed(2),
      sampleRate: clip.sampleRate,
    })
    parts.push(clip.samples)
  }
  // Cached second request must be instant.
  const c0 = performance.now()
  await svc.clip(sentences[0], settings)
  out.cachedMs = +(performance.now() - c0).toFixed(1)
  // Native speed: rate 1.4 must be shorter.
  const fast = await svc.clip(sentences[0], { ...settings, rate: 1.4 })
  out.rate14Duration = +fast.duration.toFixed(3)
  const high = await svc.clip(sentences[0], { ...settings, pitch: 3 })
  out.pitch3Duration = +high.duration.toFixed(3)
  const wav = m.encodeWav(concat(parts, 22050, 350), 22050)
  const bytes = new Uint8Array(await wav.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  out.wav = btoa(bin)
  out.crossOriginIsolated = crossOriginIsolated
  out.utterance = typeof SpeechSynthesisUtterance
  try {
    out.systemAvailable = await svc.system.available()
    out.system = (await svc.system.voices(settings)).map((v) => `${v.name} [${v.lang}] ${v.gender ?? '?'}`)
  } catch (e) {
    out.errors.push(String(e))
  }
  out.voices = (await svc.voices(settings)).map((v) => `${v.engine}:${v.name} ${v.gender ?? ''} ${v.download ? Math.round(v.download / 1e6) + ' MB' : 'ready'}`)
  return out
})
let result
for (let attempt = 1; ; attempt++) {
  try {
    result = await check()
    break
  } catch (e) {
    if (attempt >= 3 || !/context was destroyed|navigation/i.test(String(e))) throw e
    await page.waitForLoadState('load')
    await page.waitForTimeout(1500)
  }
}

await mkdir(join(root, 'artifacts'), { recursive: true })
await writeFile(join(root, 'artifacts', 'tmp-narration.wav'), Buffer.from(result.wav, 'base64'))
delete result.wav
result.appTitle = appTitle
result.externalRequests = external
result.ttsRequests = [...new Set(requested)]
result.consoleErrors = logs.filter((l) => /error/i.test(l)).slice(0, 10)
console.log(JSON.stringify(result, null, 2))

const ok =
  result.statusAfter === 'ready' &&
  result.canRenderAfter &&
  result.clips.every((c) => c.duration >= 1.5 && c.duration <= 20 && c.rmsDb > -35) &&
  external.length === 0
await browser.close()
if (!ok) {
  console.error('narration check FAILED')
  process.exit(1)
}
console.log('narration check passed')

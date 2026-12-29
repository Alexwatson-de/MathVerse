// Browser verification of the lesson video renderer against the running dev server.
//   npm run dev   (port 5273)   then   node browser/video-check.mjs
// Installs the natural voice (Kokoro "Heart" by default), synthesizes every sentence, compiles lessons with the real clip
// durations, renders them with src/video/render.ts in headless Chromium and writes artifacts/video/*.
// Then checks each file with ffprobe/ffmpeg (streams, size, fps, duration, loudness) and extracts
// PNG frames from the middle of four scenes for visual review.
//
// Env: MV_URL (default http://127.0.0.1:5273/), MV_VOICE (default af_heart), MV_VIDEO_QUICK=1 (no voice, estimated durations,
// short projectile only), MV_VIDEO_JOBS=projectile,derivative,pendulum, MV_GL=swiftshader (software WebGL
// instead of the default ANGLE/Metal GPU).

import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.MV_URL ?? 'http://127.0.0.1:5273/'
const OUT = join(root, 'artifacts', 'video')
const FRAMES = join(OUT, 'frames')
const FFPROBE = process.env.FFPROBE ?? '/opt/homebrew/bin/ffprobe'
const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg'
const QUICK = process.env.MV_VIDEO_QUICK === '1'
const VOICE = process.env.MV_VOICE ?? 'af_heart'

const allJobs = [
  { name: 'projectile-16x9-720p', concept: 'projectile', short: false, options: { aspect: '16:9', resolution: 720, fps: 30, format: 'mp4', subtitles: true, quality: 'high' } },
  { name: 'derivative-9x16-720p-short', concept: 'derivative', short: true, options: { aspect: '9:16', resolution: 720, fps: 30, format: 'mp4', subtitles: true, quality: 'high' } },
  { name: 'pendulum-1x1-720p-3scenes', concept: 'pendulum', short: false, firstExplainOnly: true, options: { aspect: '1:1', resolution: 720, fps: 30, format: 'webm', subtitles: true, quality: 'high' } },
]
const wanted = (process.env.MV_VIDEO_JOBS ?? (QUICK ? 'projectile' : 'projectile,derivative,pendulum')).split(',')
const jobs = allJobs.filter((j) => wanted.includes(j.concept)).map((j) => (QUICK ? { ...j, name: j.name + '-quick', short: true } : j))

// Default: the Mac GPU through ANGLE/Metal (headless works on Apple Silicon); MV_GL=swiftshader for software WebGL.
const args = process.env.MV_GL === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ args })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const logs = []
page.on('console', (m) => {
  const t = `${m.type()}: ${m.text()}`
  logs.push(t)
  if (m.type() === 'error' || m.type() === 'warning') console.log('  [page]', t.slice(0, 300))
})
page.on('pageerror', (e) => {
  logs.push(`pageerror: ${e.message}`)
  console.log('  [pageerror]', e.message)
})
await page.exposeFunction('__videoProgress', (s) => process.stdout.write(s))

// A same-origin standards-mode page without the app (and without the app's HMR-driven reloads).
async function openBlank() {
  await page.goto(new URL('tts/LICENSES.txt', BASE).href, { waitUntil: 'load' })
  await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MathVerse video check</title></head><body style="margin:0;background:#0d1015"></body></html>')
}
await openBlank()

// Warm up: the first import of new modules may make Vite optimise dependencies and reload the page once.
const modules = ['/src/video/render.ts', '/src/video/tex.ts', '/src/narration/service.ts', '/src/concepts/registry.ts', '/src/lessons/registry.ts', '/src/lessons/compile.ts', '/src/lessons/soundtrack.ts', '/src/audio/types.ts', '/src/audio/mixer.ts']
for (let attempt = 1; ; attempt++) {
  try {
    await page.evaluate(async (mods) => {
      for (const m of mods) await import(m)
      const { texImage } = await import('/src/video/tex.ts')
      await texImage('x^2', { fontPx: 20, color: '#fff' })
    }, modules)
    await page.waitForTimeout(2500)
    await page.evaluate(() => 1)
    if (await page.evaluate(() => document.title === 'MathVerse video check')) break
    throw Error('navigation: page was reloaded')
  } catch (e) {
    if (attempt >= 4 || !/context was destroyed|navigation/i.test(String(e))) throw e
    console.log('  (page reloaded by Vite dependency optimisation – retrying)')
    await page.waitForLoadState('load').catch(() => {})
    await page.waitForTimeout(2000)
    await openBlank()
  }
}

const env = await page.evaluate(async () => {
  const gl = document.createElement('canvas').getContext('webgl2')
  const info = gl?.getExtension('WEBGL_debug_renderer_info')
  const { supportedFormats } = await import('/src/video/render.ts')
  return { renderer: gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null, ua: navigator.userAgent, formats: await supportedFormats() }
})
console.log('WebGL:', env.renderer)
console.log('Formats:', JSON.stringify(env.formats))

if (!QUICK) {
  console.log(`Installing natural voice ${VOICE} …`)
  const t0 = Date.now()
  await page.evaluate(async (voice) => {
    const { NarrationService } = await import('/src/narration/service.ts')
    const svc = (window.__svc = new NarrationService({ ttsBase: location.origin + '/tts/' }))
    let last = 0
    await svc.installVoice(voice, (p) => {
      if (p.stage !== 'download' || p.loaded - last > 16e6 || p.loaded === p.total) {
        last = p.loaded
        window.__videoProgress(`  voice ${p.stage} ${Math.round(p.loaded / 1e6)}/${Math.round(p.total / 1e6)} MB\n`)
      }
    })
  }, VOICE)
  console.log(`Voice ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
}

const results = []
for (const job of jobs) {
  console.log(`\n=== ${job.name} ===`)
  const meta = await page.evaluate(
    async ({ job, quick, voice }) => {
      const { byId } = await import('/src/concepts/registry.ts')
      const { defaults } = await import('/src/concepts/types.ts')
      const { buildLesson } = await import('/src/lessons/registry.ts')
      const { compileLesson } = await import('/src/lessons/compile.ts')
      const { sentencesOf } = await import('/src/lessons/soundtrack.ts')
      const { defaultMix } = await import('/src/audio/types.ts')
      const { defaultVoiceSettings } = await import('/src/narration/types.ts')
      const { renderLessonVideo } = await import('/src/video/render.ts')
      const concept = byId(job.concept)
      const values = defaults(concept)
      const script = buildLesson(concept, values)
      const settings = { ...defaultVoiceSettings, voice }
      const pause = settings.pauseMs / 1000
      let edits
      if (job.firstExplainOnly) {
        const explain = script.scenes.filter((s) => s.kind === 'explain')
        edits = { scenes: Object.fromEntries(explain.slice(1).map((s) => [s.id, { include: false }])) }
      }
      const estimate = (s) => s.split(/\s+/).length / 2.6 + 0.3
      const draft = compileLesson(script, concept, values, { detail: 'standard', durationOf: estimate, pause, short: job.short, edits })
      let clips = null
      const t0 = performance.now()
      if (!quick) {
        const texts = sentencesOf(draft)
        clips = await window.__svc.prepare(texts, settings, { onProgress: (d, n) => window.__videoProgress(`\r  narration ${d}/${n}`) })
        window.__videoProgress('\n')
        if (clips.size !== texts.length) throw Error(`Only ${clips.size}/${texts.length} sentences synthesized`)
      }
      const synthSeconds = (performance.now() - t0) / 1000
      const timeline = compileLesson(script, concept, values, {
        detail: 'standard',
        durationOf: (s) => clips?.get(s)?.duration ?? estimate(s),
        pause,
        short: job.short,
        edits,
      })
      const phases = {}
      let lastPrint = 0
      const result = await renderLessonVideo({
        concept,
        timeline,
        clips,
        mix: { ...defaultMix, music: { ...defaultMix.music, track: timeline.music } },
        options: job.options,
        onProgress: (p) => {
          const now = performance.now()
          phases[p.phase] ??= { start: now }
          phases[p.phase].end = now
          if (p.phase === 'video' && p.frame) phases.previewSeen = `${p.frame.width}x${p.frame.height}`
          if (now - lastPrint > 2000 || p.done === p.total) {
            lastPrint = now
            window.__videoProgress(`\r  ${p.phase} ${p.done}/${p.total}      `)
          }
        },
      })
      window.__videoProgress('\n')
      window.__blob = result.blob
      const { blob, ...rest } = result
      return {
        ...rest,
        size: blob.size,
        synthSeconds,
        videoPhaseSeconds: phases.video ? (phases.video.end - phases.video.start) / 1000 : null,
        phases: Object.fromEntries(Object.entries(phases).filter(([, v]) => typeof v === 'object').map(([k, v]) => [k, +((v.end - v.start) / 1000).toFixed(2)])),
        preview: phases.previewSeen,
        clips: clips?.size ?? 0,
        scenes: timeline.scenes.map((s) => ({ id: s.id, title: s.title, start: s.start, end: s.end, formula: s.formula ?? null })),
      }
    },
    { job, quick: QUICK, voice: VOICE },
  )
  // Transfer the file in base64 chunks.
  const parts = []
  for (let offset = 0; offset < meta.size; offset += 4 << 20) {
    const b64 = await page.evaluate(async (offset) => {
      const buf = new Uint8Array(await window.__blob.slice(offset, offset + (4 << 20)).arrayBuffer())
      let s = ''
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      return btoa(s)
    }, offset)
    parts.push(Buffer.from(b64, 'base64'))
  }
  await mkdir(FRAMES, { recursive: true })
  const file = join(OUT, `${job.name}.${meta.extension}`)
  await writeFile(file, Buffer.concat(parts))

  // ——— verify ———
  const probe = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,sample_rate,channels,duration:format=duration,format_name,bit_rate', '-of', 'json', file]).toString())
  const streams = probe.streams
  const v = streams.filter((s) => s.codec_type === 'video')
  const a = streams.filter((s) => s.codec_type === 'audio')
  const fileDuration = +probe.format.duration
  let volText = ''
  try {
    volText = execFileSync('sh', ['-c', `"${FFMPEG}" -hide_banner -nostats -i "${file}" -map 0:a:0 -af volumedetect -f null - 2>&1`]).toString()
  } catch (e) {
    volText = String(e.stdout ?? e)
  }
  const mean = +(/mean_volume:\s*(-?[\d.]+) dB/.exec(volText)?.[1] ?? NaN)
  const max = +(/max_volume:\s*(-?[\d.]+) dB/.exec(volText)?.[1] ?? NaN)
  const expectV = job.options.format === 'mp4' ? 'h264' : ['vp9', 'vp8']
  const fpsOf = (r) => {
    const [n, d] = r.split('/').map(Number)
    return n / (d || 1)
  }
  const checks = {
    oneVideo: v.length === 1,
    oneAudio: a.length === 1,
    videoCodec: v[0] && (Array.isArray(expectV) ? expectV.includes(v[0].codec_name) : v[0].codec_name === expectV),
    size: v[0]?.width === meta.width && v[0]?.height === meta.height,
    fps: v[0] && Math.abs(fpsOf(v[0].avg_frame_rate !== '0/0' ? v[0].avg_frame_rate : v[0].r_frame_rate) - meta.fps) < 0.6,
    audioCodec: a[0] && ['aac', 'opus'].includes(a[0].codec_name),
    sampleRate: a[0] && +a[0].sample_rate === 48000,
    duration: Math.abs(fileDuration - meta.duration) <= 0.2,
    loud: mean > -40,
  }
  // Frames from the middle of four scenes spread over the lesson.
  const n = meta.scenes.length
  const pick = [...new Set([1, Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1].map((i) => Math.min(n - 1, Math.max(0, i))))]
  if (pick.length < 4) pick.unshift(0)
  const frames = []
  for (const i of [...new Set(pick)].slice(0, 4)) {
    const s = meta.scenes[i]
    const t = (s.start + s.end) / 2
    const png = join(FRAMES, `${job.name}-scene${i + 1}-${s.id}.png`)
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', png])
    frames.push({ scene: s.id, t: +t.toFixed(2), png })
  }
  const fpsRender = meta.frames / meta.seconds
  const summary = {
    job: job.name,
    file,
    bytes: meta.size,
    mime: meta.mime,
    videoCodec: meta.videoCodec,
    audioCodec: meta.audioCodec,
    timelineDuration: +meta.duration.toFixed(3),
    fileDuration,
    frames: meta.frames,
    renderSeconds: +meta.seconds.toFixed(1),
    renderFps: +fpsRender.toFixed(2),
    videoPhaseFps: meta.videoPhaseSeconds ? +(meta.frames / meta.videoPhaseSeconds).toFixed(2) : null,
    phases: meta.phases,
    synthSeconds: +meta.synthSeconds.toFixed(1),
    clips: meta.clips,
    preview: meta.preview,
    streams,
    meanVolumeDb: mean,
    maxVolumeDb: max,
    checks,
    pass: Object.values(checks).every(Boolean),
    frames: frames,
  }
  console.log(JSON.stringify({ ...summary, streams: streams.map((s) => `${s.codec_type}:${s.codec_name} ${s.width ?? ''}${s.width ? 'x' + s.height : ''} ${s.avg_frame_rate ?? ''} ${s.sample_rate ?? ''}`) }, null, 1))
  results.push(summary)
}

const errors = logs.filter((l) => l.startsWith('pageerror') || l.startsWith('error'))
await writeFile(join(OUT, QUICK ? 'report-quick.json' : 'report.json'), JSON.stringify({ when: new Date().toISOString(), env, results, errors }, null, 2))
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} files pass; ${errors.length} page errors`)
await browser.close()
process.exit(results.every((r) => r.pass) ? 0 : 1)

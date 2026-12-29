// Browser verification of the audio layer against the running dev server (does not start/stop it).
// Usage: node browser/audio-check.mjs   (MV_DEV overrides http://127.0.0.1:5273)
// Writes artifacts/tmp-audio-*.wav and prints analyse() numbers, an ffmpeg volumedetect cross-check,
// and live-player clock readings.
import { chromium } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const base = process.env.MV_DEV || 'http://127.0.0.1:5273'
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
// A plain same-origin document is enough for dynamic imports through Vite.
await page.goto(base + '/src/audio/types.ts')

const out = await page.evaluate(async () => {
  const mixer = await import('/src/audio/mixer.ts')
  const music = await import('/src/audio/music.ts')
  const sfx = await import('/src/audio/sfx.ts')
  const { defaultMix } = await import('/src/audio/types.ts')

  // Voice-like test signal: 220 Hz buzz through three formant resonators, ~4 syllables/s.
  function fakeSpeech(seconds, sr, level) {
    const n = Math.round(seconds * sr)
    const o = new Float32Array(n)
    const res = [
      [700, 110, 1],
      [1220, 120, 0.5],
      [2600, 160, 0.25],
    ].map(([f, bw, g]) => {
      const r = Math.exp((-Math.PI * bw) / sr)
      return { a1: 2 * r * Math.cos((2 * Math.PI * f) / sr), a2: -r * r, g: g * (1 - r), y1: 0, y2: 0 }
    })
    let ph = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr
      ph += (220 * (1 + 0.05 * Math.sin(2 * Math.PI * 0.7 * t))) / sr
      if (ph >= 1) ph -= 1
      let y = 0
      for (const q of res) {
        const v = q.g * (1 - 2 * ph) + q.a1 * q.y1 + q.a2 * q.y2
        q.y2 = q.y1
        q.y1 = v
        y += v
      }
      o[i] =
        y * Math.max(0, Math.sin(2 * Math.PI * 2 * t)) ** 0.6 * Math.min(1, t / 0.02, (seconds - t) / 0.02)
    }
    let p = 0
    for (const v of o) p = Math.max(p, Math.abs(v))
    for (let i = 0; i < n; i++) o[i] *= level / p
    return o
  }
  function wavB64(buf) {
    const ch = buf.numberOfChannels
    const n = buf.length
    const data = new DataView(new ArrayBuffer(44 + n * ch * 2))
    const w = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)))
    w(0, 'RIFF')
    data.setUint32(4, 36 + n * ch * 2, true)
    w(8, 'WAVEfmt ')
    data.setUint32(16, 16, true)
    data.setUint16(20, 1, true)
    data.setUint16(22, ch, true)
    data.setUint32(24, buf.sampleRate, true)
    data.setUint32(28, buf.sampleRate * ch * 2, true)
    data.setUint16(32, ch * 2, true)
    data.setUint16(34, 16, true)
    w(36, 'data')
    data.setUint32(40, n * ch * 2, true)
    const cs = [...Array(ch)].map((_, c) => buf.getChannelData(c))
    for (let i = 0; i < n; i++)
      for (let c = 0; c < ch; c++)
        data.setInt16(
          44 + (i * ch + c) * 2,
          Math.max(-32768, Math.min(32767, Math.round(cs[c][i] * 32767))),
          true,
        )
    const bytes = new Uint8Array(data.buffer)
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }

  const clips = [
    { start: 2, samples: fakeSpeech(5, 22050, 0.25), sampleRate: 22050 },
    { start: 10, samples: fakeSpeech(6, 24000, 0.5), sampleRate: 24000 },
  ]
  const names = ['transition', 'select', 'rotate', 'connect', 'accumulate', 'reveal']
  const track = {
    duration: 20,
    clips,
    cues: names.map((sfx, i) => ({ at: [1, 8.0, 8.4, 9.4, 16.6, 18.2][i], sfx })),
    speech: clips.map((c) => ({ start: c.start, end: c.start + c.samples.length / c.sampleRate })),
  }
  const t0 = performance.now()
  const mix = await mixer.mixSoundtrack(track, defaultMix)
  const mixMs = Math.round(performance.now() - t0)
  const stems = await mixer.renderStems(track, defaultMix)
  const files = { mix: wavB64(mix) }
  const result = {
    mixMs,
    mix: mixer.analyse(mix, track.speech),
    stems: Object.fromEntries(Object.entries(stems).map(([k, b]) => [k, mixer.analyse(b, track.speech)])),
    cues: track.cues.map((c) => ({
      ...c,
      rmsBefore: mixer.rmsDbBetween(stems.sfx, c.at - 0.05, c.at),
      rmsFirst50ms: mixer.rmsDbBetween(stems.sfx, c.at, c.at + 0.05),
    })),
    music: {},
    sfx: {},
  }
  for (const t of music.tracks) {
    const s = performance.now()
    const b = await music.renderMusic(t.id, 20)
    result.music[t.id] = { ...mixer.analyse(b, []), ms: Math.round(performance.now() - s) }
    files['music-' + t.id] = wavB64(b)
  }
  for (const n of names) {
    const b = await sfx.renderSfx(n)
    result.sfx[n] = mixer.analyse(b, [])
    files['sfx-' + n] = wavB64(b)
  }
  // Determinism in the browser engine: a second mix is bit-identical.
  music.clearMusicCache()
  sfx.clearSfxCache()
  const again = await mixer.mixSoundtrack(track, defaultMix)
  let diff = 0
  for (let c = 0; c < 2; c++) {
    const a = mix.getChannelData(c)
    const b = again.getChannelData(c)
    for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i] - b[i]))
  }
  result.secondMixMaxDiff = diff
  return { result, files }
})

fs.mkdirSync('artifacts', { recursive: true })
console.log('== offline mix (20 s, two synthetic speech clips, six cues, defaultMix) ==')
console.log(JSON.stringify(out.result, null, 1))
console.log('\n== ffmpeg volumedetect (independent check) ==')
for (const [name, b64] of Object.entries(out.files)) {
  const file = `artifacts/tmp-audio-${name}.wav`
  fs.writeFileSync(file, Buffer.from(b64, 'base64'))
  const vd = spawnSync(
    '/opt/homebrew/bin/ffmpeg',
    ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'],
    {
      encoding: 'utf8',
    },
  ).stderr
  const probe = execFileSync(
    '/opt/homebrew/bin/ffprobe',
    ['-v', 'error', '-show_entries', 'stream=sample_rate,channels,duration', '-of', 'csv=p=0', file],
    {
      encoding: 'utf8',
    },
  ).trim()
  const err = vd
  console.log(
    file.padEnd(42),
    probe.padEnd(22),
    (err.match(/mean_volume: \S+ dB/) || [''])[0],
    (err.match(/max_volume: \S+ dB/) || [''])[0],
  )
}

// Quality bar, evaluated on the Chromium render (just-in-time offline path).
const r = out.result
const checks = {
  'narration ≥ 15 dB over music in speech': r.stems.narration.rmsInDb - r.stems.music.rmsInDb >= 15,
  'music between sentences −28…−20 dBFS (mix)': r.mix.rmsOutDb > -28 && r.mix.rmsOutDb < -20,
  'no clipping (peak ≤ −0.9 dBFS)': r.mix.peakDb <= -0.9,
  'sfx energy within 50 ms of every cue': r.cues.every(
    (c) => c.rmsFirst50ms > -50 && (c.rmsBefore === null || c.rmsBefore < c.rmsFirst50ms - 20),
  ),
  'mix length = duration': r.mix.duration === 20,
  'music tracks ≈ −26 dBFS RMS': Object.values(r.music).every((m) => Math.abs(m.rmsDb + 26) < 1),
  'sfx peaks ≈ −12 dBFS': Object.values(r.sfx).every((m) => Math.abs(m.peakDb + 12) < 0.05),
  'repeat render within 1e-6': r.secondMixMaxDiff <= 1e-6,
}
console.log('\n== checks ==')
for (const [k, v] of Object.entries(checks)) console.log(v ? 'PASS' : 'FAIL', k)
const live = await page.evaluate(async () => {
  const { createLessonAudio } = await import('/src/audio/player.ts')
  const { defaultMix } = await import('/src/audio/types.ts')
  const sr = 22050
  const tone = (sec) =>
    Float32Array.from(
      { length: sec * sr },
      (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr) * Math.min(1, i / 400),
    )
  const ended = []
  const p = createLessonAudio({ onEnded: () => ended.push(performance.now()) })
  await p.load(
    {
      duration: 12,
      clips: [
        { start: 0.5, samples: tone(2), sampleRate: sr },
        { start: 10, samples: tone(1), sampleRate: sr },
      ],
      cues: [
        { at: 0.2, sfx: 'select' },
        { at: 10.5, sfx: 'reveal' },
      ],
      speech: [
        { start: 0.5, end: 2.5 },
        { start: 10, end: 11 },
      ],
    },
    defaultMix,
  )
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const sample = async (label, n, ms) => {
    for (let i = 0; i < n; i++) {
      log.push([label, Math.round(performance.now()), +p.clock().toFixed(3)])
      await sleep(ms)
    }
  }
  // Headless output devices can take a moment to start; wait until the audio clock moves.
  await p.play(0)
  for (let i = 0; i < 100 && p.context.currentTime < 0.05; i++) await sleep(20)
  p.pause()
  await p.play(0)
  const state = p.context.state
  await sample('play(0)', 6, 100)
  p.pause()
  const paused = p.clock()
  await sample('paused', 3, 100)
  await p.play(p.clock())
  await sample('resume', 4, 100)
  await p.play(9.5) // seek = pause + play(T)
  await sample('seek 9.5', 3, 100)
  p.setSpeed(2)
  await sample('speed 2', 5, 100)
  p.setSpeed(0.5)
  await sample('speed 0.5', 3, 100)
  p.setSpeed(2)
  await sample('speed 2 (to end)', 9, 100)
  // Cost of the narration engine's time-stretch on 60 s of 22.05 kHz speech-like audio.
  const stretchMs = {}
  try {
    const { timeStretch } = await import('/src/narration/dsp.ts')
    const x = tone(60)
    for (const f of [0.5, 2]) {
      const t0 = performance.now()
      timeStretch(x, sr, f)
      stretchMs['factor ' + f] = Math.round(performance.now() - t0)
    }
  } catch (e) {
    stretchMs.error = String(e)
  }
  const result = {
    state,
    paused,
    ended: ended.length,
    playingAfterEnd: p.playing,
    final: p.clock(),
    stretchMs,
    log,
  }
  p.dispose()
  return result
})

console.log('\n== live player (Chromium, real AudioContext) ==')
console.log(
  'context state after play():',
  live.state,
  '| paused at',
  live.paused,
  '| onEnded fired',
  live.ended,
  '| playing after end',
  live.playingAfterEnd,
  '| final clock',
  live.final,
)
let prevLabel = ''
let mono = true
for (let i = 0; i < live.log.length; i++) {
  const [label, ms, c] = live.log[i]
  if (i && label === live.log[i - 1][0] && c < live.log[i - 1][2]) mono = false
  const rate =
    i && label === live.log[i - 1][0]
      ? ((c - live.log[i - 1][2]) / ((ms - live.log[i - 1][1]) / 1000)).toFixed(2)
      : ''
  console.log(
    label === prevLabel ? ''.padEnd(18) : label.padEnd(18),
    String(c).padStart(7),
    rate && `  rate ${rate}`,
  )
  prevLabel = label
}
console.log('monotonic within each segment:', mono)
console.log('timeStretch cost for 60 s of narration (ms):', JSON.stringify(live.stretchMs))
console.log('page errors:', errors.length ? errors : 'none')
await browser.close()

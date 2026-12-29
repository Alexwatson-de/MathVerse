// Narrated lesson → video file (MP4 or WebM with video AND audio), rendered frame by frame.
//
//   audio: soundtrackOf(timeline, clips) → mixSoundtrack (narration + music + sfx, ducked) → AudioBuffer 48 kHz stereo
//   video: for each frame T = i / fps: stateAt / cameraAt → dedicated off-screen Host (pixel ratio 1) → renderNow
//          → 2D composition canvas → drawOverlay → mediabunny CanvasSource (back-pressure awaited)
//   mux:   mediabunny Output (MP4: H.264 + AAC, or Opus when AAC cannot be encoded; WebM: VP9/VP8 + Opus)
//
// Lessons are deterministic (a pure function of lesson time), so the video matches the live player exactly.
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny'
import '@fontsource-variable/inter/index.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import type { Concept, SceneHandle, Values } from '../concepts/types'
import { cameraAt, stateAt, type LessonTimeline } from '../lessons/compile'
import { soundtrackOf } from '../lessons/soundtrack'
import { mixSoundtrack } from '../audio/mixer'
import type { MixSettings } from '../audio/types'
import type { SpokenClip } from '../narration/types'
import { Host, type View } from '../visualization/host'
import { Kit } from '../visualization/kit'
import { drawOverlay, formulasOf, projectLabels, theme, type OverlayAssets } from './draw'
import { videoLayout, videoSize, type Aspect, type Resolution } from './layout'
import { texImage } from './tex'

export type VideoFormat = 'mp4' | 'webm'
export type VideoOptions = {
  aspect: Aspect
  resolution: Resolution
  fps: 24 | 30 | 60
  format: VideoFormat
  /** Burn subtitles into the picture. */
  subtitles: boolean
  /** 3D quality: high = shadows and higher video bitrate. */
  quality: 'high' | 'low'
}
export type RenderPhase = 'prepare' | 'audio' | 'video' | 'finalize'
export type RenderProgress = {
  phase: RenderPhase
  done: number
  total: number
  /** Downscaled copy of the latest composed frame (same canvas object every time), for a live preview. */
  frame?: HTMLCanvasElement
}
export type RenderInput = {
  concept: Concept
  timeline: LessonTimeline
  /** Synthesized narration (text → clip); null renders music and sound effects only. */
  clips: Map<string, SpokenClip> | null
  mix: MixSettings
  options: VideoOptions
  onProgress?: (p: RenderProgress) => void
  signal?: AbortSignal
}
export type RenderResult = {
  blob: Blob
  /** Full MIME type including codecs, e.g. 'video/mp4; codecs="avc1.64001f, mp4a.40.2"'. */
  mime: string
  extension: VideoFormat
  width: number
  height: number
  fps: number
  /** Seconds of video (= timeline duration). */
  duration: number
  videoCodec: VideoCodec
  audioCodec: AudioCodec
  frames: number
  /** Wall-clock render time, seconds. */
  seconds: number
}

const SAMPLE_RATE = 48000
const PREVIEW_WIDTH = 320

/** Video bitrate: ≈ 0.08 bits per pixel per frame at high quality (≈ 5 Mbps for 1080p30, 2.2 Mbps for 720p30). */
export function videoBitrate(width: number, height: number, fps: number, quality: 'high' | 'low') {
  return Math.round(width * height * fps * (quality === 'high' ? 0.08 : 0.05))
}
const audioBitrate = (codec: AudioCodec) => (codec === 'aac' ? 160_000 : 128_000)

async function pickVideoCodec(format: VideoFormat, width: number, height: number, fps: number, bitrate: number): Promise<VideoCodec | null> {
  const list: VideoCodec[] = format === 'mp4' ? ['avc'] : ['vp9', 'vp8']
  for (const c of list) if (await canEncodeVideo(c, { width, height, bitrate, frameRate: fps }).catch(() => false)) return c
  return null
}
async function pickAudioCodec(format: VideoFormat): Promise<AudioCodec | null> {
  const list: AudioCodec[] = format === 'mp4' ? ['aac', 'opus'] : ['opus']
  for (const c of list) if (await canEncodeAudio(c, { numberOfChannels: 2, sampleRate: SAMPLE_RATE, bitrate: audioBitrate(c) }).catch(() => false)) return c
  return null
}

/** Which containers this browser can produce with both a video and an audio stream (checked at 720p30). */
export async function supportedFormats(): Promise<{ mp4: boolean; webm: boolean; audio: { mp4: AudioCodec | null; webm: AudioCodec | null } }> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return { mp4: false, webm: false, audio: { mp4: null, webm: null } }
  const br = videoBitrate(1280, 720, 30, 'high')
  const [mp4v, webmv, mp4a, webma] = await Promise.all([pickVideoCodec('mp4', 1280, 720, 30, br), pickVideoCodec('webm', 1280, 720, 30, br), pickAudioCodec('mp4'), pickAudioCodec('webm')])
  return { mp4: !!mp4v && !!mp4a, webm: !!webmv && !!webma, audio: { mp4: mp4a, webm: webma } }
}

/**
 * Rough wall-clock estimate in seconds, before rendering, for a GPU-backed browser. Measured with
 * browser/video-check.mjs on an Apple M1 (ANGLE/Metal): ≈ 255 frames/s at 720p (≈ 4 ms per frame)
 * plus ≈ 2 s of audio mixing per 90 s of lesson. Software WebGL (SwiftShader) is ≈ 35× slower
 * (7.5 frames/s at 720p) – pass `software: true` for that case.
 */
export function estimateRenderSeconds(duration: number, opts: Pick<VideoOptions, 'aspect' | 'resolution' | 'fps' | 'quality'> & { software?: boolean }): number {
  const { width, height } = videoSize(opts.aspect, opts.resolution)
  const frames = Math.ceil(duration * opts.fps)
  const mp = (width * height) / 1e6
  const perFrame = (0.0012 + mp * (opts.quality === 'high' ? 0.003 : 0.0022)) * (opts.software ? 35 : 1)
  return Math.max(1, Math.round(1 + duration * 0.02 + frames * perFrame))
}

/** Vertical field of view widened for portrait and square frames so content that fits 16:9 still fits horizontally. */
export function widenFov(fov: number, aspect: number): number {
  const k = Math.pow(Math.max(1, 16 / 9 / aspect), 0.85)
  return (2 * Math.atan(Math.tan(((fov / 2) * Math.PI) / 180) * k) * 180) / Math.PI
}

const abortError = () => new DOMException('Video rendering was cancelled', 'AbortError')

/** Yield to the event loop (MessageChannel: not throttled like timers in background tabs). */
function yieldNow() {
  return new Promise<void>((resolve) => {
    const ch = new MessageChannel()
    ch.port1.onmessage = () => {
      ch.port1.close()
      resolve()
    }
    ch.port2.postMessage(0)
  })
}

async function loadFonts() {
  if (!document.fonts) return
  const wanted = ['450', '500', '600', '650', '700'].map((w) => `${w} 24px "Inter Variable"`)
  wanted.push('400 24px "IBM Plex Mono"', '600 24px "IBM Plex Mono"')
  await Promise.all(wanted.map((f) => document.fonts.load(f).catch(() => [])))
}

function sliceAudio(buffer: AudioBuffer, from: number, to: number): AudioBuffer | null {
  const a = Math.max(0, Math.min(buffer.length, Math.round(from * buffer.sampleRate)))
  const b = Math.max(a, Math.min(buffer.length, Math.round(to * buffer.sampleRate)))
  if (b <= a) return null
  const out = new AudioBuffer({ length: b - a, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate })
  for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(a, b), c)
  return out
}

/** Render a compiled lesson to a video file with burned-in overlay and a mixed soundtrack. */
export async function renderLessonVideo(input: RenderInput): Promise<RenderResult> {
  const started = performance.now()
  const { concept, timeline: tl, options: o, signal } = input
  const progress = input.onProgress ?? (() => {})
  const check = () => {
    if (signal?.aborted) throw abortError()
  }
  check()
  const { width, height } = videoSize(o.aspect, o.resolution)
  const L = videoLayout(width, height)
  const fps = o.fps
  const duration = tl.duration
  const frames = Math.max(1, Math.round(duration * fps))
  const bitrate = videoBitrate(width, height, fps, o.quality)

  // ——— prepare: codecs, fonts, formula images ———
  const formulas = formulasOf(tl)
  const prepTotal = formulas.length + 2
  progress({ phase: 'prepare', done: 0, total: prepTotal })
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') throw Error('This browser cannot encode video with audio (WebCodecs is unavailable). Try a current Chrome or Edge.')
  const [videoCodec, audioCodec] = await Promise.all([pickVideoCodec(o.format, width, height, fps, bitrate), pickAudioCodec(o.format)])
  if (!videoCodec) throw Error(`This browser cannot encode ${o.format === 'mp4' ? 'H.264 (MP4)' : 'VP9/VP8 (WebM)'} video at ${width}×${height}. Try the other format or a lower resolution.`)
  if (!audioCodec) throw Error(`This browser cannot encode audio for ${o.format.toUpperCase()} (${o.format === 'mp4' ? 'AAC or Opus' : 'Opus'}). Try the other format.`)
  progress({ phase: 'prepare', done: 1, total: prepTotal })
  await loadFonts()
  check()
  progress({ phase: 'prepare', done: 2, total: prepTotal })
  const assets: OverlayAssets = { formulas: new Map() }
  for (const [i, tex] of formulas.entries()) {
    assets.formulas.set(tex, await texImage(tex, { fontPx: L.fonts.formula, color: theme.text }))
    check()
    progress({ phase: 'prepare', done: 3 + i, total: prepTotal })
  }

  // ——— audio ———
  progress({ phase: 'audio', done: 0, total: 1 })
  const audio = await mixSoundtrack(soundtrackOf(tl, input.clips), input.mix, { sampleRate: SAMPLE_RATE, channels: 2 })
  check()
  progress({ phase: 'audio', done: 1, total: 1 })

  // ——— output ———
  const target = new BufferTarget()
  const output = new Output({ format: o.format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })!
  const preview = document.createElement('canvas')
  const ps = Math.min(PREVIEW_WIDTH / width, PREVIEW_WIDTH / height)
  preview.width = Math.round(width * ps)
  preview.height = Math.round(height * ps)
  const pctx = preview.getContext('2d')!
  const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2, latencyMode: 'quality' })
  const audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: audioBitrate(audioCodec) })
  output.addVideoTrack(videoSource, { frameRate: fps })
  output.addAudioTrack(audioSource)

  // ——— 3D: a dedicated, non-interactive host in an off-screen container of exactly W×H CSS pixels ———
  const container = document.createElement('div')
  container.setAttribute('aria-hidden', 'true')
  container.style.cssText = `position:fixed;left:${-(width + 200)}px;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none;contain:strict;z-index:-1`
  document.body.append(container)
  let host: Host | null = null
  let built: { kit: Kit; handle: SceneHandle; key: string } | null = null
  const disposeScene = () => {
    try {
      built?.handle.dispose?.()
    } finally {
      built?.kit.dispose()
      built = null
    }
  }
  let started3d = false
  let finished = false
  try {
    host = new Host(container, o.quality, { pixelRatio: 1, interactive: false })
    host.stopLoop()
    host.setEnvironment(concept.environment)
    // Centre the scene in the area the overlay leaves free.
    host.camera.setViewOffset(width, height, -(L.focus.x - width / 2), -(L.focus.y - height / 2), width, height)
    await output.start()
    started3d = true
    const sceneOptions = { labels: true, helpers: true, quality: o.quality } as const
    const rebuildKey = (v: Values) => concept.id + '|' + (concept.rebuild ?? []).map((k) => v[k]).join(',')
    let audioPushed = 0
    const pushAudio = async (until: number) => {
      while (audioPushed < until - 1e-9) {
        const next = Math.min(until, audioPushed + 1)
        const chunk = sliceAudio(audio, audioPushed, next)
        audioPushed = next
        if (chunk) await audioSource.add(chunk)
      }
    }
    let lastYield = performance.now()
    progress({ phase: 'video', done: 0, total: frames })
    for (let i = 0; i < frames; i++) {
      check()
      const T = Math.min(i / fps, duration)
      const state = stateAt(tl, T)
      const key = rebuildKey(state.values)
      if (!built || built.key !== key) {
        disposeScene()
        const kit = new Kit(host, () => o.quality)
        built = { kit, handle: concept.scene(kit, state.values), key }
      }
      built.handle.update(state.frame, state.values, sceneOptions)
      const view: View = cameraAt(tl, T)
      host.setView({ ...view, fov: widenFov(view.fov ?? 40, width / height) }, false)
      host.renderNow()
      ctx.fillStyle = theme.background
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(host.renderer.domElement, 0, 0, width, height)
      const labels = projectLabels(host.scene, host.camera, width, height)
      drawOverlay(ctx, { T, timeline: tl, lesson: state, labels }, L, assets, { subtitles: o.subtitles })
      await pushAudio(Math.min(duration, T + 1))
      await videoSource.add(i / fps, 1 / fps)
      if (i % 10 === 0 || i === frames - 1) {
        pctx.drawImage(canvas, 0, 0, preview.width, preview.height)
        progress({ phase: 'video', done: i + 1, total: frames, frame: preview })
      }
      if (performance.now() - lastYield > 40) {
        await yieldNow()
        lastYield = performance.now()
      }
    }
    await pushAudio(duration)
    check()
    progress({ phase: 'finalize', done: 0, total: 1 })
    videoSource.close()
    audioSource.close()
    await output.finalize()
    finished = true
    const mime = await output.getMimeType().catch(() => (o.format === 'mp4' ? 'video/mp4' : 'video/webm'))
    const blob = new Blob([target.buffer!], { type: o.format === 'mp4' ? 'video/mp4' : 'video/webm' })
    progress({ phase: 'finalize', done: 1, total: 1 })
    return {
      blob,
      mime,
      extension: o.format,
      width,
      height,
      fps,
      duration,
      videoCodec,
      audioCodec,
      frames,
      seconds: (performance.now() - started) / 1000,
    }
  } catch (e) {
    if (!finished && started3d) await output.cancel().catch(() => {})
    throw signal?.aborted ? abortError() : e
  } finally {
    disposeScene()
    host?.dispose()
    container.remove()
  }
}

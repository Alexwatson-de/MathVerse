// Live lesson audio (Web Audio API). Everything is scheduled against one ctx.currentTime anchor,
// and clock() is derived from the same audio clock, so pictures that read clock() every frame
// cannot drift from the sound.
//
//   generation (one per play/seek/speed change):
//     narration sources ─► gen.narr ─┐
//     music loop ─► gen.music (fades) ─► gen.duck (speech spans) ─┤─► buses (setMix) ─► master ─► safety limiter ─► out
//     sfx sources ─► gen.sfx ────────┘
import type { SfxName } from '../lessons/schema'
import { dbToGain } from './dsp'
import { applyEnvelope, duckEnvelope } from './ducking'
import { busGain, MUSIC_FADE_IN, speechGain, type Bus } from './levels'
import { clipBuffer } from './mixer'
import { renderMusicLoop } from './music'
import { clampSpeed, schedule, TransportClock, type ClipStart } from './schedule'
import { renderSfx } from './sfx'
import type { LessonAudio, MixSettings, Soundtrack } from './types'

export { schedule, TransportClock } from './schedule'

/** Scheduling lead: sources start this long after "now" so nothing is scheduled in the past. */
const LEAD = 0.04
/** Click-free fades when starting/stopping a generation. */
const FADE = 0.025
const RAMP = 0.05
/** Narration due within this many seconds is always scheduled (stretched first if needed). */
const HORIZON = 6
const PUMP_MS = 250

type Stretch = (samples: Float32Array, sampleRate: number, factor: number) => Float32Array

export type LessonAudioOptions = {
  /** Called once when the clock reaches track.duration. */
  onEnded?: () => void
  /** Context state changes, including Safari's 'interrupted'. */
  onStateChange?: (state: string) => void
  /** Use an existing context (it is not closed by dispose()). */
  context?: AudioContext
  /** Context factory (tests). Default: new AudioContext({ latencyHint: 'playback' }). */
  createContext?: () => AudioContext
  /** Resolve load() before the music bed has rendered (it joins playback when ready). Default false.
   *  The bed renders in about 1–2 s once per track and sample rate; prefetch with renderMusicLoop(). */
  backgroundMusic?: boolean
  /** Time-stretch used for speed ≠ 1 (default: narration engine's timeStretch). */
  stretch?: Stretch
}

export type LessonAudioPlayer = LessonAudio & {
  onEnded: (() => void) | undefined
  readonly speed: number
  readonly loaded: boolean
  readonly context: AudioContext | null
  /** Context state, or 'interrupted' (Safari / phone call). */
  readonly state: string
}

// The narration engine's timeStretch (src/narration/dsp.ts), resolved lazily through a glob so this
// module still loads (with 1×-timed narration at other speeds) if that file is absent or renamed.
const narrationDsp = import.meta.glob<{ timeStretch?: Stretch }>('../narration/dsp.ts')
async function loadTimeStretch(): Promise<Stretch | null> {
  const load = narrationDsp['../narration/dsp.ts']
  if (!load) return null
  try {
    return (await load()).timeStretch ?? null
  } catch {
    return null
  }
}

const live = new Set<AudioContext>()

/** Resume (unlock) audio. Call from a click/keydown handler; resumes `ctx` or every live player context.
 *  Also plays one silent sample, which iOS Safari needs to unlock output. Resolves true when running. */
export async function ensureAudioUnlocked(ctx?: AudioContext): Promise<boolean> {
  const list = ctx ? [ctx] : [...live]
  const results = await Promise.all(
    list.map(async (c) => {
      if (c.state === 'closed') return false
      try {
        const b = c.createBuffer(1, 1, c.sampleRate)
        const s = c.createBufferSource()
        s.buffer = b
        s.connect(c.destination)
        s.start()
      } catch {
        /* ignore */
      }
      if (c.state !== 'running') await withTimeout(c.resume(), 1000)
      return (c.state as string) === 'running'
    }),
  )
  return results.every(Boolean)
}

function withTimeout(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((res) => {
    const t = setTimeout(res, ms)
    p.then(
      () => (clearTimeout(t), res()),
      () => (clearTimeout(t), res()),
    )
  })
}

type Generation = {
  narr: GainNode
  music: GainNode
  duck: GainNode
  sfx: GainNode
  sources: AudioScheduledSourceNode[]
  end: ConstantSourceNode | null
  musicStarted: boolean
  anchor: number
  speed: number
  /** Clips not yet handed to Web Audio (only at speeds ≠ 1, whose buffers are stretched lazily). */
  pending: ClipStart[]
  timer: ReturnType<typeof setInterval> | null
}

export function createLessonAudio(opts: LessonAudioOptions = {}): LessonAudioPlayer {
  let ctx: AudioContext | null = opts.context ?? null
  const owned = !opts.context
  let buses: Record<Bus, GainNode> | null = null
  let master: GainNode | null = null
  let track: Soundtrack | null = null
  let mix: MixSettings | null = null
  let musicLoop: AudioBuffer | null = null
  let musicKey = ''
  let wantedMusic = ''
  let loadSeq = 0
  const sfx = new Map<SfxName, AudioBuffer>()
  let clipGain: number[] = []
  /** Narration buffers per speed (key: speed × 100), filled lazily per clip. */
  const stretched = new Map<number, (AudioBuffer | undefined)[]>()
  let speed = 1
  let playing = false
  let gen: Generation | null = null
  let token = 0
  let disposed = false
  let interrupted = false
  const clock = new TransportClock(() => ctx?.currentTime ?? 0, 0)

  // The narration engine's WSOLA time-stretch, loaded on first load() (keeps this module light).
  let stretch: Stretch | null = opts.stretch ?? null

  function context(): AudioContext {
    if (disposed) throw new Error('LessonAudio disposed')
    if (!ctx) ctx = opts.createContext ? opts.createContext() : new AudioContext({ latencyHint: 'playback' })
    const c = ctx
    live.add(c)
    if (!master) {
      master = c.createGain()
      // Safety limiter only (the export adds gentle compression offline). Threshold −1.5 dBFS, 20:1, hard knee;
      // the following gain cancels the spec's automatic make-up gain (0.6 × 1.425 dB), so levels match the export.
      const lim = c.createDynamicsCompressor()
      lim.threshold.value = -1.5
      lim.knee.value = 0
      lim.ratio.value = 20
      lim.attack.value = 0.003
      lim.release.value = 0.25
      const makeup = c.createGain()
      makeup.gain.value = dbToGain(-0.6 * (1.5 - 1.5 / 20))
      master.connect(lim).connect(makeup).connect(c.destination)
      buses = { narration: c.createGain(), music: c.createGain(), sfx: c.createGain() }
      for (const b of Object.values(buses)) b.connect(master)
      c.onstatechange = () => {
        const s = c.state as string
        interrupted = playing && (s === 'interrupted' || s === 'suspended')
        // An OS interruption suspends the audio clock, so clock() freezes with it and resumes in sync.
        if (interrupted && s === 'suspended') void c.resume().catch(() => {})
        opts.onStateChange?.(s)
      }
    }
    return c
  }

  function applyMix(m: MixSettings, ramp: boolean) {
    if (!buses || !ctx) return
    const t = ctx.currentTime
    for (const b of ['narration', 'music', 'sfx'] as Bus[]) {
      const p = buses[b].gain
      const v = busGain(m, b)
      if (!ramp) {
        p.cancelScheduledValues(0)
        p.value = v
        continue
      }
      p.cancelScheduledValues(t)
      p.setValueAtTime(p.value, t)
      p.linearRampToValueAtTime(v, t + RAMP)
    }
  }

  function narration(index: number, s: number): AudioBuffer {
    const key = Math.round(s * 100)
    let list = stretched.get(key)
    if (!list) stretched.set(key, (list = []))
    let b = list[index]
    if (!b) {
      const c = track!.clips[index]
      const g = clipGain[index]
      if (key === 100) b = clipBuffer(c.samples, c.sampleRate, g)
      else {
        const lev = new Float32Array(c.samples.length)
        for (let i = 0; i < lev.length; i++) lev[i] = c.samples[i] * g
        // Without a stretcher (not loaded yet) narration falls back to 1× timing at the new speed's offsets.
        b = stretch
          ? clipBuffer(stretch(lev, c.sampleRate, 1 / s), c.sampleRate, 1)
          : clipBuffer(lev, c.sampleRate, 1)
      }
      list[index] = b
    }
    return b
  }

  const isReady = (index: number, s: number) => !!stretched.get(Math.round(s * 100))?.[index]

  /** Hand pending narration clips to Web Audio: every clip whose buffer is ready, and every clip
   *  due within HORIZON (stretching it now if needed); then stretch at most one more clip ahead.
   *  At 1× all buffers exist after load(), so play() schedules every clip at once. */
  function pump(g: Generation, starting = false) {
    if (!ctx || (!starting && gen !== g)) return
    const c = ctx
    const now = c.currentTime
    const due = (cs: ClipStart) => g.anchor + cs.when - now < HORIZON
    let budget = 1
    g.pending = g.pending.filter((cs) => {
      if (!isReady(cs.index, g.speed)) {
        if (!due(cs) && budget <= 0) return true
        if (!due(cs)) budget--
      }
      const buf = narration(cs.index, g.speed)
      const at = g.anchor + cs.when
      const late = Math.max(0, c.currentTime - at + 0.005)
      if (cs.offset + late >= buf.duration) return false
      const src = c.createBufferSource()
      src.buffer = buf
      src.connect(g.narr)
      src.start(at + late, cs.offset + late)
      g.sources.push(src)
      return false
    })
    if (!g.pending.length && g.timer) {
      clearInterval(g.timer)
      g.timer = null
    }
  }

  function stopGeneration(g: Generation | null, at: number) {
    if (!g || !ctx) return
    if (g.timer) clearInterval(g.timer)
    g.timer = null
    g.pending = []
    for (const n of [g.narr, g.music, g.sfx]) {
      const p = n.gain
      p.cancelScheduledValues(at)
      p.setValueAtTime(p.value, at)
      p.linearRampToValueAtTime(0, at + FADE)
    }
    if (g.end) g.end.onended = null
    for (const s of g.end ? [...g.sources, g.end] : g.sources) {
      try {
        s.stop(at + FADE + 0.005)
      } catch {
        /* not started */
      }
    }
    const nodes = [g.narr, g.music, g.duck, g.sfx]
    const disconnect = () => {
      for (const s of g.sources) s.disconnect()
      g.end?.disconnect()
      for (const n of nodes) n.disconnect()
    }
    setTimeout(disconnect, (at - ctx.currentTime + FADE) * 1000 + 100)
  }

  function startGeneration(from: number, anchor: number): Generation {
    const c = ctx!
    const tr = track!
    const m = mix!
    const plan = schedule(tr, from, speed, { duckDb: m.duckDb })
    const g: Generation = {
      narr: c.createGain(),
      music: c.createGain(),
      duck: c.createGain(),
      sfx: c.createGain(),
      sources: [],
      end: null,
      musicStarted: false,
      anchor,
      speed: plan.speed,
      pending: plan.clips,
      timer: null,
    }
    for (const n of [g.narr, g.sfx]) {
      n.gain.setValueAtTime(0, anchor)
      n.gain.linearRampToValueAtTime(1, anchor + FADE)
    }
    g.narr.connect(buses!.narration)
    g.sfx.connect(buses!.sfx)
    g.music.connect(g.duck).connect(buses!.music)

    pump(g, true)
    if (g.pending.length) g.timer = setInterval(() => pump(g), PUMP_MS)
    startMusic(g, from, anchor)
    for (const cue of plan.cues) {
      const b = sfx.get(cue.sfx)
      if (!b) continue
      const src = c.createBufferSource()
      src.buffer = b
      src.connect(g.sfx)
      src.start(anchor + cue.when)
      g.sources.push(src)
    }
    // Silent end marker on the audio clock.
    const end = c.createConstantSource()
    end.offset.value = 0
    end.connect(g.sfx)
    end.start(anchor)
    end.stop(anchor + plan.endsIn)
    end.onended = () => {
      if (gen !== g || !playing) return
      playing = false
      clock.set(tr.duration)
      stopGeneration(g, c.currentTime)
      gen = null
      player.onEnded?.()
    }
    g.end = end
    return g
  }

  /** Music bed from lesson time `from` at audio time `anchor` (also used when the bed finishes
   *  rendering after playback has started). */
  function startMusic(g: Generation, from: number, anchor: number) {
    if (!musicLoop || g.musicStarted || !ctx || !track || !mix) return
    g.musicStarted = true
    const src = ctx.createBufferSource()
    src.buffer = musicLoop
    src.loop = true
    src.connect(g.music)
    src.start(anchor, from % musicLoop.duration)
    g.sources.push(src)
    const fadeAt = (t: number) => Math.min(1, Math.max(0, t / MUSIC_FADE_IN))
    const p = g.music.gain
    p.cancelScheduledValues(0)
    p.setValueAtTime(0, anchor)
    p.linearRampToValueAtTime(Math.max(fadeAt(from), 1e-4), anchor + FADE)
    if (from < MUSIC_FADE_IN) p.linearRampToValueAtTime(1, anchor + (MUSIC_FADE_IN - from) / speed)
    applyEnvelope(g.duck.gain, duckEnvelope(track.speech, mix.duckDb), from, anchor, speed)
  }

  /** The bed is one seamless loop (played with loop = true), so any lesson length costs the same. */
  async function ensureMusic(m: MixSettings, c: AudioContext) {
    const key = m.music.track + '@' + c.sampleRate
    wantedMusic = key
    if (key === musicKey && musicLoop) return
    const loop = await renderMusicLoop(m.music.track, c.sampleRate)
    if (wantedMusic !== key) return // superseded by a newer setMix/load
    musicLoop = loop
    musicKey = key
  }

  const player: LessonAudioPlayer = {
    onEnded: opts.onEnded,

    get playing() {
      return playing
    },
    get speed() {
      return speed
    },
    get loaded() {
      return !!track
    },
    get context() {
      return ctx
    },
    get state() {
      return interrupted ? 'interrupted' : ((ctx?.state as string | undefined) ?? 'closed')
    },

    async load(t: Soundtrack, m: MixSettings) {
      if (playing) player.pause()
      const my = ++token
      const seq = ++loadSeq
      const c = context()
      if (!stretch) stretch = await loadTimeStretch()
      if (musicKey !== m.music.track + '@' + c.sampleRate) musicLoop = null
      const music = ensureMusic(m, c)
      if (opts.backgroundMusic) {
        // Resolve without waiting for the bed; it joins the running playback when ready.
        void music.then(() => {
          if (seq !== loadSeq || disposed || !playing || !gen || !ctx) return
          const at = ctx.currentTime + LEAD
          startMusic(gen, clock.at(at), at)
        })
      } else await music
      const names = [...new Set(t.cues.map((q) => q.sfx))]
      const bufs = await Promise.all(names.map((n) => renderSfx(n, c.sampleRate)))
      if (my !== token || disposed) return
      sfx.clear()
      names.forEach((n, i) => sfx.set(n, bufs[i]))
      track = t
      mix = m
      clipGain = t.clips.map((cl) => speechGain(cl.samples, cl.sampleRate))
      stretched.clear()
      // Base (1×) buffers now, so the first play() does no work.
      t.clips.forEach((_, i) => narration(i, 1))
      clock.duration = t.duration
      clock.set(0)
      applyMix(m, false)
    },

    setMix(m: MixSettings) {
      const old = mix
      mix = m
      applyMix(m, true)
      if (!old || !track || !ctx) return
      const trackChanged = old.music.track !== m.music.track
      if (trackChanged || old.duckDb !== m.duckDb) {
        const my = token
        void ensureMusic(m, ctx).then(() => {
          if (my !== token || !playing || disposed) return
          reschedule(speed)
        })
      }
    },

    async play(from: number) {
      const c = context()
      // Resume first, synchronously inside the user's click (autoplay policy).
      const resumed = c.state === 'running' ? Promise.resolve() : withTimeout(c.resume(), 400)
      if (!track) throw new Error('LessonAudio.play() before load()')
      if (playing) player.pause()
      const my = ++token
      await resumed
      if (my !== token || disposed) return
      const f = Math.min(Math.max(0, from), track.duration)
      const anchor = c.currentTime + LEAD
      clock.start(f, anchor, speed)
      gen = startGeneration(f, anchor)
      playing = true
      interrupted = false
    },

    pause() {
      if (!playing || !ctx) return
      token++
      clock.stop()
      stopGeneration(gen, ctx.currentTime)
      gen = null
      playing = false
    },

    clock() {
      return clock.read()
    },

    setSpeed(s: number) {
      const next = clampSpeed(s)
      if (next === speed) return
      if (!playing) {
        speed = next
        return
      }
      reschedule(next)
    },

    dispose() {
      if (disposed) return
      player.pause()
      token++
      disposed = true
      if (buses) for (const b of Object.values(buses)) b.disconnect()
      master?.disconnect()
      if (ctx) {
        ctx.onstatechange = null
        live.delete(ctx)
        if (owned && ctx.state !== 'closed') void ctx.close().catch(() => {})
      }
      stretched.clear()
      sfx.clear()
      track = null
      musicLoop = null
    },
  }

  /** Seamless re-plan at the current position (speed / ducking / music changes while playing). */
  function reschedule(nextSpeed: number) {
    const c = ctx!
    const at = c.currentTime + LEAD
    const pos = clock.retime(nextSpeed, at)
    speed = nextSpeed
    const old = gen
    gen = startGeneration(pos, at)
    stopGeneration(old, at)
  }

  return player
}

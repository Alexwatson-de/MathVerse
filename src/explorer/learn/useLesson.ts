import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Concept, Values } from '../../concepts/types'
import type { Detail, SpokenClip, VoiceSettings } from '../../narration/types'
import type { MixSettings } from '../../audio/types'
import type { LessonEdits, LessonScript } from '../../lessons/schema'
import { buildLesson } from '../../lessons/registry'
import { compileLesson, stateAt, type LessonTimeline } from '../../lessons/compile'
import { LessonController, type NarrationMode, type Snapshot } from '../../lessons/controller'
import { sentencesOf } from '../../lessons/soundtrack'
import { narration } from '../../narration/service'
import { createLessonAudio, type LessonAudioPlayer } from '../../audio/player'

export type LessonOptions = {
  concept: Concept
  values: Values
  detail: Detail
  voice: VoiceSettings
  mix: MixSettings
  edits?: LessonEdits
  short?: boolean
  /** Replace the built script (the video studio passes an edited copy). */
  script?: LessonScript
}

export type Synthesis = { done: number; total: number; error: string }
/** First-time download of the natural voice (null when it is ready). */
export type VoiceDownload = { loaded: number; total: number; stage: 'download' | 'load'; error: string }
const idle: Snapshot = { t: 0, playing: false, waiting: null, holding: false, ended: false, speed: 1 }
const liveOrNone = (): NarrationMode => (typeof speechSynthesis !== 'undefined' ? 'live' : 'none')

export const voiceKeyOf = (v: VoiceSettings) => JSON.stringify([v.engine, v.voice, v.rate, v.pitch, v.lang, v.http.url, v.http.model, v.http.voice])

/**
 * A narrated lesson for the current concept and values: compiled timeline, narration clips (synthesized in
 * the background, current scene first), live audio and one shared clock.
 */
export function useLesson(o: LessonOptions) {
  const svc = narration()
  const built = useMemo(() => {
    try {
      return { script: o.script ?? buildLesson(o.concept, o.values), error: '' }
    } catch (e) {
      return { script: null, error: e instanceof Error ? e.message : String(e) }
    }
  }, [o.concept, o.values, o.script])

  const voiceKey = voiceKeyOf(o.voice)
  const voiceRef = useRef(o.voice)
  voiceRef.current = o.voice
  const [mode, setMode] = useState<NarrationMode | 'checking'>('checking')
  const [download, setDownload] = useState<VoiceDownload | null>(null)
  useEffect(() => {
    let on = true
    setMode('checking')
    setDownload(null)
    ;(async () => {
      try {
        if (!(await svc.canRender(o.voice))) return on && setMode(liveOrNone())
        // The natural voice downloads itself the first time (from this site; then it works offline).
        // Narration waits for it rather than switching voices halfway through a lesson.
        const pending = await svc.pendingDownload(o.voice)
        if (!on) return
        setMode('sample')
        if (!pending) return
        setDownload({ loaded: 0, total: pending.bytes, stage: 'download', error: '' })
        // Progress arrives once per network chunk (over a thousand times for the model): show it at most
        // four times a second, plus every stage change, so the page is not re-rendered constantly.
        let lastAt = 0
        let lastStage = ''
        const progress = (p: { loaded: number; total: number; stage: string }) => {
          const now = performance.now()
          const stage = p.stage === 'load' ? 'load' : 'download'
          if (!on || (stage === lastStage && now - lastAt < 250 && p.loaded < p.total)) return
          lastAt = now
          lastStage = stage
          setDownload({ loaded: p.loaded, total: p.total || pending.bytes, stage, error: '' })
        }
        svc
          .installVoice(pending.id, progress)
          .then(() => on && setDownload(null))
          .catch((e: unknown) => {
            if (!on) return
            // Offline or blocked: keep teaching with the most natural system voice.
            setDownload({ loaded: 0, total: 0, stage: 'download', error: e instanceof Error ? e.message : String(e) })
            setMode(liveOrNone())
          })
      } catch {
        if (on) setMode(liveOrNone())
      }
    })()
    return () => {
      on = false
    }
  }, [voiceKey])

  const [clips, setClips] = useState(() => new Map<string, SpokenClip>())
  useEffect(() => setClips(new Map()), [voiceKey])

  const timeline: LessonTimeline | null = useMemo(() => {
    if (!built.script) return null
    try {
      return compileLesson(built.script, o.concept, o.values, {
        detail: o.detail,
        pause: o.voice.pauseMs / 1000,
        edits: o.edits,
        short: o.short,
        // Measured clip length once synthesized; before that an estimate (a little generous for the system voice).
        durationOf: (s) => (mode === 'sample' ? clips.get(s)?.duration : undefined) ?? svc.estimate(s, voiceRef.current) * (mode === 'live' ? 1.08 : 1),
      })
    } catch (e) {
      console.error(e)
      return null
    }
  }, [built.script, o.detail, o.voice.pauseMs, voiceKey, o.edits, o.short, clips, mode])

  // One audio player per hook instance; one controller per lesson script.
  const audio = useRef<LessonAudioPlayer | null>(null)
  if (!audio.current && typeof AudioContext !== 'undefined') audio.current = createLessonAudio({ backgroundMusic: true })
  useEffect(
    () => () => {
      audio.current?.dispose()
      audio.current = null
    },
    [],
  )
  const ctrl = useMemo(() => {
    if (!timeline) return null
    return new LessonController(timeline, o.mix, {
      audio: audio.current,
      speak: (text, speed) => svc.speakLive(text, { ...voiceRef.current, rate: Math.min(2, voiceRef.current.rate * speed) }),
      need: (texts) => svc.prioritize(texts),
    })
  }, [built.script, !!timeline])
  useEffect(() => () => ctrl?.dispose(), [ctrl])
  // Reachable for automated checks (like window.__mv3d for the 3D view).
  useEffect(() => {
    if (ctrl) (window as unknown as { __mvLesson?: LessonController }).__mvLesson = ctrl
  }, [ctrl])
  useEffect(() => {
    if (ctrl && timeline) ctrl.setTimeline(timeline, clips, mode === 'checking' ? 'none' : mode)
  }, [ctrl, timeline, clips, mode])
  useEffect(() => ctrl?.setMix(o.mix), [ctrl, o.mix])
  useEffect(() => void ctrl?.preload(), [ctrl])

  const subscribe = useCallback((fn: () => void) => (ctrl ? ctrl.subscribe(fn) : () => {}), [ctrl])
  const snap = useSyncExternalStore(subscribe, () => ctrl?.snapshot ?? idle)

  // Synthesize every sentence in the background; the current scene goes first.
  const [synth, setSynth] = useState<Synthesis>({ done: 0, total: 0, error: '' })
  const sentenceKey = timeline ? sentencesOf(timeline).join('\n') : ''
  useEffect(() => {
    if (mode !== 'sample' || !timeline) return setSynth({ done: 0, total: 0, error: '' })
    const ac = new AbortController()
    const list = sentencesOf(timeline, ctrl?.sceneIndex() ?? 0)
    let done = 0
    setSynth({ done: 0, total: list.length, error: '' })
    for (const text of list)
      svc
        .clip(text, voiceRef.current, ac.signal)
        .then((c) => {
          if (ac.signal.aborted) return
          setClips((m) => (m.get(text) === c ? m : new Map(m).set(text, c)))
          setSynth((s) => ({ ...s, done: ++done }))
        })
        .catch((e: unknown) => {
          if (ac.signal.aborted) return
          setSynth((s) => ({ ...s, done: ++done, error: e instanceof Error ? e.message : String(e) }))
        })
    return () => ac.abort()
  }, [mode, sentenceKey, voiceKey])

  const state = timeline ? stateAt(timeline, snap.t) : null
  // Jumping to another scene moves its sentences to the front of the synthesis queue.
  const sceneAt = state?.index ?? 0
  useEffect(() => {
    if (mode === 'sample' && timeline) svc.prioritize(timeline.scenes[sceneAt]?.sentences.map((x) => x.text) ?? [])
  }, [sceneAt, mode])

  /** Synthesize these sentences again (a new take), replacing their cached clips. */
  const regenerate = useCallback(
    async (texts: string[]) => {
      if (mode !== 'sample') return
      for (const t of texts) {
        const k = await svc.key(t, voiceRef.current)
        if (k) await svc.cache.delete(k)
      }
      setClips((m) => {
        const n = new Map(m)
        for (const t of texts) n.delete(t)
        return n
      })
      await Promise.all(texts.map((t) => svc.clip(t, voiceRef.current).then((c) => setClips((m) => new Map(m).set(t, c)))))
    },
    [mode],
  )

  // Who is speaking, for the UI ("Heart · natural voice").
  const [voiceName, setVoiceName] = useState<{ name: string; kind: string } | null>(null)
  useEffect(() => {
    let on = true
    // Forget the previous speaker at once, so the UI never pairs an old name with a new voice type.
    setVoiceName(null)
    if (mode === 'checking') return
    const settings = mode === 'live' ? { ...voiceRef.current, engine: 'system' as const } : voiceRef.current
    svc
      .describeVoice(settings)
      .then((v) => on && setVoiceName(v))
      .catch(() => undefined)
    return () => {
      on = false
    }
  }, [voiceKey, mode])

  return { script: built.script, error: built.error, timeline, state, snap, ctrl, mode, clips, synth, regenerate, download, voiceName }
}

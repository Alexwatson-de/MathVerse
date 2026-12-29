import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Repeat2,
  Captions,
  CaptionsOff,
  ScrollText,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Expand,
  Camera,
  Clapperboard,
  BookOpen,
  ChevronRight,
  Loader2,
  X,
  Download,
} from 'lucide-react'
import type { Concept, Values } from '../../concepts/types'
import { Icon, TeX } from '../../ui/common'
import { download } from '../../ui/export'
import { Viewport, type CameraRequest } from '../Viewport'
import { KeyValues, DetailTables } from '../Values'
import { Chart } from '../Chart'
import { useLesson } from './useLesson'
import { AudioPanel, detailNames } from './AudioPanel'
import { cameraAt, sceneIndexAt, type LessonTimeline } from '../../lessons/compile'
import { primaryLabels } from '../../lessons/present'
import { srt } from '../../lessons/soundtrack'
import { loadVoiceSettings, saveVoiceSettings, subscribeVoiceSettings } from '../../narration/settings'
import type { VoiceSettings } from '../../narration/types'
import { loadMix, saveMix } from '../../audio/settings'
import type { MixSettings } from '../../audio/types'
import { authored } from '../../lessons/registry'

export type ExplorerMode = 'learn' | 'explore' | 'present'
const speeds = [0.5, 0.75, 1, 1.25, 1.5]
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function ModeSwitch({ mode, set }: { mode: ExplorerMode; set: (m: ExplorerMode) => void }) {
  const items: [ExplorerMode, string, string][] = [
    ['learn', 'Learn', 'Narrated, step-by-step lesson with a large view'],
    ['explore', 'Interactive', 'Change parameters, inspect every value'],
    ['present', 'Present', 'Full view with minimal controls'],
  ]
  return (
    <div className="mvModes" role="tablist" aria-label="View mode">
      {items.map(([id, name, hint]) => (
        <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} title={hint} onClick={() => set(id)}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function useVoiceSettings() {
  const [voice, setVoice] = useState<VoiceSettings>(() => loadVoiceSettings())
  useEffect(() => subscribeVoiceSettings(setVoice), [])
  return voice
}
export function useMixSettings() {
  const [mix, set] = useState<MixSettings>(() => loadMix())
  return [mix, (m: MixSettings) => set(saveMix(m))] as const
}

type Props = {
  concept: Concept
  values: Values
  mode: 'learn' | 'present'
  setMode: (m: ExplorerMode) => void
  openLibrary: () => void
  openStudio: () => void
  next?: Concept
  openConcept: (c: Concept) => void
  notify: (s: string) => void
  quality: 'high' | 'low'
  /** Another view (the video studio) is open on top: pause the lesson. */
  suspended?: boolean
}

/** Distraction-free narrated lesson: large 3D view, one step at a time, synced subtitles and sound. */
export function LearnView(p: Props) {
  const voice = useVoiceSettings()
  const [mix, setMix] = useMixSettings()
  const lesson = useLesson({ concept: p.concept, values: p.values, detail: voice.detail, voice, mix })
  const { timeline, state, snap, ctrl, script } = lesson
  const [subs, setSubs] = useState(() => localStorage.getItem('mv-subtitles') !== 'off')
  const [transcript, showTranscript] = useState(false)
  const [audioOpen, showAudio] = useState(false)
  const [precise, setPrecise] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => localStorage.setItem('mv-subtitles', subs ? 'on' : 'off'), [subs])
  useEffect(() => {
    if (p.suspended) ctrl?.pause()
  }, [p.suspended, ctrl])

  // Camera: the lesson's planned camera each frame, until the learner orbits; it returns at the next scene.
  const userCam = useRef<number | null>(null)
  const [camId, setCamId] = useState(0)
  const index = state?.index ?? 0
  useEffect(() => {
    if (userCam.current !== null && userCam.current !== index) userCam.current = null
  }, [index])
  const camera: CameraRequest = useMemo(() => {
    if (!timeline) return { view: p.concept.views.default, animate: false, id: camId }
    return { view: cameraAt(timeline, snap.t), animate: false, id: userCam.current === null ? Math.round(snap.t * 1000) + camId * 1e7 : -1 }
  }, [timeline, snap.t, camId, userCam.current])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || !ctrl) return
      if (p.suspended) return
      if (e.key === ' ') {
        e.preventDefault()
        void ctrl.toggle()
      } else if (e.key === 'ArrowRight') ctrl.next()
      else if (e.key === 'ArrowLeft') ctrl.previous()
      else if (e.key === 'r') ctrl.replayNarration()
      else if (e.key === 'c') setSubs((s) => !s)
      else if (e.key === 'm') setMix({ ...mix, narration: { ...mix.narration, on: !mix.narration.on } })
      else if (e.key === 'Escape' && p.mode === 'present') p.setMode('learn')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  if (!timeline || !state || !script || !ctrl)
    return (
      <div className="mvLearn">
        <div className="mv3dFallback">
          <b>This lesson could not be prepared.</b>
          <p>{lesson.error || 'Unknown error.'}</p>
          <button onClick={() => p.setMode('explore')}>Open the interactive view</button>
        </div>
      </div>
    )

  const scene = state.scene
  const started = snap.playing || snap.t > 0.01
  // Hand-written lessons name their key values per step (none on the title step); other lessons show up to four.
  const keys = scene.keyValues.length ? scene.keyValues : authored(p.concept.id) ? [] : primaryLabels(p.concept.id, state.frame).slice(0, 4)
  const fullscreen = () => {
    const r = document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen()
    r?.catch(() => p.notify('Full screen is unavailable here.'))
  }
  const who = lesson.voiceName
  const voiceLine =
    lesson.mode === 'sample'
      ? `${who ? who.name + ' · ' : ''}natural voice`
      : lesson.mode === 'live'
        ? `${who ? who.name + ' · ' : ''}system voice`
        : lesson.mode === 'checking'
          ? 'Checking voice…'
          : 'Subtitles only'
  const dl = lesson.download
  const dlText =
    dl && !dl.error
      ? dl.stage === 'load'
        ? 'Starting the natural voice…'
        : `Downloading the natural voice (first time only) · ${dl.total ? Math.round((dl.loaded / dl.total) * 100) : 0}% of ${Math.round(dl.total / 1e6)} MB`
      : ''
  const present = p.mode === 'present'
  const current = state.subtitle

  return (
    <div className={'mvLearn' + (present ? ' present' : '')} ref={root}>
      <header className="mvLearnBar">
        <Icon icon={BookOpen} label="Concept library" onClick={p.openLibrary} />
        <div className="mvLearnTitle">
          <small>
            {p.concept.category} · {authored(p.concept.id) ? 'Narrated lesson' : 'Lesson from the demonstration steps'}
          </small>
          <h2>{script.title}</h2>
        </div>
        <div className="spacer" />
        <ModeSwitch mode={p.mode} set={p.setMode} />
        <button className="mvMakeVideo" onClick={p.openStudio}>
          <Clapperboard size={15} /> Create video
        </button>
      </header>
      <div className="mvLearnBody">
        <div className="mvLearnStage">
          <Viewport
            concept={p.concept}
            values={state.values}
            frame={state.frame}
            options={{ labels: true, helpers: true, quality: p.quality, annotations: false }}
            camera={camera}
            setParam={() => p.notify('Switch to Interactive mode to change parameters.')}
            onUserCamera={() => {
              userCam.current = index
            }}
            overlay={
              <>
                {present && (
                  <div className="mvPresentHead">
                    <span>
                      {index + 1}/{timeline.scenes.length}
                    </span>
                    {scene.title}
                    {scene.formula && (
                      <div className="mvPresentFormula">
                        <TeX tex={scene.formula} />
                      </div>
                    )}
                  </div>
                )}
                {snap.waiting !== null && snap.waiting !== '' && (
                  <div className="mvWaiting" role="status">
                    <Loader2 size={15} className="spin" /> {dlText || 'Preparing narration…'}
                  </div>
                )}
                {subs && current && started && (
                  <div className="mvSubtitle" role="region" aria-label="Subtitles" aria-live="off">
                    <span>{current.text}</span>
                  </div>
                )}
                {!started && (
                  <div className="mvStart">
                    <small>{p.concept.category}</small>
                    <h3>{script.title}</h3>
                    <p className="lead">{script.lead}</p>
                    <p className="question">{script.question}</p>
                    <button className="primary big" aria-label="Start lesson" onClick={() => void ctrl.play()}>
                      <Play size={18} /> Start lesson
                    </button>
                    <small>
                      {clock(timeline.duration)} · {timeline.scenes.length} steps · {voiceLine} · {detailNames[voice.detail]} explanation
                    </small>
                    {dlText && (
                      <div className="mvProgress small" role="progressbar" aria-label="Natural voice download" aria-valuenow={dl && dl.total ? Math.round((dl.loaded / dl.total) * 100) : 0}>
                        <i style={{ width: `${dl && dl.total ? (dl.loaded / dl.total) * 100 : 100}%` }} />
                        <span>{dlText}</span>
                      </div>
                    )}
                    {dl?.error && <small className="warn">The natural voice could not be downloaded ({dl.error}); using the {who?.name ?? 'system'} voice.</small>}
                  </div>
                )}
                {snap.ended && (
                  <div className="mvEnd" role="dialog" aria-label="Lesson complete">
                    <small>Result</small>
                    <b>{script.result}</b>
                    {script.resultFormula && <TeX tex={script.resultFormula} />}
                    <p>
                      <small>Where it's used</small>
                      {script.application}
                    </p>
                    <div className="row wrap">
                      <button onClick={() => ctrl.restart()}>
                        <RotateCcw size={15} /> Replay
                      </button>
                      <button onClick={() => p.setMode('explore')}>Explore it yourself</button>
                      <button onClick={p.openStudio}>
                        <Clapperboard size={15} /> Create video
                      </button>
                      {p.next && (
                        <button className="primary" onClick={() => p.openConcept(p.next!)}>
                          Next: {p.next.title} <ChevronRight size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            }
          />
        </div>
        {!present && (
          <aside className="mvLearnSide" aria-label="Lesson step">
            <div className="mvStep">
              <small>
                Step {index + 1} of {timeline.scenes.length}
              </small>
              <h3>{scene.title}</h3>
            </div>
            {scene.kind === 'intro' && (
              <div className="mvGoal">
                <small>What we're learning</small>
                <p>{script.lead}</p>
              </div>
            )}
            <div className="mvFormula" aria-label="Formula">
              <TeX tex={scene.formula ?? script.formula} />
            </div>
            <KeyValues frame={state.frame} labels={keys} precise={precise} />
            {state.frame.tex && scene.kind !== 'intro' && (
              <div className="mvNow">
                <small>Current calculation</small>
                <TeX tex={state.frame.tex} />
              </div>
            )}
            <div className="mvSay" aria-live="polite">
              {scene.sentences.length ? (
                scene.sentences.map((x, i) => (
                  <span key={i} className={snap.t >= x.start && snap.t < x.end ? 'now' : snap.t >= x.end ? 'said' : ''}>
                    {x.text}{' '}
                  </span>
                ))
              ) : (
                <span>{scene.narration}</span>
              )}
            </div>
            {scene.kind === 'result' && (
              <div className="mvGoal result">
                <small>Result</small>
                <p>{script.result}</p>
                <small>Where it's used</small>
                <p>{script.application}</p>
              </div>
            )}
            <details className="mvDetails">
              <summary>Detailed calculations</summary>
              <label className="check">
                <input type="checkbox" checked={precise} onChange={() => setPrecise(!precise)} /> More decimal places
              </label>
              <DetailTables conceptId={p.concept.id} frame={state.frame} precise={precise} />
              {state.model.charts?.map((c) => <Chart key={c.title} chart={c} at={c.x ? c.x(state.conceptT) : state.conceptT} />)}
            </details>
          </aside>
        )}
        {transcript && <Transcript timeline={timeline} t={snap.t} seek={(t) => ctrl.seek(t)} close={() => showTranscript(false)} title={script.title} />}
        {audioOpen && (
          <div className="mvPopover" onKeyDown={(e) => e.key === 'Escape' && showAudio(false)}>
            <Icon icon={X} label="Close sound settings" className="close" onClick={() => showAudio(false)} />
            <AudioPanel voice={voice} mix={mix} setMix={setMix} notify={p.notify} mode={lesson.mode} speaker={who} download={dlText} />
          </div>
        )}
      </div>
      <div className="mvLessonBar">
        <Icon icon={SkipBack} label="Previous step" onClick={() => ctrl.previous()} />
        <button className="mv3dPlay" aria-label={snap.playing ? 'Pause' : 'Play'} onClick={() => void ctrl.toggle()}>
          {snap.playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <Icon icon={SkipForward} label="Next step" onClick={() => ctrl.next()} />
        <Icon icon={RotateCcw} label="Restart lesson" onClick={() => ctrl.restart()} />
        <Icon icon={Repeat2} label="Replay narration of this step" onClick={() => ctrl.replayNarration()} />
        <SceneTrack timeline={timeline} t={snap.t} seek={(t) => ctrl.seek(t)} />
        <code aria-label="Lesson position">
          {clock(snap.t)} / {clock(timeline.duration)}
        </code>
        <select aria-label="Lesson speed" value={snap.speed} onChange={(e) => ctrl.setSpeed(+e.target.value)}>
          {speeds.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        {!present && (
          <select aria-label="Explanation level" value={voice.detail} onChange={(e) => saveVoiceSettings({ detail: e.target.value as VoiceSettings['detail'] })}>
            {Object.entries(detailNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        <Icon icon={subs ? Captions : CaptionsOff} label={subs ? 'Hide subtitles' : 'Show subtitles'} active={subs} onClick={() => setSubs(!subs)} />
        <Icon
          icon={mix.narration.on ? Volume2 : VolumeX}
          label={mix.narration.on ? 'Mute narration' : 'Unmute narration'}
          active={mix.narration.on}
          onClick={() => setMix({ ...mix, narration: { ...mix.narration, on: !mix.narration.on } })}
        />
        {!present && <Icon icon={ScrollText} label="Transcript" active={transcript} onClick={() => showTranscript(!transcript)} />}
        <Icon icon={SlidersHorizontal} label="Sound and voice settings" active={audioOpen} onClick={() => showAudio(!audioOpen)} />
        <Icon icon={Camera} label="Reset camera" onClick={() => ((userCam.current = null), setCamId((x) => x + 1))} />
        <Icon icon={Expand} label="Full screen" onClick={fullscreen} />
      </div>
    </div>
  )
}

function SceneTrack({ timeline, t, seek }: { timeline: LessonTimeline; t: number; seek: (t: number) => void }) {
  const d = timeline.duration
  const i = sceneIndexAt(timeline, t)
  return (
    <div className="mv3dTrack mvLessonTrack">
      {timeline.scenes.map((s, k) => (
        <button
          key={s.id}
          className={k === i ? 'active' : k < i ? 'done' : ''}
          style={{ left: `${(s.start / d) * 100}%`, width: `${((s.end - s.start) / d) * 100}%` }}
          title={s.title}
          aria-label={`Step ${k + 1}: ${s.title}`}
          onClick={() => seek(s.start)}
        >
          <span>{s.title}</span>
        </button>
      ))}
      <input type="range" aria-label="Lesson timeline" min={0} max={d} step={0.01} value={Math.min(t, d)} onChange={(e) => seek(+e.target.value)} style={{ '--progress': `${(t / d) * 100}%` } as React.CSSProperties} />
    </div>
  )
}

function Transcript({ timeline, t, seek, close, title }: { timeline: LessonTimeline; t: number; seek: (t: number) => void; close: () => void; title: string }) {
  const text = timeline.scenes.map((s) => `${s.title}\n${s.narration}`).join('\n\n')
  return (
    <aside className="mvTranscript" aria-label="Transcript">
      <div className="row">
        <b>Transcript</b>
        <div className="spacer" />
        <Icon icon={Download} label="Download transcript" onClick={() => download(new Blob([`${title}\n\n${text}\n`], { type: 'text/plain' }), `${timeline.concept.id}-transcript.txt`)} />
        <button className="link" onClick={() => download(new Blob([srt(timeline)], { type: 'application/x-subrip' }), `${timeline.concept.id}.srt`)}>
          .srt
        </button>
        <Icon icon={X} label="Close transcript" onClick={close} />
      </div>
      {timeline.scenes.map((s, k) => (
        <section key={s.id}>
          <small>
            {k + 1}. {s.title}
          </small>
          <p>
            {s.sentences.map((x, i) => (
              <button key={i} className={t >= x.start && t < x.end ? 'now' : ''} onClick={() => seek(x.start - 0.05)}>
                {x.text}
              </button>
            ))}
          </p>
        </section>
      ))}
    </aside>
  )
}

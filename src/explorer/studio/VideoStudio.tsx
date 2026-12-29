import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Clapperboard, Download, Loader2, Pause, Play, RefreshCw, RotateCcw, X, FileJson, Captions } from 'lucide-react'
import { concepts, byId } from '../../concepts/registry'
import { defaults, type Concept, type Values } from '../../concepts/types'
import { Icon } from '../../ui/common'
import { download } from '../../ui/export'
import { Viewport } from '../Viewport'
import { useLesson } from '../learn/useLesson'
import { AudioPanel, detailNames } from '../learn/AudioPanel'
import { useMixSettings, useVoiceSettings } from '../learn/LearnView'
import { cameraAt, compileLesson, conceptViews, scriptJson, type LessonTimeline } from '../../lessons/compile'
import { lessonEdits, type LessonEdits } from '../../lessons/schema'
import { sentencesOf, srt } from '../../lessons/soundtrack'
import type { Detail } from '../../narration/types'
import { narration } from '../../narration/service'
import { saveVoiceSettings } from '../../narration/settings'
import { drawOverlay, formulasOf, theme, type OverlayAssets } from '../../video/draw'
import { videoLayout, videoSize, videoSizes, type Aspect, type Resolution } from '../../video/layout'
import { texImage } from '../../video/tex'
import type { RenderProgress, RenderResult, VideoFormat } from '../../video/render'
import { tracks } from '../../audio/music'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const editsKey = (id: string) => `mv-video-edits:${id}`
function loadEdits(id: string): LessonEdits {
  try {
    const r = lessonEdits.safeParse(JSON.parse(localStorage.getItem(editsKey(id)) ?? '{}'))
    return r.success ? r.data : { scenes: {} }
  } catch {
    return { scenes: {} }
  }
}

type Settings = { aspect: Aspect; resolution: Resolution; format: VideoFormat; subtitles: boolean; detail: Detail; short: boolean; fps: 24 | 30 | 60 }

/** "Create Explanation Video": choose the lesson and output, preview it exactly as it will be exported, edit the
 *  narration timeline, then render a single MP4/WebM with picture, narration, music, effects and subtitles. */
export function VideoStudio(props: { concept: Concept; values: Values; close: () => void; notify: (s: string) => void; quality: 'high' | 'low' }) {
  const [concept, setConcept] = useState(props.concept)
  const values = useMemo(() => (concept.id === props.concept.id ? props.values : defaults(concept)), [concept])
  const voice = useVoiceSettings()
  const [mix, setMix] = useMixSettings()
  const [cfg, setCfg] = useState<Settings>(() => ({ aspect: '16:9', resolution: 1080, format: 'mp4', subtitles: true, detail: voice.detail, short: false, fps: 30 }))
  const [edits, setEditsState] = useState<LessonEdits>(() => loadEdits(props.concept.id))
  useEffect(() => setEditsState(loadEdits(concept.id)), [concept.id])
  const setEdits = (e: LessonEdits) => {
    setEditsState(e)
    localStorage.setItem(editsKey(concept.id), JSON.stringify(e))
  }
  const lesson = useLesson({ concept, values, detail: cfg.detail, voice, mix, edits, short: cfg.short })
  const { timeline, state, snap, ctrl, script } = lesson
  const [audioOpen, showAudio] = useState(false)
  const [job, setJob] = useState<{ progress: RenderProgress | null; abort: AbortController } | null>(null)
  const [result, setResult] = useState<(RenderResult & { url: string }) | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const previewFrame = useRef<HTMLDivElement>(null)

  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result])
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !job && props.close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const size = videoSize(cfg.aspect, cfg.resolution)
  const sizeLabel = `${size.width}×${size.height}`
  const ready = lesson.mode === 'sample'
  const pending = lesson.synth.total - lesson.synth.done

  async function render() {
    if (!timeline || !script) return
    setError('')
    setResult(null)
    ctrl?.pause()
    const abort = new AbortController()
    setJob({ progress: { phase: 'prepare', done: 0, total: 1 }, abort })
    try {
      const svc = narration()
      let clips = null
      let tl: LessonTimeline = timeline
      if (mix.narration.on) {
        if (!(await svc.canRender(voice))) throw Error('Install a natural voice (Sound and voice settings) so the narration can be recorded into the video.')
        clips = await svc.prepare(sentencesOf(timeline), voice, {
          signal: abort.signal,
          onProgress: (done, total) => setJob((j) => j && { ...j, progress: { phase: 'prepare', done, total } }),
        })
        // Final timing from the real clip lengths.
        tl = compileLesson(script, concept, values, {
          detail: cfg.detail,
          pause: voice.pauseMs / 1000,
          edits,
          short: cfg.short,
          durationOf: (s) => clips!.get(s)?.duration ?? svc.estimate(s, voice),
        })
      }
      const { renderLessonVideo } = await import('../../video/render')
      const r = await renderLessonVideo({
        concept,
        timeline: tl,
        clips,
        mix,
        options: { aspect: cfg.aspect, resolution: cfg.resolution, fps: cfg.fps, format: cfg.format, subtitles: cfg.subtitles, quality: props.quality },
        signal: abort.signal,
        onProgress: (progress) => {
          setJob((j) => j && { ...j, progress })
          if (progress.frame && previewFrame.current && !previewFrame.current.contains(progress.frame)) {
            previewFrame.current.replaceChildren(progress.frame)
          }
        },
      })
      setResult({ ...r, url: URL.createObjectURL(r.blob) })
      props.notify(`Video ready: ${clock(r.duration)}, ${(r.blob.size / 1e6).toFixed(1)} MB`)
    } catch (e) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    } finally {
      setJob(null)
    }
  }

  const order = timeline?.scenes.map((s) => s.id) ?? []
  const allScenes = script?.scenes ?? []
  const move = (id: string, d: -1 | 1) => {
    const ids = edits.order?.length ? [...edits.order] : allScenes.map((s) => s.id)
    const i = ids.indexOf(id),
      j = i + d
    const s = allScenes.find((x) => x.id === ids[j])
    if (i < 0 || j < 0 || j >= ids.length || !s || s.kind !== 'explain') return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setEdits({ ...edits, order: ids })
  }
  const editScene = (id: string, patch: Partial<LessonEdits['scenes'][string]>) => {
    const next = { ...(edits.scenes[id] ?? {}), ...patch }
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === '') delete next[k]
    setEdits({ ...edits, scenes: { ...edits.scenes, [id]: next } })
  }
  const views = Object.keys(conceptViews(concept))

  return (
    <div className="mvStudio" role="dialog" aria-label="Create explanation video">
      <header className="mvStudioHead">
        <Clapperboard size={18} />
        <h2>Create explanation video</h2>
        <div className="spacer" />
        <Icon icon={X} label="Close video studio" onClick={props.close} disabled={!!job} />
      </header>
      <div className="mvStudioBody">
        <aside className="mvStudioSettings" aria-label="Video settings">
          <label className="mvAudioField">
            <span>Concept</span>
            <select aria-label="Video concept" value={concept.id} disabled={!!job} onChange={(e) => setConcept(byId(e.target.value) ?? concept)}>
              {concepts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="mvAudioField">
            <span>Explanation level</span>
            <select aria-label="Video explanation level" value={cfg.detail} onChange={(e) => setCfg({ ...cfg, detail: e.target.value as Detail })}>
              {(Object.keys(detailNames) as Detail[]).map((d) => (
                <option key={d} value={d}>
                  {detailNames[d]}
                </option>
              ))}
            </select>
          </label>
          <label className="mvAudioField">
            <span>Length</span>
            <select aria-label="Video length" value={cfg.short ? 'short' : 'full'} onChange={(e) => setCfg({ ...cfg, short: e.target.value === 'short' })}>
              <option value="full">Full lesson</option>
              <option value="short">Short (skips optional steps)</option>
            </select>
            <small>{timeline ? clock(timeline.duration) : '–'}</small>
          </label>
          <div className="mvAudioField">
            <span>Aspect ratio</span>
            <div className="mvSeg" role="radiogroup" aria-label="Aspect ratio">
              {(Object.keys(videoSizes) as Aspect[]).map((a) => (
                <button key={a} role="radio" aria-checked={cfg.aspect === a} className={cfg.aspect === a ? 'active' : ''} title={videoSizes[a].description} onClick={() => setCfg({ ...cfg, aspect: a })}>
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div className="mvAudioField">
            <span>Resolution</span>
            <div className="mvSeg" role="radiogroup" aria-label="Resolution">
              {([720, 1080] as Resolution[]).map((r) => (
                <button key={r} role="radio" aria-checked={cfg.resolution === r} className={cfg.resolution === r ? 'active' : ''} onClick={() => setCfg({ ...cfg, resolution: r })}>
                  {r}p
                </button>
              ))}
            </div>
            <small>{sizeLabel}</small>
          </div>
          <div className="mvAudioField">
            <span>Format</span>
            <div className="mvSeg" role="radiogroup" aria-label="Format">
              {(['mp4', 'webm'] as VideoFormat[]).map((f) => (
                <button key={f} role="radio" aria-checked={cfg.format === f} className={cfg.format === f ? 'active' : ''} onClick={() => setCfg({ ...cfg, format: f })}>
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={cfg.subtitles} onChange={() => setCfg({ ...cfg, subtitles: !cfg.subtitles })} /> Subtitles in the picture
          </label>
          <div className="mvStudioVoice">
            <small>Voice and sound</small>
            <p>
              {ready
                ? lesson.download && !lesson.download.error
                  ? lesson.download.stage === 'load'
                    ? 'Starting the natural voice…'
                    : `Downloading the natural voice (first time only): ${lesson.download.total ? Math.round((lesson.download.loaded / lesson.download.total) * 100) : 0}%`
                  : `Natural voice ready: ${lesson.voiceName?.name ?? 'Heart'}`
                : lesson.mode === 'live'
                  ? 'System voices cannot be recorded. Choose a natural voice for the video:'
                  : 'Checking voice…'}
              {ready && !lesson.download && pending > 0 && ` · preparing narration ${lesson.synth.done}/${lesson.synth.total}`}
            </p>
            {lesson.mode === 'live' && <ChooseNaturalVoice />}
            <label className="mvAudioField">
              <span>Music</span>
              <select aria-label="Video music" value={mix.music.on ? mix.music.track : 'off'} onChange={(e) => setMix(e.target.value === 'off' ? { ...mix, music: { ...mix.music, on: false } } : { ...mix, music: { ...mix.music, on: true, track: e.target.value as typeof mix.music.track } })}>
                <option value="off">No music</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => showAudio(!audioOpen)}>Voice, levels and effects…</button>
          </div>
          <div className="mvStudioExport">
            {job ? (
              <>
                <div className="mvProgress" role="progressbar" aria-label="Export progress" aria-valuenow={job.progress ? Math.round((job.progress.done / Math.max(1, job.progress.total)) * 100) : 0}>
                  <i style={{ width: `${job.progress ? (job.progress.done / Math.max(1, job.progress.total)) * 100 : 0}%` }} />
                  <span>
                    {job.progress?.phase === 'prepare' ? 'Preparing narration' : job.progress?.phase === 'audio' ? 'Mixing sound' : job.progress?.phase === 'finalize' ? 'Finishing file' : 'Rendering frames'} {job.progress ? `${job.progress.done}/${job.progress.total}` : ''}
                  </span>
                </div>
                <button onClick={() => job.abort.abort()}>Cancel</button>
              </>
            ) : (
              <button className="primary big" disabled={!timeline || (mix.narration.on && !ready)} onClick={render}>
                <Clapperboard size={16} /> Export {cfg.format.toUpperCase()} · {sizeLabel}
              </button>
            )}
            {error && <p className="error">{error}</p>}
            {timeline && (
              <div className="row wrap">
                <button className="link" onClick={() => download(new Blob([srt(timeline)], { type: 'application/x-subrip' }), `${concept.id}.srt`)}>
                  <Captions size={13} /> Subtitles .srt
                </button>
                <button className="link" onClick={() => download(new Blob([JSON.stringify(scriptJson(timeline), null, 2)], { type: 'application/json' }), `${concept.id}-lesson.json`)}>
                  <FileJson size={13} /> Lesson script .json
                </button>
              </div>
            )}
          </div>
        </aside>
        <section className="mvStudioMain">
          <div className="mvStudioPreview">
            {job ? (
              <div className="mvStudioFrame" ref={previewFrame} aria-label="Rendering preview" />
            ) : result ? (
              <div className="mvStudioResult">
                <video src={result.url} controls style={{ aspectRatio: `${result.width}/${result.height}` }} aria-label="Exported video" />
                <div className="row wrap">
                  <button className="primary" onClick={() => download(result.blob, `${concept.id}-${result.width}x${result.height}.${result.extension}`)}>
                    <Download size={15} /> Download {result.extension.toUpperCase()} ({(result.blob.size / 1e6).toFixed(1)} MB)
                  </button>
                  <small>
                    {result.width}×{result.height} · {result.fps} fps · {clock(result.duration)} · video {result.videoCodec}, audio {result.audioCodec} · rendered in {Math.round(result.seconds)} s
                  </small>
                  <button onClick={() => setResult(null)}>Back to preview</button>
                </div>
              </div>
            ) : timeline && state ? (
              <Preview concept={concept} timeline={timeline} state={state} t={snap.t} aspect={cfg.aspect} subtitles={cfg.subtitles} quality={props.quality} />
            ) : (
              <p className="error">{lesson.error}</p>
            )}
          </div>
          {timeline && ctrl && !job && !result && (
            <div className="mvLessonBar compact">
              <button className="mv3dPlay" aria-label={snap.playing ? 'Pause preview' : 'Play preview'} onClick={() => void ctrl.toggle()}>
                {snap.playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <Icon icon={RotateCcw} label="Restart preview" onClick={() => ctrl.restart()} />
              <input type="range" aria-label="Preview position" min={0} max={timeline.duration} step={0.01} value={snap.t} onChange={(e) => ctrl.seek(+e.target.value)} />
              <code>
                {clock(snap.t)} / {clock(timeline.duration)}
              </code>
              {snap.waiting && (
                <small>
                  <Loader2 size={13} className="spin" /> preparing narration…
                </small>
              )}
            </div>
          )}
          <div className="mvTimelineEditor" aria-label="Timeline editor">
            <div className="row">
              <b>Scenes</b>
              <small>Edit narration and subtitles, change timing and camera, reorder or skip scenes. Numbers in edited text are not checked: keep the original wording for verified values.</small>
              <div className="spacer" />
              <button className="link" onClick={() => setEdits({ scenes: {} })} disabled={!edits.order && !Object.keys(edits.scenes).length}>
                Reset edits
              </button>
            </div>
            <ol>
              {(edits.order?.length ? edits.order.map((id) => allScenes.find((s) => s.id === id)!).filter(Boolean) : allScenes).map((s) => {
                const compiled = timeline?.scenes.find((x) => x.id === s.id)
                const e = edits.scenes[s.id] ?? {}
                const included = !!compiled
                const active = compiled && state?.scene.id === s.id
                return (
                  <li key={s.id} className={(active ? 'active ' : '') + (included ? '' : 'skipped')}>
                    <div className="row">
                      {s.kind === 'explain' && (
                        <label className="check" title="Include this scene">
                          <input type="checkbox" aria-label={`Include ${s.title}`} checked={e.include !== false && !(cfg.short && s.optional)} disabled={cfg.short && s.optional} onChange={() => editScene(s.id, { include: e.include === false ? undefined : false })} />
                        </label>
                      )}
                      <button className="link mvSceneTitle" onClick={() => compiled && ctrl?.seek(compiled.start)} disabled={!compiled}>
                        {order.indexOf(s.id) >= 0 ? `${order.indexOf(s.id) + 1}. ` : ''}
                        {s.title}
                      </button>
                      <small>{compiled ? `${clock(compiled.start)} · ${(compiled.end - compiled.start).toFixed(1)} s` : 'skipped'}</small>
                      <div className="spacer" />
                      {s.kind === 'explain' && (
                        <>
                          <Icon icon={ArrowUp} size={14} label={`Move ${s.title} earlier`} onClick={() => move(s.id, -1)} />
                          <Icon icon={ArrowDown} size={14} label={`Move ${s.title} later`} onClick={() => move(s.id, 1)} />
                        </>
                      )}
                      <button className="link" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
                        {open === s.id ? 'Close' : 'Edit'}
                      </button>
                    </div>
                    {open === s.id && compiled && (
                      <div className="mvSceneEdit">
                        <label>
                          <span>Narration</span>
                          <textarea aria-label={`Narration for ${s.title}`} rows={3} maxLength={1400} value={e.narration ?? compiled.narration} onChange={(ev) => editScene(s.id, { narration: ev.target.value })} />
                        </label>
                        <label>
                          <span>Subtitles (optional, replaces the narration text on screen)</span>
                          <textarea aria-label={`Subtitles for ${s.title}`} rows={2} maxLength={1400} value={e.subtitle ?? ''} placeholder="Same as narration" onChange={(ev) => editScene(s.id, { subtitle: ev.target.value })} />
                        </label>
                        <div className="row wrap">
                          <label className="mvAudioField">
                            <span>Animation seconds</span>
                            <input type="number" aria-label={`Animation seconds for ${s.title}`} min={0.2} max={120} step={0.1} value={e.animSeconds ?? +compiled.playSeconds.toFixed(1)} onChange={(ev) => editScene(s.id, { animSeconds: +ev.target.value > 0 ? +ev.target.value : undefined })} />
                          </label>
                          <label className="mvAudioField">
                            <span>Camera</span>
                            <select aria-label={`Camera for ${s.title}`} value={e.camera ?? compiled.camera.view} onChange={(ev) => editScene(s.id, { camera: ev.target.value })}>
                              {views.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button disabled={!ready} onClick={() => lesson.regenerate(compiled.sentences.map((x) => x.text))} title="Synthesize this scene's narration again">
                            <RefreshCw size={14} /> Regenerate audio
                          </button>
                          <button onClick={() => (ctrl?.seek(compiled.start), void ctrl?.play())}>
                            <Play size={14} /> Preview scene
                          </button>
                          <button className="link" onClick={() => setEdits({ ...edits, scenes: { ...edits.scenes, [s.id]: {} } })}>
                            Revert scene
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
        </section>
        {audioOpen && (
          <div className="mvPopover studio">
            <Icon icon={X} label="Close sound settings" className="close" onClick={() => showAudio(false)} />
            <AudioPanel voice={voice} mix={mix} setMix={setMix} notify={props.notify} mode={lesson.mode} speaker={lesson.voiceName} />
          </div>
        )}
      </div>
    </div>
  )
}

/** The live preview: the 3D view at the output aspect ratio with the exact overlay the exporter draws. */
function Preview({ concept, timeline, state, t, aspect, subtitles, quality }: { concept: Concept; timeline: LessonTimeline; state: NonNullable<ReturnType<typeof useLesson>['state']>; t: number; aspect: Aspect; subtitles: boolean; quality: 'high' | 'low' }) {
  const size = videoSize(aspect, 720)
  const layout = useMemo(() => videoLayout(size.width, size.height), [size.width, size.height])
  const canvas = useRef<HTMLCanvasElement>(null)
  const [assets, setAssets] = useState<OverlayAssets>({ formulas: new Map() })
  const formulas = formulasOf(timeline).join('\u0000')
  useEffect(() => {
    let on = true
    ;(async () => {
      const map: OverlayAssets['formulas'] = new Map()
      for (const tex of formulasOf(timeline)) map.set(tex, await texImage(tex, { fontPx: layout.fonts.formula, color: theme.text }))
      if (on) setAssets({ formulas: map })
    })()
    return () => {
      on = false
    }
  }, [formulas, layout])
  useEffect(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    drawOverlay(ctx, { T: t, timeline, lesson: state, labels: [] }, layout, assets, { subtitles, labels: false })
  }, [t, state, assets, layout, subtitles])
  // Same field-of-view widening as the exporter, so portrait and square previews frame the scene identically.
  const camera = useMemo(() => {
    const v = cameraAt(timeline, t)
    const k = Math.pow(Math.max(1, 16 / 9 / (size.width / size.height)), 0.85)
    const fov = (2 * Math.atan(Math.tan((((v.fov ?? 40) / 2) * Math.PI) / 180) * k) * 180) / Math.PI
    return { view: { ...v, fov }, animate: false, id: Math.round(t * 1000) + 1 }
  }, [timeline, t, size.width, size.height])
  return (
    <div className="mvStudioFrame" style={{ aspectRatio: `${size.width}/${size.height}` }}>
      <Viewport concept={concept} values={state.values} frame={state.frame} options={{ labels: true, helpers: true, quality, annotations: false }} camera={camera} setParam={() => {}} onUserCamera={() => {}} />
      <canvas ref={canvas} width={size.width} height={size.height} className="mvStudioOverlay" aria-hidden />
    </div>
  )
}

export default VideoStudio

/** Switch to a natural (Kokoro) voice; it downloads itself once (about 90 MB) and then works offline. */
function ChooseNaturalVoice() {
  return (
    <div className="mvInstall">
      {[
        { id: 'af_heart', label: 'Heart (female)' },
        { id: 'am_michael', label: 'Michael (male)' },
      ].map((v) => (
        <button key={v.id} onClick={() => saveVoiceSettings({ engine: 'auto', voice: v.id })}>
          <Download size={14} /> Use natural voice: {v.label}
        </button>
      ))}
    </div>
  )
}

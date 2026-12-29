import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Repeat,
  StepBack,
  StepForward,
  SkipBack,
  SkipForward,
  Maximize2,
  Minimize2,
  Expand,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Search,
  Sparkles,
  Bookmark,
  Trash2,
  Volume2,
  VolumeX,
  MessageSquareText,
  Tag,
  Sigma,
  Shapes,
  Camera,
  Download,
  Clapperboard,
} from 'lucide-react'
import type { StudioProps } from '../ui/types'
import { Icon, Num, Resize, Slider, TeX } from '../ui/common'
import { download } from '../ui/export'
import { clamp } from '../engine/plot'
import { advance, speeds, stageIndex, type Playback } from '../animations/timeline'
import { concepts, byId, featured } from '../concepts/registry'
import { paths, position } from '../concepts/paths'
import { categories, defaults, fmt, sanitize, type Concept, type Values } from '../concepts/types'
import { narration } from '../narration/service'
import { loadVoiceSettings } from '../narration/settings'
import type { SpeakHandle } from '../narration/types'
import type { View } from '../visualization/host'
import { Viewport, type CameraRequest } from './Viewport'
import { Chart } from './Chart'
import { interpret, interpretWithModel, type Interpretation } from './intent'
import { unreachableHint } from '../engine/tutor'
import { KeyValues, DetailTables } from './Values'
import { primaryLabels } from '../lessons/present'
import { LearnView, ModeSwitch, type ExplorerMode } from './learn/LearnView'
const VideoStudio = lazy(() => import('./studio/VideoStudio'))
import './explorer.css'
import './learn/learn.css'

const STEP = 1 / 30
const modes: ExplorerMode[] = ['learn', 'explore', 'present']
function initialMode(): ExplorerMode {
  const q = new URLSearchParams(location.hash.replace(/^#/, '')).get('mode')
  const m = q ?? localStorage.getItem('mv3d-mode')
  return modes.includes(m as ExplorerMode) ? (m as ExplorerMode) : 'learn'
}
const presetSchema = z.array(z.object({ name: z.string().max(80), id: z.string().max(60), values: z.record(z.string(), z.number()), t: z.number().min(0).max(600) })).max(40)
type Preset = z.infer<typeof presetSchema>[number]
function readJSON<T>(raw: unknown, schema: z.ZodType<T>, fallback: T): T {
  if (typeof raw !== 'string') return fallback
  try {
    const r = schema.safeParse(JSON.parse(raw))
    return r.success ? r.data : fallback
  } catch {
    return fallback
  }
}
const lastSchema = z.object({ id: z.string().max(60), values: z.record(z.string(), z.number()).optional(), t: z.number().min(0).max(600).optional() })

function usePlayback(duration: number) {
  const [s, set] = useState<Playback>({ t: 0, playing: false, speed: 1, loop: false })
  useEffect(() => {
    if (!s.playing) return
    let last = performance.now(),
      id = 0
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      set((p) => advance(p, dt, duration))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [s.playing, duration])
  useEffect(() => {
    if (s.t > duration) set((p) => ({ ...p, t: duration }))
  }, [duration])
  return [s, set] as const
}

function distance(v: View) {
  return Math.hypot(...v.position.map((p, i) => p - v.target[i]))
}
function cameraViews(c: Concept) {
  const d = distance(c.views.default)
  const [x, y, z] = c.views.default.target
  const generic: Record<string, View> = {
    front: { position: [x, y, z + d], target: [x, y, z] },
    side: { position: [x + d, y, z], target: [x, y, z] },
    top: { position: [x, y + d, z + 0.01], target: [x, y, z] },
  }
  return { ...generic, ...c.views }
}

/** #concept=id&t=seconds&param=value…  (deep link; untrusted, sanitized) */
export function readLink(hash: string) {
  const q = new URLSearchParams(hash.replace(/^#/, ''))
  const c = byId(q.get('concept') ?? undefined)
  if (!c) return null
  const raw: Record<string, number> = {}
  for (const p of c.params) if (q.has(p.key)) raw[p.key] = Number(q.get(p.key))
  // A link without t starts the demonstration from the beginning (and autoplays).
  const t = q.has('t') ? Number(q.get('t')) : NaN
  return { id: c.id, values: sanitize(c, { ...defaults(c), ...raw }), t: Number.isFinite(t) && t >= 0 ? t : undefined }
}
export function writeLink(c: Concept, v: Values, t?: number) {
  const q = new URLSearchParams({ concept: c.id })
  for (const p of c.params) if (v[p.key] !== p.value) q.set(p.key, String(v[p.key]))
  if (t) q.set('t', t.toFixed(2))
  return '#' + q.toString()
}

export default function Explorer({ p, patch, notify }: StudioProps) {
  const last = useMemo(() => readLink(location.hash) ?? readJSON(p.settings.explorer, lastSchema, { id: featured }), [])
  const [concept, setConcept] = useState<Concept>(() => byId(last.id) ?? byId(featured) ?? concepts[0])
  const [values, setValues] = useState<Values>(() => sanitize(concept, last.values))
  const model = useMemo(() => concept.model(values), [concept, values])
  const [play, setPlay] = usePlayback(model.duration)
  const frame = useMemo(() => model.at(play.t), [model, play.t])
  const stageAt = stageIndex(model.stages, play.t)
  const stage = model.stages[stageAt]
  const [mode, setModeState] = useState<ExplorerMode>(initialMode)
  const [drawer, showDrawer] = useState(false)
  const [studio, showStudio] = useState(false)
  const [precise, setPrecise] = useState(false)
  const setMode = (m: ExplorerMode) => {
    setModeState(m)
    localStorage.setItem('mv3d-mode', m)
    showDrawer(false)
    if (m !== 'explore') setPlay((s) => ({ ...s, playing: false }))
  }

  const [library, showLibrary] = useState(true)
  const [panel, showPanel] = useState(true)
  const [width, setWidth] = useState(372)
  const [level, setLevel] = useState<'simple' | 'math' | 'advanced'>('simple')
  const [open, setOpen] = useState({ equation: true, explanation: true, controls: true, detail: false })
  const [opts, setOpts] = useState({ labels: true, annotations: true, helpers: true, equation: true, quality: (localStorage.getItem('mv3d-quality') as 'high' | 'low') || 'high', autoCamera: true, narrate: false })
  const [camera, setCamera] = useState<CameraRequest>(() => ({ view: concept.views.default, animate: false, id: 0 }))
  const root = useRef<HTMLDivElement>(null)
  const [pathId, setPathId] = useState(() => localStorage.getItem('mv3d-path') ?? '')
  const at = position(concept.id, pathId)
  useEffect(() => localStorage.setItem('mv3d-path', at?.path.id ?? ''), [at?.path.id])
  const finished = !play.playing && play.t >= model.duration - 1e-6

  const presets = readJSON(p.settings.explorerPresets, presetSchema, [])
  const save = useCallback(
    (c: Concept, v: Values, t?: number) => patch({ settings: { ...p.settings, explorer: JSON.stringify({ id: c.id, values: v, t }) } }, 'explorer'),
    [p.settings, patch],
  )

  function openConcept(c: Concept, v: Values = defaults(c), t = 0) {
    setConcept(c)
    setValues(v)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    setPlay((s) => ({ ...s, t, playing: !reduced && t === 0 && mode === 'explore' }))
    setCamera((x) => ({ view: c.views.default, animate: false, id: x.id + 1 }))
    save(c, v, t)
    history.replaceState(null, '', writeLink(c, v))
    showDrawer(false)
  }
  // Latest values for setters called several times per frame (dragging), without side effects inside a state updater.
  const valuesRef = useRef(values)
  valuesRef.current = values
  const setParam = useCallback(
    (key: string, value: number) => {
      const next = sanitize(concept, { ...valuesRef.current, [key]: value })
      valuesRef.current = next
      setValues(next)
      save(concept, next)
      // Keep the shareable link in step, so a reload restores the edited experiment.
      history.replaceState(null, '', writeLink(concept, next))
    },
    [concept, save],
  )

  // Camera follows stages while playing, until the user takes control.
  const prevStage = useRef(stageAt)
  const speaking = useRef<SpeakHandle | null>(null)
  // Stage narration in Interactive mode: spoken words (never symbols) with the chosen voice settings.
  const say = (text: string) => {
    speaking.current?.cancel()
    speaking.current = narration().speakLive(text, loadVoiceSettings())
  }
  useEffect(() => {
    if (prevStage.current === stageAt) return
    prevStage.current = stageAt
    if (opts.autoCamera && play.playing && stage?.view && concept.views[stage.view]) setCamera((x) => ({ view: concept.views[stage.view!], animate: true, id: x.id + 1 }))
    if (opts.narrate && play.playing) say(`${stage.label}. ${stage[level]}`)
  }, [stageAt])
  useEffect(() => () => speaking.current?.cancel(), [])
  useEffect(() => {
    if (mode !== 'explore') speaking.current?.cancel()
  }, [mode])
  useEffect(() => localStorage.setItem('mv3d-quality', opts.quality), [opts.quality])

  const seek = (t: number) => setPlay((s) => ({ ...s, t: clamp(t, 0, model.duration) }))
  const jump = (i: number) => {
    const s = model.stages[clamp(i, 0, model.stages.length - 1)]
    setPlay((x) => ({ ...x, t: s.start }))
    if (s.view && concept.views[s.view]) setCamera((x) => ({ view: concept.views[s.view!], animate: true, id: x.id + 1 }))
  }
  const toggle = () => setPlay((s) => ({ ...s, playing: !s.playing, t: !s.playing && s.t >= model.duration ? 0 : s.t }))

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || mode !== 'explore' || studio) return
      if (e.key === ' ') {
        e.preventDefault()
        toggle()
      } else if (e.key === 'ArrowRight') seek(play.t + (e.shiftKey ? 1 : STEP))
      else if (e.key === 'ArrowLeft') seek(play.t - (e.shiftKey ? 1 : STEP))
      else if (e.key === '.') jump(stageAt + 1)
      else if (e.key === ',') jump(stageAt - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const views = cameraViews(concept)
  const groups = [...new Set(concept.params.map((x) => x.group ?? 'Parameters'))]
  const fullscreen = () => {
    const request = document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen()
    request?.catch(() => notify('Full screen is unavailable here.'))
  }
  useEffect(() => {
    if (last.t !== undefined) setPlay((s) => ({ ...s, t: Math.min(last.t!, model.duration) }))
    else if (!matchMedia('(prefers-reduced-motion: reduce)').matches && mode === 'explore') setPlay((s) => ({ ...s, playing: true }))
  }, [])

  const libraryProps = {
    current: concept,
    presets,
    open: openConcept,
    startPath: (id: string) => {
      const x = paths().find((y) => y.id === id)
      if (!x) return
      setPathId(id)
      openConcept(x.concepts[0])
    },
    removePreset: (i: number) => patch({ settings: { ...p.settings, explorerPresets: JSON.stringify(presets.filter((_, k) => k !== i)) } }),
    values,
    notify,
  }
  const studioView = studio && (
    <Suspense
      fallback={
        <div className="mvStudio" aria-busy="true">
          <div className="mv3dFallback">
            <b>Opening the video studio…</b>
          </div>
        </div>
      }
    >
      <VideoStudio concept={concept} values={values} close={() => showStudio(false)} notify={notify} quality={opts.quality} />
    </Suspense>
  )

  if (mode !== 'explore')
    return (
      <div className="mv3d" ref={root}>
        <LearnView
          key={concept.id + JSON.stringify(values)}
          concept={concept}
          values={values}
          mode={mode}
          setMode={setMode}
          openLibrary={() => showDrawer(!drawer)}
          openStudio={() => showStudio(true)}
          suspended={studio}
          next={at?.next}
          openConcept={(c) => openConcept(c)}
          notify={notify}
          quality={opts.quality}
        />
        {drawer && (
          <div className="mvDrawer">
            <Library {...libraryProps} close={() => showDrawer(false)} />
          </div>
        )}
        {studioView}
      </div>
    )

  return (
    <div className="mv3d" ref={root}>
      {studioView}
      {library && <Library {...libraryProps} close={() => showLibrary(false)} />}
      <section className="mv3dCenter">
        <div className="mv3dBar">
          <Icon icon={library ? PanelLeftClose : PanelLeftOpen} label={library ? 'Hide concept library' : 'Show concept library'} onClick={() => showLibrary(!library)} />
          <div className="mv3dTitle">
            <small>
              {concept.category} · {concept.difficulty} · {concept.dimension}
            </small>
            <h2>{concept.title}</h2>
          </div>
          {at && (
            <div className="mv3dPath" title={at.path.summary}>
              <Icon icon={ChevronLeft} size={15} label={at.previous ? `Previous in path: ${at.previous.title}` : 'Start of path'} disabled={!at.previous} onClick={() => at.previous && openConcept(at.previous)} />
              <span>
                <small>{at.path.title}</small>
                Step {at.index + 1} of {at.path.concepts.length}
              </span>
              <Icon icon={ChevronRight} size={15} label={at.next ? `Next in path: ${at.next.title}` : 'End of path'} disabled={!at.next} onClick={() => at.next && openConcept(at.next)} />
            </div>
          )}
          <div className="spacer" />
          <ModeSwitch mode={mode} set={setMode} />
          <Icon icon={Clapperboard} label="Create explanation video" onClick={() => showStudio(true)} />
          <i />
          <select
            aria-label="Camera view"
            value=""
            onChange={(e) => {
              setCamera((x) => ({ view: views[e.target.value], animate: true, id: x.id + 1 }))
              setOpts((o) => ({ ...o, autoCamera: false }))
            }}
          >
            <option value="" disabled>
              Camera view…
            </option>
            {Object.keys(views).map((k) => (
              <option key={k} value={k}>
                {k[0].toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
          <Icon icon={Camera} label="Reset camera" onClick={() => setCamera((x) => ({ view: (stage?.view && concept.views[stage.view]) || concept.views.default, animate: true, id: x.id + 1 }))} />
          <i />
          <Icon icon={Tag} label="Toggle labels" active={opts.labels} onClick={() => setOpts((o) => ({ ...o, labels: !o.labels }))} />
          <Icon icon={Sigma} label="Toggle equation overlay" active={opts.equation} onClick={() => setOpts((o) => ({ ...o, equation: !o.equation }))} />
          <Icon icon={MessageSquareText} label="Toggle value annotations" active={opts.annotations} onClick={() => setOpts((o) => ({ ...o, annotations: !o.annotations }))} />
          <Icon icon={Shapes} label="Toggle helper geometry" active={opts.helpers} onClick={() => setOpts((o) => ({ ...o, helpers: !o.helpers }))} />
          <i />
          <Icon
            icon={Download}
            label="Save frame as PNG"
            onClick={async () => {
              const url = window.__mv3d?.snapshot()
              if (!url) return
              download(await (await fetch(url)).blob(), `${concept.id}-${play.t.toFixed(2)}s.png`)
            }}
          />
          <Icon icon={library || panel ? Maximize2 : Minimize2} label={library || panel ? 'Maximize viewport' : 'Restore panels'} onClick={() => (library || panel ? (showLibrary(false), showPanel(false)) : (showLibrary(true), showPanel(true)))} />
          <Icon icon={Expand} label="Full screen" onClick={fullscreen} />
          <Icon icon={panel ? PanelRightClose : PanelRightOpen} label={panel ? 'Hide panels' : 'Show panels'} onClick={() => showPanel(!panel)} />
        </div>
        <Viewport
          concept={concept}
          values={values}
          frame={frame}
          options={{ labels: opts.labels, helpers: opts.helpers, quality: opts.quality, annotations: opts.annotations }}
          camera={camera}
          setParam={(k, v) => {
            if (play.playing) setPlay((s) => ({ ...s, playing: false }))
            setParam(k, v)
          }}
          onUserCamera={() => setOpts((o) => (o.autoCamera ? { ...o, autoCamera: false } : o))}
          overlay={
            <>
              <div className="mv3dStage">
                <span>
                  {stageAt + 1}/{model.stages.length}
                </span>
                {stage?.label}
              </div>
              {opts.equation && (
                <div className="mv3dOverlay">
                  <TeX tex={stage?.tex ?? concept.formula} />
                  {frame.tex && (
                    <div className="live">
                      <TeX tex={frame.tex} />
                    </div>
                  )}
                </div>
              )}
              {frame.note && opts.annotations && <div className="mv3dNote">{frame.note}</div>}
              {finished && (
                <div className="mv3dDone" role="dialog" aria-label="Demonstration complete">
                  <small>Demonstration complete · pause, rotate or change a parameter to explore further</small>
                  <b>{concept.title}</b>
                  <div className="row wrap">
                    <button
                      onClick={() => {
                        setPlay((s) => ({ ...s, t: 0, playing: true }))
                        setCamera((x) => ({ view: concept.views.default, animate: true, id: x.id + 1 }))
                        setOpts((o) => ({ ...o, autoCamera: true }))
                      }}
                    >
                      <RotateCcw size={15} />
                      Replay
                    </button>
                    {at?.next && (
                      <button className="primary" onClick={() => openConcept(at.next!)}>
                        Next: {at.next.title}
                        <ChevronRight size={15} />
                      </button>
                    )}
                  </div>
                  {concept.related.some((id) => byId(id) && id !== at?.next?.id) && (
                    <div className="row wrap">
                      <small>Related</small>
                      {concept.related
                        .map((id) => byId(id))
                        .filter((c): c is Concept => !!c && c.id !== at?.next?.id)
                        .slice(0, 3)
                        .map((c) => (
                          <button key={c.id} className="chip" onClick={() => openConcept(c)}>
                            {c.title}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </>
          }
        />
        <Timeline
          play={play}
          setPlay={setPlay}
          duration={model.duration}
          stages={model.stages}
          stageAt={stageAt}
          seek={seek}
          jump={jump}
          toggle={toggle}
          restart={() => {
            setPlay((s) => ({ ...s, t: 0, playing: true }))
            setCamera((x) => ({ view: concept.views.default, animate: true, id: x.id + 1 }))
            setOpts((o) => ({ ...o, autoCamera: true }))
          }}
        />
      </section>
      {panel && (
        <aside className="mv3dPanel" style={{ width }}>
          <Resize change={(n) => setWidth((w) => clamp(w - n, 300, 560))} />
          <div className="mv3dScroll">
            <Section title="Concept and formula" open={open.equation} toggle={() => setOpen((o) => ({ ...o, equation: !o.equation }))}>
              <p className="mv3dLead">{concept.lead ?? concept.summary}</p>
              <div className="mv3dFormula">
                <TeX tex={stage?.tex ?? concept.formula} />
              </div>
              <KeyValues frame={frame} labels={primaryLabels(concept.id, frame)} />
              {frame.tex && (
                <div className="mv3dLive">
                  <small>Current calculation</small>
                  <TeX tex={frame.tex} />
                </div>
              )}
            </Section>
            <Section title="Detailed calculations" open={open.detail} toggle={() => setOpen((o) => ({ ...o, detail: !o.detail }))}>
              <label className="check">
                <input type="checkbox" checked={precise} onChange={() => setPrecise(!precise)} /> More decimal places
              </label>
              <DetailTables conceptId={concept.id} frame={frame} precise={precise} />
              {model.charts?.map((c) => <Chart key={c.title} chart={c} at={c.x ? c.x(play.t) : play.t} />)}
            </Section>
            <Section title="Explanation" open={open.explanation} toggle={() => setOpen((o) => ({ ...o, explanation: !o.explanation }))}>
              <div className="mv3dLevels" role="tablist">
                {(
                  [
                    ['simple', 'Simple'],
                    ['math', 'Mathematical'],
                    ['advanced', 'Advanced'],
                  ] as const
                ).map(([k, name]) => (
                  <button key={k} role="tab" aria-selected={level === k} className={level === k ? 'active' : ''} onClick={() => setLevel(k)}>
                    {name}
                  </button>
                ))}
                <div className="spacer" />
                <Icon
                  icon={opts.narrate ? Volume2 : VolumeX}
                  label={opts.narrate ? 'Narration on' : 'Narration off'}
                  active={opts.narrate}
                  onClick={() => {
                    if (!('speechSynthesis' in window)) return notify('Speech synthesis is unavailable here.')
                    if (opts.narrate) speaking.current?.cancel()
                    else say(`${stage.label}. ${stage[level]}`)
                    setOpts((o) => ({ ...o, narrate: !o.narrate }))
                  }}
                />
              </div>
              <div className="mv3dExplain" aria-live="polite">
                <b>{stage?.label}</b>
                <p>{stage?.[level]}</p>
              </div>
              <ol className="mv3dSteps">
                {model.stages.map((s, i) => (
                  <li key={s.id}>
                    <button className={i === stageAt ? 'active' : i < stageAt ? 'done' : ''} onClick={() => jump(i)}>
                      <span>{i + 1}</span>
                      {s.label}
                      <small>{fmt(s.start, 1)} s</small>
                    </button>
                  </li>
                ))}
              </ol>
              <details className="mv3dAbout">
                <summary>Objective, real-world use and related concepts</summary>
                <p>{concept.objective}</p>
                {concept.application && (
                  <p>
                    <b>Where it's used. </b>
                    {concept.application}
                  </p>
                )}
                <ul>
                  {concept.expected.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                <div className="row wrap">
                  {concept.related
                    .map((id) => byId(id))
                    .filter((c): c is Concept => !!c)
                    .map((c) => (
                      <button key={c.id} className="chip" onClick={() => openConcept(c)}>
                        {c.title}
                      </button>
                    ))}
                </div>
              </details>
            </Section>
            <Section title="Controls" open={open.controls} toggle={() => setOpen((o) => ({ ...o, controls: !o.controls }))}>
              {groups.map((g) => (
                <div key={g} className="mv3dGroup">
                  <small>{g}</small>
                  {concept.params
                    .filter((x) => (x.group ?? 'Parameters') === g)
                    .map((x) =>
                      x.options ? (
                        <label key={x.key} className="mv3dParam">
                          <span>{x.label}</span>
                          <select aria-label={x.label} value={values[x.key]} onChange={(e) => setParam(x.key, +e.target.value)}>
                            {x.options.map((o, i) => (
                              <option key={o} value={i}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <div key={x.key} className="mv3dParam">
                          <div className="row">
                            <span>{x.label}</span>
                            <div className="spacer" />
                            <Num label={x.label + ' value'} value={values[x.key]} min={x.min} max={x.max} step={x.step} set={(v) => setParam(x.key, v)} />
                            {x.unit && <small>{x.unit}</small>}
                          </div>
                          <Slider label={x.label} value={values[x.key]} min={x.min} max={x.max} step={x.step} set={(v) => setParam(x.key, v)} />
                        </div>
                      ),
                    )}
                </div>
              ))}
              <div className="row wrap">
                <button onClick={() => openConcept(concept, defaults(concept), play.t)}>Reset parameters</button>
                <SavePreset
                  save={(name) => {
                    const next = [...presets, { name, id: concept.id, values, t: +play.t.toFixed(3) }].slice(-40)
                    patch({ settings: { ...p.settings, explorerPresets: JSON.stringify(next) } })
                    notify('Saved to My library')
                  }}
                />
              </div>
              <div className="mv3dGroup">
                <small>Scene</small>
                <label className="check">
                  <input type="checkbox" checked={opts.autoCamera} onChange={() => setOpts((o) => ({ ...o, autoCamera: !o.autoCamera }))} /> Camera follows stages
                </label>
                <label className="mv3dParam">
                  <span>Rendering quality</span>
                  <select aria-label="Rendering quality" value={opts.quality} onChange={(e) => setOpts((o) => ({ ...o, quality: e.target.value as 'high' | 'low' }))}>
                    <option value="high">High · shadows, 2× pixels</option>
                    <option value="low">Low · faster, no shadows</option>
                  </select>
                </label>
                <p className="hint">Drag to orbit, right-drag or two-finger drag to pan, scroll to zoom. Click an object to inspect it. Space plays or pauses; ← → step one frame; , and . change stage.</p>
              </div>
            </Section>
          </div>
        </aside>
      )}
    </div>
  )
}

function Section({ title, open, toggle, children }: { title: string; open: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <section className="mv3dSection">
      <button className="mv3dHead" aria-expanded={open} onClick={toggle}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        {title}
      </button>
      {open && <div className="mv3dBody">{children}</div>}
    </section>
  )
}

function SavePreset({ save }: { save: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null)
  if (name === null)
    return (
      <button onClick={() => setName('')}>
        <Bookmark size={15} />
        Save to My library
      </button>
    )
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) save(name.trim().slice(0, 80))
        setName(null)
      }}
    >
      <input autoFocus aria-label="Preset name" placeholder="Experiment name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <button className="primary">Save</button>
    </form>
  )
}

function Timeline(props: {
  play: Playback
  setPlay: React.Dispatch<React.SetStateAction<Playback>>
  duration: number
  stages: { id: string; label: string; start: number; end: number }[]
  stageAt: number
  seek: (t: number) => void
  jump: (i: number) => void
  toggle: () => void
  restart: () => void
}) {
  const { play, setPlay, duration, stages, stageAt, seek, jump, toggle, restart } = props
  const stage = stages[stageAt]
  return (
    <div className="mv3dTimeline">
      <div className="row">
        <Icon icon={SkipBack} label="Previous stage" onClick={() => jump(play.t > stage.start + 0.3 ? stageAt : stageAt - 1)} />
        <Icon icon={StepBack} label="Step backward" onClick={() => seek(play.t - STEP)} />
        <button className="mv3dPlay" aria-label={play.playing ? 'Pause' : 'Play'} onClick={toggle}>
          {play.playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <Icon icon={StepForward} label="Step forward" onClick={() => seek(play.t + STEP)} />
        <Icon icon={SkipForward} label="Next stage" onClick={() => jump(stageAt + 1)} />
        <Icon icon={Square} label="Stop" onClick={() => setPlay((s) => ({ ...s, playing: false, t: 0 }))} />
        <Icon icon={RotateCcw} label="Restart" onClick={restart} />
        <button className="mv3dReplay" onClick={() => setPlay((s) => ({ ...s, t: stage.start, playing: true }))}>
          Replay stage
        </button>
        <Icon icon={Repeat} label="Loop" active={play.loop} onClick={() => setPlay((s) => ({ ...s, loop: !s.loop }))} />
        <select aria-label="Playback speed" value={play.speed} onChange={(e) => setPlay((s) => ({ ...s, speed: +e.target.value }))}>
          {speeds.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        <div className="spacer" />
        <code aria-label="Timeline position">
          {play.t.toFixed(2)} / {duration.toFixed(2)} s
        </code>
      </div>
      <div className="mv3dTrack">
        {stages.map((s, i) => (
          <button
            key={s.id}
            className={i === stageAt ? 'active' : ''}
            style={{ left: `${(s.start / duration) * 100}%`, width: `${((s.end - s.start) / duration) * 100}%` }}
            title={s.label}
            aria-label={`Stage ${i + 1}: ${s.label}`}
            onClick={() => jump(i)}
          >
            <span>{s.label}</span>
          </button>
        ))}
        <input type="range" aria-label="Scrub timeline" min={0} max={duration} step={0.001} value={play.t} onChange={(e) => setPlay((s) => ({ ...s, playing: false, t: +e.target.value }))} style={{ '--progress': `${(play.t / duration) * 100}%` } as React.CSSProperties} />
      </div>
    </div>
  )
}

function Library({
  current,
  presets,
  open,
  startPath,
  removePreset,
  values,
  close,
  notify,
}: {
  current: Concept
  presets: Preset[]
  open: (c: Concept, v?: Values, t?: number) => void
  startPath: (id: string) => void
  removePreset: (i: number) => void
  values: Values
  close: () => void
  notify: (s: string) => void
}) {
  const [q, setQ] = useState('')
  const [level, setLevel] = useState('')
  const [shut, setShut] = useState<Record<string, boolean>>({ paths: true })
  const [ask, setAsk] = useState('')
  const [result, setResult] = useState<Interpretation | null | 'none'>(null)
  const [busy, setBusy] = useState(false)
  const term = q.trim().toLowerCase()
  const list = concepts.filter(
    (c) => (!level || c.difficulty === level) && (!term || [c.title, c.summary, c.category, ...c.keywords].join(' ').toLowerCase().includes(term)),
  )
  const model = localStorage.mvModel as string | undefined
  return (
    <aside className="mv3dLibrary" aria-label="Concept library">
      <div className="mv3dLibHead">
        <h2>3D Concept Explorer</h2>
        <div className="spacer" />
        <Icon icon={PanelLeftClose} label="Hide concept library" onClick={close} />
      </div>
      <form
        className="mv3dAsk"
        onSubmit={(e) => {
          e.preventDefault()
          const r = interpret(ask, { id: current.id, values })
          setResult(r ?? 'none')
        }}
      >
        <label htmlFor="mv3d-ask">
          <Sparkles size={14} /> Describe what you want to see
        </label>
        <div className="row">
          <input id="mv3d-ask" value={ask} maxLength={600} placeholder="Show how a pendulum behaves when its length is doubled" onChange={(e) => setAsk(e.target.value)} />
          <button className="primary" disabled={!ask.trim()}>
            Find
          </button>
        </div>
        {result === 'none' && (
          <p className="hint">
            No verified animation template matches that request yet. Try naming a concept such as derivative, cross product, pendulum or solid of revolution.
            {model && ' You can also ask your local model to choose a template.'}
          </p>
        )}
        {result && result !== 'none' && (
          <div className="mv3dIntent">
            <small>{result.source === 'rules' ? 'Matched a verified template' : 'Local model suggestion · validated'}</small>
            <b>{result.concept.title}</b>
            {result.reason && <p>{result.reason}</p>}
            {result.changes.length > 0 && (
              <ul>
                {result.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
            <div className="row">
              <button
                className="primary"
                onClick={() => {
                  open(result.concept, result.values)
                  setResult(null)
                }}
              >
                Build this scene
              </button>
              <button onClick={() => setResult(null)}>Dismiss</button>
            </div>
          </div>
        )}
        {model && ask.trim() && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const c = new AbortController()
              const timer = setTimeout(() => c.abort(), 60000)
              try {
                const r = await interpretWithModel(localStorage.mvHost || 'http://localhost:11434', model, ask, c.signal)
                setResult(r ?? 'none')
              } catch (e) {
                notify(e instanceof TypeError ? unreachableHint() + ' The rule-based finder above still works.' : (e as Error).message)
              } finally {
                clearTimeout(timer)
                setBusy(false)
              }
            }}
          >
            {busy ? 'Asking local model…' : `Ask local model (${model})`}
          </button>
        )}
      </form>
      <div className="row mv3dFilter">
        <Search size={15} />
        <input aria-label="Search concepts" placeholder="Search concepts" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Difficulty" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          <option>Introductory</option>
          <option>Intermediate</option>
          <option>Advanced</option>
        </select>
      </div>
      <div className="mv3dLibList">
        {!term && !level && (
          <div className="mv3dCat">
            <button className="mv3dHead" onClick={() => setShut((s) => ({ ...s, paths: !s.paths }))}>
              {shut.paths ? <ChevronRight size={14} /> : <ChevronDown size={14} />}Guided paths <small>{paths().length}</small>
            </button>
            {!shut.paths &&
              paths().map((x) => (
                <div key={x.id} className="mv3dItem path">
                  <button onClick={() => startPath(x.id)}>
                    <b>{x.title}</b>
                    <small>
                      {x.concepts.length} demonstrations · {x.summary}
                    </small>
                  </button>
                </div>
              ))}
          </div>
        )}
        {presets.length > 0 && (
          <div className="mv3dCat">
            <button className="mv3dHead" onClick={() => setShut((s) => ({ ...s, mine: !s.mine }))}>
              {shut.mine ? <ChevronRight size={14} /> : <ChevronDown size={14} />}My library <small>{presets.length}</small>
            </button>
            {!shut.mine &&
              presets.map((x, i) => {
                const c = byId(x.id)
                return (
                  c && (
                    <div key={i} className="mv3dItem preset">
                      <button onClick={() => open(c, sanitize(c, x.values), x.t)}>
                        <b>{x.name}</b>
                        <small>{c.title}</small>
                      </button>
                      <Icon icon={Trash2} size={14} label={'Remove ' + x.name} onClick={() => removePreset(i)} />
                    </div>
                  )
                )
              })}
          </div>
        )}
        {categories.map((cat) => {
          const items = list.filter((c) => c.category === cat)
          if (!items.length) return null
          return (
            <div key={cat} className="mv3dCat">
              <button className="mv3dHead" onClick={() => setShut((s) => ({ ...s, [cat]: !s[cat] }))}>
                {shut[cat] ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                {cat} <small>{items.length}</small>
              </button>
              {!shut[cat] &&
                items.map((c) => (
                  <div key={c.id} className={'mv3dItem' + (c.id === current.id ? ' current' : '')}>
                    <button onClick={() => open(c)} aria-current={c.id === current.id}>
                      <b>{c.title}</b>
                      <small>
                        {c.kind} · {c.difficulty} · {c.dimension}
                      </small>
                    </button>
                  </div>
                ))}
            </div>
          )
        })}
        {!list.length && <p className="hint">No concepts match these filters.</p>}
      </div>
    </aside>
  )
}

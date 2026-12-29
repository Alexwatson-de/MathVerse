import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import { DiamondMinus, DiamondPlus, Download, Pause, Play, SkipBack, X } from 'lucide-react'
import { parsePlots } from '../engine/parser'
import { colors, fmt } from '../project'
import { Graph } from '../ui/Graph'
import { Icon, Num, Slider } from '../ui/common'
import type { StudioProps } from '../ui/types'
import { easing, end, keyed, limit, readTrack, sample, timing, type Track } from './motion'
import { sequence } from './motionExport'
import './motion.css'

function Export({
  frame,
  count,
  name,
  notify,
  fps,
}: {
  fps: number
  frame: (t: number) => ReactElement
  count: number
  name: string
  notify: StudioProps['notify']
}) {
  const [format, F] = useState('zip')
  const job = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<number>()
  useEffect(() => () => job.current?.abort(), [])
  async function run() {
    if (job.current) return
    const controller = (job.current = new AbortController())
    setProgress(0)
    try {
      await sequence(
        frame,
        name,
        count,
        controller.signal,
        (n) => setProgress(Math.round((100 * n) / count)),
        format,
        fps,
      )
      notify(`${count} frames exported`)
    } catch (error) {
      if (!controller.signal.aborted)
        notify(`Export failed: ${error instanceof Error ? error.message : 'Try a shorter clip.'}`)
    } finally {
      job.current = null
      setProgress(undefined)
    }
  }
  return progress === undefined ? (
    <>
      <select value={format} onChange={(e) => F(e.target.value)} aria-label="Animation format">
        <option value="zip">PNG · 1280×800</option>
        <option value="gif">GIF · 800×500</option>
        {typeof VideoEncoder !== 'undefined' && (
          <>
            <option value="mp4">MP4 · 1280×800</option>
            <option value="webm">WebM · 1280×800</option>
          </>
        )}
      </select>
      <button className="motionExport" onClick={run} title="Render animation">
        <Download size={15} />
        {format === 'zip' ? 'PNG sequence' : 'Export ' + format.toUpperCase()}
      </button>
    </>
  ) : (
    <div className="row">
      <progress aria-label="Export progress" max={100} value={progress} />
      {progress}%
      <Icon icon={X} label="Cancel export" onClick={() => job.current?.abort()} />
    </div>
  )
}

const Envelope = memo(function Envelope({ track }: { track: Track }) {
  const values = track.keys.map((k) => k[1])
  const min = Math.min(...values),
    span = Math.max(...values) - min
  const points = Array.from(
    { length: 101 },
    (_, i) => `${i},${span ? 29 - (22 * (sample(track, i * 10) - min)) / span : 18}`,
  ).join(' ')
  return (
    <svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden>
      <polygon points={`0,36 ${points} 100,36`} fill="currentColor" opacity=".09" />
      <polyline
        points={points}
        stroke="currentColor"
        opacity=".62"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
})

export default function Animation(props: StudioProps) {
  const { p, patch, plots, selected, notify, add } = props
  const { duration, fps } = timing(p.settings)
  const [time, setTime] = useState(0)
  const [start, play] = useState<number | null>(null)
  const running = start !== null
  function seek(t: number) {
    play(null)
    setTime(t)
  }
  useEffect(() => {
    if (start === null) return
    const origin = performance.now() - start * duration
    let id: number
    function tick(now: number) {
      setTime(Math.round(Math.max(0, now - origin) / duration) % end)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [start, duration])

  const tracks = useMemo(() => {
    const names = new Set(plots.flatMap((q) => (q.visible && q.kind !== 'surface' ? q.params : [])))
    return [...names].map((name) => {
      const key = `motionTrack_${name}`
      return { name, key, track: readTrack(p.settings[key], p.params[name]) }
    })
  }, [plots, p.params, p.settings])
  useEffect(() => {
    if (!tracks.length) play(null)
  }, [tracks.length])

  function frame(t: number) {
    const scope = Object.fromEntries(Object.entries(p.params).map(([k, v]) => [k, v.value]))
    for (const { name, track } of tracks) if (track.enabled) scope[name] = sample(track, t)
    const current = parsePlots(p.equations, scope)
    return (
      <Graph
        {...props}
        pin={false}
        compact
        plots={current}
        selected={current.find((q) => q.id === selected?.id)}
      />
    )
  }
  function save(key: string, value: string | number, merge?: string) {
    play(null)
    patch({ settings: { ...p.settings, [key]: value } }, merge)
  }
  const seconds = (t: number) => +((duration * t) / end).toFixed(3)
  return (
    <section className="motion" aria-label="Animation timeline">
      {frame(time)}
      {!tracks.length ? (
        <div className="row motionBar">
          <p>Show a 2D expression with parameters, like y = a sin(x + b).</p>
          <button className="primary" onClick={() => add('y = a sin(x + b) + cos(c x)')}>
            Add wave template
          </button>
        </div>
      ) : (
        <div className="motionDeck" style={{ '--head': `${time / 10}%` } as CSSProperties}>
          <div className="row motionBar">
            <Icon icon={SkipBack} label="Go to start" onClick={() => seek(0)} />
            <Icon
              icon={running ? Pause : Play}
              label={running ? 'Pause animation' : 'Play animation'}
              className="motionPlay"
              onClick={() => play(running ? null : time)}
            />
            <span className="motionTime">{seconds(time).toFixed(3)} s</span>
            <div className="spacer" />
            <label className="row" title="0.5–15 seconds">
              Duration{' '}
              <Num
                label="Duration in seconds"
                value={duration}
                min={0.5}
                max={15}
                set={(d) => save('motionDuration', d, 'motionDuration')}
              />
              s
            </label>
            <select
              aria-label="Export frame rate"
              value={fps}
              onChange={(e) => save('motionFps', +e.target.value)}
            >
              <option value={12}>12 fps</option>
              <option value={24}>24 fps</option>
            </select>
            <Export
              fps={fps}
              frame={frame}
              count={Math.round(duration * fps)}
              name={`${p.name}-${fps}fps`}
              notify={notify}
            />
          </div>
          <div className="motionRows">
            <div className="motionRow motionRuler">
              <small>Parameter · Value · Easing</small>
              <div>
                <div className="endpoints">
                  {[0, 250, 500, 750, end].map((t) => (
                    <span key={t}>{seconds(t)}s</span>
                  ))}
                </div>
                <Slider label="Scrub timeline" value={time} set={seek} min={0} max={end} step={1} />
              </div>
            </div>
            {tracks.map(({ name, key, track }, i) => {
              const { keys, enabled, ease } = track
              const atKey = keys.some(([at]) => at === time)
              const value = enabled ? sample(track, time) : (p.params[name]?.value ?? 1)
              const change = (next: Track, merge?: string) => save(key, JSON.stringify(next), merge)
              return (
                <div
                  key={name}
                  className="motionRow"
                  style={{ '--ink': colors[i % colors.length] } as CSSProperties}
                >
                  <div className="motionControls">
                    <button
                      className="motionName"
                      aria-pressed={enabled}
                      title={`${enabled ? 'Mute' : 'Enable'} track ${name}`}
                      onClick={() => change({ ...track, enabled: !enabled })}
                    >
                      {name}
                    </button>
                    <fieldset disabled={!enabled || running || (!atKey && keys.length >= limit)}>
                      <Num
                        value={atKey ? value : +value.toPrecision(5)}
                        label={`${name} keyframe value`}
                        set={(v) => change(keyed(track, time, v), key + ':' + time)}
                      />
                      <Icon
                        icon={atKey ? DiamondMinus : DiamondPlus}
                        active={atKey}
                        disabled={atKey && keys.length === 1}
                        label={`${atKey ? 'Delete' : 'Add'} keyframe for ${name}`}
                        onClick={() => change(keyed(track, time, atKey ? undefined : value))}
                      />
                    </fieldset>
                    <select
                      aria-label={`${name} easing`}
                      value={ease}
                      onChange={(e) => change({ ...track, ease: e.target.value as Track['ease'] })}
                    >
                      {easing.map((mode) => (
                        <option key={mode}>{mode}</option>
                      ))}
                    </select>
                  </div>
                  <div
                    className="motionLane"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      seek(Math.round(((e.clientX - r.left) * end) / r.width))
                    }}
                  >
                    <Envelope track={track} />
                    {keys.map(([t, v]) => (
                      <button
                        key={t}
                        style={{ left: `${t / 10}%` }}
                        aria-current={t === time}
                        title={`${name} = ${fmt(v)} at ${seconds(t)}s`}
                        onClick={(e) => {
                          e.stopPropagation()
                          seek(t)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <small>Scrub, then edit a value to set a key. Click a parameter to use its sidebar slider.</small>
        </div>
      )}
    </section>
  )
}

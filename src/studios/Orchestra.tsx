import { useState, useRef, useMemo, useEffect } from 'react'
import { z } from 'zod'
import { Volume2, Pause, Download, Plus, X } from 'lucide-react'
import { Icon, Slider, Num } from '../ui/common'
import { download } from '../ui/export'
import { wave, shapes, wav, spectrum, renderAudio, type Voice } from '../engine/audio'
import { colors, equation } from '../project'
import { Graph } from '../ui/Graph'
import type { StudioProps } from '../ui/types'
import type { Plot } from '../engine/types'
import './lab.css'
const voice = (multiple: number): Voice => ({
  shape: 'Sine',
  multiple,
  level: 1 / multiple,
  phase: 0,
  terms: 4,
})
const config = z.object({
  voices: z
    .array(
      z.object({
        shape: z.enum(shapes),
        multiple: z.number().int().min(1).max(10),
        level: z.number().min(0).max(1),
        phase: z.number().min(0).max(360),
        terms: z.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(5),
  hz: z.number().int().min(40).max(880),
})
function settings(s: string) {
  try {
    return config.parse(JSON.parse(s))
  } catch {
    return { voices: [voice(1), voice(3)], hz: 220 }
  }
}
export default function Orchestra(props: StudioProps) {
  const { p, patch } = props,
    conf = useMemo(() => settings(String(p.settings.orchestra)), [p.settings.orchestra]),
    { voices, hz } = conf
  const [bounds, view] = useState({ xmin: 0, xmax: 3, ymin: -3, ymax: 3 })
  const [vol, V] = useState(0.025),
    [playing, P] = useState(false),
    [anim, A] = useState(-1),
    context = useRef<AudioContext | null>(null)
  function set(voices: Voice[], freq = hz) {
    patch({ settings: { ...p.settings, orchestra: JSON.stringify({ voices, hz: freq }) } }, 'audio')
  }
  function update(i: number, changes: Partial<Voice>) {
    set(voices.map((v, k) => (k === i ? { ...v, ...changes } : v)))
  }
  useEffect(
    () => () => {
      context.current?.close()
    },
    [],
  )
  useEffect(() => {
    if (!playing || !context.current) return
    const c = context.current,
      b = c.createBuffer(1, 48000, 48000),
      node = c.createBufferSource(),
      gain = c.createGain()
    b.getChannelData(0).set(renderAudio(voices, hz, vol))
    node.buffer = b
    node.loop = true
    node.connect(gain)
    gain.connect(c.destination)
    gain.gain.value = 0
    gain.gain.linearRampToValueAtTime(1, c.currentTime + 0.025)
    node.start()
    return () => {
      gain.gain.cancelScheduledValues(c.currentTime)
      gain.gain.setTargetAtTime(0, c.currentTime, 0.004)
      node.stop(c.currentTime + 0.025)
      node.onended = () => {
        node.disconnect()
        gain.disconnect()
      }
    }
  }, [playing, conf, vol])
  useEffect(() => {
    if (anim < 0) return
    if (!voices[anim] || voices[anim].terms >= 20) {
      A(-1)
      return
    }
    const t = setTimeout(() => update(anim, { terms: voices[anim].terms + 1 }), 250)
    return () => clearTimeout(t)
  })
  const sum = (x: number) => voices.reduce((s, v) => s + wave(v, x), 0),
    bars = useMemo(() => spectrum(sum), [conf])
  const make = (f: (n: number) => number, i: number): Plot => ({
    ...equation(''),
    id: 'voice' + i,
    kind: 'cartesian',
    params: [],
    label: '',
    scope: {},
    description: 'Wave',
    tex: '',
    color: colors[i],
    value: f,
  })
  const qs = [...voices.map((v, i) => make((x) => wave(v, x), i + 1)), make(sum, 0)]
  return (
    <div className="lab">
      <div className="labStage">
        <div className="labModes">
          <b style={{ color: colors[0] }}>Combined signal</b>
          <small>x · cycles</small>
          <div className="spacer" />
          <button onClick={() => download(wav(renderAudio(voices, hz, vol)), 'MathVerse.wav')}>
            <Download size={15} />1 s WAV
          </button>
        </div>
        <Graph
          {...props}
          p={{ ...p, bounds, labels: false }}
          patch={(changes) => {
            if (changes.bounds)
              view(
                changes.bounds.xmin === -8 && changes.bounds.xmax === 8
                  ? { xmin: 0, xmax: 3, ymin: -3, ymax: 3 }
                  : changes.bounds,
              )
            else patch(changes)
          }}
          plots={qs}
          selected={qs.at(-1)}
          select={() => {}}
          compact
          pin={false}
        />
        <div className="spectrum">
          <small>Ideal signal · harmonic amplitudes 1–32</small>
          <svg width="100%" height="100" viewBox="0 0 320 100" preserveAspectRatio="none">
            {bars.map((h, i) => {
              const r = (94 * h) / Math.max(1, ...bars)
              return (
                <rect key={i} fill={colors[1]} x={10 * i} y={100 - r} width="6" height={r}>
                  <title>
                    {(i + 1) * hz} Hz · {h.toFixed(3)}
                  </title>
                </rect>
              )
            })}
          </svg>
        </div>
        <div className="labScrub">
          <button
            className="primary"
            onClick={async () => {
              try {
                if (!context.current) context.current = new AudioContext()
                await context.current.resume()
                P(!playing)
              } catch {
                props.notify('Audio is unavailable in this browser.')
              }
            }}
          >
            {playing ? <Pause size={16} /> : <Volume2 size={16} />}
            {playing ? 'Pause' : 'Listen'}
          </button>
          Volume
          <Slider label="Volume" min={0} max={0.08} step={0.001} value={vol} set={V} />
        </div>
      </div>
      <div className="labPanel">
        <div className="row">
          Base frequency{' '}
          <Num label="Frequency" value={hz} min={40} max={880} set={(v) => set(voices, Math.round(v))} /> Hz
        </div>
        <Slider label="Frequency slider" min={40} max={880} step={1} value={hz} set={(v) => set(voices, v)} />
        {voices.map((v, i) => (
          <div key={i} className="voice">
            <div className="row">
              <b style={{ color: colors[i + 1] }}>#{i + 1}</b>
              <select
                aria-label="Wave shape"
                value={v.shape}
                onChange={(e) => {
                  A(-1)
                  update(i, { shape: e.target.value })
                }}
              >
                {shapes.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <Icon
                icon={X}
                label="Remove voice"
                disabled={voices.length === 1}
                onClick={() => {
                  A(-1)
                  set(voices.filter((_, k) => i !== k))
                }}
              />
            </div>
            {(
              ['multiple', 'level', 'phase', ...(v.shape === 'Fourier square' ? ['terms'] : [])] as (
                'multiple' | 'level' | 'phase' | 'terms'
              )[]
            ).map((k) => (
              <div key={k}>
                <small>
                  {k} · {v[k]}
                  {k === 'phase' ? '°' : k === 'multiple' ? '×' : ''}
                </small>
                <Slider
                  label={'Voice ' + i + ' ' + k}
                  value={v[k]}
                  set={(value) => update(i, { [k]: value })}
                  min={k === 'terms' || k === 'multiple' ? 1 : 0}
                  max={{ terms: 20, level: 1, phase: 360, multiple: 10 }[k]}
                  step={k === 'level' ? 0.01 : 1}
                />
              </div>
            ))}
            {v.shape === 'Fourier square' && (
              <button
                onClick={() => {
                  if (anim !== i) update(i, { terms: 1 })
                  A(anim === i ? -1 : i)
                }}
              >
                {anim === i ? 'Pause' : 'Build odd harmonics'}
              </button>
            )}
          </div>
        ))}
        <button disabled={voices.length === 5} onClick={() => set([...voices, voice(voices.length * 2 + 1)])}>
          <Plus size={16} />
          Add wave
        </button>
        <p>
          Harmonics add point by point. Odd sine terms weighted by 1/n approach a square wave. Playback uses a
          soft limiter and caps peak output at 8%; start with low device volume. Sampled sharp edges may
          alias.
        </p>
      </div>
    </div>
  )
}

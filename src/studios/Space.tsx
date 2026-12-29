import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Axis3d, Box, Boxes, Grid3X3, Hand, Minus, Orbit, Plus, RotateCcw, Waves } from 'lucide-react'
import type { StudioProps } from '../ui/types'
import { Icon, Num, Slider, TeX, useSize } from '../ui/common'
import { fmt } from '../project'
import { clamp } from '../engine/plot'
import { ripple, rippleText, shapes, solid, tangent } from './spaceMath'
import { draw, mesh } from './spaceDraw'
import './space.css'

const home = { spaceYaw: -0.65, spacePitch: 0.55, spaceZoom: 1, spaceX: 0, spaceY: 0 }
const tabs = [
  ['Surface', Waves],
  ['Solids', Box],
  ['4D', Boxes],
] as const
const empty = () => NaN

export default function Space({ p, patch, plots, selected, select, add }: StudioProps) {
  const s = p.settings,
    { ref, w, h } = useSize<HTMLDivElement>(),
    canvas = useRef<HTMLCanvasElement>(null)
  const [pan, setPan] = useState(false),
    start = useRef({ x: 0, y: 0, pan: false, ...home })
  function save(change: typeof s, key?: string) {
    patch({ settings: { ...s, ...change } }, key)
  }
  const set = (key: string) => (v: number | string | boolean) => save({ ['space' + key]: v }, 'space' + key)
  function num(key: string, fallback: number, min = 0, max = 1) {
    const n = s['space' + key]
    return typeof n === 'number' && n >= min && n <= max ? n : fallback
  }
  const flag = (key: string, initial = true) =>
    typeof s['space' + key] === 'boolean' ? !!s['space' + key] : initial
  const mode = tabs.find(([name]) => name === s.spaceMode)?.[0] ?? 'Surface',
    surface = mode === 'Surface',
    four = mode === '4D'
  const name = shapes.find((n) => n === s.spaceShape) ?? 'Sphere',
    ring = name === 'Torus'
  const width = num('Width', 4.5, 0.5, 8),
    depth = num('Depth', 3, 0.5, 8),
    height = num('Height', 5, 0.5, 8)
  const major = num('Major', 2.6, 1, 4),
    limit = ring ? Math.min(major - 0.1, 5 - major) : 5
  const r = ring ? num('Tube', 0.8, 0.2, limit) : num('Radius', 2.7, 0.2, 5),
    t = num('Slice', 0.56)
  const body = mode === 'Solids' ? solid(name, r, height, ring ? major : width, depth, t) : undefined
  const live = plots.filter((q) => q.kind === 'surface' && q.visible && !q.error)
  const q = live.find((v) => v.id === selected?.id) ?? live[0]
  const demo = !plots.some((v) => v.kind === 'surface' || /^\s*z\s*=/.test(v.text))
  const f = q?.value ?? (demo ? ripple : empty)
  const model = useMemo(
    () => (four ? undefined : mesh(f, body)),
    [four, mode, f, name, r, height, major, width, depth],
  )
  const valid = model && Number.isFinite(model.low)
  const tx = num('AtX', 1, -5, 5),
    ty = num('AtY', 0, -5, 5),
    probe = surface && flag('Tangent', false) && valid
  const plane = probe ? tangent(f, tx, ty) : undefined
  const yaw = num('Yaw', home.spaceYaw, -7, 7),
    pitch = num('Pitch', home.spacePitch, -1.57, 1.57),
    zoom = num('Zoom', 1, 0.2, 6)
  const x = num('X', 0, -5000, 5000),
    y = num('Y', 0, -5000, 5000),
    scale = (k: number) => set('Zoom')(clamp(zoom * k, 0.2, 6))
  const color =
    typeof s.spaceColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.spaceColor)
      ? s.spaceColor
      : surface && q
        ? q.color
        : '#4ce7c2'
  const alpha = num('Opacity', 0.94),
    angle = num('Angle', 22, 0, 360),
    cut = flag('Cut')
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2, 2000 / Math.max(w, h))
  useLayoutEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      scale(Math.exp(-0.0015 * e.deltaY))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const id = requestAnimationFrame(() =>
      draw(el, {
        yaw,
        pitch,
        zoom,
        x,
        y,
        model,
        body,
        cut,
        plane,
        color,
        alpha,
        angle,
        grid: flag('Grid'),
        axes: flag('Axes'),
        wire: flag('Wire'),
      }),
    )
    return () => {
      cancelAnimationFrame(id)
      el.removeEventListener('wheel', wheel)
    }
  }, [s, model, w, h, q, ratio])

  const field = (key: string, value: number, min = 0.5, max = 8, label = key) => (
    <label key={key}>
      {label} <Num {...{ label, value, min, max }} set={set(key)} />
    </label>
  )
  const toggle = (key: string, label = key, initial = true) => (
    <button
      aria-pressed={flag(key, initial)}
      className={flag(key, initial) ? 'active' : ''}
      onClick={() => set(key)(!flag(key, initial))}
    >
      {label}
    </button>
  )
  return (
    <div className="mv-space">
      <div className="space-stage" ref={ref}>
        <canvas
          ref={canvas}
          aria-label="Interactive 3D viewport"
          width={Math.round(w * ratio)}
          height={Math.round(h * ratio)}
          style={{ cursor: pan ? 'move' : 'grab' }}
          onDoubleClick={() => save(home)}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (!e.isPrimary) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current = {
              x: e.clientX,
              y: e.clientY,
              pan: pan || e.shiftKey || !!e.button,
              spaceYaw: yaw,
              spacePitch: pitch,
              spaceZoom: zoom,
              spaceX: x,
              spaceY: y,
            }
          }}
          onPointerMove={(e) => {
            if (!e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const a = start.current,
              u = e.clientX - a.x,
              v = e.clientY - a.y
            save(
              a.pan
                ? { spaceX: clamp(a.spaceX + u, -5000, 5000), spaceY: clamp(a.spaceY + v, -5000, 5000) }
                : {
                    spaceYaw: (a.spaceYaw + u * 0.009) % (2 * Math.PI),
                    spacePitch: clamp(a.spacePitch + v * 0.009, -1.57, 1.57),
                  },
              'spaceCamera',
            )
          }}
        />
        <div className="float tools">
          {tabs.map(([m, I]) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => set('Mode')(m)}>
              <I size={16} />
              {m}
            </button>
          ))}
        </div>
        <div className="float opts">
          <Icon icon={Orbit} label="Orbit" active={!pan} onClick={() => setPan(false)} />
          <Icon icon={Hand} label="Pan" active={pan} onClick={() => setPan(true)} />
          <i />
          <Icon
            icon={Grid3X3}
            label="Grid"
            active={flag('Grid')}
            onClick={() => set('Grid')(!flag('Grid'))}
          />
          <Icon icon={Axis3d} label="Axes" active={flag('Axes')} onClick={() => set('Axes')(!flag('Axes'))} />
        </div>
        <div className="float zoom">
          <Icon icon={Plus} label="Zoom in" onClick={() => scale(1.25)} />
          <Icon icon={Minus} label="Zoom out" onClick={() => scale(0.8)} />
          <i />
          <Icon icon={RotateCcw} label="Reset view" onClick={() => save(home)} />
        </div>
        <div className="coords">Drag to {pan ? 'pan' : 'orbit'} · Shift + drag to pan · Scroll to zoom</div>
      </div>
      <div className="space-dock">
        {surface ? (
          <div>
            <div className="row">
              {demo ? (
                <>
                  <h2>Radial ripple</h2>
                  <button className="link" onClick={() => add(rippleText)}>
                    <Plus size={14} />
                    Add to expressions
                  </button>
                </>
              ) : q ? (
                <select aria-label="Live surface" value={q.id} onChange={(e) => select(e.target.value)}>
                  {live.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.text}
                    </option>
                  ))}
                </select>
              ) : (
                <b>Show a valid z = f(x, y) expression</b>
              )}
              {valid && toggle('Tangent', 'Tangent plane', false)}
            </div>
            {valid ? (
              <div className="space-equation">
                <TeX tex={q?.tex ?? 'z=\\frac{2.5\\cos(2.4\\sqrt{x^2+y^2})}{1+0.14(x^2+y^2)}'} />
              </div>
            ) : (
              q && <p>No samples in x, y ∈ [−5, 5], |z| ≤ 6.</p>
            )}
            {valid && !probe && <small>Sampled on −5 ≤ x, y ≤ 5 · clipped to |z| ≤ 6</small>}
            {probe && (
              <div className="row">
                {field('AtX', tx, -5, 5, 'x')}
                {field('AtY', ty, -5, 5, 'y')}
                <code>
                  {plane
                    ? `z = ${fmt(plane.z)} · ∇f ≈ (${fmt(plane.dx)}, ${fmt(plane.dy)})`
                    : 'No reliable slope here'}
                </code>
              </div>
            )}
          </div>
        ) : body ? (
          <div>
            <div className="row">
              <select aria-label="Solid" value={name} onChange={(e) => set('Shape')(e.target.value)}>
                {shapes.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              {ring && field('Major', major, 1, 4, 'Major R')}
              {body.box ? (
                <>
                  {field('Width', width)}
                  {field('Depth', depth)}
                </>
              ) : (
                field(ring ? 'Tube' : 'Radius', r, 0.2, limit, ring ? 'Tube r' : 'Radius')
              )}
              {!ring && name !== 'Sphere' && field('Height', height)}
            </div>
            <p>
              Surface area <code>{fmt(body.area)} u²</code>　 Volume <code>{fmt(body.volume)} u³</code>
            </p>
            <div className="row space-cut">
              {toggle('Cut', 'Cross-section')}
              {cut && (
                <>
                  <code>z = {fmt(body.z)}</code>
                  <Slider label="Slice height" value={t} min={0} max={1} step={0.01} set={set('Slice')} />
                  <code>Area {fmt(body.section)} u²</code>
                </>
              )}
            </div>
            {cut && <small>{body.reason}</small>}
          </div>
        ) : (
          <div>
            <h2>Tesseract · 4D → 3D</h2>
            <p>Rotate in the xw plane, then project from w = 3. Each edge changes one coordinate.</p>
            <div className="row">
              <code>{angle}°</code>
              <Slider label="4D rotation" value={angle} min={0} max={360} step={1} set={set('Angle')} />
            </div>
          </div>
        )}
        <div className="space-look">
          <div className="row">
            Color{' '}
            <input
              aria-label="Color"
              type="color"
              value={color}
              onChange={(e) => set('Color')(e.target.value)}
            />
            <div className="spacer" />
            {!four && toggle('Wire', 'Wireframe')}
          </div>
          <div className="row">
            Opacity <Slider label="Opacity" value={alpha} min={0} max={1} step={0.01} set={set('Opacity')} />
            <code>{Math.round(alpha * 100)}%</code>
          </div>
          {valid && (
            <small className="row">
              z　{fmt(model.low, 2)}
              <span style={{ background: `linear-gradient(90deg,#9047fc,#327bff,${color})` }} />
              {fmt(model.high, 2)}
            </small>
          )}
        </div>
      </div>
    </div>
  )
}

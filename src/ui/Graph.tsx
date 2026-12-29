import { useState, useMemo, useRef, useEffect, memo } from 'react'
import {
  Plus,
  Minus,
  House,
  Scan,
  Hand,
  MousePointer2,
  Grid2x2,
  SlidersHorizontal,
  MapPinPlus,
  Crosshair,
  Magnet,
} from 'lucide-react'
import type { Point, Bounds, Plot } from '../engine/types'
import { mapping, ticks, clamp, makePath, fit, type Map2D } from '../engine/plot'
import { fmt, initialBounds, validBounds } from '../project'
import { Icon, Modal, useSize } from './common'
import type { StudioProps } from './types'
export type GraphProps = StudioProps & {
  overlay?: (map: Map2D) => React.ReactNode
  onPick?: (point: Point, drag: boolean) => void
  compact?: boolean
  pin?: boolean
  initialX?: number
  onTrace?: (x: number) => void
}
function boundsAround(b: Bounds, x: number, y: number, k: number) {
  return {
    xmin: x + (b.xmin - x) * k,
    xmax: x + (b.xmax - x) * k,
    ymin: y + (b.ymin - y) * k,
    ymax: y + (b.ymax - y) * k,
  }
}
export const Grid = memo(function Grid({ m, grid, axes }: { m: Map2D; grid: boolean; axes: boolean }) {
  const { b, X, Y, w, h } = m,
    tx = ticks(b.xmin, b.xmax, w),
    ty = ticks(b.ymin, b.ymax, h),
    x0 = clamp(X(0), 26, w - 12),
    y0 = clamp(Y(0), 10, h - 23)
  return (
    <g fontSize={12} fontFamily="Inter, sans-serif" fill="var(--tick)">
      {grid && (
        <g strokeWidth="1" shapeRendering="crispEdges">
          {[true, false].map((horiz) => {
            const { values, step } = horiz ? ty : tx
            return (
              <g key={String(horiz)}>
                {[values[0] - step, ...values].map((t) => (
                  <g key={t}>
                    {[0, 1, 2, 3].map((i) => {
                      const n = t + (i * step) / 4
                      return (
                        <path
                          key={i}
                          stroke={i ? 'var(--minor)' : 'var(--grid)'}
                          d={horiz ? `M0 ${Y(n)}H${w}` : `M${X(n)} 0V${h}`}
                        />
                      )
                    })}
                  </g>
                ))}
              </g>
            )
          })}
        </g>
      )}
      {axes && (
        <>
          <path d={`M0 ${Y(0)}H${w} M${X(0)} 0V${h}`} stroke="var(--axis)" strokeWidth={1.35} />
          {tx.values
            .filter((t) => X(t) > 9 && X(t) < w - 9)
            .map((t) => (
              <text key={t} x={X(t) - (t ? 0 : 12)} y={y0 + 19} textAnchor="middle">
                {fmt(t, 7).replace('-', '−')}
              </text>
            ))}
          {ty.values
            .filter((t) => t !== 0 && Y(t) > 10 && Y(t) < h - 9)
            .map((t) => (
              <text key={t} x={x0 - 10} y={Y(t) + 4} textAnchor="end">
                {fmt(t, 7).replace('-', '−')}
              </text>
            ))}
          <g fontSize="17" fontFamily="Georgia, serif" fontStyle="italic" fill="var(--fg)">
            <text x={w - 18} y={y0 - 10}>
              x
            </text>
            <text x={x0 + 12} y="22">
              y
            </text>
          </g>
        </>
      )}
    </g>
  )
})
const Curve = memo(function Curve({
  plot: p,
  m,
  selected,
  labels,
  index,
}: {
  plot: Plot
  m: Map2D
  selected: boolean
  labels: boolean
  index: number
}) {
  const { d, fill } = useMemo(() => makePath(p, m), [p, m])
  const { X, Y, w, h, x } = m
  const ux = w * [0.79, 0.7, 0.85, 0.27, 0.14][index % 5],
    uy = Y(p.value(x(ux)))
  const label = p.label.length <= 8 ? p.label : ''
  return (
    <g data-curve={p.id} fill="none" stroke={p.color} strokeLinejoin="round" strokeLinecap="round">
      {fill && <path fill={p.color} fillOpacity={0.14} stroke="none" d={fill} />}
      {d && (
        <>
          <path d={d} strokeWidth={selected ? 7 : 5} opacity=".07" />
          <path
            d={d}
            strokeWidth={p.kind === 'field' ? 1.5 : selected ? 3 : 2.6}
            strokeDasharray={p.kind === 'inequality' && !/[≤≥]|[<>]=/.test(p.text) ? '5 5' : undefined}
          />
          <path d={d} strokeWidth="13" stroke="transparent" style={{ cursor: 'pointer' }} />
        </>
      )}
      {p.points?.map(([x, y], i) => (
        <circle
          key={i}
          data-point={i}
          cx={X(x)}
          cy={Y(y)}
          r={5}
          fill={p.color}
          stroke="var(--bg)"
          strokeWidth={1.5}
          style={{ cursor: p.kind === 'point' ? 'move' : 'pointer' }}
        />
      ))}
      {labels && p.kind === 'cartesian' && label && uy > 30 && uy < h - 20 && (
        <text
          x={ux}
          y={uy - 14}
          textAnchor="middle"
          fill={p.color}
          fontStyle="italic"
          fontFamily="Georgia,serif"
          fontSize={18}
          strokeWidth="5"
          stroke="var(--bg)"
          paintOrder="stroke"
        >
          {label}
        </text>
      )}
    </g>
  )
})
export function ViewOptions({ p, patch, close }: Pick<StudioProps, 'p' | 'patch'> & { close: () => void }) {
  const [b, B] = useState(p.bounds)
  return (
    <Modal close={close} title="Graph settings">
      <div className="formGrid">
        {(Object.keys(b) as (keyof Bounds)[]).map((k) => (
          <label key={k}>
            {k[0]} {k.slice(1)}
            <input
              aria-label={k}
              type="number"
              defaultValue={b[k]}
              onChange={(e) => B({ ...b, [k]: e.target.valueAsNumber })}
            />
          </label>
        ))}
      </div>
      {(['grid', 'axes', 'snap', 'labels'] as const).map((k, i) => (
        <label key={k} className="check">
          <input type="checkbox" checked={p[k]} onChange={() => patch({ [k]: !p[k] })} />
          {['Show grid', 'Show axes', 'Snap to major grid', 'Label curves'][i]}
        </label>
      ))}
      <button
        className="primary"
        disabled={!validBounds(b)}
        onClick={() => {
          patch({ bounds: b })
          close()
        }}
      >
        Apply bounds
      </button>
    </Modal>
  )
}
export function Graph({
  p,
  patch,
  plots,
  selected,
  select,
  edit,
  add,
  notify,
  overlay,
  onPick,
  compact = false,
  pin = true,
  initialX = Math.PI / 2,
  onTrace,
}: GraphProps) {
  const { w, h, ref } = useSize<HTMLDivElement>(),
    b = p.bounds,
    m = useMemo(() => mapping(b, w, h), [b, w, h]),
    { X, Y, x, y } = m
  const [tool, T] = useState('inspect'),
    [settings, S] = useState(false),
    [pointer, H] = useState<Point>(),
    [mark, M] = useState<Point | undefined>(),
    [trace, F] = useState<number | undefined>(pin ? initialX : undefined)
  const drag = useRef<{
    u: number
    v: number
    start: Bounds
    mode: string
    id?: string
    motion?: boolean
  } | null>(null)
  const shown = plots.filter((p) => p.visible && !['invalid', 'surface'].includes(p.kind))
  const active = selected?.visible && selected.kind === 'cartesian' ? selected : undefined
  const setBounds = (bounds: Bounds) => {
      if (validBounds(bounds)) patch({ bounds }, 'graph')
    },
    zoom = (k: number, u = w / 2, v = h / 2) => setBounds(boundsAround(b, x(u), y(v), k))
  useEffect(() => {
    const el = ref.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoom(Math.exp(clamp(e.deltaY, -150, 150) * 0.002), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [m])
  function pos(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect(),
      u = e.clientX - r.left,
      v = e.clientY - r.top
    const snap = (v: number, step: number) => (p.snap ? Math.round(v / step) * step : v)
    return {
      u,
      v,
      q: [snap(x(u), ticks(b.xmin, b.xmax, w).step), snap(y(v), ticks(b.ymin, b.ymax, h).step)] as Point,
    }
  }
  function down(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    const { u, v, q } = pos(e)
    const target = e.target as Element
    const id = target.closest('[data-curve]')?.getAttribute('data-curve') ?? undefined
    const plot = shown.find((p) => p.id === id)
    let mode =
      tool === 'hand'
        ? 'pan'
        : onPick
          ? 'pick'
          : tool === 'point'
            ? 'point'
            : plot?.kind === 'point'
              ? 'move'
              : plot?.kind === 'cartesian' || target.closest('[data-trace]')
                ? 'trace'
                : 'pan'
    if (id && mode !== 'pan' && mode !== 'pick') select(id)
    drag.current = { u, v, mode, start: b, id }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (mode === 'pick') onPick!(q, false)
    if (mode === 'trace') {
      F(q[0])
      M(undefined)
      onTrace?.(q[0])
    }
    if (mode === 'point') {
      add(`(${+q[0].toFixed(5)}, ${+q[1].toFixed(5)})`)
      T('inspect')
    }
  }
  function move(e: React.PointerEvent) {
    const { u, v, q } = pos(e)
    H(q)
    const a = drag.current
    if (!a) return
    const dx = (a.u - u) / m.sx,
      dy = (v - a.v) / m.sy
    if (Math.hypot(u - a.u, v - a.v) > 2) a.motion = true
    if (!a.motion) return
    const s = a.start
    if (a.mode === 'pan')
      setBounds({ xmin: s.xmin + dx, xmax: s.xmax + dx, ymin: s.ymin + dy, ymax: s.ymax + dy })
    if (a.mode === 'trace') {
      F(q[0])
      onTrace?.(q[0])
    }
    if (a.mode === 'pick') onPick?.(q, true)
    if (a.mode === 'move' && a.id) edit(a.id, { text: `(${+q[0].toFixed(5)}, ${+q[1].toFixed(5)})` })
  }
  function up(e: React.PointerEvent) {
    const a = drag.current
    if (a && !a.motion && a.mode === 'pan' && tool !== 'hand') {
      M(pos(e).q)
      F(undefined)
      if (a.id) select(a.id)
    }
    drag.current = null
  }
  const point: Point | undefined =
      mark ?? (active && trace != null ? [trace, active.value(trace)] : undefined),
    color = mark ? 'var(--fg)' : active?.color,
    px = point ? X(point[0]) : -1,
    py = point ? Y(point[1]) : -1
  const caption = point ? `(${fmt(point[0])}, ${fmt(point[1])})` : '',
    cw = caption.length * 7.7 + 23
  return (
    <div ref={ref} className={'graph ' + (compact ? 'compact' : '')}>
      <svg
        className="plot"
        aria-label="Interactive graph"
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ cursor: tool === 'hand' ? 'grab' : 'crosshair', touchAction: 'none' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => H(undefined)}
        onDoubleClick={() => setBounds(initialBounds)}
      >
        <rect width="100%" height="100%" fill="var(--bg)" />
        <Grid m={m} grid={p.grid} axes={p.axes} />
        {shown.map((plot, i) => (
          <Curve
            key={plot.id}
            plot={plot}
            m={m}
            index={i}
            selected={plot.id === selected?.id}
            labels={p.labels}
          />
        ))}
        {overlay?.(m)}
        {point && px >= 0 && px < w && py >= 0 && py < h && (
          <g data-trace="true" style={{ cursor: 'ew-resize' }}>
            <path
              d={`M${px} ${clamp(Y(0), 0, h)}V${py}H${clamp(X(0), 0, w)}`}
              stroke={color}
              opacity=".58"
              strokeDasharray="4 5"
              fill="none"
              pointerEvents="none"
            />
            <circle cx={px} cy={py} r="12" fill={color} opacity=".2" />
            <circle cx={px} cy={py} r="5.5" fill={color} stroke="var(--fg)" strokeWidth="1.8" />
            <g transform={`translate(${clamp(px + 15, 6, w - cw - 6)} ${py < 58 ? py + 12 : py - 43})`}>
              <rect width={cw} height="31" rx="7" fill="var(--float)" stroke="var(--line2)" />
              <text
                x={cw / 2}
                y={20}
                fill={color}
                textAnchor="middle"
                fontFamily="IBM Plex Mono,monospace"
                fontSize={13}
              >
                {caption}
              </text>
            </g>
          </g>
        )}
      </svg>
      {!compact && (
        <>
          <div className="float tools">
            {!onPick ? (
              <>
                <Icon
                  icon={MousePointer2}
                  active={tool === 'inspect'}
                  label="Select or inspect"
                  onClick={() => T('inspect')}
                />
                <Icon icon={Hand} active={tool === 'hand'} label="Pan" onClick={() => T('hand')} />
                <Icon
                  icon={MapPinPlus}
                  active={tool === 'point'}
                  label="Place a movable point"
                  onClick={() => T('point')}
                />
                <i />
              </>
            ) : (
              <Icon
                icon={Hand}
                active={tool === 'hand'}
                label="Pan instead of editing"
                onClick={() => T(tool === 'hand' ? 'inspect' : 'hand')}
              />
            )}
            <Icon
              icon={Magnet}
              label="Snap to grid"
              active={p.snap}
              onClick={() => patch({ snap: !p.snap })}
            />
          </div>
          <div className="float opts">
            <Icon
              icon={Grid2x2}
              label="Toggle grid"
              active={p.grid}
              onClick={() => patch({ grid: !p.grid })}
            />
            <Icon icon={SlidersHorizontal} label="Graph settings" onClick={() => S(true)} />
          </div>
        </>
      )}
      <div className="float zoom">
        <Icon icon={Plus} label="Zoom in" onClick={() => zoom(0.8)} />
        <Icon icon={Minus} label="Zoom out" onClick={() => zoom(1.25)} />
        <i />
        <Icon icon={House} label="Reset view" onClick={() => setBounds(initialBounds)} />
        {!compact && (
          <Icon
            icon={Scan}
            label="Fit curves and points"
            onClick={() => {
              const fitTo = fit(shown, b)
              if (fitTo) setBounds(fitTo)
              else notify('Fit requires a function, parametric curve or points.')
            }}
          />
        )}
      </div>
      {!compact && (
        <div className="coords">
          <Crosshair size={14} />
          x: {fmt(pointer?.[0] ?? point?.[0] ?? 0)} <span /> y: {fmt(pointer?.[1] ?? point?.[1] ?? 0)}
        </div>
      )}
      {settings && <ViewOptions p={p} patch={patch} close={() => S(false)} />}
    </div>
  )
}

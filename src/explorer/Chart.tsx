import { memo } from 'react'
import type { Chart as ChartSpec } from '../concepts/types'
import { fmt } from '../concepts/types'

const W = 300,
  H = 118,
  L = 34,
  R = 8,
  T = 10,
  B = 22

/** Compact synchronized chart; the playhead marks the current timeline state. */
export const Chart = memo(function Chart({ chart, at }: { chart: ChartSpec; at: number }) {
  const all = chart.series.flatMap((s) => s.points).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
  if (!all.length) return null
  let x0 = Math.min(...all.map((p) => p[0])),
    x1 = Math.max(...all.map((p) => p[0])),
    y0 = Math.min(0, ...all.map((p) => p[1])),
    y1 = Math.max(0, ...all.map((p) => p[1]))
  if (x1 === x0) x1 = x0 + 1
  if (y1 === y0) y1 = y0 + 1
  const pad = (y1 - y0) * 0.08
  y0 -= pad
  y1 += pad
  const X = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R)
  const Y = (y: number) => T + ((y1 - y) / (y1 - y0)) * (H - T - B)
  const px = X(Math.min(x1, Math.max(x0, at)))
  return (
    <figure className="mv3dChart">
      <figcaption>
        <b>{chart.title}</b>
        {chart.series.map((s) => (
          <span key={s.label} style={{ color: s.color }}>
            ● {s.label}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chart.title}>
        <path d={`M${L} ${Y(0)}H${W - R}M${L} ${T}V${H - B}`} stroke="var(--line2)" fill="none" />
        <text x={L - 4} y={T + 8} textAnchor="end">
          {fmt(y1, 2)}
        </text>
        <text x={L - 4} y={H - B} textAnchor="end">
          {fmt(y0, 2)}
        </text>
        <text x={L} y={H - 6}>
          {fmt(x0, 2)}
        </text>
        <text x={W - R} y={H - 6} textAnchor="end">
          {chart.xLabel ?? 't'} {fmt(x1, 2)}
          {chart.unit ? ` · ${chart.unit}` : ''}
        </text>
        {chart.series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth="1.8"
            strokeLinejoin="round"
            points={s.points
              .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
              .map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`)
              .join(' ')}
          />
        ))}
        <path d={`M${px} ${T}V${H - B}`} stroke="var(--fg)" strokeDasharray="3 3" opacity=".75" />
      </svg>
    </figure>
  )
})

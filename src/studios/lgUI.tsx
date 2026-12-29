import { useRef, type ReactNode } from 'react'
import type { Point, Plot } from '../engine/types'
import type { Map2D } from '../engine/plot'
import { fmt, validBounds } from '../project'
import { Graph } from '../ui/Graph'
import { Num, useSize } from '../ui/common'
import type { StudioProps } from '../ui/types'
import './lg.css'

export const mint = 'var(--accent)',
  violet = 'var(--purple)',
  gold = 'var(--lgGold)'
export const pair = ([x, y]: Point) => `(${fmt(x)}, ${fmt(y)})`
export function setting(
  { p, patch }: StudioProps,
  key: string,
  value: Point[] | string | boolean | number,
  merge?: string,
) {
  patch({ settings: { ...p.settings, [key]: Array.isArray(value) ? JSON.stringify(value) : value } }, merge)
}
export function Coords({
  rows,
  names,
  set,
}: {
  rows: Point[]
  names: string
  set: (q: Point[], key: string) => void
}) {
  return rows.map((q, i) => (
    <div key={i} className="lgRow">
      <b>{names[i]}</b>
      {q.map((v, j) => {
        const label = names === '12' ? `Matrix row ${i + 1} column ${j + 1}` : `${names[i]} ${'xy'[j]}`
        return (
          <Num
            key={j}
            label={label}
            value={v}
            set={(n) => {
              if (n && Math.abs(n) < 1e-60) return
              const copy = rows.slice()
              copy[i] = [...q]
              copy[i][j] = n
              set(copy, 'lg' + label)
            }}
          />
        )
      })}
    </div>
  ))
}
export function Board({
  studio,
  dots,
  names,
  limit = 0,
  set,
  draw,
  children,
}: {
  studio: StudioProps
  dots: Point[]
  names: string
  limit?: number
  set: (q: Point[], key: string) => void
  draw: (xy: (p: Point) => string, m: Map2D) => ReactNode
  children: ReactNode
}) {
  const { p } = studio,
    { w, h, ref } = useSize<HTMLDivElement>(),
    drag = useRef(-1)
  const { xmin, xmax, ymin, ymax } = p.bounds,
    k = Math.max((xmax - xmin) / w, (ymax - ymin) / h)
  const x = (xmin + xmax) / 2,
    y = (ymin + ymax) / 2
  const bounds = {
    xmin: x - (w * k) / 2,
    xmax: x + (w * k) / 2,
    ymin: y - (h * k) / 2,
    ymax: y + (h * k) / 2,
  }
  const handles: Plot = {
    id: 'lg',
    text: '',
    name: '',
    group: '',
    visible: true,
    color: mint,
    points: dots,
    kind: 'scatter',
    params: [],
    tex: '',
    label: '',
    scope: {},
    description: 'Construction points',
    value: () => NaN,
  }
  function pick([x, y]: Point, move: boolean) {
    if (!move) {
      if (drag.current !== -1 || dots.length >= limit) return
      drag.current = dots.length
    }
    if (drag.current < 0 || drag.current > dots.length || Math.max(Math.abs(x), Math.abs(y)) > 1e8) return
    const copy = dots.slice()
    copy[drag.current] = [+x.toFixed(7), +y.toFixed(7)]
    set(copy, 'lgDrag' + drag.current)
  }
  return (
    <div className="lgStudio">
      <div className="lgPanel">{children}</div>
      <div ref={ref} className="lgPlane" onPointerDownCapture={() => (drag.current = -1)}>
        <Graph
          {...studio}
          p={validBounds(bounds) ? { ...p, bounds } : p}
          plots={dots.length ? [handles] : []}
          selected={undefined}
          pin={false}
          onPick={pick}
          overlay={(m) => {
            const xy = ([x, y]: Point) => `${m.X(x)},${m.Y(y)}`
            return (
              <g fill="none" strokeLinejoin="round" strokeLinecap="round">
                {draw(xy, m)}
                {dots.map((q, i) => (
                  <g
                    key={i}
                    transform={`translate(${xy(q)})`}
                    fill={'vb'.includes(names[i]) ? violet : mint}
                    style={{ cursor: 'grab' }}
                    onPointerDown={() => (drag.current = i)}
                  >
                    <circle r={14} opacity=".13" />
                    <circle r={6} stroke="var(--bg)" strokeWidth="2" />
                    <text className="lgLabel" x="10" y="-10">
                      {names[i]}
                    </text>
                  </g>
                ))}
              </g>
            )
          }}
        />
      </div>
    </div>
  )
}

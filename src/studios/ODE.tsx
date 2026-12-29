import { useMemo, useState } from 'react'
import { Spline } from 'lucide-react'
import type { StudioProps } from '../ui/types'
import type { Plot, Point } from '../engine/types'
import { clamp } from '../engine/plot'
import { Graph } from '../ui/Graph'
import { Num, Slider } from '../ui/common'
import { fmt, type Project } from '../project'
import { bounded, slope, solve } from './dyn'
import './dyn.css'

const examples = ['1.5 cos(x) - 0.12y', 'y*(1-y/3)', 'x-y', 'y']

export default function ODE(props: StudioProps) {
  const s = props.p.settings
  const save = (change: Project['settings']) =>
    props.patch({ settings: { ...s, ...change } }, Object.keys(change)[0])
  const rhs = typeof s.dynRhs === 'string' ? s.dynRhs : examples[0]
  const x = bounded(s.dynX, 0, -1e6, 1e6),
    y = bounded(s.dynY, 1, -1e6, 1e6)
  const h = bounded(s.dynH, 0.1, 0.001, 2),
    span = bounded(s.dynSpan, 8, 0.1, 20)
  const euler = s.dynMethod === 'Euler',
    field = s.dynField !== false
  const { p, error } = useMemo(() => slope(rhs), [rhs])
  const { points, zero, warning } = useMemo(
    () => solve(p.value, x, y, h, span, euler),
    [p, x, y, h, span, euler],
  )
  const last = points.length - 1
  const [offset, seek] = useState(0)
  const index = clamp(zero + offset, 0, last),
    [u, v] = points[index]
  const plots = useMemo(() => {
    const plots: Plot[] = []
    if (error) return plots
    if (field)
      plots.push({
        ...p,
        id: 'dynField',
        kind: 'field',
        color: 'color-mix(in srgb,var(--purple) 55%,transparent)',
        pair: (x, y) => [1, p.value(x, y)],
      })
    // Interpolate between solver nodes for the canvas renderer and Fit tool.
    if (last)
      plots.push({
        ...p,
        kind: 'parametric',
        interval: [0, last],
        pair: (t) => {
          const i = clamp(Math.floor(t), 0, last - 1),
            [a, b] = points[i],
            [c, d] = points[i + 1]
          return [a + (c - a) * (t - i), b + (d - b) * (t - i)]
        },
      })
    return plots
  }, [p, error, field, last, points])
  function pick([a, b]: Point) {
    if (Math.max(Math.abs(a), Math.abs(b)) <= 1e6) {
      seek(0)
      save({ dynX: +a.toFixed(7), dynY: +b.toFixed(7) })
    }
  }
  const input = (label: string, key: string, value: number, min = -1e6, max = 1e6) => (
    <label>
      {label}
      <Num {...{ label, value, min, max }} set={(n) => save({ [key]: n })} />
    </label>
  )
  return (
    <div className="dyn">
      <div className="dynPanel">
        <h2>
          <Spline size={18} />
          First-order ODE
        </h2>
        <section>
          <label>
            dy/dx = f(x, y)
            <input
              aria-label="dy/dx"
              value={rhs}
              spellCheck={false}
              maxLength={512}
              onChange={(e) => save({ dynRhs: e.target.value })}
            />
          </label>
          <select
            aria-label="Example equation"
            value=""
            onChange={(e) => {
              seek(0)
              save({ dynRhs: e.target.value, dynX: 0, dynY: 1 })
            }}
          >
            <option disabled value="">
              Load example…
            </option>
            {examples.map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
          {(error || warning) && (
            <p role="alert" className="warning">
              {error || warning}
            </p>
          )}
        </section>
        <section>
          <h2>Initial point</h2>
          <div className="row">
            {input('x₀', 'dynX', x)}
            {input('y₀', 'dynY', y)}
          </div>
          <p>Click or drag on the graph to set the starting point. Use the hand to pan.</p>
        </section>
        <section>
          <div className="row">
            {['RK4', 'Euler'].map((name, i) => (
              <button
                key={name}
                aria-pressed={euler === !!i}
                className={euler === !!i ? 'active' : ''}
                onClick={() => save({ dynMethod: name })}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="row">
            {input('Step h', 'dynH', h, 0.001, 2)}
            {input('Span ±', 'dynSpan', span, 0.1, 20)}
          </div>
          <label className="check">
            <input type="checkbox" checked={field} onChange={() => save({ dynField: !field })} />
            Slope field
          </label>
          <p>
            {euler ? 'Euler follows the starting slope.' : 'RK4 blends four slopes per step.'} Halve h to
            check convergence. Fixed steps can miss singularities.
          </p>
        </section>
      </div>
      <div className="dynStage">
        <Graph
          {...props}
          plots={plots}
          selected={undefined}
          pin={false}
          onPick={pick}
          overlay={({ X, Y }) => (
            <g stroke="var(--bg)" strokeWidth={2}>
              <circle cx={X(x)} cy={Y(y)} r={7} fill="var(--accent)" />
              {index !== zero && !error && <circle cx={X(u)} cy={Y(v)} r={6} fill="var(--fg)" />}
            </g>
          )}
        />
        <div className="dynStrip">
          {error || !last ? (
            'No solution to trace'
          ) : (
            <>
              <div className="row">
                <b>Step {index - zero}</b>
                <span>x {fmt(u, 6)}</span>
                <span>y ≈ {fmt(v, 6)}</span>
                <span>y′ {fmt(p.value(u, v), 5)}</span>
              </div>
              <Slider
                label="Solution step"
                value={index}
                min={0}
                max={last}
                step={1}
                set={(i) => seek(i - zero)}
              />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

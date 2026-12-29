import { useMemo, useState, useEffect } from 'react'
import { Play, Pause } from 'lucide-react'
import { Graph } from '../ui/Graph'
import { FormulaResult } from '../ui/Analysis'
import { Num, Slider, Icon, TeX } from '../ui/common'
import type { StudioProps } from '../ui/types'
import type { Map2D } from '../engine/plot'
import { fmt, colors } from '../project'
import { derivative, approach, integrate, riemann } from '../engine/analysis'
import type { Plot } from '../engine/types'
import './lab.css'
const modes = ['Derivative', 'Integral', 'Limit', 'Motion']
const extended = (x: number) => (x === Infinity ? '+∞' : x === -Infinity ? '−∞' : fmt(x, 6))
const rules = ['midpoint', 'left', 'right', 'trapezoid'] as const
export default function Calculus(props: StudioProps) {
  const { p, patch, plots, selected, select, add } = props
  const all = plots.filter((q) => q.kind === 'cartesian' && q.visible),
    q = all.find((q) => q.id === selected?.id) ?? all[0]
  const [play, P] = useState(false),
    [rule, R] = useState<(typeof rules)[number]>('midpoint'),
    [first, D] = useState(true),
    [second, B] = useState(false),
    [secant, H] = useState(false)
  const s = p.settings,
    t = Number(s.calcMode) || 0,
    mode = modes[t] ? t : 0,
    area = mode === 1,
    limit = mode === 2,
    motion = mode === 3
  const n = (k: string, d: number) => (typeof s[k] === 'number' ? Number(s[k]) : d)
  const update = (o: Record<string, number>) => patch({ settings: { ...s, ...o } }, 'calculus')
  const a = n('calcA', 0),
    b = n('calcB', 3),
    count = Math.floor(Math.max(1, Math.min(256, n('calcN', 10)))),
    pos = n('calcX', 1),
    h = Math.max(0.0001, Math.min(4, n('calcH', 1)))
  const { xmin, xmax } = p.bounds
  useEffect(() => {
    if (!play) return
    const id = setTimeout(
      () => {
        if (area) {
          if (count === 256) P(false)
          else update({ calcN: Math.min(256, count + Math.max(1, Math.round(count * 0.1))) })
        } else if ((secant && !motion) || limit) {
          if (h <= 0.0001) P(false)
          else update({ calcH: Math.max(0.0001, h * 0.91) })
        } else update({ calcX: pos >= xmax ? xmin : pos + (xmax - xmin) / 260 })
      },
      area ? 115 : 45,
    )
    return () => clearTimeout(id)
  })
  const integral = useMemo(() => (area && q ? integrate(q.value, a, b) : NaN), [a, b, area, q])
  if (!q)
    return (
      <div className="labEmpty">
        <h2>Choose a visible function of x.</h2>
        <button className="primary" onClick={() => add('y = x^2')}>
          Add y = x²
        </button>
      </div>
    )
  const f = q.value,
    y = f(pos),
    d = derivative(f, pos),
    dd = derivative(f, pos, 2),
    lo = approach(f, pos),
    sum = area ? riemann(f, a, b, count, rule) : NaN,
    slope = (f(pos + h) - y) / h
  const curves: Plot[] = [q]
  if (!area && !limit)
    for (const order of [1, 2])
      if (order === 1 ? first : second)
        curves.push({
          ...q,
          id: q.id + 'd' + order,
          label: order === 1 ? 'f′' : 'f″',
          color: colors[order],
          value: (x) => derivative(f, x, order),
        })
  function overlay({ X, Y, w, h: height }: Map2D) {
    const dot = (x: number, y: number, c: string, r = 5) =>
      Number.isFinite(x + y) ? (
        <circle cx={X(x)} cy={Y(y)} r={r} fill={c} stroke="var(--bg)" strokeWidth="2" />
      ) : null
    if (area) {
      const dx = (b - a) / count
      return (
        <g>
          {Array.from({ length: count }, (_, i) => {
            const l = a + dx * i,
              r = l + dx,
              u = f(rule === 'left' || rule === 'trapezoid' ? l : rule === 'midpoint' ? (l + r) / 2 : r),
              v = rule === 'trapezoid' ? f(r) : u
            if (!isFinite(u + v)) return null
            const c = (u + v) * dx >= 0 ? colors[0] : colors[2]
            return (
              <path
                key={i}
                d={`M${X(l)} ${Y(0)}V${Y(u)}L${X(r)} ${Y(v)}V${Y(0)}Z`}
                stroke={c}
                fill={c}
                strokeWidth={0.9}
                fillOpacity={0.24}
              />
            )
          })}
        </g>
      )
    }
    const line = (m: number, color: string) =>
      isFinite(m + y) && (
        <line
          x1={0}
          y1={Y(y + (xmin - pos) * m)}
          x2={w}
          y2={Y(y + (xmax - pos) * m)}
          stroke={color}
          strokeWidth={2}
          strokeDasharray="8 4"
        />
      )
    return (
      <g>
        <path d={`M${X(pos)} 0V${height}`} stroke="var(--dim)" strokeDasharray="4 5" />
        {limit ? (
          <>
            {lo.estimate !== null && dot(pos, lo.estimate, 'var(--fg)', 8)}
            {lo.estimate !== null && dot(pos, lo.estimate, 'var(--bg)', 6)}
            {dot(pos - h, f(pos - h), colors[1])}
            {dot(pos + h, f(pos + h), colors[2])}
          </>
        ) : motion ? (
          <>
            {first && dot(pos, d, colors[1])}
            {second && dot(pos, dd, colors[2])}
          </>
        ) : (
          <>
            {line(d, colors[2])}
            {secant && line(slope, colors[3])}
            {secant && dot(pos + h, f(pos + h), colors[3])}
          </>
        )}
        {dot(pos, y, q.color, 7)}
      </g>
    )
  }
  const result = (label: string, value: string, color = 'var(--fg)') => (
    <div className="labResult">
      <small>{label}</small>
      <b style={{ color }}>{value}</b>
    </div>
  )
  function animate() {
    if (!play && area && count === 256) update({ calcN: 1 })
    if (!play && !area && h <= 0.0001) update({ calcH: 2 })
    P(!play)
  }
  return (
    <div className="lab">
      <div className="labStage">
        <div className="labModes">
          {modes.map((v, i) => (
            <button
              key={v}
              className={mode === i ? 'active' : ''}
              onClick={() => {
                P(false)
                update({ calcMode: i })
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <Graph
          {...props}
          key={mode}
          plots={curves}
          selected={q}
          pin={false}
          overlay={overlay}
          onPick={([x]) => {
            P(false)
            update(area ? { calcB: x } : { calcX: x })
          }}
        />
        <div className="labScrub">
          <Icon
            icon={play ? Pause : Play}
            label={play ? 'Pause experiment' : 'Play experiment'}
            onClick={animate}
          />
          <span>{area ? 'n' : limit || (secant && !motion) ? 'h' : motion ? 'Time' : 'x'}</span>
          {area ? (
            <Slider
              label="Subdivisions"
              value={count}
              set={(calcN) => update({ calcN })}
              min={1}
              max={256}
              step={1}
            />
          ) : limit || (secant && !motion) ? (
            <Slider
              label="Separation"
              value={h}
              set={(calcH) => update({ calcH })}
              min={0.0001}
              max={4}
              step={0.0001}
            />
          ) : (
            <Slider
              label="Position"
              min={xmin}
              max={xmax}
              value={pos}
              step={(xmax - xmin) / 1000}
              set={(calcX) => update({ calcX })}
            />
          )}
          <code>{area ? count : fmt(limit || (secant && !motion) ? h : pos, 4)}</code>
        </div>
      </div>
      <div className="labPanel">
        <small>Active expression</small>
        <select aria-label="Calculus function" value={q.id} onChange={(e) => select(e.target.value)}>
          {all.map((f) => (
            <option key={f.id} value={f.id}>
              {f.text}
            </option>
          ))}
        </select>
        <div style={{ color: q.color }}>
          <TeX tex={q.tex} />
        </div>
        {area ? (
          <>
            <h3>Signed area</h3>
            <div className="row">
              From <Num label="From" value={a} set={(calcA) => update({ calcA })} /> to{' '}
              <Num label="To" value={b} set={(calcB) => update({ calcB })} />
            </div>
            <select
              aria-label="Approximation rule"
              value={rule}
              onChange={(e) => R(e.target.value as typeof rule)}
            >
              {rules.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {result('Riemann sum', fmt(sum, 6))}
            {result('Numerical integral', fmt(integral, 6), colors[0])}
            {result('Absolute difference', fmt(Math.abs(sum - integral), 6))}
            <p>
              {!isFinite(integral)
                ? 'No reliable integral: check the domain, discontinuities or convergence.'
                : 'Each strip contributes its signed height times its width. Reversing the interval changes the sign. Increase n to compare the sum with adaptive quadrature.'}
            </p>
          </>
        ) : (
          <>
            <div className="row">
              {limit ? 'Approach' : motion ? 'Time' : 'At x'}{' '}
              <Num label="Evaluation point" value={pos} set={(calcX) => update({ calcX })} />
            </div>
            {result(motion ? 'Position' : `f(${fmt(pos)})`, isFinite(y) ? fmt(y, 6) : 'Undefined', q.color)}
            {limit ? (
              <>
                {result('From left', extended(lo.left), colors[1])}
                {result('From right', extended(lo.right), colors[2])}
                {result('Limit estimate', lo.estimate === null ? 'Not established' : fmt(lo.estimate, 6))}
                <p>
                  The two sides must approach the same finite value for a finite limit. This numerical check
                  is not proof. The point itself can be missing.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>h</th>
                      <th>Left</th>
                      <th>Right</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[1, 0.1, 0.01, 0.001, 0.0001].map((r) => (
                      <tr key={r}>
                        <td>{r}</td>
                        <td>{fmt(f(pos - r), 5)}</td>
                        <td>{fmt(f(pos + r), 5)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <>
                {result(motion ? 'Velocity' : 'Tangent slope', fmt(d, 6), colors[1])}
                {result(motion ? 'Acceleration' : 'Second derivative', fmt(dd, 6), colors[2])}
                <small>Numerical approximations</small>
                <label>
                  <input type="checkbox" checked={first} onChange={() => D(!first)} /> First derivative
                </label>
                <label>
                  <input type="checkbox" checked={second} onChange={() => B(!second)} /> Second derivative
                </label>
                {!motion && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        checked={secant}
                        onChange={() => {
                          H(!secant)
                          P(false)
                        }}
                      />{' '}
                      Show secant
                    </label>
                    {secant && result('Secant slope', fmt(slope, 6), colors[3])}
                  </>
                )}
                <p>
                  {motion
                    ? 'Treat x as time. Velocity measures the slope of position, and acceleration measures the slope of velocity.'
                    : 'Drag along the graph to set x. As the separation h shrinks, a secant approaches the tangent at a differentiable point. A dash means the estimate was inconclusive.'}
                </p>
              </>
            )}
          </>
        )}
        {!limit && (
          <div className="labFormulas">
            <FormulaResult plot={q} />
          </div>
        )}
      </div>
    </div>
  )
}

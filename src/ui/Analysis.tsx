import { useState, useEffect, useMemo } from 'react'
import {
  ChartNoAxesCombined,
  ChevronDown,
  ChevronUp,
  NotebookPen,
  GitMerge,
  ArrowRight,
  ArrowLeftRight,
  ArrowUpDown,
  CircleDot,
  Axis3D,
  PanelRight,
  PanelBottom,
  Braces,
} from 'lucide-react'
import { useInspection } from './useInspection'
import type { Inspection } from '../engine/inspect.worker'
import type { Symbolic } from '../engine/symbolic'
import type { Plot, Point } from '../engine/types'
import { fmt } from '../project'
import type { StudioProps } from './types'
import { Icon, TeX } from './common'
export function useSymbolic(expr?: string) {
  const [state, S] = useState<Symbolic>()
  useEffect(() => {
    S(undefined)
    if (!expr) return
    let worker: Worker | undefined, timer: ReturnType<typeof setTimeout>
    const job = setTimeout(() => {
      worker = new Worker(new URL('../engine/symbolic.worker.ts', import.meta.url), { type: 'module' })
      function stop() {
        clearTimeout(timer)
        worker?.terminate()
      }
      worker.onmessage = (e) => {
        S(e.data)
        stop()
      }
      worker.onerror = () => {
        S({ error: 'Symbolic operation unavailable' })
        stop()
      }
      timer = setTimeout(() => {
        S({ error: 'Symbolic calculation exceeded its time budget.' })
        stop()
      }, 6500)
      worker.postMessage(expr)
    }, 270)
    return () => {
      clearTimeout(job)
      clearTimeout(timer)
      worker?.terminate()
    }
  }, [expr])
  return state
}
const list = (ns: number[]) =>
  ns
    .slice(0, 30)
    .map((n) => fmt(n))
    .join(', ') || 'None detected'
const pairs = (ps: Point[]) =>
  ps
    .slice(0, 20)
    .map(([x, y]) => `(${fmt(x)}, ${fmt(y)})`)
    .join('  ') || 'None detected'
export function FormulaResult({ plot }: { plot: Plot }) {
  const s = useSymbolic(plot.expr)
  return !plot.expr ? (
    <p>Symbolic form unavailable.</p>
  ) : !s ? (
    <p>Computing…</p>
  ) : (
    <>
      <small>Symbolic · on the original smooth domain</small>
      {s.error && <p>{s.error.startsWith('\\') ? <TeX tex={s.error} /> : s.error}</p>}
      {s.first && (
        <div>
          <TeX tex={"f'(x)=" + s.first} />
        </div>
      )}
      {s.second && (
        <div>
          <TeX tex={"f''(x)=" + s.second} />
        </div>
      )}
      {s.primitive && (
        <div>
          <TeX tex={'\\int f(x)\\,dx=' + s.primitive} />
        </div>
      )}
      {s.simplified && (
        <div>
          <TeX tex={'f(x)=' + s.simplified} />
        </div>
      )}
    </>
  )
}
export function Explanation({ q }: { q: Plot }) {
  const s = q.expr ?? ''
  const k = q.kind
  return (
    <p>
      {k === 'inequality'
        ? 'The shaded region contains the points satisfying the inequality. Dashed boundaries are excluded.'
        : k === 'implicit'
          ? 'The curve traces points where the difference between the two sides is zero.'
          : k === 'polar'
            ? 'The angle sweeps around the origin. A negative radius points in the opposite direction.'
            : k === 'parametric'
              ? 'Each parameter value sets both coordinates. Unlike a function of x, the path can double back.'
              : k === 'field'
                ? 'Arrow direction follows the vector at each point. Lengths are normalized for clarity.'
                : k === 'cartesian'
                  ? /sin|cos/.test(s)
                    ? 'Sine and cosine repeat every 2π in their argument. Multiplying the output stretches the curve vertically; multiplying x compresses or expands it horizontally.'
                    : /\^\s*2/.test(s)
                      ? 'For a quadratic, the sign of the leading coefficient determines whether the vertex is a minimum or a maximum. Zeros mark contact with the x-axis.'
                      : 'Each x determines a height. At a root the height is zero; where the slope is positive the curve rises as you move right.'
                  : q.description}
    </p>
  )
}
function Intersections({ q, plots, others }: { q: Plot; plots: Plot[]; others: Inspection['others'] }) {
  return (
    <div className="meet">
      {!others.length && <p>Add another visible Cartesian function to find crossings.</p>}
      {others.map((a) => {
        const p = plots.find((v) => v.id === a.id)!
        return (
          <div key={p.id}>
            <b style={{ color: p.color }}>{p.name || p.label || p.text}</b>{' '}
            {a.sameSamples ? 'No separation in samples' : pairs(a.roots.map((x) => [x, q.value(x)]))}
          </div>
        )
      })}
    </div>
  )
}
export function Analysis(
  props: StudioProps & { side: boolean; dock: () => void; collapsed: boolean; toggle: () => void },
) {
  const { p, patch, selected: q, plots, select, go, side, dock, toggle, collapsed } = props
  const [tab, T] = useState(0),
    { xmin, xmax } = p.bounds
  const result = useInspection(p, q, tab === 1, !collapsed && tab < 2),
    a = result?.base
  const metrics =
    a && q
      ? ([
          ['Domain', q.domain || 'Not established', ArrowLeftRight],
          [
            'Sampled range',
            a.range ? `[${fmt(a.range[0])}, ${fmt(a.range[1])}]` : 'No finite values',
            ArrowUpDown,
          ],
          ['Roots ≈', list(a.roots), CircleDot],
          ['Y-intercept ≈', a.intercept === null ? 'Undefined' : `(0, ${fmt(a.intercept)})`, Axis3D],
          ['Local maxima', pairs(a.maxima), ArrowUpDown],
          ['Local minima', pairs(a.minima), ArrowUpDown],
          ['Continuity', a.gaps ? 'Possible gaps' : 'No gaps detected', ChartNoAxesCombined],
        ] as const)
      : []
  return (
    <div className={'analysis ' + (side ? 'side' : '')}>
      <div className="tabs">
        {[ChartNoAxesCombined, GitMerge, Braces, NotebookPen].map((I, i) => (
          <button
            key={i}
            className={tab === i ? 'chosen' : ''}
            title={['Analysis', 'Intersections', 'Symbolic', 'Notes'][i]}
            onClick={() => {
              T(i)
              if (collapsed) toggle()
            }}
          >
            <I size={16} />
            <span>{['Analysis', 'Intersections', 'Symbolic', 'Notes'][i]}</span>
          </button>
        ))}
        <div className="spacer" />
        {q && (
          <select
            aria-label="Analyze expression"
            className="which"
            value={q.id}
            style={{ color: q.color }}
            onChange={(e) => select(e.target.value)}
          >
            {plots.map((v) => (
              <option value={v.id} key={v.id}>
                {v.name || v.label || v.text || 'Expression'}
              </option>
            ))}
          </select>
        )}
        <Icon
          icon={side ? PanelBottom : PanelRight}
          label={side ? 'Dock below' : 'Dock right'}
          onClick={dock}
        />
        <Icon
          icon={collapsed ? ChevronUp : ChevronDown}
          label={collapsed ? 'Show analysis' : 'Collapse analysis'}
          onClick={toggle}
        />
      </div>
      {!collapsed && (
        <div className="analysisBody">
          {tab === 3 ? (
            <textarea
              placeholder="Write a project note…"
              value={p.notes}
              maxLength={50000}
              onChange={(e) => patch({ notes: e.target.value }, 'notes')}
            />
          ) : !q ? (
            <p>Add an expression to inspect it.</p>
          ) : q.kind !== 'cartesian' ? (
            <>
              <b>{q.description}</b>
              <Explanation q={q} />
              <p>{q.error}</p>
            </>
          ) : tab < 2 && !a ? (
            <p>
              {result === null ? 'Analysis unavailable. Try a simpler expression.' : 'Computing estimates…'}
            </p>
          ) : (
            <>
              {tab === 0 && (
                <>
                  <div className="metrics">
                    {metrics.map(([label, v, I]) => (
                      <div key={label}>
                        <small>
                          <I size={14} />
                          {label}
                        </small>
                        <div className="reading">{v}</div>
                      </div>
                    ))}
                  </div>
                  <div className="insight">
                    <strong>{q.description}</strong>
                    <Explanation q={q} />
                    <button className="link" onClick={() => go('calculus')}>
                      Explore in Calculus <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              )}
              {tab === 1 && <Intersections q={q} plots={plots} others={result?.others ?? []} />}
              {tab === 2 && (
                <div className="symbolic">
                  <FormulaResult plot={q} />
                </div>
              )}
              {tab !== 2 && (
                <small className="footnote">
                  Graph estimates over [{fmt(xmin)}, {fmt(xmax)}] · Sampling may miss features.
                </small>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
export function Table({ p, plots }: { p: StudioProps['p']; plots: Plot[] }) {
  const [step, S] = useState(1)
  const functions = plots.filter((q) => q.kind === 'cartesian' && q.visible)
  return (
    <div className="data">
      <div className="row">
        <h2>Numerical values</h2> x step
        <select value={step} onChange={(e) => S(+e.target.value)}>
          {[0.01, 0.1, 0.25, 0.5, 1, 2, 5, 10].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      <p>From the visible interval · up to 500 samples. A dash denotes an undefined or non-finite result.</p>
      <table>
        <thead>
          <tr>
            <th>x</th>
            {functions.map((q) => (
              <th key={q.id} style={{ color: q.color }}>
                <TeX tex={q.tex} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from(
            {
              length: Math.max(
                0,
                Math.min(500, Math.floor(p.bounds.xmax / step) - Math.ceil(p.bounds.xmin / step) + 1),
              ),
            },
            (_, i) => {
              const x = (Math.ceil(p.bounds.xmin / step) + i) * step
              return (
                <tr key={i}>
                  <td>{fmt(x)}</td>
                  {functions.map((q) => (
                    <td key={q.id}>{fmt(q.value(x), 7)}</td>
                  ))}
                </tr>
              )
            },
          )}
        </tbody>
      </table>
    </div>
  )
}

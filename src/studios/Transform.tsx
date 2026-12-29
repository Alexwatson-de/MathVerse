import { useState, useEffect, useMemo } from 'react'
import { terms, assemble, solve, type Term } from '../engine/transform'
import { format } from '../engine/parserFormat'
import { parsePlots } from '../engine/parser'
import { Graph } from '../ui/Graph'
import { Num, TeX, Slider } from '../ui/common'
import type { StudioProps } from '../ui/types'
import type { Plot } from '../engine/types'
import { colors, equation, fmt } from '../project'
import './lab.css'
export default function Transform(props: StudioProps) {
  const mode = [0, 1, 2].includes(Number(props.p.settings.transformMode))
    ? Number(props.p.settings.transformMode)
    : 0
  const M = (transformMode: number) => props.patch({ settings: { ...props.p.settings, transformMode } })
  const q =
    props.selected?.kind === 'cartesian' ? props.selected : props.plots.find((f) => f.kind === 'cartesian')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="labModes">
        {['Equation Surgery', 'What happens if…', 'Time Machine'].map((m, i) => (
          <button key={m} className={mode === i ? 'active' : ''} onClick={() => M(i)}>
            {m}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {mode === 2 ? (
          <Machine {...props} />
        ) : q?.expr ? (
          <Compare key={q.id + q.expr + mode} props={props} q={q} change={mode === 1} />
        ) : (
          <div className="labEmpty">
            <button className="primary" onClick={() => props.add('y = x^2 + 2x + 1')}>
              Add an editable function
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
function Compare({ props, q, change }: { props: StudioProps; q: Plot; change: boolean }) {
  const [orig] = useState(() => {
      try {
        return terms(q.expr!)
      } catch {
        return []
      }
    }),
    [parts, A] = useState(orig),
    [delta, D] = useState(false),
    [at, X] = useState(1),
    [scope, S] = useState(q.scope)
  if (!orig.length) return <p className="labEmpty">Select a non-piecewise Cartesian function.</p>
  const expr = assemble(parts),
    v = parsePlots([{ ...equation('y = ' + expr, 1), id: 'modified' }], change ? scope : q.scope)[0],
    diff = {
      ...v,
      label: 'Δ',
      id: 'difference',
      color: colors[2],
      value: (x: number) => v.value(x) - q.value(x),
    }
  const update = (i: number, t: Partial<Term>) => A(parts.map((p, k) => (k === i ? { ...p, ...t } : p)))
  return (
    <div className="lab">
      <div className="labStage">
        <Graph
          {...props}
          plots={delta ? [diff] : [{ ...q, visible: true }, v]}
          pin={false}
          select={() => {}}
          onPick={([x]) => X(x)}
        />
      </div>
      <div className="labPanel">
        <small>Original</small>
        <div style={{ color: q.color }}>
          <TeX tex={q.tex} />
        </div>
        <small>Variation</small>
        <div style={{ color: colors[1] }}>{v.error ?? <TeX tex={v.tex} />}</div>
        {change ? (
          <>
            {!q.params.length && (
              <p>
                Use a formula with parameters, like a sin(bx + c). The variation keeps a separate set of
                values.
              </p>
            )}
            {q.params.map((k) => (
              <div key={k}>
                <div className="row">
                  {k}
                  <Num
                    label={'Variation ' + k}
                    value={scope[k]}
                    set={(value) => S({ ...scope, [k]: value })}
                  />
                </div>
                <Slider
                  label={'Vary ' + k}
                  value={scope[k]}
                  set={(v) => S({ ...scope, [k]: v })}
                  step={0.05}
                  min={Math.min(-5, scope[k])}
                  max={Math.max(5, scope[k])}
                />
              </div>
            ))}
          </>
        ) : (
          <>
            {parts.map(({ tree, enabled, scale }, i) => (
              <div key={i} className="row">
                <input
                  type="checkbox"
                  aria-label={'Include term ' + (i + 1)}
                  checked={enabled}
                  onChange={() => update(i, { enabled: !enabled })}
                />
                <Num label={'Scale term ' + (i + 1)} value={scale} set={(scale) => update(i, { scale })} />
                <TeX tex={'\\times ' + format(tree)} />
                {tree.kind === 'binary' && (
                  <select
                    aria-label="Term operator"
                    value={tree.op}
                    onChange={(e) => update(i, { tree: { ...tree, op: e.target.value as typeof tree.op } })}
                  >
                    {['+', '-', '*', '/', '^'].map((op) => (
                      <option key={op}>{op}</option>
                    ))}
                  </select>
                )}
              </div>
            ))}
            <button className="primary" disabled={!!v.error} onClick={() => props.add(v.text)}>
              Add as new expression
            </button>
          </>
        )}
        <button
          onClick={() => {
            S(q.scope)
            A(orig)
          }}
        >
          Reset variation
        </button>
        <label>
          <input type="checkbox" checked={delta} onChange={() => D(!delta)} /> Difference only
        </label>
        <div className="row">
          At x = <Num label="Compare at x" value={at} set={X} />
        </div>
        <code>Δ ≈ {fmt(diff.value(at), 6)}</code>
        <p>
          Click the graph to compare heights. A positive difference puts the variation above the original; a
          zero marks equal heights.
        </p>
      </div>
    </div>
  )
}
function Machine({ p, patch }: StudioProps) {
  const text = String(p.settings.balance ?? '2x + 5 = 15')
  const result = useMemo(() => {
    try {
      return solve(text)
    } catch (e) {
      return (e as Error).message
    }
  }, [text])
  const [step, S] = useState(0),
    [play, P] = useState(false)
  const steps = typeof result === 'string' ? [] : result.steps,
    current = Math.min(step, steps.length - 1)
  useEffect(() => {
    if (play) {
      if (current >= steps.length - 1) {
        P(false)
        return
      }
      const t = setTimeout(() => S(current + 1), 1350)
      return () => clearTimeout(t)
    }
  }, [play, current, steps.length])
  return (
    <div className="lab">
      <div className="labStage balance">
        {typeof result !== 'string' && (
          <>
            <div className="transformStep" key={current}>
              <TeX tex={steps[current].tex} />
              <p>{steps[current].why}</p>
            </div>
            <svg viewBox="0 0 400 120" width="80%" style={{ maxWidth: 510 }}>
              <path d="M170 110L200 40L230 110Z" fill="var(--soft)" stroke={colors[0]} />
              <path d="M60 40H340" stroke={colors[0]} strokeWidth="4" />
              {[60, 340].map((x) => (
                <g key={x}>
                  <path d={`M${x - 40} 95l40 -55l40 55Z`} stroke="var(--dim)" fill="none" />
                  <text x={x} y="23" textAnchor="middle" fill="var(--text)">
                    {result.balance === undefined ? '' : `≈ ${fmt(result.balance)}`}
                  </text>
                </g>
              ))}
            </svg>
            <small>
              {result.balance === undefined ? 'Equality condition' : 'Check at the solution · original sides'}
            </small>
          </>
        )}
      </div>
      <div className="labPanel">
        <h2>Linear equations</h2>
        <input
          value={text}
          maxLength={150}
          aria-label="Solve equality"
          onChange={(e) => {
            patch({ settings: { ...p.settings, balance: e.target.value } }, 'balance')
            S(0)
            P(false)
          }}
        />
        {typeof result === 'string' ? (
          <p>{result}</p>
        ) : (
          <>
            {steps.map((s, i) => (
              <button
                key={i}
                className={current === i ? 'active' : ''}
                onClick={() => {
                  S(i)
                  P(false)
                }}
              >
                <TeX tex={s.tex} />
              </button>
            ))}
            <button
              className="primary"
              onClick={() => {
                if (current === steps.length - 1) S(0)
                P(!play)
              }}
            >
              {play ? 'Pause' : 'Play steps'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

import { useState, useRef, useEffect } from 'react'
import {
  Plus,
  MoreHorizontal,
  Eye,
  EyeOff,
  Trash2,
  Copy,
  Play,
  Pause,
  Settings2,
  ChevronDown,
  ChevronRight,
  Keyboard,
  PanelLeftClose,
  BookOpenText,
  RotateCcw,
  Clipboard,
  Check,
} from 'lucide-react'
import { suggest } from '../engine/commands'
import { Icon, Num, Slider, TeX, Modal } from './common'
import type { StudioProps } from './types'
import { param, colors, type Param, fmt } from '../project'
import type { Plot } from '../engine/types'
export const examples = [
  ['Parabola', 'y = ax^2 + bx + c'],
  ['Sine wave', 'y = sin(x)'],
  ['Circle', 'x^2 + y^2 = 16'],
  ['Inequality', 'y > 0.3x^2 - 3'],
  ['Parametric', 'x = 3cos(t), y = 2sin(2t)'],
  ['Polar rose', 'r = 4cos(3theta)'],
  ['Piecewise', 'f(x) = {x^2 when x >= 0, -x when x < 0}'],
  ['Vector field', 'field(-y,x)'],
  ['Scatter', '[(-2,1),(1,2),(2,4)]'],
  ['Movable point', '(2,3)'],
  ['Surface', 'z = sin(x)*cos(y)'],
  ['Integral', 'integral(x^2, x)'],
  ['Limit', 'lim(x -> 2) (x^2-4)/(x-2)'],
  ['Solve', '2x + 5 = 15'],
  ['Matrix', 'A = [[2,1],[0,1]]'],
  ['ODE', 'dy/dx = 2x'],
  ['Volume', 'Find the volume of a sphere with radius 5.'],
]
const palette = [
  ['x²', '^2'],
  ['xⁿ', '^'],
  ['√', 'sqrt()'],
  ['a/b', '()/()'],
  ['|x|', 'abs()'],
  ['π', 'pi'],
  ['θ', 'theta'],
  ['( )', '()'],
  ['sin', 'sin()'],
  ['cos', 'cos()'],
  ['tan', 'tan()'],
  ['exp', 'exp()'],
  ['log', 'log()'],
  ['ln', 'ln()'],
  ['≤', '<='],
  ['≥', '>='],
]
export function Editor(
  props: StudioProps & { close: () => void; editing: string; setEditing: (id: string) => void },
) {
  const { p, plots, selected, select, patch, edit, add, go, notify, editing, setEditing, close } = props
  const [more, setMore] = useState(''),
    [keys, K] = useState(false),
    [examplesOpen, E] = useState(false),
    [fold, F] = useState(false),
    [playing, P] = useState(''),
    [config, C] = useState('')
  const input = useRef<HTMLInputElement>(null),
    prev = useRef(p.params),
    active = plots.find((q) => q.id === more),
    params = [...new Set(plots.flatMap((q) => q.params))]
  prev.current = p.params
  function update(k: string, v: Param) {
    patch({ params: { ...prev.current, [k]: v } }, 'param' + k)
  }
  useEffect(() => {
    if (!playing) return
    let dir = prev.current[playing]?.reverse ? -1 : 1
    const id = setInterval(() => {
      const par = prev.current[playing] ?? param()
      if (par.value >= par.max) dir = -1
      else if (par.value <= par.min) dir = 1
      const value = Math.max(par.min, Math.min(par.max, Number((par.value + dir * par.step).toPrecision(14))))
      update(playing, { ...par, value })
    }, 70)
    return () => clearInterval(id)
  }, [playing])
  useEffect(() => {
    if (playing && !params.includes(playing)) P('')
  }, [params.join(',')])
  useEffect(() => {
    if (editing && input.current) {
      input.current.focus()
      input.current.scrollIntoView({ block: 'nearest' })
    }
  }, [editing])
  function insert(s: string) {
    let el = input.current
    const target = plots.find((q) => q.id === editing) ?? selected
    if (!target) {
      add(s)
      return
    }
    let start = el?.selectionStart ?? target.text.length,
      end = el?.selectionEnd ?? start
    edit(target.id, { text: target.text.slice(0, start) + s + target.text.slice(end) })
    setEditing(target.id)
    requestAnimationFrame(() => {
      let at = start + (s.includes('(') ? s.indexOf('(') + 1 : s.length)
      input.current?.focus()
      input.current?.setSelectionRange(at, at)
    })
  }
  function field(q: Plot) {
    const open = editing === q.id,
      suggestion = q.error || q.kind === 'implicit' ? suggest(q) : undefined
    const word = open ? q.text.match(/[a-z]+$/)?.[0] : ''
    const completions =
      word && word.length > 1
        ? ['sin', 'cos', 'tan', 'sqrt', 'log', 'exp', 'abs', 'asin', 'acos', 'atan', 'floor', 'ceil'].filter(
            (k) => k.startsWith(word),
          )
        : []
    return (
      <div
        key={q.id}
        className={`eqRow ${q.id === selected?.id ? 'selected' : ''} ${q.error && q.text && !suggestion ? 'error' : ''}`}
        style={{ '--color': q.color } as React.CSSProperties}
        onClick={() => select(q.id)}
      >
        <div className="eqHead">
          <button
            className={'swatch ' + (q.visible ? '' : 'off')}
            style={{ color: q.color }}
            title="Expression color and options"
            aria-label={'Options for ' + q.text}
            onClick={() => setMore(q.id)}
          >
            <svg width="18" height="14" viewBox="0 0 18 14">
              <path
                d="M1,8 Q5,-3 9,7 T17,6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <div className="eqMain">
            {(q.name || q.group) && <small>{[q.group, q.name].filter(Boolean).join(' / ')}</small>}
            {open ? (
              <input
                aria-label="Edit expression"
                ref={input}
                maxLength={1000}
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                value={q.text}
                placeholder="y = x²"
                onBlur={() => setEditing('')}
                onChange={(e) => edit(q.id, { text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault()
                    e.currentTarget.blur()
                    if (e.shiftKey) add('')
                  }
                  if (e.key === '(') {
                    e.preventDefault()
                    insert('()')
                  }
                  if (e.key === ')' && q.text[e.currentTarget.selectionStart ?? 0] === ')') {
                    e.preventDefault()
                    const pos = e.currentTarget.selectionStart! + 1
                    e.currentTarget.setSelectionRange(pos, pos)
                  }
                }}
              />
            ) : (
              <button
                title={q.text || 'Enter a formula'}
                aria-label={'Edit ' + (q.text || 'new expression')}
                className={'eqText ' + (!q.visible ? 'muted' : '')}
                onClick={() => setEditing(q.id)}
              >
                {q.tex && !q.error ? <TeX tex={q.tex} /> : q.text || 'Enter a formula…'}
              </button>
            )}
          </div>
          <Icon
            icon={q.visible ? Eye : EyeOff}
            label={q.visible ? 'Hide expression' : 'Show expression'}
            size={16}
            onClick={() => edit(q.id, { visible: !q.visible })}
          />
          <Icon icon={MoreHorizontal} label="Expression options" onClick={() => setMore(q.id)} />
        </div>
        {open && q.tex && !q.error && (
          <div className="preview">
            <TeX tex={q.tex} />
          </div>
        )}
        {completions.length > 0 && (
          <div className="row">
            {completions.map((fn) => (
              <button
                key={fn}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(fn.slice(word!.length) + '()')}
              >
                {fn}( )
              </button>
            ))}
          </div>
        )}
        {suggestion && (
          <button
            className="link"
            onClick={() => {
              patch({
                settings: { ...p.settings, ...suggestion.settings },
                equations: p.equations.map((row) =>
                  row.id === q.id ? { ...row, text: suggestion.replace ?? row.text, visible: true } : row,
                ),
              })
              select(q.id)
              go(suggestion.mode)
            }}
          >
            {suggestion.label} →
          </button>
        )}
        {q.text && q.error && !suggestion && <small className="warning">{q.error}</small>}
        {q.kind === 'surface' && (
          <button className="link" onClick={() => go('3d')}>
            Open surface in 3D →
          </button>
        )}
      </div>
    )
  }
  const saveCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify('Copied to clipboard')
    } catch {
      notify('Clipboard unavailable')
    }
    setMore('')
  }
  return (
    <div className="editor">
      <div className="panelTitle">
        <h2>Expressions</h2>
        <div className="spacer" />
        <Icon icon={BookOpenText} label="Expression examples" onClick={() => E(true)} />
        <Icon icon={PanelLeftClose} label="Hide expressions" onClick={close} />
      </div>
      <div className="scroll">
        <div className="eqList">
          {plots.map(field)}
          <button className="addEq" onClick={() => add('')}>
            <Plus size={16} />
            Add expression
          </button>
        </div>
        {!!params.length && (
          <div className="parameters">
            <div className="sectionTitle">
              <button onClick={() => F(!fold)}>{fold ? <ChevronRight /> : <ChevronDown />}Parameters</button>
              <div className="spacer" />
              <Icon
                icon={RotateCcw}
                label="Reset parameters"
                size={15}
                onClick={() => {
                  P('')
                  patch({ params: {} })
                }}
              />
            </div>
            {!fold &&
              params.map((k) => {
                const v = p.params[k] ?? param()
                return (
                  <div key={k} className="parameter">
                    <div className="row">
                      <TeX tex={k} />
                      <span className="equals">=</span>
                      <Num
                        value={v.value}
                        label={k + ' value'}
                        set={(value) =>
                          update(k, { ...v, value, min: Math.min(v.min, value), max: Math.max(v.max, value) })
                        }
                      />
                      <div className="spacer" />
                      <Icon icon={Settings2} size={16} label={'Configure ' + k} onClick={() => C(k)} />
                      <Icon
                        icon={playing === k ? Pause : Play}
                        size={14}
                        label={(playing === k ? 'Pause ' : 'Animate ') + k}
                        active={playing === k}
                        className="play"
                        onClick={() => P(playing === k ? '' : k)}
                      />
                    </div>
                    <Slider label={k + ' slider'} {...v} set={(value) => update(k, { ...v, value })} />
                    <div className="endpoints">
                      <span>{fmt(v.min)}</span>
                      <span>{fmt(v.max)}</span>
                    </div>
                  </div>
                )
              })}
          </div>
        )}
      </div>
      {keys && (
        <div className="palette" onMouseDown={(e) => e.preventDefault()}>
          {palette.map(([title, s]) => (
            <button key={title} onClick={() => insert(s)}>
              {title}
            </button>
          ))}
        </div>
      )}
      <button className="keyboard" onMouseDown={(e) => e.preventDefault()} onClick={() => K(!keys)}>
        <Keyboard size={18} /> Math keyboard <div className="spacer" />
        <ChevronDown size={15} style={{ transform: keys ? '' : 'rotate(180deg)' }} />
      </button>
      {config && (
        <Configure
          close={() => C('')}
          name={config}
          v={p.params[config] ?? param()}
          update={(v) => update(config, v)}
        />
      )}
      {examplesOpen && (
        <Modal title="Add an example" close={() => E(false)}>
          <p>
            Use radians and ^ for powers. Reference earlier named functions with f(x). Drag a curve to trace
            it.
          </p>
          {examples.map(([name, text]) => (
            <button
              className="listItem"
              key={name}
              onClick={() => {
                add(text)
                E(false)
              }}
            >
              <b>{name}</b>
              <code>{text}</code>
            </button>
          ))}
        </Modal>
      )}
      {active && (
        <Modal title="Expression options" close={() => setMore('')}>
          <div className="row">
            {colors.map((color) => (
              <button
                title={color}
                key={color}
                className="color"
                style={{ background: color }}
                onClick={() => edit(active.id, { color })}
              >
                {active.color === color && <Check size={16} />}
              </button>
            ))}
            <input
              type="color"
              aria-label="Custom color"
              value={active.color}
              onChange={(e) => edit(active.id, { color: e.target.value })}
            />
          </div>
          <div className="formGrid">
            <label>
              Display name
              <input
                value={active.name}
                maxLength={100}
                onChange={(e) => edit(active.id, { name: e.target.value })}
              />
            </label>
            <label>
              Group
              <input
                value={active.group}
                maxLength={100}
                onChange={(e) => edit(active.id, { group: e.target.value })}
              />
            </label>
          </div>
          {active.group && (
            <button
              className="listItem"
              onClick={() =>
                patch({
                  equations: p.equations.map((q) =>
                    q.group === active.group ? { ...q, visible: !active.visible } : q,
                  ),
                })
              }
            >
              {active.visible ? 'Hide' : 'Show'} group · {active.group}
            </button>
          )}
          <button
            className="listItem"
            onClick={() => {
              setMore('')
              add(active.text.replace(/^\s*\w+\(x\)\s*=/, 'y ='))
            }}
          >
            <Copy />
            Duplicate expression
          </button>
          <button className="listItem" onClick={() => saveCopy(active.text)}>
            <Clipboard />
            Copy text
          </button>
          {!active.error && (
            <button className="listItem" onClick={() => saveCopy(active.tex)}>
              <Clipboard />
              Copy LaTeX
            </button>
          )}
          <button
            className="listItem danger"
            onClick={() => {
              setMore('')
              patch({ equations: p.equations.filter((q) => q.id !== active.id) })
            }}
          >
            <Trash2 />
            Delete expression
          </button>
        </Modal>
      )}
    </div>
  )
}
function Configure({
  name,
  v,
  update,
  close,
}: {
  name: string
  v: Param
  update: (v: Param) => void
  close: () => void
}) {
  const [s, S] = useState(v)
  return (
    <Modal title={'Parameter · ' + name} close={close}>
      <div className="formGrid">
        {(['min', 'max', 'step'] as const).map((k) => (
          <label key={k}>
            {k}
            <input
              type="number"
              defaultValue={s[k]}
              onChange={(e) => S({ ...s, [k]: e.target.valueAsNumber })}
            />
          </label>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={s.reverse} onChange={() => S({ ...s, reverse: !s.reverse })} />
        Start in reverse
      </label>
      <button
        className="primary"
        disabled={!(s.max > s.min && s.step > 0 && s.step <= s.max - s.min && s.max <= 1e8 && s.min >= -1e8)}
        onClick={() => {
          update({ ...s, value: Math.max(s.min, Math.min(s.max, s.value)) })
          close()
        }}
      >
        Apply range
      </button>
    </Modal>
  )
}

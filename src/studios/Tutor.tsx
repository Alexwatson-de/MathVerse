import { useState, useRef, useEffect } from 'react'
import { Sparkles, ShieldCheck } from 'lucide-react'
import type { StudioProps } from '../ui/types'
import { Explanation, FormulaResult } from '../ui/Analysis'
import { TeX } from '../ui/common'
import { askLocal, contextFor } from '../engine/tutor'
import './lab.css'
export default function Tutor({ plots, selected: q, p, select, go }: StudioProps) {
  const [level, L] = useState('School'),
    [host, H] = useState(localStorage.mvHost || 'http://localhost:11434'),
    [model, M] = useState(localStorage.mvModel || ''),
    [prompt, Q] = useState('Why does this graph behave this way?'),
    [answer, A] = useState(''),
    [error, E] = useState(''),
    [busy, B] = useState(false),
    abort = useRef<AbortController | null>(null),
    ctx = contextFor(q, p.bounds.xmin, p.bounds.xmax)
  useEffect(() => {
    A('')
    E('')
    return () => abort.current?.abort()
  }, [ctx])
  async function ask() {
    B(true)
    E('')
    A('')
    const c = new AbortController()
    abort.current = c
    const timer = setTimeout(() => c.abort(), 90000)
    try {
      const reply = await askLocal(host, model, level, ctx, prompt, c.signal)
      if (!c.signal.aborted) {
        A(reply)
        localStorage.mvHost = host
        localStorage.mvModel = model
      }
    } catch (e) {
      E(
        c.signal.aborted
          ? 'Request stopped.'
          : e instanceof TypeError
            ? 'Local model unavailable. Start Ollama and allow this local app origin, or use the built-in tools without AI.'
            : (e as Error).message,
      )
    } finally {
      clearTimeout(timer)
      B(false)
    }
  }
  return (
    <div className="lab">
      <div className="tutorMain">
        <h2>
          <Sparkles size={18} />
          Ask MathVerse
        </h2>
        <p>
          Explore the selected expression using the built-in engine, or request an explanation from a model
          running on this computer.
        </p>
        {q && !q.error && (
          <>
            <div className="tutorEq" style={{ color: q.color }}>
              <TeX tex={q.tex} />
            </div>
            <h3>{q.description} · Built-in guide</h3>
            <Explanation q={q} />
            {q.kind === 'cartesian' && (
              <>
                <div className="labFormulas">
                  <FormulaResult plot={q} />
                </div>
                <button className="link" onClick={() => go('calculus')}>
                  Explore in Calculus →
                </button>
              </>
            )}
          </>
        )}
        <h3>Ask your local model</h3>
        <textarea
          aria-label="Question"
          rows={4}
          value={prompt}
          maxLength={1500}
          onChange={(e) => Q(e.target.value)}
        />
        <div className="row">
          <select aria-label="Explanation level" value={level} onChange={(e) => L(e.target.value)}>
            {['Beginner', 'School', 'Undergraduate', 'Advanced'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <div className="spacer" />
          <button
            className="primary"
            disabled={!prompt.trim()}
            onClick={() => (busy ? abort.current?.abort() : ask())}
          >
            {busy ? 'Cancel request' : 'Send to local model'}
          </button>
        </div>
        {error && <p className="warning">{error}</p>}
        {answer && (
          <>
            <h3>AI interpretation · not verified</h3>
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{answer}</p>
          </>
        )}
      </div>
      <div className="labPanel">
        <h2>
          <ShieldCheck size={18} />
          Local only
        </h2>
        <small>Current expression</small>
        <select value={q?.id} aria-label="Tutor context" onChange={(e) => select(e.target.value)}>
          {plots.map((s) => (
            <option value={s.id} key={s.id}>
              {s.text}
            </option>
          ))}
        </select>
        <small>Ollama origin</small>
        <input aria-label="Ollama origin" value={host} onChange={(e) => H(e.target.value)} />
        <small>Installed model</small>
        <input
          aria-label="Installed model"
          value={model}
          placeholder="e.g. qwen3:4b"
          onChange={(e) => M(e.target.value)}
        />
        <p>
          Only the question, level and context below are sent, and only when you press Send. Use a trusted
          offline model. Replies never edit the project.
        </p>
        <details>
          <summary>Review context</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{ctx}</pre>
        </details>
      </div>
    </div>
  )
}

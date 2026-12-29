import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Bookmark, CircleCheck, Lightbulb } from 'lucide-react'
import type { StudioProps } from '../ui/types'
import { TeX } from '../ui/common'
import { grade, lessons, type Lesson } from './libraryData'
import './library.css'

function Practice({ lesson, pass, next }: { lesson: Lesson; pass: () => void; next?: () => void }) {
  const [question, answer, hint, solution] = lesson.practice
  const [input, setInput] = useState('')
  const [show, reveal] = useState(false)
  const [status, setStatus] = useState<ReturnType<typeof grade>>()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const result = grade(input, answer)
        setStatus(result)
        if (result === 'correct') pass()
      }}
    >
      <small>Practice</small>
      <p>{question}</p>
      <div className="row">
        <input
          aria-label="Your answer"
          maxLength={50}
          placeholder="Number or fraction"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setStatus(undefined)
          }}
        />
        <button className="primary">Check answer</button>
        <button type="button" aria-expanded={show} onClick={() => reveal(!show)}>
          <Lightbulb size={16} />
          Hint
        </button>
      </div>
      {show && <p>{hint}</p>}
      <div role="status">
        {status === 'invalid' && <p>Enter a number like −2, 0.5 or 1/2.</p>}
        {status === 'retry' && <p>Not quite. {show ? 'Try again using the hint.' : hint}</p>}
        {status === 'correct' && (
          <p>
            <b>Correct!</b> {solution}{' '}
            {next && (
              <button type="button" onClick={next}>
                Next lesson →
              </button>
            )}
          </p>
        )}
      </div>
    </form>
  )
}

const topics = [...new Set(lessons.map((l) => l.topic))]
export default function Library({
  mode,
  p,
  patch,
  add,
  go,
  edit,
  select,
  notify,
}: StudioProps & { mode: string }) {
  const learn = mode === 'library'
  const done = (l: Lesson) => p.settings['library_' + l.id] === true
  const marked = (l: Lesson) => p.marks.includes(l.id)
  const [id, choose] = useState(() => (learn ? lessons.find((l) => !done(l))?.id : undefined))
  const [query, search] = useState('')
  const [topic, filter] = useState('')
  const [saved, toggle] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = (l: Lesson) => Number(l.title.toLowerCase().includes(term))
  const list = lessons
    .filter(
      (l) =>
        (!saved || marked(l)) &&
        (!topic || topic === l.topic) &&
        [l.id, l.title, l.topic, l.symbols, l.tex, l.when, l.why, l.goal, l.example, l.practice[0]]
          .join(' ')
          .toLowerCase()
          .includes(term),
    )
    .sort((a, b) => matches(b) - matches(a))
  const item = list.find((l) => l.id === id) ?? list[0]
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [item, topic, saved, query])
  function open(key?: string) {
    search('')
    filter('')
    toggle(false)
    choose(key)
  }
  function bookmark() {
    if (!marked(item) && p.marks.length >= 200) return notify('Bookmark limit reached.')
    patch({ marks: marked(item) ? p.marks.filter((m) => m !== item.id) : [...p.marks, item.id] })
  }
  const demo = item?.demo
  const graph = demo?.includes('=')
  function launch() {
    if (!graph) return go(demo)
    const existing = p.equations.find((e) => e.text.replace(/\s/g, '') === demo)
    if (existing) {
      if (!existing.visible) edit(existing.id, { visible: true })
      select(existing.id)
    } else {
      if (p.equations.length >= 32) return notify('Free an expression slot to graph this example.')
      add(demo)
    }
    go('graph')
  }
  const count = lessons.filter(done).length
  const next = list.find((l) => l !== item && !done(l))
  return (
    <div className="library">
      <section>
        <div className="row">
          <b>{learn ? `${count} / ${lessons.length} lessons complete` : `${list.length} formulas`}</b>
          {learn && <progress max={lessons.length} value={count} aria-label="Lesson progress" />}
        </div>
        <input
          type="search"
          aria-label="Search library"
          placeholder="Search topics, symbols, uses…"
          value={query}
          onChange={(e) => {
            choose(undefined)
            search(e.target.value)
          }}
        />
        <div className="row">
          <select aria-label="Topic" value={topic} onChange={(e) => filter(e.target.value)}>
            <option value="">All topics</option>
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button aria-pressed={saved} onClick={() => toggle(!saved)}>
            <Bookmark size={15} />
            Saved
          </button>
        </div>
        <div className="libraryIndex">
          {list.map((l) => (
            <button
              key={l.id}
              ref={l === item ? active : null}
              aria-current={l === item}
              onClick={() => choose(l.id)}
            >
              <small>
                {l.topic} {marked(l) && <Bookmark size={12} fill="currentColor" />}
              </small>
              {l.title}
              {learn && done(l) && <CircleCheck aria-label="Completed" size={16} />}
            </button>
          ))}
        </div>
      </section>
      {!item ? (
        <article>
          No matches. <button onClick={() => open()}>Clear filters</button>
        </article>
      ) : (
        <article key={item.id + mode}>
          <div className="row">
            <small>{item.topic}</small>
            <div className="spacer" />
            <button aria-pressed={marked(item)} onClick={bookmark}>
              <Bookmark size={16} fill={marked(item) ? 'currentColor' : 'none'} />
              {marked(item) ? 'Bookmarked' : 'Bookmark'}
            </button>
          </div>
          <h2>{item.title}</h2>
          <p>
            <b>{learn ? 'Goal' : 'Application'} · </b>
            {item.goal}
          </p>
          <div className="libraryMath">
            <TeX tex={'\\displaystyle ' + item.tex} />
          </div>
          <p>
            <b>Symbols · </b>
            {item.symbols}
          </p>
          <p>
            <b>Conditions · </b>
            {item.when}
          </p>
          <h3>Why it works</h3>
          <p>{item.why}</p>
          <div className="row">
            <h3>Worked example</h3>
            <div className="spacer" />
            <button className="link" title={demo} onClick={launch}>
              {graph
                ? 'Graph example'
                : 'Open ' + (demo === 'ode' ? 'ODE' : demo === 'linear' ? 'linear algebra' : demo)}
              <ArrowUpRight size={15} />
            </button>
          </div>
          <div className="libraryExample">
            <TeX tex={item.example} />
          </div>
          {learn && (
            <Practice
              lesson={item}
              pass={() => {
                if (!done(item)) patch({ settings: { ...p.settings, ['library_' + item.id]: true } })
              }}
              next={next && (() => choose(next.id))}
            />
          )}
          <div className="row">
            <small>Related</small>
            {lessons
              .filter((l) => l.id === item.related || l.related === item.id)
              .map((l) => (
                <button key={l.id} onClick={() => open(l.id)}>
                  {l.title}
                </button>
              ))}
          </div>
        </article>
      )}
    </div>
  )
}

import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useMemo, useRef, useState, Suspense, type ReactNode } from 'react'
import {
  ChartSpline,
  House,
  FolderOpen,
  BookOpen,
  Settings,
  Undo2,
  Redo2,
  Save,
  ChevronDown,
  CloudCheck,
  Download,
  Upload,
  Sparkles,
  Presentation,
  PanelLeftOpen,
  Maximize,
  Minimize,
  Table2,
  Columns2,
  Check,
  Menu,
  X,
  Folder,
  Copy,
  Plus,
  History,
  ArrowUpRight,
  Command,
  Keyboard,
  SquareFunction,
  Rotate3d,
} from 'lucide-react'
import { Icon, Modal, Resize } from './ui/common'
import { Editor, examples } from './ui/Editor'
import { Graph } from './ui/Graph'
import { Analysis, Table } from './ui/Analysis'
import { exportFile } from './ui/export'
import { parsePlots } from './engine/parser'
import { clamp } from './engine/plot'
import { useDocument, uid, fresh, projects, schema, equation, csvPoints, type Project } from './project'
import type { StudioProps } from './ui/types'
import { studios, Studio } from './studios'
import '@fontsource-variable/inter/index.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import 'katex/dist/katex.min.css'
import './style.css'
const modes: import('./studios').StudioInfo[] = [
  { id: 'graph', name: 'Mathematical Canvas', icon: ChartSpline },
  ...studios,
]
function App() {
  const doc = useDocument(),
    { p, patch, undo } = doc
  const [mode, Mode] = useState(() => {
      if (/(^|[#&])concept=/.test(location.hash)) return 'explorer'
      const saved = localStorage.getItem('mv-mode')
      return saved && modes.some((m) => m.id === saved) ? saved : 'explorer'
    }),
    [dialog, D] = useState(''),
    [editing, E] = useState(''),
    [selectedId, select] = useState(''),
    [message, M] = useState(''),
    [rail, R] = useState(false),
    [left, L] = useState(window.innerWidth > 720),
    [side, S] = useState(false),
    [collapsed, C] = useState(false),
    [full, F] = useState(false),
    [present, P] = useState(false),
    [width, W] = useState(320),
    [height, H] = useState(144),
    [sw, SW] = useState(310),
    [theme, A] = useState(localStorage.getItem('mv-theme') || 'dark'),
    [search, Q] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined),
    file = useRef<HTMLInputElement>(null)
  const notify = useCallback((s: string) => {
    M(s)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => M(''), 3200)
  }, [])
  const plots = useMemo(
    () => parsePlots(p.equations, Object.fromEntries(Object.entries(p.params).map(([k, v]) => [k, v.value]))),
    [p.equations, p.params],
  )
  const selected = plots.find((q) => q.id === selectedId) ?? plots[0]
  const active = modes.find((m) => m.id === mode)
  useEffect(() => {
    localStorage.setItem('mv-mode', mode)
    // A concept deep link belongs to the Explorer; drop it elsewhere so reload keeps the chosen workspace.
    if (mode !== 'explorer' && /(^|[#&])concept=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search)
  }, [mode])
  function go(id: string) {
    D('')
    R(false)
    if (['projects', 'settings', 'home', 'export', 'history', 'help'].includes(id)) {
      D(id)
      Q('')
      return
    }
    Mode(id)
    F(false)
    P(false)
  }
  function open(q: Project) {
    if (!doc.open(q)) return notify('Export your unsaved work before switching projects.')
    select('')
    E('')
    go('graph')
    L(true)
  }
  function add(text: string) {
    if (p.equations.length >= 32) return notify('This document supports 32 expressions.')
    const q = equation(text, p.equations.length)
    patch({ equations: [...p.equations, q] })
    select(q.id)
    if (!text) {
      E(q.id)
      L(true)
      F(false)
      P(false)
      Mode('graph')
    } else if (text.startsWith('z =')) {
      go('3d')
    } else notify('Added to Expressions')
  }
  const props: StudioProps = {
    p,
    plots,
    patch,
    selected,
    select,
    notify,
    add,
    go,
    edit: (id, changes) =>
      patch(
        { equations: p.equations.map((q) => (q.id === id ? { ...q, ...changes } : q)) },
        'text' in changes ? 'edit' + id : undefined,
      ),
  }
  function save() {
    if (doc.store(true)) notify('Version saved on this device')
    else notify('Could not save. Export a JSON copy.')
  }
  useEffect(() => {
    document.title = `${p.name} · MathVerse`
    document.documentElement.dataset.theme = theme
    localStorage.setItem('mv-theme', theme)
  }, [p.name, theme])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !dialog) {
        R(false)
        P(false)
        F(false)
      }
      if ((e.metaKey || e.ctrlKey) && !dialog) {
        const k = e.key.toLowerCase()
        if (['z', 's', 'k', 'e'].includes(k)) {
          e.preventDefault()
          if (k === 'z') undo(e.shiftKey)
          if (k === 's') save()
          if (k === 'k') R((v) => !v)
          if (k === 'e') add('')
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const sidebar = left && !full && !present && !active?.standalone,
    analyze = !full && !present && ['graph', 'split'].includes(mode),
    close = () => D('')
  const nav = (id: string, name: string, I: typeof House) => (
    <button
      key={id}
      className={'nav ' + (id === mode ? 'current' : '')}
      aria-label={name}
      title={name}
      onClick={() => go(id)}
    >
      <I size={20} />
      {rail && <span>{name}</span>}
    </button>
  )
  const tab = (id: string, name: string, I: typeof House) => (
    <button key={id} className={mode === id ? 'chosen' : ''} onClick={() => go(id)}>
      <I size={16} />
      {name}
    </button>
  )
  let content: ReactNode =
    mode === 'graph' ? (
      <Graph key={p.id} {...props} />
    ) : mode === 'table' ? (
      <Table {...props} />
    ) : mode === 'split' ? (
      <div className="split">
        {plots
          .filter((q) => q.visible && !['invalid', 'surface'].includes(q.kind))
          .map((q) => (
            <div className="splitCell" key={q.id}>
              <b style={{ color: q.color }}>{q.name || q.text}</b>
              <Graph {...props} plots={[q]} selected={q} pin={false} compact />
            </div>
          ))}
        {!plots.some((q) => q.visible && q.kind !== 'invalid' && q.kind !== 'surface') && (
          <p>Add a visible 2D expression.</p>
        )}
      </div>
    ) : (
      <Studio mode={mode} {...props} />
    )
  return (
    <div className={'app ' + (present ? 'present' : '')}>
      {!present && (
        <header className="top">
          <button className="brand" onClick={() => go('home')}>
            <img src="./mark.svg" alt="" />
            MathVerse
          </button>
          <i />
          <button className="projectName" onClick={() => D('project')}>
            <Folder size={17} />
            <span>{p.name || 'Untitled'}</span>
            <ChevronDown size={14} />
          </button>
          <button className="saved" title="Save version" onClick={save}>
            <CloudCheck size={16} />
            <span>{doc.status}</span>
          </button>
          <div className="spacer" />
          <Icon icon={Undo2} label="Undo" disabled={!doc.canUndo} onClick={() => undo()} />
          <Icon icon={Redo2} label="Redo" disabled={!doc.canRedo} onClick={() => undo(true)} />
          <i />
          <Icon icon={Save} label="Save project version" onClick={save} />
          <Icon icon={Upload} label="Import project or CSV" onClick={() => file.current?.click()} />
          <button className="action" onClick={() => D('export')}>
            <Download size={16} />
            Export
            <ChevronDown size={13} />
          </button>
          <i />
          <Icon icon={Presentation} label="Presentation mode" onClick={() => P(true)} />
          <Icon icon={Settings} label="Settings" onClick={() => D('settings')} />
          {studios.some((m) => m.id === 'tutor') && (
            <button className="tutor" onClick={() => go('tutor')}>
              <Sparkles size={16} />
              Ask Tutor
            </button>
          )}
        </header>
      )}
      <input
        hidden
        type="file"
        ref={file}
        accept=".json,.csv"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            if (f.size > 1000000) throw Error('File exceeds 1 MB.')
            const data = await f.text()
            if (f.name.toLowerCase().endsWith('.csv')) {
              const pts = csvPoints(data)
              add('[' + pts.map((pt) => `(${pt.join(',')})`).join(',') + ']')
              go('graph')
            } else {
              const q = schema.parse(JSON.parse(data))
              open({ ...q, id: uid() })
              notify('Imported a new project copy')
            }
          } catch (err) {
            notify('Could not import. Check the MathVerse JSON or two-column CSV format.')
          }
        }}
      />
      <div className="body">
        {!present && (
          <div className="railSpace">
            {rail && <div className="scrim" onClick={() => R(false)} />}
            <nav className={rail ? 'open' : ''}>
              <Icon icon={rail ? X : Menu} label="All workspaces" onClick={() => R(!rail)} size={19} />
              {nav('home', 'Home', House)}
              <hr />
              <div className="navScroll">
                {modes.filter((m) => !m.sub).map((m) => nav(m.id, m.name, m.icon))}
              </div>
              <div className="spacer" />
              <hr />
              {nav('projects', 'My Projects', FolderOpen)}
              {nav('help', 'Help and shortcuts', BookOpen)}
            </nav>
          </div>
        )}
        {sidebar && (
          <aside style={{ width }}>
            <Editor {...props} key={p.id} close={() => L(false)} editing={editing} setEditing={E} />
            <Resize change={(n) => W((w) => clamp(w + n, 255, 500))} />
          </aside>
        )}
        <main>
          {!present && mode !== 'explorer' && (
            <div className="workbar">
              {!sidebar && !active?.standalone && (
                <Icon
                  label="Show expressions"
                  icon={PanelLeftOpen}
                  onClick={() => {
                    F(false)
                    L(true)
                  }}
                />
              )}
              {active && !['graph', '3d'].includes(mode) ? (
                <>
                  <h2>
                    <active.icon size={18} />
                    {active.name}
                  </h2>
                  <button className="return" onClick={() => go('graph')}>
                    <ChartSpline size={15} />
                    Canvas
                  </button>
                </>
              ) : (
                <div className="tabs">
                  {tab('graph', '2D Graph', ChartSpline)}
                  {studios.filter((m) => m.id === '3d').map((m) => tab(m.id, '3D View', m.icon))}
                  {tab('table', 'Table', Table2)}
                </div>
              )}
              <div className="spacer" />
              {['graph', 'split'].includes(mode) && (
                <Icon
                  icon={Columns2}
                  label="Compare in separate graphs"
                  active={mode === 'split'}
                  onClick={() => go(mode === 'split' ? 'graph' : 'split')}
                />
              )}
              <Icon
                icon={full ? Minimize : Maximize}
                label={full ? 'Restore panels' : 'Focus workspace'}
                onClick={() => F(!full)}
              />
            </div>
          )}
          <div className={'viewport ' + (side && !collapsed ? 'side' : '')}>
            <div className="content">
              <Suspense fallback={<p className="loading">Opening workspace…</p>}>{content}</Suspense>
            </div>
            {analyze && (
              <div
                className="inspector"
                style={side && !collapsed ? { width: sw } : { height: collapsed ? 46 : height }}
              >
                {!collapsed && (
                  <Resize
                    vertical={!side}
                    change={(n) =>
                      side
                        ? SW((w) => clamp(w - n, 270, 500))
                        : H((h) => clamp(h - n, 125, window.innerHeight * 0.54))
                    }
                  />
                )}
                <Analysis
                  {...props}
                  side={side && !collapsed}
                  dock={() => {
                    S(!side)
                    C(false)
                  }}
                  collapsed={collapsed}
                  toggle={() => C(!collapsed)}
                />
              </div>
            )}
          </div>
        </main>
      </div>
      {present && (
        <button className="exit" onClick={() => P(false)}>
          Exit presentation · Esc
        </button>
      )}
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {dialog === 'project' && (
        <Modal title="Project" close={close}>
          <label>
            Project name
            <input
              autoFocus
              value={p.name}
              maxLength={100}
              onChange={(e) => patch({ name: e.target.value }, 'name')}
              onKeyDown={(e) => e.key === 'Enter' && close()}
            />
          </label>
          <button className="listItem" onClick={() => open(fresh(true))}>
            <Plus />
            New project
          </button>
          <button
            className="listItem"
            onClick={() => open({ ...p, name: (p.name + ' copy').slice(0, 100), id: uid() })}
          >
            <Copy />
            Duplicate project
          </button>
          <button className="listItem" onClick={() => go('projects')}>
            <FolderOpen />
            My Projects
          </button>
          <button className="listItem" onClick={() => D('history')}>
            <History />
            Version history
          </button>
        </Modal>
      )}
      {['projects', 'history'].includes(dialog) && (
        <Modal title={dialog === 'history' ? 'Version history' : 'My Projects'} close={close}>
          {dialog === 'projects' ? (
            <>
              <input placeholder="Search projects" value={search} onChange={(e) => Q(e.target.value)} />
              <button className="listItem" onClick={() => open(fresh(true))}>
                <Plus />
                New project
              </button>
            </>
          ) : (
            <p>
              Save a version with ⌘S or Ctrl+S. The last ten manual saves are kept. Open any version as a new
              copy.
            </p>
          )}
          {projects(dialog === 'history')
            .filter((q) =>
              dialog === 'history' ? q.id === p.id : q.name.toLowerCase().includes(search.toLowerCase()),
            )
            .map((q) => (
              <button
                key={q.id + q.created}
                className="listItem"
                onClick={() => open(dialog === 'history' ? { ...q, id: uid() } : q.id === p.id ? p : q)}
              >
                <Folder />
                {q.name}
                <small>{new Date(q.created).toLocaleString()}</small>
              </button>
            ))}
        </Modal>
      )}
      {dialog === 'home' && (
        <Modal title="MathVerse" close={close}>
          <button className="listItem" onClick={close}>
            <ArrowUpRight />
            Continue · {p.name}
          </button>
          <button className="listItem featured" onClick={() => go('explorer')}>
            <Rotate3d />
            <span>
              <b>3D Concept Explorer</b>
              <small>Watch derivatives, matrices, solids and physical systems happen in 3D.</small>
            </span>
          </button>
          <button className="listItem" onClick={() => open(fresh(true))}>
            <Plus />
            New project
          </button>
          <button className="listItem" onClick={() => go('projects')}>
            <FolderOpen />
            My Projects
          </button>
          <h3>Start with an example</h3>
          {[['Wave Interference', ''], ...examples].map(([title, text]) => (
            <button
              key={title}
              className="listItem"
              onClick={() => {
                open(text ? { ...fresh(true), name: title, equations: [equation(text)] } : fresh())
                if (title === 'Surface') go('3d')
              }}
            >
              <SquareFunction />
              {title}
            </button>
          ))}
        </Modal>
      )}
      {dialog === 'settings' && (
        <Modal title="Settings" close={close}>
          <h3>Workspace theme</h3>
          {['dark', 'light', 'contrast'].map((t, i) => (
            <button key={t} className="listItem" onClick={() => A(t)}>
              {['Graphite', 'Paper', 'High contrast'][i]}
              {theme === t && <Check />}
            </button>
          ))}
          <button
            className="listItem"
            onClick={() => {
              W(320)
              H(144)
              C(false)
              L(true)
              S(false)
              F(false)
              close()
            }}
          >
            Restore panel layout
          </button>
          <p>
            Trigonometry uses radians. Projects autosave in this browser on this device. Export JSON for a
            portable backup.
          </p>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title="Canvas guide" close={close}>
          <p>
            Click an equation to edit it. Enter confirms. Try y = a*x^2 + b*x + c, or add a preset with the
            book next to Expressions. Use the math keyboard for symbols.
          </p>
          <p>
            Drag a curve to measure it. Drag the background to pan, click to inspect, or scroll to zoom. Use
            the pin tool to create a draggable point. Double-click to reset.
          </p>
          <p>
            Graph ranges, crossings and zeros are sampled estimates, not proofs. A missing curve can mean
            values are undefined or out of view.
          </p>
          <p>
            Use ⌘ or Ctrl with K for workspaces, E for a new expression, Z / Shift+Z for undo / redo, S to
            save a version. Esc exits presentation.
          </p>
        </Modal>
      )}
      {dialog === 'export' && (
        <Modal title="Export" close={close}>
          {[
            ['json', 'MathVerse project · JSON'],
            ['svg', 'Vector graph · SVG'],
            ['png', 'Graph image · PNG'],
            ['csv', 'Function samples · CSV'],
            ['tex', 'Equations · LaTeX'],
          ].map(([ext, title]) => (
            <button
              className="listItem"
              key={ext}
              onClick={async () => {
                close()
                try {
                  await exportFile(p, plots, ext)
                  notify('Export ready')
                } catch (e) {
                  notify((e as Error).message)
                }
              }}
            >
              <Download />
              {title}
            </button>
          ))}
          <button
            className="listItem"
            onClick={() => {
              close()
              setTimeout(() => print(), 120)
            }}
          >
            <Presentation />
            Print workspace / Save PDF
          </button>
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

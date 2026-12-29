import { z } from 'zod'
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react'
import { Graph } from '../ui/Graph'
import { Icon, TeX } from '../ui/common'
import type { StudioProps } from '../ui/types'
import { fmt, uid } from '../project'
import './lab.css'
const kinds = ['Text', 'Code', 'Equation', 'Graph', 'Table'] as const
const schema = z.array(z.object({ id: z.string(), kind: z.enum(kinds), text: z.string() })).max(60)
type Blocks = z.infer<typeof schema>
function parse(raw: string): Blocks {
  try {
    return schema.parse(JSON.parse(raw))
  } catch {
    return []
  }
}
export default function Notebook(props: StudioProps) {
  const { p, patch, plots, notify } = props,
    blocks = parse(String(p.settings.notebook))
  function save(b: Blocks, k = '') {
    const notebook = JSON.stringify(b)
    if (b.length > 60 || notebook.length > 30000)
      return notify('Notebook limit: 60 blocks or 30,000 characters.')
    patch({ settings: { ...p.settings, notebook } }, k)
  }
  function move(i: number, by: number) {
    const list = blocks.slice()
    list.splice(i + by, 0, ...list.splice(i, 1))
    save(list)
  }
  return (
    <div className="notebook">
      <div className="labModes">
        Add block{' '}
        {kinds.map((kind) => (
          <button
            key={kind}
            onClick={() =>
              save([
                ...blocks,
                { kind, id: uid(), text: kind === 'Equation' ? (props.selected?.id ?? '') : '' },
              ])
            }
          >
            + {kind}
          </button>
        ))}
      </div>
      <div className="paper">
        <h2>{p.name}</h2>
        {!blocks.length && (
          <p>
            Start with a note or insert a live view of this project. Edit expressions in the left panel to
            update linked blocks. Code is stored as plain text.
          </p>
        )}
        {blocks.map((block, i) => {
          const { id, kind, text } = block
          const change = (text: string) =>
              save(
                blocks.map((q) => (q.id === id ? { ...block, text } : q)),
                id,
              ),
            q = plots.find((q) => q.id === text)
          return (
            <div className="block" key={id}>
              <div className="row">
                <small>
                  {kind} · {i + 1}
                </small>
                <div className="spacer" />
                <Icon icon={ArrowUp} label="Move block up" onClick={() => move(i, -1)} disabled={!i} />
                <Icon
                  icon={ArrowDown}
                  label="Move block down"
                  onClick={() => move(i, 1)}
                  disabled={i === blocks.length - 1}
                />
                <Icon
                  icon={Copy}
                  label="Duplicate block"
                  onClick={() =>
                    save([...blocks.slice(0, i + 1), { ...block, id: uid() }, ...blocks.slice(i + 1)])
                  }
                />
                <Icon
                  icon={Trash2}
                  label="Remove block"
                  onClick={() => save(blocks.filter((q) => q.id !== id))}
                />
              </div>
              {kind === 'Graph' ? (
                <div style={{ height: 300 }}>
                  <Graph {...props} compact pin={false} />
                </div>
              ) : kind === 'Table' ? (
                <table>
                  <thead>
                    <tr>
                      <th>Function</th>
                      {[-2, -1, 0, 1, 2].map((x) => (
                        <th key={x}>x={x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {plots
                      .filter((q) => q.kind === 'cartesian')
                      .map((q) => (
                        <tr key={q.id}>
                          <td>
                            <TeX tex={q.tex} />
                          </td>
                          {[-2, -1, 0, 1, 2].map((x) => (
                            <td key={x}>{fmt(q.value(x), 6)}</td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              ) : kind === 'Equation' ? (
                <div className="row">
                  <select
                    aria-label="Link expression"
                    value={q ? text : ''}
                    onChange={(e) => change(e.target.value)}
                  >
                    <option value="">Select expression</option>
                    {plots.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.text}
                      </option>
                    ))}
                  </select>
                  {q && !q.error && <TeX tex={q.tex} />}
                </div>
              ) : (
                <textarea
                  rows={4}
                  placeholder={kind === 'Code' ? 'Code snippet (not executed)' : 'Write your explanation…'}
                  style={{ fontFamily: kind === 'Code' ? 'var(--mono)' : 'inherit' }}
                  value={text}
                  onChange={(e) => change(e.target.value)}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

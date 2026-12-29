import { useRef } from 'react'
import type { Frame, Readout } from '../concepts/types'
import { display, grouped, kindLabel } from '../lessons/present'

const kindShort: Record<Readout['kind'], string> = { exact: 'Exact', numerical: 'Numerical', simulation: 'Simulation', measured: 'Measured', model: 'Input' }

/** Marks a value as "changed" when it jumps after being steady (parameter edits, stage results),
 *  but not while it streams during playback. */
function useChanges(rows: Readout[]) {
  const seen = useRef(new Map<string, { text: string; since: number; flash: number }>())
  const now = performance.now()
  const out = new Set<string>()
  for (const r of rows) {
    const text = String(r.value)
    const s = seen.current.get(r.label)
    if (!s) seen.current.set(r.label, { text, since: now, flash: 0 })
    else if (s.text !== text) {
      const steady = now - s.since > 450
      seen.current.set(r.label, { text, since: now, flash: steady ? now : s.flash })
    }
    const e = seen.current.get(r.label)!
    if (e.flash && now - e.flash < 1200) out.add(r.label)
  }
  return out
}

function Row({ r, precise, changed }: { r: Readout; precise: boolean; changed: boolean }) {
  const d = display(r, precise)
  return (
    <tr className={(r.emphasis ? 'emphasis ' : '') + (changed ? 'changed' : '')}>
      <td>{r.label}</td>
      <td title={kindLabel[r.kind]}>
        {d.approx && <span className="approx">≈</span>}
        {d.value}
        {d.unit ? <small> {d.unit}</small> : null}
      </td>
      <td>
        <span className={'kind ' + r.kind} title={kindLabel[r.kind]}>
          {kindShort[r.kind]}
        </span>
      </td>
    </tr>
  )
}

/** The few values that matter right now, large and readable. */
export function KeyValues({ frame, labels, precise = false }: { frame: Frame; labels: string[]; precise?: boolean }) {
  const rows = labels.map((l) => frame.values.find((v) => v.label === l)).filter((r): r is Readout => !!r)
  const changed = useChanges(rows)
  if (!rows.length) return null
  return (
    <table className="mv3dValues key">
      <tbody>
        {rows.map((r) => (
          <Row key={r.label} r={r} precise={precise} changed={changed.has(r.label)} />
        ))}
      </tbody>
    </table>
  )
}

/** Every readout, grouped (e.g. Motion / Velocity / Acceleration), for the "Detailed calculations" section. */
export function DetailTables({ conceptId, frame, precise }: { conceptId: string; frame: Frame; precise: boolean }) {
  const changed = useChanges(frame.values)
  return (
    <div className="mv3dDetailGroups">
      {grouped(conceptId, frame).map((g) => (
        <div key={g.title} className="mv3dDetailGroup">
          <small>{g.title}</small>
          <table className="mv3dDetail">
            <tbody>
              {g.labels.map((l) => {
                const r = frame.values.find((v) => v.label === l)!
                return <Row key={l} r={r} precise={precise} changed={changed.has(l)} />
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

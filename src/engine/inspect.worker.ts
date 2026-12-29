import { parsePlots } from './parser'
import { analyze } from './analysis'
import type { Equation, Scope } from './types'
export type InspectionRequest = {
  id: string
  equations: Equation[]
  scope: Scope
  xmin: number
  xmax: number
  compare: boolean
}
export type Inspection = {
  base: ReturnType<typeof analyze>
  others: { id: string; sameSamples: boolean; roots: number[] }[]
}
self.onmessage = ({ data: r }: MessageEvent<InspectionRequest>) => {
  const plots = parsePlots(r.equations, r.scope),
    q = plots.find((v) => v.id === r.id)
  if (!q || q.kind !== 'cartesian') {
    self.postMessage(null)
    return
  }
  const base = analyze(q.value, r.xmin, r.xmax)
  const others = r.compare
    ? plots
        .filter((v) => v.kind === 'cartesian' && v.visible && v !== q)
        .map((v) => {
          const a = analyze((x) => v.value(x) - q.value(x), r.xmin, r.xmax)
          return {
            id: v.id,
            sameSamples: !a.gaps && !!a.range?.every((x) => x === 0),
            roots: a.roots.slice(0, 30),
          }
        })
    : []
  self.postMessage({ base, others } satisfies Inspection)
}

import { useEffect, useState, useMemo, useRef } from 'react'
import type { Project } from '../project'
import type { Plot } from '../engine/types'
import type { Inspection, InspectionRequest } from '../engine/inspect.worker'
// Keep one in-flight request and one replaceable snapshot. Sliders must never
// queue a backlog, or show estimates from a different equation / interval.
export function useInspection(
  { equations, bounds: { xmin, xmax } }: Project,
  q: Plot | undefined,
  compare: boolean,
  enabled: boolean,
) {
  const request = useMemo<InspectionRequest | undefined>(
    () =>
      enabled && q?.kind === 'cartesian'
        ? { equations, id: q.id, scope: q.scope, xmin, xmax, compare }
        : undefined,
    [equations, q, xmin, xmax, compare, enabled],
  )
  const [reply, R] = useState<{ request: InspectionRequest; result: Inspection | null }>()
  const latest = useRef(request),
    start = useRef<() => void>(() => {})
  useEffect(() => {
    let worker: Worker | undefined,
      timer: ReturnType<typeof setTimeout> | undefined,
      active: InspectionRequest | undefined
    const stop = () => {
      worker?.terminate()
      worker = undefined
      clearTimeout(timer)
      active = undefined
    }
    function complete(result: Inspection | null) {
      const done = active
      if (!done) return
      clearTimeout(timer)
      active = undefined
      if (!result) stop()
      if (done === latest.current) R({ request: done, result })
      else run()
    }
    function run() {
      if (active || !latest.current) return
      active = latest.current
      try {
        if (!worker) {
          worker = new Worker(new URL('../engine/inspect.worker.ts', import.meta.url), { type: 'module' })
          worker.onmessage = (e) => complete(e.data)
          worker.onerror = () => complete(null)
        }
        worker.postMessage(active)
        timer = setTimeout(() => complete(null), 4000)
      } catch {
        complete(null)
      }
    }
    start.current = run
    return stop
  }, [])
  useEffect(() => {
    latest.current = request
    start.current()
  }, [request])
  return reply && request === reply.request ? reply.result : undefined
}

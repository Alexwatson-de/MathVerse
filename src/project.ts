import { z } from 'zod'
import { useEffect, useState, useRef, useCallback } from 'react'
import type { Bounds, Equation, Point } from './engine/types'
export const colors = ['#4ce7c2', '#ab91ff', '#ffb369', '#63b4ff', '#ff779e', '#dae876', '#ef8eff']
export const uid = () => crypto.randomUUID()
export const equation = (text: string, index = 0): Equation => ({
  text,
  id: uid(),
  group: '',
  name: '',
  color: colors[index % colors.length],
  visible: true,
})
export const initialBounds: Bounds = { xmin: -8, xmax: 8, ymin: -5, ymax: 5 }
export const validBounds = (b: Bounds) =>
  Object.values(b).every((v) => isFinite(v) && Math.abs(v) <= 1e8) &&
  b.xmax - b.xmin >= 1e-5 &&
  b.ymax - b.ymin >= 1e-5
const num = z.number().finite().min(-1e8).max(1e8),
  key = z
    .string()
    .regex(/^[a-zA-Z\u0370-\u03ff][a-zA-Z0-9_\u0370-\u03ff]{0,63}$/)
    .refine((k) => !(k in Object.prototype))
const paramSchema = z
  .object({ value: num, min: num, max: num, step: num.positive(), reverse: z.boolean() })
  .refine((p) => p.max > p.min && p.value >= p.min && p.value <= p.max && p.step <= p.max - p.min)
export type Param = z.infer<typeof paramSchema>
export function param(value = 1, min = -5, max = 5, step = 0.1): Param {
  return { value, min, max, step, reverse: false }
}
const id = z.string().regex(/^[\w-]{1,80}$/)
export const schema = z.object({
  version: z.literal(1),
  id,
  name: z.string().max(100),
  equations: z
    .array(
      z.object({
        id,
        text: z.string().max(2000),
        name: z.string().max(100),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
        group: z.string().max(100),
        visible: z.boolean(),
      }),
    )
    .max(32)
    .refine((es) => new Set(es.map((e) => e.id)).size === es.length),
  params: z.record(key, paramSchema),
  bounds: z.object({ xmin: num, xmax: num, ymin: num, ymax: num }).refine(validBounds),
  grid: z.boolean(),
  axes: z.boolean(),
  snap: z.boolean(),
  labels: z.boolean(),
  notes: z.string().max(50000),
  settings: z.record(key, z.union([num, z.string().max(30000), z.boolean()])),
  marks: z.array(z.string().max(200)).max(200),
  created: num.or(z.number().int().positive()),
})
export type Project = z.infer<typeof schema>
export type Patch = (patch: Partial<Project>, merge?: string) => void
export function fresh(blank = false): Project {
  return {
    version: 1,
    id: uid(),
    name: blank ? 'Untitled project' : 'Wave Interference',
    equations: blank
      ? [equation('')]
      : ['f(x) = a sin(b x + c)', 'g(x) = 1.5 cos(2x)', 'h(x) = 0.5x - 1'].map(equation),
    params: blank ? {} : { a: param(3), b: param(1), c: param(0) },
    bounds: initialBounds,
    grid: true,
    axes: true,
    snap: false,
    labels: true,
    notes: '',
    settings: {},
    marks: [],
    created: Date.now(),
  }
}
export const prefix = 'mathverse:v1:'
export function projects(history = false) {
  const list: Project[] = []
  for (const k of Object.keys(localStorage))
    if (k.startsWith(prefix + (history ? 'version:' : 'doc:'))) {
      try {
        list.push(schema.parse(JSON.parse(localStorage[k])))
      } catch {
        /* Retain unreadable documents until manual recovery */
      }
    }
  return list.sort((a, b) => b.created - a.created)
}
export function save(p: Project, checkpoint = false) {
  schema.parse(p)
  const now = Date.now(),
    data = JSON.stringify({ ...p, created: now })
  localStorage.setItem(prefix + 'doc:' + p.id, data)
  localStorage.setItem(prefix + 'current', p.id)
  if (checkpoint) {
    const versions = Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix + 'version:' + p.id + ':'))
      .sort()
      .reverse()
    versions.slice(9).forEach((k) => localStorage.removeItem(k))
    localStorage.setItem(prefix + 'version:' + p.id + ':' + now, data)
  }
}
export function useDocument() {
  const [p, set] = useState(
    () => projects().find((p) => p.id === localStorage.getItem(prefix + 'current')) ?? fresh(),
  )
  const current = useRef(p),
    past = useRef<Project[]>([]),
    future = useRef<Project[]>([]),
    last = useRef({ key: '', time: 0 })
  const [status, setStatus] = useState('Saving…')
  const commit = useCallback((next: Project) => {
    current.current = next
    set(next)
    setStatus('Saving…')
  }, [])
  const patch: Patch = useCallback(
    (update, merge = '') => {
      const now = Date.now()
      if (!merge || last.current.key !== merge || now - last.current.time > 650)
        past.current = [...past.current.slice(-99), current.current]
      last.current = { key: merge, time: now }
      future.current = []
      commit({ ...current.current, ...update })
    },
    [commit],
  )
  const undo = useCallback(
    (redo = false) => {
      const next = (redo ? future : past).current.pop()
      if (!next) return
      ;(redo ? past : future).current.push(current.current)
      last.current.key = ''
      commit(next)
    },
    [commit],
  )
  const store = useCallback((manual = false) => {
    try {
      save(current.current, manual)
      setStatus('Saved locally')
      return true
    } catch {
      setStatus('Not saved · export a copy')
      return false
    }
  }, [])
  useEffect(() => {
    let t = setTimeout(() => store(), 350)
    const onHide = () => store()
    window.addEventListener('pagehide', onHide)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pagehide', onHide)
    }
  }, [p, store])
  function open(next: Project) {
    if (!store()) return false
    past.current = []
    future.current = []
    commit(next)
    return true
  }
  return {
    p,
    patch,
    undo,
    open,
    store,
    status,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  }
}
export type Doc = ReturnType<typeof useDocument>
export function fmt(n: number, places = 3) {
  if (!Number.isFinite(n)) return '—'
  if (n !== 0 && (Math.abs(n) < 10 ** -places || Math.abs(n) >= 1e6)) return n.toExponential(2)
  return String(+n.toFixed(places))
}
export function csvPoints(text: string): Point[] {
  const rows = text.trim().split(/\r?\n/)
  if (rows.length > 65) throw Error('Use up to 64 pairs per scatter plot.')
  if (/^\s*x\s*,\s*y\s*$/i.test(rows[0])) rows.shift()
  if (!rows.length || rows.length > 64) throw Error('Expected x,y pairs')
  return rows.map((line) => {
    const parts = line.split(',')
    if (parts.length !== 2 || parts.some((x) => !x.trim() || !isFinite(Number(x))))
      throw Error('Expected two numeric columns: x,y')
    return [+parts[0], +parts[1]]
  })
}

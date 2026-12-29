import type { Stage } from '../animations/timeline'
import type { Environment, View } from '../visualization/host'
import type { Kit } from '../visualization/kit'

export const categories = [
  'Algebra and Equations',
  'Calculus',
  'Linear Algebra',
  'Geometry',
  'Trigonometry',
  'Probability and Statistics',
  'Differential Equations',
  'Classical Mechanics',
  'Waves and Oscillations',
  'Electromagnetism',
  'Multivariable Mathematics',
  'Advanced Mathematical Concepts',
] as const
export type Category = (typeof categories)[number]

export type Values = Record<string, number>
export type ParamSpec = {
  key: string
  label: string
  min: number
  max: number
  step: number
  value: number
  unit?: string
  /** Discrete choices; the value is the option index. */
  options?: string[]
  /** Control-panel section, e.g. "Function", "Dimensions", "Simulation". */
  group?: string
}

/**
 * Result classes are kept separate in the interface:
 * exact = closed-form expression evaluated at the current values;
 * numerical = finite approximation (finite difference, quadrature, sum);
 * simulation = numerical integration of a dynamical model;
 * measured = read from the generated scene geometry;
 * model = an input or chosen condition.
 */
export type Kind = 'exact' | 'numerical' | 'simulation' | 'measured' | 'model'
export type Readout = {
  label: string
  value: number | string
  unit?: string
  kind: Kind
  digits?: number
  /** Draw attention to the value at this moment (e.g. vy = 0 at the apex). */
  emphasis?: boolean
}
export type Series = { label: string; color: string; points: [number, number][] }
export type Chart = { title: string; unit?: string; xLabel?: string; series: Series[]; /** x of the playhead; defaults to t */ x?: (t: number) => number }

export type Frame<D = unknown> = {
  values: Readout[]
  /** Live equation with substituted values (KaTeX). */
  tex?: string
  /** What is happening right now, synchronized with the scene. */
  note?: string
  data: D
}

export type Model<D = unknown> = {
  duration: number
  stages: Stage[]
  at(t: number): Frame<D>
  charts?: Chart[]
}

export type SceneOptions = { labels: boolean; helpers: boolean; quality: 'high' | 'low' }
export type SceneHandle<D = unknown> = {
  update(frame: Frame<D>, values: Values, options: SceneOptions): void
  dispose?(): void
}

export type Concept<D = any> = {
  id: string
  title: string
  category: Category
  difficulty: 'Introductory' | 'Intermediate' | 'Advanced'
  dimension: '2D in 3D' | '3D' | '4D projection'
  kind: 'Proof' | 'Simulation' | 'Transformation' | 'Construction' | 'Experiment' | 'Accumulation'
  objective: string
  summary: string
  /** A. What are we learning – one plain sentence for beginners. */
  lead?: string
  /** F. Where this is used in the real world (one or two sentences). */
  application?: string
  /** Main formula (KaTeX). */
  formula: string
  /** Statements that a correct visualization must satisfy. */
  expected: string[]
  related: string[]
  keywords: string[]
  params: ParamSpec[]
  views: { default: View } & Record<string, View>
  environment?: Environment
  /** Parameter keys whose change requires rebuilding scene geometry. */
  rebuild?: string[]
  model(values: Values): Model<D>
  scene(kit: Kit, values: Values): SceneHandle<D>
}

export function defaults(c: Concept): Values {
  return Object.fromEntries(c.params.map((p) => [p.key, p.value]))
}

/** Clamp, round to step and drop unknown keys from untrusted values. */
export function sanitize(c: Concept, raw: unknown): Values {
  const v = defaults(c)
  if (!raw || typeof raw !== 'object') return v
  for (const p of c.params) {
    const x = (raw as Record<string, unknown>)[p.key]
    if (typeof x !== 'number' || !Number.isFinite(x)) continue
    const max = p.options ? p.options.length - 1 : p.max
    const min = p.options ? 0 : p.min
    const k = Math.round((Math.min(max, Math.max(min, x)) - min) / (p.options ? 1 : p.step))
    v[p.key] = +(min + k * (p.options ? 1 : p.step)).toPrecision(12)
  }
  return v
}

export const fmt = (x: number, digits = 3) => {
  if (!Number.isFinite(x)) return x === Infinity ? '∞' : x === -Infinity ? '−∞' : '—'
  if (x !== 0 && (Math.abs(x) >= 1e6 || Math.abs(x) < 10 ** -digits)) return x.toExponential(2)
  return (+x.toFixed(digits)).toString().replace('-', '−')
}
/** Number for KaTeX strings. */
export const tn = (x: number, digits = 2) => (Number.isFinite(x) ? (+x.toFixed(digits)).toString() : '\\text{undefined}')

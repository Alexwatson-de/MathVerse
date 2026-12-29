export type Scope = Record<string, number>
export type Point = [number, number]
export type Bounds = { xmin: number; xmax: number; ymin: number; ymax: number }
export type Equation = {
  id: string
  text: string
  name: string
  color: string
  visible: boolean
  group: string
}
export type PlotKind =
  | 'cartesian'
  | 'implicit'
  | 'inequality'
  | 'parametric'
  | 'polar'
  | 'scatter'
  | 'field'
  | 'surface'
  | 'point'
  | 'invalid'
export type Plot = Equation & {
  kind: PlotKind
  label: string
  tex: string
  params: string[]
  error?: string
  description: string
  domain?: string
  /** Univariate RHS, signed residual for implicit/inequality (positive inside inequality), or surface z; undefined values return NaN. */
  value: (x: number, y?: number) => number
  /** For parametric / polar / field. */
  pair?: (t: number, y?: number) => Point
  points?: Point[]
  interval?: Point
  /** Normalized mathjs RHS with dependencies expanded, when available. */
  expr?: string
  scope: Scope
}

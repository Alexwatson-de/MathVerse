import { parsePlots } from './parser'
import { solve } from './transform'
import type { Equation } from './types'
export type Suggestion = {
  label: string
  mode: string
  settings: Record<string, string | number>
  replace?: string
}
// Match whole commands, never send a text request to a model. The user applies
// a suggestion explicitly and the resulting expressions use the same grammar.
export function suggest(q: Equation): Suggestion | undefined {
  const text = q.text.trim().replace(/\.$/, '')
  if (text.length > 512) return
  const v = (exp: string) => parsePlots([{ ...q, text: exp }], {})[0]
  const shape =
    /^(?:visualize |show |(?:find |calculate )?(?:the )?volume of )?(?:a )?sphere (?:with |of )?radius (\d+(?:\.\d+)?)$/i.exec(
      text,
    )
  if (shape && +shape[1] >= 0.2 && +shape[1] <= 5)
    return {
      label: `Sphere · r = ${shape[1]}`,
      mode: '3d',
      settings: { spaceMode: 'Solids', spaceShape: 'Sphere', spaceRadius: +shape[1] },
    }
  const ode = /^(?:differential equation:\s*)?dy\s*\/\s*dx\s*=\s*(.+)$/i.exec(text)
  if (ode && v('z=' + ode[1]).kind === 'surface')
    return { label: 'Explore solution curves', mode: 'ode', settings: { dynRhs: ode[1] } }
  const op =
    /^(derivative|integral|diff)\((.+),\s*x\)$/i.exec(text) ??
    /^(?:show |find )?(?:the )?(derivative|integral) of (.+)$/i.exec(text)
  if (op && v(op[2]).kind === 'cartesian')
    return {
      label: 'Explore ' + op[1].toLowerCase(),
      mode: 'calculus',
      settings: { calcMode: op[1].toLowerCase() === 'integral' ? 1 : 0 },
      replace: op[2],
    }
  const limit = /^lim(?:it)?\s*\(\s*x\s*(?:->|→)\s*(-?\d+(?:\.\d+)?)\s*\)\s*(.+)$/i.exec(text)
  if (limit && Math.abs(+limit[1]) <= 1e8 && v(limit[2]).kind === 'cartesian')
    return {
      label: 'Explore limit at ' + limit[1],
      mode: 'calculus',
      settings: { calcMode: 2, calcX: +limit[1] },
      replace: limit[2],
    }
  if (/^(?:A\s*=\s*)?\[\[/.test(text)) {
    try {
      const matrix = JSON.parse(text.replace(/^A\s*=\s*/, ''))
      if (
        Array.isArray(matrix) &&
        matrix.length === 2 &&
        matrix.every(
          (r) =>
            Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === 'number' && Math.abs(n) <= 1e8),
        )
      )
        return {
          label: 'Transform grid',
          mode: 'linear',
          settings: { lgMatrix: JSON.stringify(matrix), lgVectors: 0, lgTime: 1 },
        }
    } catch {
      return
    }
  }
  if (/^A\s*=\s*(?:pi|π)\s*\*?\s*r\^2$/i.test(text))
    return {
      label: 'Explore circle area',
      mode: 'geometry',
      settings: { lgShape: 'Circle', lgCircle: '[[0,0],[2,0]]' },
    }
  if (text.includes('=') && text.includes('x')) {
    try {
      solve(text)
      return {
        label: 'Solve in Time Machine',
        mode: 'surgery',
        settings: { balance: text, transformMode: 2 },
      }
    } catch {
      return
    }
  }
}

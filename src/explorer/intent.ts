import { z } from 'zod'
import { concepts, byId } from '../concepts/registry'
import { sanitize, defaults, fmt, type Concept, type ParamSpec, type Values } from '../concepts/types'
import { localEndpoint } from '../engine/tutor'

export type Interpretation = {
  concept: Concept
  values: Values
  changes: string[]
  source: 'rules' | 'local model'
  reason?: string
}

const stop = new Set(['the', 'and', 'for', 'with', 'from', 'show', 'launch', 'initial', 'number', 'value', 'point', 'line'])
const multipliers: [RegExp, number, string][] = [
  [/\b(doubled?|twice|2x|two times)\b/, 2, 'doubled'],
  [/\b(tripled?|three times|3x)\b/, 3, 'tripled'],
  [/\b(halved?|half)\b/, 0.5, 'halved'],
  [/\b(quadrupled?|four times)\b/, 4, 'quadrupled'],
]

function names(p: ParamSpec) {
  const words = p.label
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .split(/[^a-zα-ω]+/)
    .filter((w) => w.length > 2 && !stop.has(w))
  // Single-letter keys (L, k, g…) would match unrelated words, so only longer keys count.
  return [...new Set([...(p.key.length >= 3 ? [p.key.toLowerCase()] : []), ...words])]
}

function score(c: Concept, q: string) {
  let s = 0
  for (const k of c.keywords) if (q.includes(k.toLowerCase())) s += 2 + k.split(' ').length * 2
  for (const w of c.title.toLowerCase().split(/[^a-z]+/)) if (w.length > 3 && q.includes(w)) s += 1
  for (const p of c.params) for (const o of p.options ?? []) if (o.length > 3 && q.includes(o.toLowerCase())) s += 3
  return s
}

/**
 * Rule-based scene configuration. It only ever selects an existing verified
 * template and in-range parameters; it never produces mathematics itself.
 */
export function interpret(text: string, current?: { id: string; values: Values }): Interpretation | null {
  const q = ' ' + text.toLowerCase().replace(/[’']/g, "'") + ' '
  if (q.trim().length < 3) return null
  let best: Concept | undefined,
    top = 0
  for (const c of concepts) {
    const s = score(c, q)
    if (s > top) {
      top = s
      best = c
    }
  }
  if (!best) return null
  const base = current?.id === best.id ? { ...current.values } : defaults(best)
  const raw: Values = { ...base }
  const changes: string[] = []
  // Discrete choices named in the request, e.g. "sphere", "cross product".
  for (const p of best.params) {
    if (!p.options) continue
    const i = p.options.findIndex((o) => o.length > 2 && q.includes(o.toLowerCase()))
    if (i >= 0 && raw[p.key] !== i) {
      raw[p.key] = i
      changes.push(`${p.label}: ${p.options[i]}`)
    }
  }
  // In templates with a comparison slot (v0 / v0b), generic words configure the primary only.
  const twins = new Set(best.params.some((x) => x.key === 'compare') ? best.params.filter((p) => best!.params.some((x) => x.key + 'b' === p.key)).map((p) => p.key) : [])
  for (const p of best.params) {
    if (p.options || twins.has(p.key)) continue
    for (const n of names(p)) {
      const value = new RegExp(`\\b${n}\\w*\\s*(?:is|of|=|to|at|:)?\\s*(-?\\d+(?:\\.\\d+)?)`).exec(q)
      if (value) {
        raw[p.key] = +value[1]
        changes.push(`${p.label} = ${value[1]}${p.unit ? ' ' + p.unit : ''}`)
        break
      }
      const hit = new RegExp(`\\b${n}\\w*\\b`).exec(q)
      // Look 24 characters either side of the word for "doubled", "half"…
      const near = hit && q.slice(Math.max(0, hit.index - 24), hit.index + hit[0].length + 24)
      const scale = near && multipliers.find(([re]) => re.test(near))
      if (scale) {
        const [, k, word] = scale
        const compare = best.params.find((x) => x.key === 'compare')
        const twin = best.params.find((x) => x.key === p.key + 'b')
        if (compare && twin) {
          // Keep the original and show the changed copy beside it.
          raw.compare = 1
          raw[twin.key] = base[p.key] * k
          changes.push(`Comparison: ${p.label} ${fmt(base[p.key], 3)} vs ${word} ${fmt(base[p.key] * k, 3)}${p.unit ? ' ' + p.unit : ''}`)
        } else {
          raw[p.key] = base[p.key] * k
          changes.push(`${p.label} ${word}: ${fmt(base[p.key] * k, 3)}${p.unit ? ' ' + p.unit : ''}`)
        }
        break
      }
    }
  }
  const values = sanitize(best, raw)
  for (const p of best.params) {
    if (raw[p.key] !== undefined && Math.abs(values[p.key] - raw[p.key]) > p.step) changes.push(`${p.label} limited to the supported range (${fmt(values[p.key], 3)}${p.unit ? ' ' + p.unit : ''})`)
  }
  return { concept: best, values, changes, source: 'rules' }
}

const reply = z.object({
  concept: z.string().nullable(),
  values: z.record(z.string(), z.number()).optional(),
  explanation: z.string().max(800).optional(),
})

/** Ask a local Ollama-compatible model to pick a template; validated, never executed. */
export async function interpretWithModel(host: string, model: string, text: string, signal: AbortSignal): Promise<Interpretation | null> {
  const url = localEndpoint(host)
  if (!model.trim()) throw Error('Enter an installed local model name in AI Tutor first.')
  const catalog = concepts.map((c) => ({
    id: c.id,
    title: c.title,
    params: c.params.map((p) => (p.options ? { key: p.key, options: p.options } : { key: p.key, min: p.min, max: p.max, unit: p.unit })),
  }))
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { num_predict: 300, temperature: 0 },
      messages: [
        {
          role: 'system',
          content:
            'Choose the single best visualization template for the request from this catalog. Reply with JSON only: {"concept": id or null, "values": {paramKey: number}, "explanation": short sentence}. Use option indices for options. Use null when nothing fits. Never invent ids or parameters. Catalog: ' +
            JSON.stringify(catalog),
        },
        { role: 'user', content: text.slice(0, 600) },
      ],
    }),
  })
  if (!r.ok) throw Error(`Local service responded ${r.status}.`)
  const content = (await r.json())?.message?.content
  if (typeof content !== 'string') throw Error('The model returned no content.')
  const json = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1)
  const parsed = reply.safeParse(JSON.parse(json || 'null'))
  if (!parsed.success) throw Error('The model reply did not match the expected format.')
  const concept = byId(parsed.data.concept ?? undefined)
  if (!concept) return null
  const raw = parsed.data.values ?? {}
  const values = sanitize(concept, raw)
  const changes = Object.entries(raw)
    .filter(([k]) => concept.params.some((p) => p.key === k))
    .map(([k, v]) => {
      const p = concept.params.find((x) => x.key === k)!
      const shown = p.options ? p.options[values[k]] : `${fmt(values[k], 3)}${p.unit ? ' ' + p.unit : ''}`
      return `${p.label}: ${shown}${Math.abs(values[k] - v) > p.step ? ' (limited to the supported range)' : ''}`
    })
  const ignored = Object.keys(raw).filter((k) => !concept.params.some((p) => p.key === k))
  if (ignored.length) changes.push(`Ignored unknown parameters: ${ignored.join(', ')}`)
  return { concept, values, changes, source: 'local model', reason: parsed.data.explanation }
}

import { categories, type Concept } from './types'

// Each subject folder exports `concepts` from its index.ts, so new demonstrations
// are added by dropping in a module without editing a central list.
const modules = import.meta.glob<{ concepts: Concept[] }>('./*/index.ts', { eager: true })

export const concepts: Concept[] = Object.values(modules)
  .flatMap((m) => m.concepts)
  .sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category))

const ids = new Set<string>()
for (const c of concepts) {
  if (ids.has(c.id)) throw Error(`Duplicate concept id ${c.id}`)
  ids.add(c.id)
}

export const byId = (id: string | undefined) => concepts.find((c) => c.id === id)
export const featured = 'derivative'

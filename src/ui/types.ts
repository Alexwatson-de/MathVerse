import type { Plot, Equation } from '../engine/types'
import type { Project, Patch } from '../project'
export type StudioProps = {
  p: Project
  patch: Patch
  plots: Plot[]
  selected?: Plot
  select: (id: string) => void
  add: (text: string) => void
  go: (mode: string) => void
  notify: (message: string) => void
  edit: (id: string, update: Partial<Equation>) => void
}

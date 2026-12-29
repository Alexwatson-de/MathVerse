import { byId } from './registry'
import type { Concept } from './types'

export type Path = { id: string; title: string; summary: string; steps: string[] }

/** Guided sequences through the library. Unknown ids are skipped, so paths stay valid as the library grows. */
const all: Path[] = [
  {
    id: 'calculus',
    title: 'Calculus from motion to volume',
    summary: 'Limits → derivatives → rules → accumulation → solids.',
    steps: ['limits', 'derivative', 'motion-derivatives', 'chain-rule', 'product-rule', 'extrema', 'riemann', 'solid-of-revolution'],
  },
  {
    id: 'multivariable',
    title: 'Surfaces, gradients and fields',
    summary: 'Partial derivatives, critical points, vector fields and flux.',
    steps: ['gradient', 'critical-points', 'vector-field', 'surface-flux', 'electric-field'],
  },
  {
    id: 'linear',
    title: 'Linear algebra as motion of space',
    summary: 'Vectors → matrices → eigenvectors → systems.',
    steps: ['vector-operations', 'matrix-2d', 'matrix-3d', 'eigenvectors', 'linear-systems', 'tesseract'],
  },
  {
    id: 'geometry',
    title: 'Shapes, sections and triangles',
    summary: 'Proofs, solids, cross-sections, conics and the unit circle.',
    steps: ['pythagoras', 'completing-square', 'unit-circle', 'solids-lab', 'cross-sections', 'conic-sections'],
  },
  {
    id: 'mechanics',
    title: 'Classical mechanics',
    summary: 'Kinematics, oscillation, momentum and rotation.',
    steps: ['projectile', 'circular-motion', 'pendulum', 'spring-mass', 'collisions', 'rotational-motion'],
  },
  {
    id: 'waves',
    title: 'Waves and signals',
    summary: 'Particles in waves, superposition, resonance and Fourier series.',
    steps: ['transverse-longitudinal', 'superposition-beats', 'standing-waves', 'interference', 'fourier-series'],
  },
  {
    id: 'chance',
    title: 'Chance and distributions',
    summary: 'From single experiments to the bell curve.',
    steps: ['dice-experiment', 'galton-board', 'normal-distribution'],
  },
]

export function paths(): (Path & { concepts: Concept[] })[] {
  return all
    .map((p) => ({ ...p, concepts: p.steps.map((id) => byId(id)).filter((c): c is Concept => !!c) }))
    .filter((p) => p.concepts.length >= 2)
}

/** The path (if any) containing `id`, with the previous and next concept. */
export function position(id: string, preferred?: string) {
  const list = paths()
  const path = list.find((p) => p.id === preferred && p.concepts.some((c) => c.id === id)) ?? list.find((p) => p.concepts.some((c) => c.id === id))
  if (!path) return null
  const i = path.concepts.findIndex((c) => c.id === id)
  return { path, index: i, previous: path.concepts[i - 1], next: path.concepts[i + 1] }
}

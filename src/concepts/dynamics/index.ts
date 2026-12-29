import type { Concept } from '../types'
import { circularConcept } from './circular'
import { collisionConcept } from './collisions'
import { pendulumConcept } from './pendulum'
import { rotationConcept } from './rotation'
import { springConcept } from './spring'

export const concepts: Concept[] = [pendulumConcept, springConcept, collisionConcept, rotationConcept, circularConcept]

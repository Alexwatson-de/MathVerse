import type { Concept } from '../types'
import { eigenvectors } from './eigen'
import { matrix2d } from './matrix2d'
import { matrix3d } from './matrix3d'
import { linearSystems } from './systems'
import { vectorOperations } from './vectors'

export const concepts: Concept[] = [vectorOperations, matrix2d, matrix3d, eigenvectors, linearSystems]

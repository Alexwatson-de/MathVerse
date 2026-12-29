import type { Concept } from '../types'
import { chainRule } from './chainRule'
import { criticalPoints } from './criticalPoints'
import { extrema } from './extrema'
import { gradient } from './gradient'
import { implicitDifferentiation } from './implicit'
import { productRule } from './productRule'

// One subject folder, six concepts: two in Multivariable Mathematics, four in Calculus.
export const concepts: Concept[] = [gradient, criticalPoints, chainRule, productRule, extrema, implicitDifferentiation]

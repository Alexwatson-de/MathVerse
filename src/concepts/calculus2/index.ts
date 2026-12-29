import type { Concept } from '../types'
import { limits } from './limits'
import { motionDerivatives } from './motion'
import { riemann } from './riemann'
import { solidOfRevolution } from './solid'

// Calculus II set: accumulation, volumes, limits and kinematics as derivatives.
export const concepts: Concept[] = [limits, riemann, solidOfRevolution, motionDerivatives]

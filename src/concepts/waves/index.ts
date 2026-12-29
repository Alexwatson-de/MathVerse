import type { Concept } from '../types'
import { transverseLongitudinal } from './transverse'
import { standingWaves } from './standing'
import { interference } from './interference'
import { superpositionBeats } from './beats'
import { fourierSeries } from './fourier'
import { electricField } from './electric'
import { magneticField } from './magnetic'

// Waves and Oscillations, Fourier series and Electromagnetism concepts.
export const concepts: Concept[] = [transverseLongitudinal, standingWaves, interference, superpositionBeats, fourierSeries, electricField, magneticField]

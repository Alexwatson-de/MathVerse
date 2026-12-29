import type { Concept } from '../types'
import { vectorField } from './vectorField'
import { surfaceFlux } from './surfaceFlux'
import { galtonBoard } from './galton'
import { diceExperiment } from './dice'
import { normalDistribution } from './normal'
import { tesseract } from './tesseract'

// Subject folder for the multivariable, probability and 4D demonstrations.
export const concepts: Concept[] = [vectorField, surfaceFlux, galtonBoard, diceExperiment, normalDistribution, tesseract]

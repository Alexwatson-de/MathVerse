import type { Concept } from '../types'
import { solidsLab } from './solids'
import { conicSections } from './conics'
import { crossSections } from './sections'
import { pythagoras } from './pythagoras'
import { unitCircle } from './unit-circle'
import { completingSquare } from './completing-square'

// Geometry subject folder: solids, conics, sections and the Pythagorean proof,
// plus the unit circle (Trigonometry) and completing the square (Algebra).
export const concepts: Concept[] = [solidsLab, conicSections, crossSections, pythagoras, unitCircle, completingSquare]

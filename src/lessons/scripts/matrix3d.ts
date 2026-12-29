import { sanitize, type Concept, type Values } from '../../concepts/types'
import type { LessonBuilder } from '../compile'
import type { SceneInput } from '../schema'
import { at, num, read, readText } from '../facts'

const SCALING = 2,
  ROTATION_Z = 0,
  SHEAR = 4

/** The matrix with its numbers, as the model writes it during the "columns" stage. */
function matrixTex(concept: Concept, v: Values) {
  const m = concept.model(v)
  const tex = at(m, 'columns', 0.6).tex
  if (!tex) throw Error('matrix-3d: no matrix TeX in the columns stage')
  return { model: m, tex }
}

/** Linear transformations of 3D space: scaling, rotation, shear, then volume and orientation. */
export const matrixLesson: LessonBuilder = ({ concept, values, model }) => {
  const preset = (p: number) => sanitize(concept, { ...values, preset: p })
  const scale = matrixTex(concept, preset(SCALING))
  const rot = matrixTex(concept, preset(ROTATION_Z))
  const shear = matrixTex(concept, preset(SHEAR))
  const detOf = (m: typeof model) => read(at(m, 'volume', 1), 'det A')
  const dScale = detOf(scale.model),
    dRot = detOf(rot.model),
    dShear = detOf(shear.model)
  const end = at(model, 'volume', 1)
  const det = read(end, 'det A'),
    vol = read(end, 'Measured volume'),
    hand = readText(end, 'Handedness')
  const s = values.s

  const play = (id: string, title: string, v: Values, narration: SceneInput['narration'], formula: string, extra: Partial<SceneInput> = {}): SceneInput => ({
    id,
    title,
    values: v,
    from: { stage: 'columns', at: 0 },
    to: { stage: 'transform', at: 1 },
    pace: 'fit',
    narration,
    formula,
    keyValues: ['det M(t)', 'M(t)î', 'M(t)ĵ', 'M(t)k̂'],
    camera: { view: 'default', mode: 'glide' },
    cues: [{ at: 'narration', sfx: 'rotate' }],
    ...extra,
  })

  return {
    id: 'matrix-3d',
    concept: 'matrix-3d',
    title: 'Matrices transform space',
    lead: 'A 3 by 3 matrix moves every point of space at once: its columns say where the three axis arrows land, and its determinant says how volumes scale.',
    question: 'What does multiplying by a matrix do to all of space?',
    formula: 'A\\mathbf x = x\\,\\mathbf c_1 + y\\,\\mathbf c_2 + z\\,\\mathbf c_3',
    result: `A scaling multiplies volume by ${num(dScale, 3)}, a rotation and a shear keep it at ${num(dRot, 3)} and ${num(dShear, 3)}, and this matrix scales volume by |det A| = ${num(Math.abs(det), 3)}.`,
    resultFormula: `\\text{volume factor} = |\\det A| = ${num(Math.abs(det), 3)}`,
    application:
      'Every 3D game and animation moves its models with matrices like these, millions of times per second. Engineers use the same matrices to describe how a material stretches and shears under load.',
    summary: 'Columns are the images of the axis arrows. Lines stay lines, the origin stays put, and |det A| is the factor by which every volume changes.',
    music: 'focus',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'Matrices transform space',
        values: preset(SCALING),
        from: { stage: 'space', at: 0 },
        to: { stage: 'space', at: 1 },
        narration: {
          simple: 'A matrix can move all of space at once. Watch a glass cube, a grid of points, and the letter F.',
          standard: 'A 3 by 3 matrix moves every point of space at the same time. Here is a glass unit cube, a lattice of points, and a letter F. The red, green and blue arrows are the axis directions.',
        },
        formula: '\\mathbf x = x\\,\\hat\\imath + y\\,\\hat\\jmath + z\\,\\hat k',
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      play(
        'scaling',
        'Scaling',
        preset(SCALING),
        {
          simple: `Scaling stretches space along the axes: by ${num(values.sx)} in x, ${num(values.sy)} in y and ${num(values.sz)} in z. Volumes are multiplied by ${num(dScale, 3)}.`,
          standard: `First, scaling. The numbers on the diagonal, ${num(values.sx)}, ${num(values.sy)} and ${num(values.sz)}, stretch or squash each axis. The cube becomes a box, and every volume is multiplied by their product, ${num(dScale, 3)}.`,
        },
        scale.tex,
        { keyValues: ['A row 1', 'A row 2', 'A row 3', 'det M(t)'] },
      ),
      play(
        'rotation',
        'Rotation',
        preset(ROTATION_Z),
        {
          simple: `A rotation turns space by ${num(values.theta, 0)} degrees around the z-axis. Nothing stretches, so volume stays ${num(dRot, 3)}.`,
          standard: `Next, a rotation about the z-axis by ${num(values.theta, 0)}°. The columns are cos θ and sin θ combinations, so every length is kept. The cube turns without changing shape, and the determinant is ${num(dRot, 3)}.`,
        },
        rot.tex,
        { keyValues: ['A row 1', 'A row 2', 'A row 3', 'det M(t)'], camera: { view: 'top', mode: 'glide' } },
      ),
      play(
        'shear',
        'Shear',
        preset(SHEAR),
        {
          simple: `A shear slides layers of space over each other, like a deck of cards. The cube leans, but its volume stays ${num(dShear, 3)}.`,
          standard: `Now a shear: x moves by ${num(s)} times z. Layers slide over each other like a deck of cards. The cube leans into a slanted box, but its volume stays ${num(dShear, 3)}.`,
        },
        shear.tex,
        { keyValues: ['A row 1', 'A row 2', 'A row 3', 'det M(t)'], camera: { view: 'default', mode: 'glide' } },
      ),
      {
        id: 'volume',
        title: 'Volume and the determinant',
        values,
        from: { stage: 'transform', at: 0 },
        to: { stage: 'volume', at: 1 },
        pace: 'fit',
        narration: {
          simple: `Any matrix turns the cube into a slanted box. Its volume, ${num(vol, 3)}, is the size of the determinant.`,
          standard: `For a general matrix like this one, the cube becomes a slanted box. Its measured volume is ${num(vol, 3)}, exactly the absolute value of the determinant: every volume in space is multiplied by this factor.`,
        },
        formula: '\\text{volume} = |\\det A| = |\\mathbf c_1\\cdot(\\mathbf c_2\\times\\mathbf c_3)|',
        keyValues: ['det A', 'Measured volume', 'Handedness'],
        camera: { view: 'volume', mode: 'glide' },
        cues: [{ at: 'narration', sfx: 'reveal' }],
      },
      {
        id: 'lines',
        title: 'Lines stay lines',
        optional: true,
        values,
        from: { stage: 'lattice', at: 0 },
        to: { stage: 'lattice', at: 1 },
        narration: {
          simple: 'From another side you can see that straight rows of points stay straight and evenly spaced.',
          standard: `Seen from another side, every row of lattice points is still a straight line, rows stay parallel and the spacing stays even. That is what linear means. The space is still ${hand}.`,
        },
        formula: 'A(\\mathbf p + s\\,\\mathbf d) = A\\mathbf p + s\\,A\\mathbf d',
        keyValues: ['Handedness', 'rank A'],
        camera: { view: 'orbit', mode: 'orbit', degrees: 35 },
      },
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        values,
        from: { stage: 'summary', at: 0 },
        to: { stage: 'summary', at: 1 },
        narration: {
          simple: `The columns show where the axes go, and the determinant shows how volume changes: here by ${num(Math.abs(det), 3)}. Every 3D game moves its scenes this way.`,
          standard: `So a matrix is a motion of space. Its columns show where the axis arrows land, and its determinant, ${num(det, 3)}, shows how every volume scales. Every 3D game and animation moves its models with matrices like these.`,
        },
        formula: `\\det A = ${num(det, 3)}`,
        keyValues: ['det A', 'Handedness'],
        camera: { view: 'default', mode: 'orbit', degrees: 25 },
      },
    ],
  }
}

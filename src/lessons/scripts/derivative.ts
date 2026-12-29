import type { LessonBuilder } from '../compile'
import { at, crossing, num, read, stage } from '../facts'

/** Written and TeX forms of each function option and its derivative (checked against the model in tests). */
export const derivativeForms = [
  { f: 'x²', fTex: 'x^2', d: '2x', dTex: '2x', words: 'x squared' },
  { f: 'x³ − 3x', fTex: 'x^3 - 3x', d: '3x² − 3', dTex: '3x^2 - 3', words: 'x cubed minus 3 x' },
  { f: 'sin x', fTex: '\\sin x', d: 'cos x', dTex: '\\cos x', words: 'sine x' },
  { f: '½eˣ', fTex: '\\tfrac12 e^x', d: '½eˣ', dTex: '\\tfrac12 e^x', words: 'one half e to the x' },
] as const

/** The derivative as the limit of secant slopes, then as a new function. */
export const derivativeLesson: LessonBuilder = ({ values, model }) => {
  const form = derivativeForms[values.fn] ?? derivativeForms[0]
  const P = at(model, 'point', 1)
  const x = read(P, 'x'),
    y = read(P, 'f(x)')
  const sec = at(model, 'secant', 1)
  const h = read(sec, 'h'),
    msec = read(sec, 'Secant slope Δy/Δx')
  const lim = at(model, 'limit', 1)
  const hSmall = read(lim, 'h'),
    mSmall = read(lim, 'Secant slope Δy/Δx')
  const tan = at(model, 'tangent', 1)
  const slope = read(tan, 'Tangent slope f′(x)')
  // Where the tangent is horizontal during the sweep, if anywhere (sign change of the model's slope).
  const sw = stage(model, 'sweep')
  const flatT = crossing(model, (f) => read(f, 'Tangent slope f′(x)'), sw.start, sw.end)
  const flatX = flatT === null ? null : read(model.at(flatT), 'x')
  const flat =
    flatX === null
      ? 'This curve rises everywhere, so its slope never reaches zero.'
      : `At x = ${num(flatX)} the tangent is flat: the slope is zero, at a peak or a valley.`

  return {
    id: 'derivative',
    concept: 'derivative',
    title: 'The derivative',
    lead: 'The derivative measures how fast a quantity is changing at one exact instant: the slope of a curve at a single point.',
    question: `How steep is the curve f(x) = ${form.f} at one single point?`,
    formula: "f'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}",
    result: `For f(x) = ${form.f}, the derivative is f′(x) = ${form.d}; at x = ${num(x)} the slope is ${num(slope)}.`,
    resultFormula: `\\frac{d}{dx}\\left[${form.fTex}\\right] = ${form.dTex}`,
    application:
      'A speedometer shows a derivative: how fast distance is changing right now. Engineers use derivatives for rates of cooling and flow, and economists use them for the cost of one more unit.',
    summary: 'Secant slopes average the change over a gap h. Shrinking the gap to zero gives the tangent slope, the derivative.',
    music: 'focus',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'The derivative',
        from: { stage: 'curve', at: 0 },
        to: { stage: 'curve', at: 1 },
        narration: {
          simple: `Here is the curve f(x) = ${form.f}. Some parts are steep and some are flat. How steep is it at one single point?`,
          standard: `Here is the curve f(x) = ${form.f}. Some stretches climb steeply, others are almost flat. The derivative answers one question: how steep is the curve at a single point?`,
        },
        formula: `f(x) = ${form.fTex}`,
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'point',
        title: 'Choose a point',
        from: { stage: 'point', at: 0 },
        to: { stage: 'point', at: 1 },
        narration: {
          simple: `Pick a point P on the curve, at x = ${num(x)}. Its height is ${num(y)}.`,
          standard: `Pick one point to study: P, at x = ${num(x)}, where f(x) = ${num(y)}.`,
        },
        formula: `P = (x,\\ f(x)) = (${num(x)},\\ ${num(y)})`,
        keyValues: ['x', 'f(x)'],
        cues: [{ at: 'narration', sfx: 'select' }],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'secant',
        title: 'A second point and a secant',
        from: { stage: 'secant', at: 0 },
        to: { stage: 'secant', at: 1 },
        narration: {
          simple: `Add a second point Q nearby and join them with a straight line. Its slope is ${num(msec)}: the average steepness between the two points.`,
          standard: `A second point Q sits a distance h = ${num(h)} away. The straight line through P and Q is a secant. Its slope, change in y over change in x, is ${num(msec)}: an average rate of change.`,
        },
        formula: 'm_{PQ} = \\frac{f(x+h) - f(x)}{h}',
        keyValues: ['h', 'Secant slope Δy/Δx'],
        cues: [{ at: 'narration', sfx: 'connect' }],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'limit',
        title: 'Let h shrink to zero',
        from: { stage: 'limit', at: 0 },
        to: { stage: 'limit', at: 1 },
        pace: 'fit',
        narration: {
          simple: `Now slide Q toward P. The line turns less and less, and its slope settles near ${num(mSmall)}.`,
          standard: `Now let h shrink toward zero. The secant pivots less and less and settles onto one line. When h is ${num(hSmall, 3)}, its slope is ${num(mSmall, 3)}.`,
        },
        formula: "f'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}",
        keyValues: ['h', 'Secant slope Δy/Δx', '|secant − f′(x)|'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'tangent',
        title: 'The tangent slope',
        from: { stage: 'tangent', at: 0 },
        to: { stage: 'tangent', at: 1 },
        narration: {
          simple: `The line the secants settle on is the tangent. Its slope, ${num(slope)}, is the derivative at P.`,
          standard: `The line the secants approach is the tangent. Its slope is the derivative: f′ of ${num(x)} = ${num(slope)}. Right at P, the curve rises ${num(slope)} units for every unit to the right.`,
        },
        formula: `f'(x) = ${form.dTex} \\;\\Rightarrow\\; f'(${num(x)}) = ${num(slope)}`,
        keyValues: ['Tangent slope f′(x)'],
        cues: [{ at: 'narration', sfx: 'reveal' }],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'sweep',
        title: 'Slope as a new function',
        from: { stage: 'sweep', at: 0 },
        to: { stage: 'sweep', at: 1 },
        pace: 'fit',
        narration: {
          simple: `Now P moves along the curve, and its slope is drawn on the panel behind. ${flat}`,
          standard: `Now P travels along the curve. The tangent tilts with it, and each slope is plotted on the panel behind, tracing a new curve: the derivative. ${flat}`,
        },
        formula: `(x,\\ \\textcolor{#ffb369}{f'(x)}),\\quad f'(x) = ${form.dTex}`,
        keyValues: ['x', 'Tangent slope f′(x)'],
        camera: { view: 'sweep', mode: 'glide' },
      },
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        from: { stage: 'summary', at: 0 },
        to: { stage: 'summary', at: 1 },
        narration: {
          simple: `So the derivative of ${form.f} is ${form.d}. A car's speedometer shows exactly this kind of rate of change.`,
          standard: `So the derivative of ${form.f} is ${form.d}, and at x = ${num(x)} the slope is ${num(slope)}. A speedometer shows a derivative: how fast distance is changing right now.`,
        },
        formula: `\\frac{d}{dx}\\left[${form.fTex}\\right] = \\textcolor{#ffb369}{${form.dTex}}`,
        keyValues: ['x', 'Tangent slope f′(x)'],
        camera: { view: 'oblique', mode: 'glide' },
      },
    ],
  }
}

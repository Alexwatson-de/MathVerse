import type { LessonBuilder } from '../compile'
import { at, num, read, readText } from '../facts'

const fnTex = ['x^2', '\\sin x + 1.2', 'x^3 - 3x + 1', '\\sqrt{x}']
const ruleWords = ['its left end', 'its right end', 'its midpoint', 'both ends, joined by a straight top']

/** Integration as the limit of Riemann sums. */
export const riemannLesson: LessonBuilder = ({ values, model }) => {
  const f = readText(model.at(0), 'f(x)')
  const tex = fnTex[values.fn] ?? 'f(x)'
  const a = values.a,
    b = values.b
  const strips = at(model, 'strips', 1)
  const n = read(strips, 'n (strips)'),
    dx = read(strips, 'Width Δx')
  const exact = read(at(model, 'region', 1), 'Exact integral F(b) − F(a)')
  const built = at(model, 'build', 1)
  const sum = read(built, 'Running sum Σ')
  const err = at(model, 'error', 1)
  const Sn = read(err, 'Approximate sum Sₙ'),
    E = read(err, 'Absolute error |Sₙ − ∫|')
  const fine = at(model, 'refine', 1)
  const nFine = read(fine, 'n (strips)'),
    sFine = read(fine, 'Approximate sum Sₙ'),
    eFine = read(fine, 'Absolute error |Sₙ − ∫|')
  const rule = ruleWords[values.rule] ?? 'one chosen point'
  const direction = Sn < exact ? 'too small' : 'too large'

  return {
    id: 'riemann',
    concept: 'riemann',
    title: 'Integration as accumulation',
    lead: 'A definite integral adds up thin strips under a curve; as the strips get thinner, the sum becomes the exact area.',
    question: `How much area lies under y = ${f} between x = ${num(a)} and x = ${num(b)}?`,
    formula: '\\int_a^b f(x)\\,dx = \\lim_{n\\to\\infty}\\sum_{i=1}^{n} f(x_i^*)\\,\\Delta x',
    result: `The area under y = ${f} from ${num(a)} to ${num(b)} is ${num(exact, 3)}.`,
    resultFormula: `\\int_{${num(a)}}^{${num(b)}} ${tex}\\,dx = ${num(exact, 4)}`,
    application:
      'Integrals add up anything that accumulates: distance from a speed, water from a flow rate, or the energy a solar panel collects over a day.',
    summary: 'Cut the interval into strips, add strip areas, and let the strips get thinner: the limit of the sums is the integral.',
    music: 'night',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'Integration as accumulation',
        from: { stage: 'curve', at: 0 },
        to: { stage: 'curve', at: 1 },
        narration: {
          simple: `Here is the curve y = ${f}. How much area lies under it, between ${num(a)} and ${num(b)}?`,
          standard: `Integration answers an accumulation question. Here is the curve y = ${f}. How much area lies under it, between x = ${num(a)} and x = ${num(b)}?`,
        },
        formula: `f(x) = ${tex}`,
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'region',
        title: 'The region to measure',
        from: { stage: 'interval', at: 0 },
        to: { stage: 'region', at: 1 },
        pace: 'fit',
        narration: {
          simple: `The glass slab is the region we want to measure. Area above the axis counts as positive.`,
          standard: `The glass slab is the exact region we want to measure, from ${num(a)} to ${num(b)}. Area above the axis counts as positive, and area below counts as negative. The column on the right marks the exact total, ${num(exact, 3)}.`,
        },
        formula: '\\int_{\\textcolor{#ffb369}{a}}^{\\textcolor{#ffb369}{b}} f(x)\\,dx',
        keyValues: ['Interval [a, b]', 'Exact integral F(b) − F(a)'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'strips',
        title: 'Cut into strips',
        from: { stage: 'strips', at: 0 },
        to: { stage: 'strips', at: 1 },
        narration: {
          simple: `Cut the interval into ${num(n, 0)} equal strips, each ${num(dx, 3)} wide.`,
          standard: `Cut the interval into n = ${num(n, 0)} equal strips. Each strip is the interval's length divided by n, so its width is Δx = ${num(dx, 3)}.`,
        },
        formula: `\\Delta x = \\frac{b-a}{n} = ${num(dx, 3)}`,
        keyValues: ['n (strips)', 'Width Δx'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'build',
        title: 'Add up the blocks',
        from: { stage: 'build', at: 0 },
        to: { stage: 'build', at: 1 },
        pace: 'fit',
        narration: {
          simple: `Each strip becomes a block as tall as the curve at ${rule}. Adding the blocks gives ${num(sum, 3)}.`,
          standard: `Each strip becomes a block whose height is the curve at ${rule}. Block by block, their areas pour into the column. Together the ${num(n, 0)} blocks add up to ${num(sum, 3)}.`,
        },
        formula: 'S_n = \\sum_{i=1}^{n} f(x_i^*)\\,\\Delta x',
        keyValues: ['Strips added', 'Running sum Σ'],
        cues: [{ at: 'narration', sfx: 'accumulate' }],
        camera: { view: 'oblique', mode: 'glide' },
      },
      {
        id: 'error',
        title: 'Where the error lives',
        from: { stage: 'error', at: 0 },
        to: { stage: 'error', at: 1 },
        narration: {
          simple: `The blocks don't match the curve exactly. This sum is ${num(E, 3)} ${direction}.`,
          standard: `Compare the block tops with the curve. Amber slivers are area the blocks missed, violet slivers are area they over-counted. With ${num(n, 0)} strips the sum is ${num(Sn, 3)}, which is ${num(E, 3)} ${direction}.`,
        },
        formula: 'E_n = S_n - \\int_a^b f(x)\\,dx',
        keyValues: ['Approximate sum Sₙ', 'Absolute error |Sₙ − ∫|'],
        camera: { view: 'front', mode: 'glide' },
      },
      {
        id: 'refine',
        title: 'Thinner strips',
        from: { stage: 'refine', at: 0 },
        to: { stage: 'refine', at: 1 },
        pace: 'fit',
        narration: {
          simple: `Now split every strip in two, again and again. With ${num(nFine, 0)} strips the sum is ${num(sFine, 3)}, very close to the true area.`,
          standard: `Now every strip splits in two, again and again. The slivers shrink and the column settles. With ${num(nFine, 0)} strips the sum is ${num(sFine, 3)}, only ${num(eFine, 3)} away from the exact area.`,
        },
        formula: 'S_{2n}:\\ \\Delta x \\to \\tfrac{\\Delta x}{2}',
        keyValues: ['n (strips)', 'Approximate sum Sₙ', 'Absolute error |Sₙ − ∫|'],
        cues: [{ at: 'narration', sfx: 'accumulate' }],
        camera: { view: 'front', mode: 'glide' },
      },
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        from: { stage: 'limit', at: 0 },
        to: { stage: 'limit', at: 1 },
        narration: {
          simple: `In the limit, the sum becomes the exact area: ${num(exact, 3)}. That limit is the definite integral.`,
          standard: `In the limit of ever thinner strips, the sum becomes the exact area, ${num(exact, 3)}. That limit is the definite integral. It is how distance is added up from speed, or water from a flow rate.`,
        },
        formula: `\\int_{${num(a)}}^{${num(b)}} ${tex}\\,dx = \\textcolor{#4ce7c2}{${num(exact, 4)}}`,
        keyValues: ['Exact integral F(b) − F(a)', 'Approximate sum Sₙ'],
        camera: { view: 'column', mode: 'glide' },
      },
    ],
  }
}

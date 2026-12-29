import type { LessonBuilder } from '../compile'
import { at, crossing, num, read, stage } from '../facts'

/** Projectile motion: launch components, rise, apex, fall, landing. Numbers come from the model's readouts. */
export const projectileLesson: LessonBuilder = ({ values, model }) => {
  const start = model.at(0)
  const v0 = values.v0,
    angle = values.angle,
    h0 = values.h0,
    g = values.g
  const vx = read(start, 'vₓ'),
    vy0 = read(start, 'v_y')
  const end = at(model, 'landing', 1)
  const H = read(end, 'Max height'),
    R = read(end, 'Range R'),
    T = read(end, 'Flight time T'),
    impact = read(end, 'speed |v|')
  // The apex is where the model's vertical velocity changes sign.
  const rise = stage(model, 'rise'),
    fall = stage(model, 'fall')
  const apexT = crossing(model, (f) => read(f, 'v_y'), rise.start, fall.end) ?? stage(model, 'apex').start
  const apex = model.at(apexT)
  const tApex = read(apex, 't')
  const compare = values.compare === 1
  const range = (deg: number) => `${num(deg, 0)}°`

  return {
    id: 'projectile',
    concept: 'projectile',
    title: 'Projectile motion',
    lead: 'A thrown ball moves sideways at a steady speed while gravity changes its vertical speed, so its path is a parabola.',
    question: 'How high does the ball go, how long does it fly, and where does it land?',
    formula: '\\vec r(t) = \\left(v_0\\cos\\theta\\, t,\\; h_0 + v_0\\sin\\theta\\, t - \\tfrac12 g t^2\\right)',
    result: `Maximum height ${num(H)} m, flight time ${num(T)} s, range ${num(R)} m.`,
    resultFormula: `R = ${num(R)}\\,\\text{m},\\quad T = ${num(T)}\\,\\text{s},\\quad y_{max} = ${num(H)}\\,\\text{m}`,
    application:
      'The same equations aim a basketball shot, set the angle of a garden sprinkler and estimate where a long jumper lands. For fast or light objects, engineers add air resistance.',
    summary: 'Split the launch velocity into parts: the sideways part never changes, the vertical part falls by g every second. Together they give a parabola.',
    music: 'calm',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'Projectile motion',
        purpose: 'Name the concept and pose the question.',
        from: { stage: 'setup', at: 0 },
        to: { stage: 'setup', at: 0 },
        narration: {
          simple: `A ball is launched at ${num(v0)} m/s, ${range(angle)} above the ground. How high does it go, and where does it land?`,
          standard: `A ball is launched at ${num(v0)} m/s, ${range(angle)} above the horizontal, from a height of ${num(h0)} m. How high does it go, how long does it fly, and where does it land?`,
        },
        formula: '\\vec r(t) = \\left(x(t),\\ y(t)\\right)',
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'components',
        title: 'Split the launch velocity',
        purpose: 'Velocity components at launch.',
        from: { stage: 'setup', at: 0 },
        to: { stage: 'setup', at: 1 },
        narration: {
          simple: `The launch speed splits into a sideways part of ${num(vx)} m/s and an upward part of ${num(vy0)} m/s.`,
          standard: `First, split the launch velocity into two parts. The sideways part is v₀ cos θ, which is ${num(vx)} m/s. The upward part is v₀ sin θ, which is ${num(vy0)} m/s.`,
          detailed: `First, split the launch velocity into two parts. The sideways part is v₀ cos θ, which is ${num(vx)} m/s. The upward part is v₀ sin θ, which is ${num(vy0)} m/s. With no air resistance, these two motions are independent of each other.`,
        },
        formula: '\\textcolor{#63b4ff}{v_x = v_0\\cos\\theta}\\qquad \\textcolor{#ffb369}{v_{y0} = v_0\\sin\\theta}',
        keyValues: ['vₓ', 'v_y'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'rise',
        title: 'Gravity slows the rise',
        purpose: 'Constant downward acceleration; constant horizontal velocity.',
        from: { stage: 'rise', at: 0 },
        to: { t: apexT },
        narration: {
          simple: `Gravity pulls down all the time. The upward speed shrinks, but the sideways speed stays at ${num(vx)} m/s.`,
          standard: `Gravity pulls down the whole time, at ${num(g)} m/s². On the way up, the upward speed drops by ${num(g)} m/s every second, while the sideways speed stays at ${num(vx)} m/s.`,
        },
        formula: '\\textcolor{#ffb369}{v_y = v_0\\sin\\theta - g t}',
        keyValues: ['v_y', 'vₓ', 'a_y'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'apex',
        title: 'The highest point',
        purpose: 'Vertical velocity is zero at the apex.',
        from: { t: apexT },
        to: { t: apexT },
        narration: {
          simple: `At the top, the ball stops rising for an instant. It is ${num(H)} m high, and still moving sideways.`,
          standard: `At the top, the vertical velocity is exactly zero, but the ball is still moving sideways at ${num(vx)} m/s. It gets there after ${num(tApex)} s, at a height of ${num(H)} m.`,
          detailed: `At the top, the vertical velocity is exactly zero, but the ball is still moving sideways at ${num(vx)} m/s. Setting the vertical velocity to zero gives t = v₀ sin θ / g = ${num(tApex)} s, and a height of ${num(H)} m.`,
        },
        formula: '\\textcolor{#ffb369}{v_y = 0}\\;\\Rightarrow\\; y_{max} = h_0 + \\frac{(v_0\\sin\\theta)^2}{2g}',
        keyValues: ['v_y', 'Max height', 't'],
        camera: { view: 'default', mode: 'glide' },
        cues: [{ at: 'narration', sfx: 'select' }],
      },
      {
        id: 'fall',
        title: 'Falling along a parabola',
        purpose: 'Speed grows on the way down; the path is a parabola.',
        from: { t: apexT },
        to: { stage: 'fall', at: 1 },
        narration: {
          simple: 'After the top, gravity speeds the ball up on the way down. The path is a curve called a parabola.',
          standard: 'After the top, gravity speeds the ball up on the way down. Height is a quadratic in time, and the sideways distance grows steadily, so the path is a parabola.',
        },
        formula: 'y(t) = h_0 + v_0\\sin\\theta\\, t - \\tfrac12 \\textcolor{#ff779e}{g} t^2',
        keyValues: ['v_y', 'speed |v|', 'y'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'landing',
        title: 'Landing',
        purpose: 'Flight time, range and impact speed.',
        from: { stage: 'landing', at: 0 },
        to: { stage: 'landing', at: 1 },
        narration: {
          simple: `The ball lands after ${num(T)} s, ${num(R)} m away.`,
          standard: `The ball lands after ${num(T)} s, ${num(R)} m from the launcher, hitting the ground at ${num(impact)} m/s.`,
          detailed: `The ball lands after ${num(T)} s, when y returns to zero. The range is the sideways speed times the flight time: ${num(vx)} m/s × ${num(T)} s = ${num(R)} m. It hits the ground at ${num(impact)} m/s.`,
        },
        formula: 'R = v_x\\,T',
        keyValues: ['Flight time T', 'Range R', 'speed |v|'],
        camera: { view: 'default', mode: 'glide' },
        cues: [{ at: 0.2, sfx: 'connect' }],
      },
      ...(compare
        ? [
            {
              id: 'compare',
              title: 'A second launch',
              purpose: 'Same speed, different angle.',
              optional: true,
              from: { stage: 'landing', at: 1 },
              to: { stage: 'landing', at: 1 },
              narration: {
                simple: `Launcher B uses the same speed at ${range(values.angleb)}. It lands ${num(read(end, 'B: range'))} m away.`,
                standard: `Launcher B fires at ${num(values.v0b)} m/s and ${range(values.angleb)}. It lands ${num(read(end, 'B: range'))} m away, so the angle alone changes where the ball comes down.`,
              },
              formula: 'R = v_0\\cos\\theta \\cdot T',
              keyValues: ['B: range', 'Range R'],
              camera: { view: 'top', mode: 'glide' as const },
            },
          ]
        : []),
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        purpose: 'State the result and where it is used.',
        from: { stage: 'landing', at: 1 },
        to: { stage: 'landing', at: 1 },
        narration: {
          simple: `So the ball rises to ${num(H)} m, flies for ${num(T)} s and lands ${num(R)} m away. The same idea helps aim a basketball shot.`,
          standard: `So the ball rises to ${num(H)} m, stays in the air for ${num(T)} s and lands ${num(R)} m away. The same equations aim a basketball shot or a garden sprinkler.`,
        },
        formula: `R = ${num(R)}\\,\\text{m},\\quad T = ${num(T)}\\,\\text{s}`,
        keyValues: ['Max height', 'Flight time T', 'Range R'],
        camera: { view: 'oblique', mode: 'orbit', degrees: 18 },
      },
    ],
  }
}

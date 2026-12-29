import type { LessonBuilder } from '../compile'
import { at, crossing, num, read, stage } from '../facts'

/** The pendulum: equilibrium, displacement, gravity's restoring component, speed, turning point, period. */
export const pendulumLesson: LessonBuilder = ({ values, model }) => {
  const L = values.L,
    theta0 = values.theta0
  const rest = model.at(0)
  const held = at(model, 'setup', 1)
  const PE0 = read(held, 'PE')
  const rel = stage(model, 'release')
  const released = model.at(rel.start + 0.02)
  const at0 = Math.abs(read(released, 'a_t = Lθ″'))
  // Events found in the simulated motion itself.
  const bottomT = crossing(model, (f) => read(f, 'θ'), rel.start + 0.01, rel.start + 6) ?? stage(model, 'bottom').start
  const bottom = model.at(bottomT)
  const vmax = read(bottom, 'speed v = L|ω|')
  const turnT = crossing(model, (f) => read(f, "ω = θ'"), bottomT + 0.05, bottomT + 6) ?? stage(model, 'turning').start
  const turn = model.at(turnT)
  const thetaTurn = read(turn, 'θ')
  const per = at(model, 'period', 1)
  const T = read(per, 'T exact (elliptic K, b = 0)'),
    T0 = read(per, 'T₀ = 2π√(L/g)'),
    err = read(per, 'Small-angle period error')
  const E0 = read(at(model, 'energy', 1), 'E total')
  const damped = values.b > 0

  return {
    id: 'pendulum',
    concept: 'pendulum',
    title: 'The pendulum',
    lead: 'A pendulum swings because gravity always pulls it back toward the middle; the time for one swing depends on its length.',
    question: 'Why does a pendulum swing back and forth, and how long does one swing take?',
    formula: '\\ddot\\theta = -\\frac{g}{L}\\sin\\theta',
    result: `This ${num(L)} m pendulum released from ${num(theta0, 0)}° swings with a period of ${num(T)} s; the small-angle formula gives ${num(T0)} s.`,
    resultFormula: `T = ${num(T)}\\,\\text{s},\\quad T_0 = 2\\pi\\sqrt{L/g} = ${num(T0)}\\,\\text{s}`,
    application:
      'Pendulum clocks kept accurate time for three centuries. The same restoring-force idea explains playground swings, loads hanging from cranes, and the sensors inside seismometers.',
    summary: 'Gravity’s pull along the arc is a restoring force. The bob trades height for speed, stops at the turning points, and repeats with a fixed period.',
    music: 'calm',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'The pendulum',
        from: { t: 0 },
        to: { t: 0 },
        narration: {
          simple: 'A pendulum is a weight on a rod that can swing. Why does it swing back and forth, and how long does one swing take?',
          standard: `This pendulum is a brass bob on a light rod, ${num(L)} m long. Why does it swing back and forth, and how long does one swing take?`,
        },
        formula: '\\ddot\\theta = -\\frac{g}{L}\\sin\\theta',
        keyValues: [],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'equilibrium',
        title: 'Equilibrium',
        from: { t: 0 },
        to: { t: 0 },
        narration: {
          simple: 'Left alone, the bob hangs straight down and stays still. This is equilibrium.',
          standard: 'Left alone, the bob hangs straight down. Gravity pulls along the rod and the rod pulls back, so nothing pushes it sideways. This resting position is called equilibrium.',
        },
        formula: '\\theta = 0',
        keyValues: ['θ'],
        camera: { view: 'close', mode: 'glide' },
      },
      {
        id: 'displacement',
        title: 'Displacement',
        from: { stage: 'setup', at: 0 },
        to: { stage: 'setup', at: 1 },
        narration: {
          simple: `Now pull the bob aside to ${num(theta0, 0)}°. It rises a little, and stores ${num(PE0)} J of energy.`,
          standard: `Now pull the bob aside to ${num(theta0, 0)}°. This angle is the displacement. The bob is lifted above its lowest point, so it now stores ${num(PE0)} J of potential energy.`,
        },
        formula: `\\theta_0 = ${num(theta0, 0)}^\\circ`,
        keyValues: ['θ', 'PE'],
        camera: { view: 'default', mode: 'glide' },
        cues: [{ at: 'narration', sfx: 'select' }],
      },
      {
        id: 'gravity',
        title: 'Gravity and the restoring force',
        from: { stage: 'release', at: 0 },
        to: { stage: 'release', at: 0 },
        narration: {
          simple: `Let go. Gravity pulls down, and the part of it along the swing path pulls the bob back toward the middle.`,
          standard: `Let go. Gravity pulls straight down, but the rod cancels the part along it. What is left points along the arc, back toward the middle: g sin θ, here ${num(at0)} m/s². That is the restoring force.`,
        },
        formula: '\\textcolor{#ffb369}{a_t = -g\\sin\\theta}',
        keyValues: ['θ', 'a_t = Lθ″'],
        camera: { view: 'close', mode: 'glide' },
      },
      {
        id: 'velocity',
        title: 'Fastest at the bottom',
        from: { stage: 'release', at: 0 },
        to: { t: bottomT },
        rate: 0.25,
        narration: {
          simple: `The bob speeds up as it falls. At the bottom it is fastest: ${num(vmax)} m/s.`,
          standard: `As the bob falls, the restoring force speeds it up. At the lowest point it moves fastest, ${num(vmax)} m/s. Here gravity points along the rod, so for an instant nothing speeds it up or slows it down.`,
        },
        formula: 'v = L\\,|\\dot\\theta|',
        keyValues: ['speed v = L|ω|', 'θ'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'turning',
        title: 'The turning point',
        from: { t: bottomT },
        to: { t: turnT },
        rate: 0.25,
        narration: {
          simple: 'On the far side, gravity slows it down. It stops for an instant, then swings back.',
          standard: `On the far side, the restoring force now slows the bob. At ${num(thetaTurn, 1)}° it stops for an instant: its velocity is zero, but gravity is already pulling it back.`,
        },
        formula: '\\dot\\theta = 0 \\;\\Rightarrow\\; v = 0',
        keyValues: ["ω = θ'", 'θ'],
        camera: { view: 'default', mode: 'glide' },
        cues: [{ at: 'narration', sfx: 'select' }],
      },
      {
        id: 'oscillation',
        title: 'Oscillation and period',
        from: { stage: 'period', at: 0 },
        to: { stage: 'period', at: 1 },
        pace: 'fit',
        narration: {
          simple: `It swings back and forth again and again. One full swing takes ${num(T)} s.`,
          standard: `The motion repeats: an oscillation. One complete back-and-forth swing, the period, takes ${num(T)} s. The small-angle formula 2π √(L / g) predicts ${num(T0)} s, ${num(err, 1)} percent too short at such a wide swing.`,
        },
        formula: `T = ${num(T)}\\,\\text{s}\\quad\\text{vs}\\quad T_0 = 2\\pi\\sqrt{\\frac{L}{g}} = ${num(T0)}\\,\\text{s}`,
        keyValues: ['T exact (elliptic K, b = 0)', 'T₀ = 2π√(L/g)', 'Small-angle period error'],
        camera: { view: 'default', mode: 'glide' },
      },
      {
        id: 'energy',
        title: 'Energy back and forth',
        optional: true,
        from: { stage: 'energy', at: 0 },
        to: { stage: 'energy', at: 0.45 },
        narration: {
          simple: 'Height turns into speed, and speed turns back into height.',
          standard: damped
            ? 'Height turns into speed and back again, while friction slowly removes energy.'
            : `Height turns into speed and back again. Without friction the total energy stays at ${num(E0)} J.`,
        },
        formula: 'E = \\tfrac12 mL^2\\dot\\theta^2 + mgL(1-\\cos\\theta)',
        keyValues: ['KE', 'PE', 'E total'],
        camera: { view: 'energy', mode: 'glide' },
      },
      {
        id: 'result',
        kind: 'result',
        title: 'Result',
        from: { stage: 'period', at: 0 },
        to: { stage: 'period', at: 1 },
        narration: {
          simple: `So a pendulum swings because gravity always pulls it back to the middle. This one takes ${num(T)} s per swing. Pendulum clocks used exactly this to keep time.`,
          standard: `So gravity’s pull along the arc always points back to equilibrium, and the bob overshoots each time. This pendulum, ${num(L)} m long, takes ${num(T)} s per swing. Pendulum clocks kept time this way for three centuries.`,
        },
        formula: `T = ${num(T)}\\,\\text{s}`,
        keyValues: ['T exact (elliptic K, b = 0)', 'T measured (RK4 zero crossings)'],
        camera: { view: 'default', mode: 'orbit', degrees: 20 },
      },
    ],
  }
}

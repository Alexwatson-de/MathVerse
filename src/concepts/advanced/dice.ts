import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ease, phase, sequence, stageIndex } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { buildThrows, categoryOf, DIE, diceOutcomes, diePose, EDGE, FACE_NORMALS, HALF, prefixCounts, restOrientation, theoretical, type Pose, type Throw } from './lib/dice'
import { woodTexture } from './lib/scene'

export const PHYSICAL = 4
const PHYS_SLOT = 3.1,
  PHYS_DUR = 2.5

export type DiceExp = {
  two: boolean
  N: number
  outcomes: number[][]
  categories: number[]
  probs: number[]
  prefix: Int32Array[]
  throws: Throw[][]
  rest0: Pose[]
}
export type DiceData = {
  exp: DiceExp
  t: number
  /** Rolls counted (integer) and the bar heights blending from the previous batch. */
  m: number
  mPrev: number
  blend: number
  intro: number
  counts: number
  theory: number
}

type Batch = { end: number; m: number }

export function diceModel(values: Values) {
  const two = values.mode === 1
  const N = Math.max(PHYSICAL + 2, values.rolls | 0)
  const seed = values.seed | 0
  const stages = sequence([
    {
      id: 'dice',
      label: 'Fair dice',
      duration: 3.5,
      simple: two ? 'Two dice, each with six faces. We will add their top faces. Opposite faces always add up to 7.' : 'A die has six faces, numbered with dots from 1 to 6. On a fair die every face is equally likely to end on top. Opposite faces add up to 7.',
      math: two ? 'Each die is uniform on {1,…,6} and the dice are independent, so each ordered pair (a, b) has probability 1/36. The sum S = a + b ranges over 2,…,12.' : 'A fair die is a uniform random variable on {1, 2, 3, 4, 5, 6}: P(X = k) = 1/6 for each k.',
      advanced: 'Physically, fairness follows from the cube’s symmetry; here the outcome of every roll is drawn from a seeded pseudo-random generator (mulberry32), and the tumbling animation is keyframed to land on exactly that face.',
      tex: two ? `P(a,b) = \\textcolor{${palette.amber}}{\\tfrac{1}{36}}` : `P(X=k) = \\textcolor{${palette.amber}}{\\tfrac16},\\quad k = 1,\\dots,6`,
    },
    {
      id: 'roll',
      label: 'One physical roll',
      duration: PHYS_SLOT + 0.1,
      view: 'table',
      simple: 'The die is thrown, tumbles, bounces and settles. Whatever face ends on top is the result, and its bar in the chart grows by one.',
      math: 'The outcome is drawn first (u ∈ [0,1) → face 1 + ⌊6u⌋); the tumble is then built backward from the final resting orientation, so the top face always matches the draw.',
      advanced: 'The tumble is a decaying rotation about a horizontal axis perpendicular to the throw, q(s) = R(axis, Θ(1 − E(s)))·q_final; the die’s height is always at least its support height on the felt, so corners never sink into the table.',
      tex: two ? `S = \\textcolor{${palette.amber}}{a} + \\textcolor{${palette.rose}}{b}` : `X_1 = \\textcolor{${palette.amber}}{\\text{top face}}`,
    },
    {
      id: 'more',
      label: 'A few more rolls',
      duration: PHYSICAL * PHYS_SLOT - PHYS_SLOT,
      view: 'table',
      simple: 'Roll a few more times. With so few rolls, the bars are very uneven: some results appear twice, others not at all.',
      math: 'The bars show raw counts after each roll. After n rolls the counts add up to n.',
      advanced: 'Small samples routinely look unfair. For example, the chance that 4 rolls of a fair die show 4 different faces is 6·5·4·3/6⁴ ≈ 0.28, so repeats are the norm, not evidence of bias.',
      tex: `\\text{count}_k = \\#\\{i \\le n : X_i = k\\}`,
    },
    {
      id: 'fast',
      label: 'Fast-forward: hundreds of rolls',
      duration: 7,
      simple: 'Now we speed up. Each quick toss stands for a whole batch of rolls, and the bars switch from counts to fractions of all rolls.',
      math: `Relative frequency f̂ₖ = countₖ / n. The number of rolls counted grows geometrically, from ${PHYSICAL} toward ${N}.`,
      advanced: 'Batches are exact prefixes of one pre-generated sequence: the bars after n rolls are the frequencies of the first n draws, whatever the playback position or direction.',
      tex: `\\hat f_k = \\frac{\\textcolor{${palette.teal}}{\\text{count}_k}}{n}`,
    },
    {
      id: 'theory',
      label: 'Theoretical probabilities',
      duration: 5.5,
      view: 'chart',
      simple: two ? 'The amber frames show the theory: a sum of 7 is most likely because six pairs make 7, while only one pair makes 2 or 12.' : 'The amber frames show the theory: every face has probability one sixth, so all bars should end at the same height.',
      math: two ? 'P(S = s) = (6 − |s − 7|)/36 for s = 2,…,12: the triangular distribution 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1 (all /36).' : 'P(X = k) = 1/6 ≈ 0.1667 for every k; E[X] = 3.5, Var X = 35/12 ≈ 2.917.',
      advanced: two ? 'The distribution of a sum is the convolution of the individual distributions; the triangle is the uniform distribution convolved with itself. E[S] = 7, Var S = 35/6.' : 'The discrete uniform distribution maximises entropy on six outcomes. Departures of the bars from 1/6 are sampling noise of size about √(p(1−p)/n).',
      tex: two ? `P(S=s) = \\textcolor{${palette.amber}}{\\frac{6-|s-7|}{36}}` : `P(X=k) = \\textcolor{${palette.amber}}{\\tfrac16}`,
    },
    {
      id: 'lln',
      label: 'Law of large numbers',
      duration: 9.5,
      view: 'chart',
      simple: `As the number of rolls grows to ${N}, the bars settle onto the amber frames. The gap between experiment and theory keeps shrinking.`,
      math: `max |f̂ₖ − pₖ| shrinks roughly like 1/√n; the chart compares it with √(p(1 − p)/n) for p = 1/6.`,
      advanced: 'Weak law: f̂ₖ → pₖ in probability as n → ∞ (Chebyshev: P(|f̂ₖ − pₖ| ≥ ε) ≤ pₖ(1 − pₖ)/(nε²)). The fluctuations themselves are ≈ normal with standard deviation √(pₖ(1 − pₖ)/n) (central limit theorem); they never vanish for finite n.',
      tex: `\\hat f_k \\xrightarrow[n\\to\\infty]{} \\textcolor{${palette.amber}}{p_k},\\quad |\\hat f_k - p_k| \\sim \\sqrt{\\tfrac{p_k(1-p_k)}{n}}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const outcomes = diceOutcomes(two, N, seed)
  const { categories, probs } = theoretical(two)
  const K = categories.length
  const prefix = prefixCounts({ two, outcomes }, N, K)
  const M1 = Math.min(N, Math.max(PHYSICAL + 1, Math.round(N * 0.22)))
  // Display slots: physical throws, then quick throws whose landings close each batch.
  type Slot = { start: number; duration: number; index: number; physical: boolean }
  const slots: Slot[] = []
  const batches: Batch[] = []
  for (let i = 0; i < PHYSICAL; i++) {
    const start = S.roll.start + 0.1 + PHYS_SLOT * i
    slots.push({ start, duration: PHYS_DUR, index: i, physical: true })
    batches.push({ end: start + PHYS_DUR, m: i + 1 })
  }
  const quick = (a: number, b: number, from: number, to: number) => {
    const Q = Math.max(1, Math.floor((b - a) / 0.8))
    const len = (b - a) / Q
    for (let j = 0; j < Q; j++) {
      const m = j === Q - 1 ? to : Math.max(batches.at(-1)!.m + 1, Math.round(from * (to / from) ** ((j + 1) / Q)))
      const start = a + j * len
      slots.push({ start, duration: len * 0.9, index: Math.min(to, m) - 1, physical: false })
      batches.push({ end: start + len * 0.9, m: Math.min(to, m) })
    }
  }
  quick(S.fast.start + 0.15, S.fast.end - 0.3, PHYSICAL, M1)
  quick(S.lln.start + 0.15, S.lln.end - 1.6, M1, N)
  const rest0: Pose[] = [
    { p: [two ? -0.9 : -0.5, HALF, two ? 0.55 : 0], q: restOrientation(5, 0.5) },
    { p: [0.6, HALF, -0.55], q: restOrientation(3, -0.4) },
  ]
  const throws = buildThrows({ two, outcomes }, slots, seed, rest0)
  const exp: DiceExp = { two, N, outcomes, categories, probs, prefix, throws, rest0 }
  const batchAt = (t: number) => {
    let lo = 0,
      hi = batches.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (batches[mid].end <= t) lo = mid + 1
      else hi = mid
    }
    return lo // number of completed batches
  }
  const mAt = (t: number) => {
    const b = batchAt(t)
    return b ? batches[b - 1].m : 0
  }
  const mean = two ? 7 : 3.5
  const variance = two ? 35 / 6 : 35 / 12
  const statsAt = (m: number) => {
    const c = prefix[m]
    let dev = 0,
      chi = 0,
      sum = 0
    for (let k = 0; k < K; k++) {
      dev = Math.max(dev, Math.abs(c[k] / Math.max(1, m) - probs[k]))
      const e = m * probs[k]
      chi += e > 0 ? (c[k] - e) ** 2 / e : 0
      sum += c[k] * categories[k]
    }
    return { dev, chi, mean: m ? sum / m : NaN }
  }
  const logs: number[] = []
  for (let i = 0; i <= 150; i++) {
    const m = Math.max(1, Math.round(N ** (i / 150)))
    if (!logs.includes(m)) logs.push(m)
  }
  const p7 = 1 / 6
  return {
    duration: S.lln.end,
    stages,
    charts: [
      {
        title: 'Largest gap |f̂ₖ − pₖ|',
        xLabel: 'log₁₀ rolls',
        x: (t: number) => Math.log10(Math.max(1, mAt(t))),
        series: [
          { label: 'experiment', color: palette.violet, points: logs.map((m) => [Math.log10(m), statsAt(m).dev] as [number, number]) },
          { label: '√(p(1−p)/n), p = 1/6', color: palette.amber, points: logs.map((m) => [Math.log10(m), Math.sqrt((p7 * (1 - p7)) / m)] as [number, number]) },
        ],
      },
      {
        title: 'Running mean',
        xLabel: 'log₁₀ rolls',
        x: (t: number) => Math.log10(Math.max(1, mAt(t))),
        series: [
          { label: 'empirical mean', color: palette.teal, points: logs.map((m) => [Math.log10(m), statsAt(m).mean] as [number, number]) },
          { label: `E = ${mean}`, color: palette.amber, points: [[0, mean], [Math.log10(N), mean]] as [number, number][] },
        ],
      },
    ],
    at(t: number) {
      const b = batchAt(t)
      const m = b ? batches[b - 1].m : 0
      const mPrev = b > 1 ? batches[b - 2].m : 0
      const blend = b ? ease.out(phase(t, batches[b - 1].end, batches[b - 1].end + 0.3)) : 1
      const st = statsAt(m)
      const stage = stages[stageIndex(stages, t)].id
      const last = m - 1
      const lastStr = last < 0 ? '—' : two ? `${outcomes[0][last]} + ${outcomes[1][last]} = ${outcomes[0][last] + outcomes[1][last]}` : String(outcomes[0][last])
      const kStar = two ? 5 : 5 // index of sum 7 or face 6
      const values: Readout[] = [
        { label: 'Experiment', value: two ? 'Sum of two dice' : 'One die', kind: 'model' },
        { label: 'Rolls counted n', value: m, kind: 'simulation', emphasis: stage === 'fast' || stage === 'lln' },
        { label: 'Last counted roll', value: lastStr, kind: 'simulation' },
        { label: 'Empirical mean', value: m ? st.mean : '—', kind: 'simulation', digits: 4 },
        { label: two ? 'E[S] = 7' : 'E[X] = 3.5', value: mean, kind: 'exact', digits: 4 },
        { label: two ? 'Var S = 35/6' : 'Var X = 35/12', value: variance, kind: 'exact', digits: 4 },
        { label: two ? 'f̂(sum 7)' : 'f̂(face 6)', value: m ? prefix[m][kStar] / m : '—', kind: 'simulation', digits: 4 },
        { label: two ? 'P(sum 7) = 6/36' : 'P(face 6) = 1/6', value: probs[kStar], kind: 'exact', digits: 4 },
        { label: 'max |f̂ₖ − pₖ|', value: m ? st.dev : '—', kind: 'simulation', digits: 4, emphasis: stage === 'lln' },
        { label: '√(p(1−p)/n), p = 1/6', value: m ? Math.sqrt((p7 * (1 - p7)) / m) : '—', kind: 'exact', digits: 4 },
        { label: `χ² (df = ${K - 1})`, value: m ? st.chi : '—', kind: 'simulation', digits: 3 },
      ]
      let tex = two ? `P(S=7) = \\tfrac{6}{36} \\approx 0.167` : `P(X=k) = \\tfrac16 \\approx 0.167`
      let note = two ? 'Two fair dice; we record the sum of the top faces.' : 'A fair die: six faces, each equally likely.'
      const th = diePose(throws[0], rest0[0], t).throw
      const rolling = th && t < th.start + th.duration
      if (stage === 'roll' || stage === 'more') {
        tex = `n = ${m},\\quad \\text{last} = ${last < 0 ? '-' : lastStr.replace(/ /g, '')}`
        note = rolling ? `Roll ${th!.index + 1}: tumbling…` : last >= 0 ? `Roll ${m} shows ${lastStr}. Counts so far: ${Array.from(prefix[m]).join(', ')}.` : 'Ready to throw.'
      } else if (stage === 'fast' || stage === 'lln') {
        tex = `n = ${m},\\quad \\max_k |\\hat f_k - p_k| = ${tn(st.dev, 4)}`
        note = `${m} rolls: largest gap between frequency and probability ${fmt(st.dev, 4)} (typical size √(p(1−p)/n) = ${fmt(Math.sqrt((p7 * (1 - p7)) / Math.max(1, m)), 4)}).`
      } else if (stage === 'theory') {
        tex = two ? `\\hat f(7) = ${tn(prefix[m][5] / Math.max(1, m), 4)}\\ \\text{vs}\\ \\tfrac{6}{36} = 0.1667` : `\\hat f(6) = ${tn(prefix[m][5] / Math.max(1, m), 4)}\\ \\text{vs}\\ \\tfrac16 = 0.1667`
        note = two ? 'Frames: theoretical probabilities 1/36, 2/36, …, 6/36, …, 1/36. Bars: relative frequencies so far.' : 'Frames: the theoretical 1/6. Bars: relative frequencies so far.'
      }
      const data: DiceData = {
        exp,
        t,
        m,
        mPrev,
        blend,
        intro: phase(t, 0.3, 3.3),
        counts: t < S.fast.start ? 1 : 1 - ease.inOut(phase(t, S.fast.start, S.fast.start + 0.8)),
        theory: ease.out(phase(t, S.theory.start, S.theory.start + 1.2)),
      }
      return { values, tex, note, data }
    },
  }
}

/** Pip layout on a face, in units of the pip offset. */
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [-1, 1],
    [0, 0],
    [1, -1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [1, -1],
    [1, 0],
    [1, 1],
  ],
}

export const diceExperiment: Concept<DiceData> = {
  id: 'dice-experiment',
  title: 'Rolling dice: frequencies and the law of large numbers',
  category: 'Probability and Statistics',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'Connect physical dice rolls to relative frequencies and watch them approach the theoretical probabilities (uniform for one die, triangular for a sum).',
  summary: 'Real 3D dice tumble onto felt and land on seeded outcomes; a 3D bar chart of counts becomes relative frequencies that converge to 1/6 or (6 − |s − 7|)/36.',
  formula: 'P(X=k)=\\tfrac16,\\qquad P(a+b=s)=\\frac{6-|s-7|}{36},\\qquad \\hat f_k=\\frac{\\text{count}_k}{n}\\to p_k',
  expected: [
    'After every roll the die’s top face equals the seeded outcome.',
    'Relative frequencies always sum to 1; counts sum to the number of rolls.',
    'The largest gap |f̂ₖ − pₖ| shrinks roughly like 1/√n.',
  ],
  related: ['galton-board', 'normal-distribution'],
  keywords: ['dice', 'die', 'roll', 'probability', 'law of large numbers', 'relative frequency', 'random', 'sum of two dice', 'uniform distribution', 'experiment', 'chance', 'statistics', 'chi square', 'simulation'],
  params: [
    { key: 'mode', label: 'Experiment', min: 0, max: 1, step: 1, value: 0, options: ['One die', 'Sum of two dice'], group: 'Experiment' },
    { key: 'rolls', label: 'Total rolls', min: 100, max: 5000, step: 100, value: 1200, group: 'Experiment' },
    { key: 'seed', label: 'Random seed', min: 1, max: 999, step: 1, value: 42, group: 'Experiment' },
  ],
  views: {
    default: { position: [1.2, 5.2, 8.4], target: [0.2, 1.3, -0.6] },
    table: { position: [-0.6, 3.4, 5.6], target: [0.1, 0.4, 0] },
    chart: { position: [0.4, 3.6, 6.4], target: [0.3, 1.9, -1.8] },
  },
  environment: { ground: -0.12, radius: 6 },
  rebuild: ['mode', 'rolls', 'seed'],
  model: diceModel,
  scene(kit, values) {
    const model = diceModel(values)
    const exp = model.at(0).data.exp
    const two = exp.two
    const K = exp.categories.length

    // Felt tray with a wooden rim.
    const felt = kit.box(6.9, 0.1, 3.5, kit.mat.matte('#1d5a44', 0.96))
    felt.position.set(0, -0.05, 0)
    felt.name = 'felt'
    const woodTex = woodTexture(values.seed + 21, 128, [120, 74, 40])
    woodTex.repeat.set(3, 0.4)
    const wood = kit.mat.own(new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.35 }))
    for (const [w, d, x, z] of [
      [7.3, 0.2, 0, 1.85],
      [7.3, 0.2, 0, -1.85],
      [0.2, 3.5, 3.55, 0],
      [0.2, 3.5, -3.55, 0],
    ] as const) {
      const rim = kit.box(w, 0.34, d, wood)
      rim.position.set(x, 0.07, z)
    }

    // Bar chart on a shelf behind the tray.
    const shelf = kit.box(7.3, 0.34, 0.9, wood)
    shelf.position.set(0, 0.07, -2.45)
    const panel = kit.box(7.3, 4.6, 0.08, kit.mat.matte('#1a1f27', 0.9))
    panel.position.set(0, 2.5, -2.95)
    const pitch = two ? 0.6 : 1.0,
      bw = two ? 0.44 : 0.68
    const H = 2.2 / (1 / 6) // height per unit frequency
    const baseY = 0.24
    const xOf = (k: number) => (k - (K - 1) / 2) * pitch
    const bars = kit.instanced('box', kit.mat.fresh('#ffffff', { roughness: 0.28, clearcoat: 0.8 }), K)
    bars.name = 'bars'
    const ghosts = kit.instanced('box', kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.16, depthWrite: false, roughness: 0.2 }), K)
    ghosts.castShadow = false
    const caps = kit.instanced('box', kit.mat.glow(palette.amber), K)
    caps.castShadow = false
    const col = new THREE.Color()
    const barColors = ['#63b4ff', '#4ce7c2', '#dae876', '#ffb369', '#ff779e', '#ab91ff']
    // Two dice: colour by the number of ways to make the sum (1…6), so the triangle reads at a glance.
    for (let k = 0; k < K; k++) bars.setColorAt(k, col.set(two ? barColors[5 - Math.abs(k + 2 - 7)] : barColors[k]))
    bars.count = ghosts.count = caps.count = K
    const catLabels = exp.categories.map((c, k) => kit.label(String(c), { kind: 'axis' }).at(new THREE.Vector3(xOf(k), baseY - 0.02, -1.95)))
    const valLabels = exp.categories.map(() => kit.label('', { kind: 'value' }))
    // Chart caption on the felt just in front of the shelf (clear of the equation overlay).
    const axisTitle = kit.label('', { kind: 'note' }).at(new THREE.Vector3(0, 0.02, -1.55))
    const sixth = kit.line(palette.amber, 1.4, { dashed: true, opacity: 0.8 })
    kit.inspect(bars, () => ({ name: 'Frequency bars', lines: exp.categories.map((c, k) => `${c}: p = ${fmt(exp.probs[k], 4)}`) }))

    // Dice: rounded cubes with pips (dark dots on ivory, white on red).
    const bodyGeom = kit.track(new RoundedBoxGeometry(DIE, DIE, DIE, kit.high ? 5 : 2, EDGE))
    const pipGeom = kit.track(new THREE.SphereGeometry(1, kit.high ? 20 : 10, kit.high ? 12 : 6))
    const dice = exp.throws.map((_, d) => {
      const g = kit.add(new THREE.Group())
      g.name = d === 0 ? 'dieA' : 'dieB'
      const body = kit.mesh(bodyGeom, d === 0 ? kit.mat.fresh('#f3ede0', { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }) : kit.mat.fresh('#c3242f', { roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06, transmission: 0, sheen: 0 }), g)
      body.name = g.name + 'Body'
      const pips = kit.instanced(pipGeom, kit.mat.fresh(d === 0 ? '#14161b' : '#f7f4ee', { roughness: 0.3, clearcoat: 0.6 }), 21, g)
      pips.castShadow = false
      let i = 0
      const m4 = new THREE.Matrix4()
      const o = 0.25 * DIE
      for (const [face, n] of Object.entries(FACE_NORMALS)) {
        const N = new THREE.Vector3(...n)
        const t1 = Math.abs(n[1]) > 0.5 ? new THREE.Vector3(1, 0, 0) : Math.abs(n[0]) > 0.5 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
        const t2 = new THREE.Vector3().crossVectors(N, t1)
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), N)
        for (const [a, b] of PIPS[+face]) {
          const p = N.clone().multiplyScalar(HALF - 0.012).addScaledVector(t1, a * o).addScaledVector(t2, b * o)
          pips.setMatrixAt(i++, m4.compose(p, q, new THREE.Vector3(0.075 * DIE, 0.024 * DIE, 0.075 * DIE)))
        }
      }
      pips.count = 21
      g.visible = d < (two ? 2 : 1)
      kit.inspect(body, () => ({ name: d === 0 ? 'Die A' : 'Die B', lines: ['Opposite faces sum to 7', 'Outcome drawn from the seeded generator'] }))
      return g
    })
    const rollLabel = kit.label('', { kind: 'value' })
    const m4 = new THREE.Matrix4()
    const v = new THREE.Vector3(),
      one = new THREE.Quaternion(),
      sc = new THREE.Vector3()

    return {
      update({ data }, _v, opts) {
        const t = data.t
        // Dice poses come straight from the precomputed throws.
        exp.throws.forEach((ths, d) => {
          const { pose } = diePose(ths, exp.rest0[d], t)
          const g = dice[d]
          g.position.set(...pose.p)
          g.quaternion.set(...pose.q)
          if (t < 3.4 && !ths.some((th) => th.start <= t)) {
            // Introduction: one slow turn on the felt, ending exactly at the rest pose.
            const yaw = 2 * Math.PI * ease.inOut(data.intro)
            g.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
          }
        })
        const th0 = diePose(exp.throws[0], exp.rest0[0], t).throw
        const settled = th0 && t >= th0.start + th0.duration
        rollLabel
          .show(!!settled && data.counts > 0.5)
          .set(two ? `${th0?.face ?? ''} + ${diePose(exp.throws[1] ?? [], exp.rest0[1], t).throw?.face ?? ''}` : String(th0?.face ?? ''))
          .at(dice[0].position.clone().add(new THREE.Vector3(two ? 0.75 : 0, 0.85, 0)))

        // Bars: counts during the physical rolls, then relative frequencies.
        const cNow = exp.prefix[data.m],
          cPrev = exp.prefix[data.mPrev]
        for (let k = 0; k < K; k++) {
          const fNow = data.m ? cNow[k] / data.m : 0,
            fPrev = data.mPrev ? cPrev[k] / data.mPrev : 0
          const freq = fPrev + (fNow - fPrev) * data.blend
          const count = cPrev[k] + (cNow[k] - cPrev[k]) * data.blend
          const hCount = count * 0.42,
            hFreq = Math.min(4.2, freq * H)
          const h = hCount * data.counts + hFreq * (1 - data.counts)
          if (h < 1e-4) bars.setMatrixAt(k, m4.makeScale(0, 0, 0))
          else bars.setMatrixAt(k, m4.compose(v.set(xOf(k), baseY + h / 2, -2.4), one, sc.set(bw, h, bw)))
          const hp = exp.probs[k] * H * data.theory
          if (hp < 1e-4) {
            ghosts.setMatrixAt(k, m4.makeScale(0, 0, 0))
            caps.setMatrixAt(k, m4.makeScale(0, 0, 0))
          } else {
            ghosts.setMatrixAt(k, m4.compose(v.set(xOf(k), baseY + hp / 2, -2.4), one, sc.set(bw + 0.1, hp, bw + 0.1)))
            caps.setMatrixAt(k, m4.compose(v.set(xOf(k), baseY + hp, -2.4), one, sc.set(bw + 0.16, 0.035, bw + 0.16)))
          }
          valLabels[k]
            .show(data.m > 0 && (!two || data.theory > 0.5 || data.counts > 0.5))
            .set(data.counts > 0.5 ? String(cNow[k]) : two ? fmt(fNow, 3) : `${fmt(fNow * 100, 1)}%`)
            .at(new THREE.Vector3(xOf(k), baseY + Math.max(h, hp) + 0.25, -2.25))
        }
        bars.instanceMatrix.needsUpdate = ghosts.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true
        ghosts.visible = caps.visible = data.theory > 0
        catLabels.forEach((l) => l.show(true))
        axisTitle.set(data.counts > 0.5 ? 'Counts' : `Relative frequency after ${data.m} rolls`).show(true)
        const y6 = baseY + H / 6
        sixth.set(!two && data.theory > 0 && opts.helpers ? [new THREE.Vector3(-3.4, y6, -2.0), new THREE.Vector3(3.4, y6, -2.0)] : [])
      },
      dispose() {
        woodTex.dispose()
      },
    }
  },
}

export { categoryOf }

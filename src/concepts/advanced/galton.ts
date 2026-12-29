import * as THREE from 'three'
import { ease, phase, sequence, stageIndex } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { ballPosition, binX, FEW, HOP, landedAt, pegX, pegY, prefixStats, simulateGalton, type GaltonSim, type Schedule } from './lib/galton'
import { binomialPmf, normalPdf } from './lib/stats'
import { hidden, woodTexture } from './lib/scene'

export type GaltonData = {
  sim: GaltonSim
  t: number
  board: number
  trail: number
  binom: number
  normal: number
  mean: number
  landed: number
  meanEmp: number
}

const pathTime = (rows: number, hop: number) => hop * (0.8 + rows)

export function galtonSchedule(rows: number) {
  const board = 3
  const single = 0.5 + pathTime(rows, HOP.single) + 0.7 + 0.8
  const few = 0.3 + (FEW - 1) * 0.55 + pathTime(rows, HOP.few) + 0.7 + 0.4
  const many = 12
  return { board, single, few, many }
}

export function galtonModel(values: Values) {
  const rows = values.rows | 0,
    p = values.p,
    N = values.balls | 0,
    seed = values.seed | 0
  const d = galtonSchedule(rows)
  const mu = rows * p,
    v = rows * p * (1 - p),
    sd = Math.sqrt(v)
  const stages = sequence([
    {
      id: 'board',
      label: 'The Galton board',
      duration: d.board,
      simple: `Balls fall through ${rows} rows of metal pegs. At every peg a ball bounces either left or right, then lands in one of ${rows + 1} bins at the bottom.`,
      math: `Each bounce is a Bernoulli trial: right with probability p = ${fmt(p, 2)}, left with probability 1 − p = ${fmt(1 - p, 2)}. The bin number k equals the number of right bounces.`,
      advanced: 'Bounces are modelled as independent and identically distributed. Real boards deviate slightly (balls carry momentum, pegs are not perfectly centred), but the idealized model is exactly the binomial experiment.',
      tex: `k = \\textcolor{${palette.amber}}{X_1 + X_2 + \\dots + X_{${rows}}},\\quad X_i \\sim \\text{Bernoulli}(${tn(p, 2)})`,
    },
    {
      id: 'single',
      label: 'One ball’s path',
      duration: d.single,
      view: 'top',
      simple: 'Follow one ball. Each peg sends it left (L) or right (R); the letters record its choices. The number of R’s decides its bin.',
      math: `The path is a sequence of ${rows} draws from the seeded generator (seed ${seed}): u < p means R. Different paths with the same number of R’s end in the same bin.`,
      advanced: `Exactly C(${rows}, k) of the 2^${rows} = ${2 ** rows} left/right paths end in bin k, and each has probability p^k (1 − p)^{n−k}. Between pegs the ball follows a smooth time-based bounce arc that is purely decorative.`,
      tex: `P(\\text{path}) = \\textcolor{${palette.amber}}{p}^{\\#R}\\,(1-p)^{\\#L}`,
    },
    {
      id: 'few',
      label: 'A few balls',
      duration: d.few,
      simple: 'A handful of balls already land in different bins. With so few, the pile looks irregular: chance still dominates.',
      math: `Ten balls give ten values of k. Their average is a noisy estimate of the expected bin np = ${fmt(mu, 3)}.`,
      advanced: 'For small samples the empirical histogram fluctuates strongly: each bin count is itself binomial, Count_k ~ B(N, p_k), with relative standard deviation √((1 − p_k)/(N p_k)).',
      tex: `\\hat p_k = \\frac{\\text{count}_k}{N}`,
    },
    {
      id: 'many',
      label: 'Hundreds of balls',
      duration: d.many,
      simple: `Now ${N} balls pour through. The piles grow into a smooth hump${Math.abs(p - 0.5) > 0.04 ? `, shifted ${p > 0.5 ? 'right' : 'left'} because the pegs favour that side` : ', symmetric about the centre'}.`,
      math: `Every ball is an independent run of ${rows} trials, all generated in advance from seed ${seed}; the release order and timing are fixed, so scrubbing replays exactly the same experiment.`,
      advanced: 'The stacked balls form the empirical distribution of K. Balls are stacked in landing order, filling the middle of each bin first; stack height is proportional to count.',
      tex: `\\textcolor{${palette.teal}}{\\text{count}_k} \\approx N\\,P(K=k)`,
    },
    {
      id: 'binomial',
      label: 'The binomial distribution',
      duration: 5,
      view: 'bins',
      simple: 'Amber frames show how tall each pile should be in theory. The real piles come close but not exactly: that gap is randomness.',
      math: `P(K = k) = C(n, k) p^k (1 − p)^{n−k} with n = ${rows}. Expected count in bin k: N·P(K = k) (amber bars). Mean np = ${fmt(mu, 3)}, variance np(1 − p) = ${fmt(v, 4)}.`,
      advanced: 'The theoretical bars are Bernstein basis polynomials b_{k,n}(p) scaled by N; they sum to 1 for every p, which is why the total pile height is fixed by N.',
      tex: `P(K=k) = \\binom{${rows}}{k}\\,\\textcolor{${palette.amber}}{${tn(p, 2)}^{k}\\,${tn(1 - p, 2)}^{${rows}-k}}`,
    },
    {
      id: 'normal',
      label: 'Normal approximation',
      duration: 5,
      view: 'bins',
      simple: 'The teal curve is a bell curve with the same centre and spread. Even with a modest number of rows it follows the piles closely.',
      math: `de Moivre–Laplace: B(n, p) ≈ N(np, np(1 − p)) = N(${fmt(mu, 3)}, ${fmt(v, 4)}); the curve is N·φ((k − np)/σ)/σ with σ = ${fmt(sd, 4)}.`,
      advanced: 'The approximation improves as np(1 − p) grows (a common rule of thumb asks for np(1 − p) ≥ 5 or so); skewness (1 − 2p)/√(np(1 − p)) measures the remaining asymmetry. It is a consequence of the central limit theorem applied to the sum of the X_i.',
      tex: `\\binom{n}{k}p^k(1-p)^{n-k} \\approx \\textcolor{${palette.teal}}{\\frac{1}{\\sigma\\sqrt{2\\pi}}e^{-(k-np)^2/(2\\sigma^2)}}`,
    },
    {
      id: 'converge',
      label: 'Convergence to theory',
      duration: 6,
      simple: 'The empirical mean (small marker) sits close to the theoretical mean (dashed line). More balls would make the match even tighter.',
      math: `Empirical mean vs np = ${fmt(mu, 3)}; empirical variance vs np(1 − p) = ${fmt(v, 4)}. The standard error of the mean after N balls is σ/√N = ${fmt(sd / Math.sqrt(N), 4)}.`,
      advanced: 'By the law of large numbers the sample mean converges to np; by the central limit theorem its error is ≈ N(0, σ²/N), so a deviation beyond 3 standard errors would be very unusual (≈ 0.27 %). The chart shows the running mean inside the ±3σ/√N envelope.',
      tex: `\\bar k \\to \\textcolor{${palette.amber}}{np},\\quad s^2 \\to \\textcolor{${palette.amber}}{np(1-p)},\\quad \\text{SE} = \\frac{\\sigma}{\\sqrt N}`,
    },
  ])
  const S = Object.fromEntries(stages.map((s) => [s.id, s]))
  const schedule: Schedule = { single: S.single.start, few: S.few.start, many: S.many.start, manyLength: d.many - 0.4 }
  const sim = simulateGalton(rows, p, N, seed, schedule)
  const pre = prefixStats(sim)
  const pmf = Array.from({ length: rows + 1 }, (_, k) => binomialPmf(rows, k, p))
  const pathStr = (b: number) => sim.balls[b].path.map((x) => (x ? 'R' : 'L')).join('')
  const meanPts: [number, number][] = []
  const upper: [number, number][] = [],
    lower: [number, number][] = []
  for (let m = 1; m <= N; m += Math.max(1, Math.floor(N / 160))) {
    meanPts.push([m, pre.mean[m]])
    upper.push([m, mu + (3 * sd) / Math.sqrt(m)])
    lower.push([m, mu - (3 * sd) / Math.sqrt(m)])
  }
  meanPts.push([N, pre.mean[N]])
  return {
    duration: S.converge.end,
    stages,
    charts: [
      {
        title: 'Running mean of k vs np',
        xLabel: 'balls landed',
        x: (t: number) => landedAt(sim, t),
        series: [
          { label: 'empirical mean', color: palette.violet, points: meanPts },
          { label: 'np', color: palette.amber, points: [[1, mu], [N, mu]] as [number, number][] },
          { label: '±3σ/√N', color: palette.steel, points: upper },
          { label: ' ', color: palette.steel, points: lower },
        ],
      },
      {
        title: 'Relative frequency vs binomial pmf',
        xLabel: 'bin k',
        x: (t: number) => {
          const m = landedAt(sim, t)
          return m ? sim.balls[sim.order[m - 1]].bin : 0
        },
        series: [
          { label: 'binomial P(K=k)', color: palette.amber, points: pmf.map((q, k) => [k, q] as [number, number]) },
          { label: 'final p̂ₖ', color: palette.teal, points: sim.counts.map((c, k) => [k, c / N] as [number, number]) },
          { label: 'normal approx.', color: palette.blue, points: Array.from({ length: rows * 8 + 1 }, (_, i) => [i / 8, normalPdf(i / 8, mu, sd)] as [number, number]) },
        ],
      },
    ],
    at(t: number) {
      const m = landedAt(sim, t)
      const released = sim.balls.filter((b) => b.release <= t).length
      const stage = stages[stageIndex(stages, t)].id
      const last = m ? sim.order[m - 1] : -1
      const meanEmp = pre.mean[m]
      const varEmp = pre.variance[m]
      const se = m ? sd / Math.sqrt(m) : NaN
      const values: Readout[] = [
        { label: 'Rows n · bias p', value: `${rows} · ${fmt(p, 2)}`, kind: 'model' },
        { label: 'Balls released', value: released, kind: 'simulation' },
        { label: 'Balls landed N', value: m, kind: 'simulation', emphasis: stage === 'many' },
        { label: 'Empirical mean k̄', value: m ? meanEmp : '—', kind: 'simulation', digits: 4, emphasis: stage === 'converge' },
        { label: 'Theoretical mean np', value: mu, kind: 'exact', digits: 4 },
        { label: 'Empirical variance s²', value: m > 1 ? varEmp : '—', kind: 'simulation', digits: 4, emphasis: stage === 'converge' },
        { label: 'Theoretical variance np(1−p)', value: v, kind: 'exact', digits: 4 },
        { label: 'Standard error σ/√N', value: m ? se : '—', kind: 'exact', digits: 4 },
        { label: '(k̄ − np)/SE', value: m ? (meanEmp - mu) / se : '—', kind: 'simulation', digits: 3 },
      ]
      if (stage === 'single' || stage === 'few') values.push({ label: 'Ball 1 path', value: `${pathStr(0)} → bin ${sim.balls[0].bin}`, kind: 'simulation' })
      else if (last >= 0) values.push({ label: 'Last landed', value: `${pathStr(last)} → bin ${sim.balls[last].bin}`, kind: 'simulation' })
      const bigBin = pmf.indexOf(Math.max(...pmf))
      values.push({ label: `P(K = ${bigBin}) (most likely bin)`, value: pmf[bigBin], kind: 'exact', digits: 5 })
      let tex = `k = \\#R,\\quad P(R) = ${tn(p, 2)}`
      let note = `${rows} rows of pegs, ${rows + 1} bins, ${N} balls, seed ${seed}.`
      if (stage === 'single') {
        const b0 = sim.balls[0]
        const passed = Math.max(0, Math.min(rows, Math.floor((t - b0.release - 0.8 * b0.hop) / b0.hop) + 1))
        const sofar = b0.path.slice(0, passed)
        const rs = sofar.reduce((a, x) => a + x, 0)
        tex = `\\text{path} = ${sofar.length ? sofar.map((x) => (x ? '\\textcolor{' + palette.amber + '}{R}' : 'L')).join('') : '\\varnothing'},\\quad \\#R = ${rs}`
        note = t < b0.release ? 'The first ball is about to drop.' : t >= b0.land ? `It landed in bin ${b0.bin}: ${b0.bin} right bounces out of ${rows}.` : `Bounce ${passed} of ${rows}: ${rs} right so far.`
      } else if (stage === 'few' || stage === 'many') {
        tex = `N = ${m},\\quad \\bar k = ${m ? tn(meanEmp, 3) : '-'},\\quad np = ${tn(mu, 3)}`
        note = m < 3 ? 'Balls are released one after another; each follows its own seeded path.' : `${m} balls landed. Mean bin ${fmt(meanEmp, 3)} (theory ${fmt(mu, 3)}).`
      } else if (stage === 'binomial') {
        tex = `N\\,P(K=${bigBin}) = ${N}\\times ${tn(pmf[bigBin], 4)} = ${tn(N * pmf[bigBin], 1)}\\ \\text{vs}\\ ${sim.counts[bigBin]}\\ \\text{observed}`
        note = `Amber frames: expected counts N·P(K = k). Observed bin ${bigBin}: ${sim.counts[bigBin]}, expected ${fmt(N * pmf[bigBin], 1)}.`
      } else if (stage === 'normal') {
        tex = `\\mu = np = ${tn(mu, 3)},\\quad \\sigma = \\sqrt{np(1-p)} = ${tn(sd, 3)}`
        note = `Teal curve: the normal density with the same mean ${fmt(mu, 2)} and standard deviation ${fmt(sd, 3)}, scaled to ${N} balls.`
      } else if (stage === 'converge') {
        tex = `\\bar k = ${tn(meanEmp, 4)}\\ \\text{vs}\\ ${tn(mu, 4)},\\quad s^2 = ${tn(varEmp, 4)}\\ \\text{vs}\\ ${tn(v, 4)}`
        note = `Empirical mean ${fmt(meanEmp, 4)} is ${fmt(Math.abs(meanEmp - mu) / se, 2)} standard errors from np; variance ${fmt(varEmp, 4)} vs ${fmt(v, 4)}.`
      }
      const data: GaltonData = {
        sim,
        t,
        board: ease.out(phase(t, 0, 1.2)),
        trail: stage === 'single' ? 1 : stage === 'few' ? 1 - phase(t, S.few.start, S.few.start + 1.2) : 0,
        binom: ease.out(phase(t, S.binomial.start, S.binomial.start + 1.6)),
        normal: ease.inOut(phase(t, S.normal.start, S.normal.start + 2)),
        mean: ease.out(phase(t, S.converge.start, S.converge.start + 1)),
        landed: m,
        meanEmp: m ? meanEmp : mu,
      }
      return { values, tex, note, data }
    },
  }
}

export const galtonBoard: Concept<GaltonData> = {
  id: 'galton-board',
  title: 'Galton board: from bounces to the bell curve',
  category: 'Probability and Statistics',
  difficulty: 'Intermediate',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'See how many independent left/right bounces add up to a binomial distribution, and how the binomial approaches the normal curve.',
  summary: 'Seeded balls bounce through metal pegs on a wooden board and stack in bins; the piles are compared with binomial expected counts and the normal approximation.',
  formula: 'P(K=k) = \\binom{n}{k}p^k(1-p)^{n-k}\\;\\approx\\;\\frac{1}{\\sqrt{2\\pi np(1-p)}}\\,e^{-\\frac{(k-np)^2}{2np(1-p)}}',
  expected: [
    'The same seed always gives the same paths and bin counts; a different seed gives a different experiment.',
    'Bin counts sum to the number of balls; each ball rests at its stack slot once landed.',
    'The empirical mean lies within a few standard errors σ/√N of np, and the variance near np(1 − p).',
  ],
  related: ['normal-distribution', 'dice-experiment'],
  keywords: ['galton', 'galton board', 'quincunx', 'bean machine', 'binomial', 'binomial distribution', 'bell curve', 'normal approximation', 'central limit theorem', 'probability', 'bernoulli', 'random walk', 'pascal triangle', 'de moivre laplace', 'statistics'],
  params: [
    { key: 'rows', label: 'Rows of pegs n', min: 6, max: 14, step: 1, value: 10, group: 'Board' },
    { key: 'p', label: 'Bias p (probability of bouncing right)', min: 0.3, max: 0.7, step: 0.01, value: 0.5, group: 'Board' },
    { key: 'balls', label: 'Number of balls', min: 20, max: 400, step: 10, value: 300, group: 'Experiment' },
    { key: 'seed', label: 'Random seed', min: 1, max: 999, step: 1, value: 7, group: 'Experiment' },
  ],
  views: {
    default: { position: [3.2, 6.4, 19.5], target: [0, 5.2, 0] },
    top: { position: [2.6, 8.4, 8.6], target: [0, 7.0, 0] },
    bins: { position: [0, 2.9, 9.4], target: [0, 2.2, 0] },
    oblique: { position: [-9.5, 7.5, 11.5], target: [0, 4.8, 0] },
  },
  environment: { ground: 0, radius: 7 },
  rebuild: ['rows', 'p', 'balls', 'seed'],
  model: galtonModel,
  scene(kit, values) {
    const m0 = galtonModel(values)
    const sim = m0.at(0).data.sim
    const L = sim.layout
    const rows = L.rows
    const N = sim.balls.length
    const depth = Math.max(0.16, 2 * L.rb * 1.3)
    const W = L.dx * (rows + 2) + 0.4
    const top = L.entryY + 0.95
    const board = kit.add(new THREE.Group())
    board.name = 'board'

    // Wood: back panel, rails, plinth and funnel.
    const tex = woodTexture(values.seed + 3, kit.high ? 256 : 128)
    tex.repeat.set(1, 1.6)
    const railTex = woodTexture(values.seed + 9, 128, [128, 80, 44])
    railTex.repeat.set(0.4, 3)
    const wood = kit.mat.own(new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.5 }))
    const darkWood = kit.mat.own(new THREE.MeshPhysicalMaterial({ map: railTex, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 }))
    const back = kit.box(W, top, 0.16, wood, board)
    back.position.set(0, top / 2, -depth / 2 - 0.08)
    back.name = 'backPanel'
    for (const s of [-1, 1]) {
      const rail = kit.box(0.28, top + 0.1, depth + 0.42, darkWood, board)
      rail.position.set(s * (W / 2 + 0.14), (top + 0.1) / 2, 0.05)
    }
    const plinth = kit.box(W + 0.9, L.floor, depth + 1.0, darkWood, board)
    plinth.position.set(0, L.floor / 2, 0.1)
    const cap = kit.box(W + 0.56, 0.22, depth + 0.42, darkWood, board)
    cap.position.set(0, top + 0.11, 0.05)
    // Funnel boards guiding balls to the first peg.
    const funnelY = L.entryY + 0.35
    for (const s of [-1, 1]) {
      const a = new THREE.Vector3(s * (W / 2 - 0.05), top - 0.1, 0),
        b = new THREE.Vector3(s * Math.max(0.12, 2.2 * L.rb), funnelY, 0)
      const len = a.distanceTo(b)
      const f = kit.box(len, 0.08, depth + 0.02, darkWood, board)
      f.position.copy(a).add(b).multiplyScalar(0.5)
      f.rotation.z = Math.atan2(b.y - a.y, b.x - a.x)
    }

    // Metal pegs (instanced cylinders along the depth axis).
    const pegCount = (rows * (rows + 1)) / 2
    const pegs = kit.instanced('cylinder', kit.mat.metal('#d3d8df', 0.22), pegCount, board)
    pegs.name = 'pegs'
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    let i = 0
    for (let r = 0; r < rows; r++) for (let j = 0; j <= r; j++) pegs.setMatrixAt(i++, m4.compose(new THREE.Vector3(pegX(L, r, j), pegY(L, r), 0), q, new THREE.Vector3(L.rPeg, depth + 0.04, L.rPeg)))
    pegs.count = pegCount
    pegs.instanceMatrix.needsUpdate = true
    kit.inspect(pegs, () => ({ name: 'Pegs', lines: [`${rows} rows, ${pegCount} pegs`, `P(bounce right) = ${fmt(values.p, 2)}`] }))

    // Bin dividers (clear acrylic) and bin labels.
    const acrylic = kit.mat.fresh('#dfe8f5', { transparent: true, opacity: 0.55, roughness: 0.1, clearcoat: 1 })
    for (let k = 0; k <= rows + 1; k++) {
      const x = binX(L, k) - L.dx / 2
      const wall = kit.box(Math.max(0.025, 0.05 * L.dx), L.binTop - L.floor, depth + 0.06, acrylic, board)
      wall.position.set(x, (L.binTop + L.floor) / 2, 0)
      wall.castShadow = false
    }
    const binLabels = Array.from({ length: rows + 1 }, (_, k) => kit.label(String(k), { kind: 'axis', parent: board }).at(new THREE.Vector3(binX(L, k), L.floor - 0.22, depth / 2 + 0.55)))
    const countLabels = Array.from({ length: rows + 1 }, () => kit.label('', { kind: 'value', parent: board }))
    // Front glass.
    const glass = kit.mesh(new THREE.PlaneGeometry(W, top - L.floor), kit.mat.glass('#cfe3ff', 0.08), board)
    glass.position.set(0, (top + L.floor) / 2, depth / 2 + 0.03)
    glass.castShadow = false

    // Balls.
    const ballGeom = kit.high ? 'sphere' : kit.track(new THREE.IcosahedronGeometry(1, 1))
    const ballMat = kit.mat.fresh('#ffffff', { metalness: 0.55, roughness: 0.22, clearcoat: 0.7 })
    const balls = kit.instanced(ballGeom, ballMat, N, board)
    balls.name = 'balls'
    const col = new THREE.Color()
    const binColors = ['#5d8bff', '#4ce7c2', '#dae876', '#ffb369', '#ff779e']
    sim.balls.forEach((b, k) => {
      const x = (b.bin / rows) * (binColors.length - 1)
      const i0 = Math.min(binColors.length - 2, Math.floor(x))
      col.set(binColors[i0]).lerp(new THREE.Color(binColors[i0 + 1]), x - i0)
      if (k === 0) col.set('#ffffff')
      balls.setColorAt(k, col.lerp(new THREE.Color('#ffffff'), k === 0 ? 0 : 0.18))
    })
    balls.count = N
    kit.inspect(balls, () => ({ name: 'Balls', lines: [`${N} balls, seed ${values.seed}`, `bin counts: ${sim.counts.join(', ')}`] }))

    // First ball: trail and L/R tags.
    const trail = kit.line(palette.amber, 2.4, { parent: board, opacity: 0.9 })
    const tags = Array.from({ length: rows }, () => kit.label('', { kind: 'value', parent: board }))
    const highlight = kit.mesh(new THREE.TorusGeometry(1, 0.12, 8, 32), kit.mat.glow(palette.amber, 0.85), board)
    highlight.castShadow = false

    // Theory: binomial expected-count frames and the normal curve.
    const unit = (2 * L.rb) / L.cols // height per ball
    const pmf = Array.from({ length: rows + 1 }, (_, k) => binomialPmf(rows, k, values.p))
    const bars = kit.instanced('box', kit.mat.fresh(palette.amber, { transparent: true, opacity: 0.2, roughness: 0.3, depthWrite: false }), rows + 1, board)
    bars.name = 'binomialBars'
    bars.castShadow = false
    const caps = kit.instanced('box', kit.mat.glow(palette.amber), rows + 1, board)
    caps.name = 'binomialCaps'
    caps.castShadow = false
    const mu = rows * values.p,
      sd = Math.sqrt(rows * values.p * (1 - values.p))
    const curvePts: THREE.Vector3[] = []
    for (let s = 0; s <= 200; s++) {
      const k = -0.5 + ((rows + 1) * s) / 200
      curvePts.push(new THREE.Vector3((k - rows / 2) * L.dx, L.floor + N * normalPdf(k, mu, sd) * unit, depth / 2 + 0.07))
    }
    const curve = kit.tube(curvePts, Math.max(0.02, L.rb * 0.35), kit.mat.fresh(palette.teal, { emissive: new THREE.Color(palette.teal), emissiveIntensity: 0.6 }), board)
    curve.mesh.name = 'normalCurve'
    curve.mesh.castShadow = false
    const meanLine = kit.line(palette.white, 1.6, { dashed: true, parent: board, opacity: 0.85 })
    const meanMarker = kit.mesh(new THREE.ConeGeometry(0.12, 0.26, 20), kit.mat.plastic(palette.violet, 0.3), board)
    meanMarker.name = 'meanMarker'
    meanMarker.rotation.z = Math.PI
    const meanLabel = kit.label('', { kind: 'value', parent: board })
    const npLabel = kit.label('', { kind: 'value', parent: board })
    const xOf = (k: number) => (k - rows / 2) * L.dx
    const tmp = new THREE.Vector3(),
      one = new THREE.Quaternion(),
      sc = new THREE.Vector3()

    return {
      update({ data }, _v, opts) {
        const t = data.t
        // Balls: a pure function of t through the precomputed schedule.
        for (let b = 0; b < N; b++) {
          const pos = ballPosition(sim, b, t)
          if (!pos) {
            balls.setMatrixAt(b, hidden)
            continue
          }
          const grow = Math.min(1, (t - sim.balls[b].release) / 0.08)
          balls.setMatrixAt(b, m4.compose(tmp.set(pos[0], pos[1], 0), one, sc.setScalar(L.rb * grow)))
        }
        balls.instanceMatrix.needsUpdate = true

        // First ball trail and its left/right decisions.
        const b0 = sim.balls[0]
        const show0 = data.trail > 0 && t >= b0.release
        if (show0) {
          const pts: THREE.Vector3[] = []
          const end = Math.min(t, b0.land)
          const steps = 140
          for (let s = 0; s <= steps; s++) {
            const pp = ballPosition(sim, 0, b0.release + ((end - b0.release) * s) / steps)
            if (pp) pts.push(new THREE.Vector3(pp[0], pp[1], 0.0))
          }
          trail.set(pts)
          trail.material.opacity = 0.9 * data.trail
        } else trail.set([])
        let j = 0
        tags.forEach((tag, r) => {
          const passedAt = b0.release + b0.hop * (0.8 + r)
          tag.show(show0 && t >= passedAt).set(b0.path[r] ? 'R' : 'L').at(new THREE.Vector3(pegX(L, r, j) + (b0.path[r] ? 0.32 : -0.32) * L.dx, pegY(L, r) + 0.12, depth / 2))
          j += b0.path[r]
        })
        const p0 = ballPosition(sim, 0, t)
        highlight.visible = show0 && !!p0 && t < b0.land + 0.6
        if (p0) {
          highlight.position.set(p0[0], p0[1], depth / 2 + 0.02)
          highlight.scale.setScalar(L.rb * 1.9)
        }

        // Binomial frames grow, then the normal curve is drawn.
        bars.visible = caps.visible = data.binom > 0
        pmf.forEach((pk, k) => {
          const h = N * pk * unit * data.binom
          if (h < 1e-4) {
            bars.setMatrixAt(k, hidden)
            caps.setMatrixAt(k, hidden)
            return
          }
          bars.setMatrixAt(k, m4.compose(tmp.set(xOf(k), L.floor + h / 2, 0), one, sc.set(L.dx * 0.86, h, depth + 0.02)))
          caps.setMatrixAt(k, m4.compose(tmp.set(xOf(k), L.floor + h, depth / 2 + 0.035), one, sc.set(L.dx * 0.86, 0.035, 0.03)))
        })
        bars.count = caps.count = rows + 1
        bars.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true
        curve.reveal(data.normal)
        curve.mesh.visible = data.normal > 0

        // Counts above stacks once the theory is shown.
        const counts = sim.counts
        countLabels.forEach((lab, k) => {
          const h = Math.max(counts[k] * unit, N * pmf[k] * unit) * (data.binom > 0 ? 1 : 0)
          lab.show(data.binom > 0.5 && counts[k] > 0 && data.normal < 0.05).set(String(counts[k])).at(new THREE.Vector3(xOf(k), L.floor + h + 0.28, depth / 2))
        })
        binLabels.forEach((l) => l.show(true))

        const showMean = data.mean > 0
        meanLine.set(showMean && opts.helpers ? [new THREE.Vector3(xOf(mu), L.floor, depth / 2 + 0.06), new THREE.Vector3(xOf(mu), L.binTop + 0.2, depth / 2 + 0.06)] : [])
        npLabel.show(showMean).set(`np = ${fmt(mu, 2)}`).at(new THREE.Vector3(xOf(mu), L.binTop + 0.45, depth / 2))
        meanMarker.visible = showMean
        meanMarker.position.set(xOf(data.meanEmp), L.floor - 0.18 + 0.13, depth / 2 + 0.28)
        meanMarker.scale.setScalar(Math.max(0.001, data.mean))
        meanLabel.show(showMean).set(`k̄ = ${fmt(data.meanEmp, 3)}`).at(new THREE.Vector3(xOf(data.meanEmp), L.floor - 0.62, depth / 2 + 0.3))
      },
      dispose() {
        tex.dispose()
        railTex.dispose()
      },
    }
  },
}

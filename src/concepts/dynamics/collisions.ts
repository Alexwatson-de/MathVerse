import * as THREE from 'three'
import { ease, phase, sequence } from '../../animations/timeline'
import { palette } from '../../visualization/materials'
import { energyLoss, simulateCarts, type CartRun } from '../../simulations/collisions'
import type { Concept, Readout, Values } from '../types'
import { fmt, tn } from '../types'
import { bars, C, coil, labelled, plateau, short, speedText, timeMap } from './common'

export const COLLISION_LEAD = 2
/** Fixed drawing scale: scene units per metre. The 2.4 m air track, 26 cm gliders and 4 cm bumpers are all to scale. */
export const S_SCALE = 2.75
export const CART = 0.72
export const BUMPER = 0.11
const KAPPA = 0.35 // fraction of the two bumpers' natural length left at the collision instant
export const CONTACT_GAP = 2 * BUMPER * KAPPA
export const D_S = CART + CONTACT_GAP
const HALF_TRACK = 3.3
/** Furthest a glider centre may travel: its bumper then touches the end stop. */
const ROOM = HALF_TRACK + 0.12 - CART / 2 - BUMPER
const RIDGE = 0.62 // height of the track's apex
export const collisionTypes = ['Elastic (e = 1)', 'Perfectly inelastic (e = 0, latch)', 'Partially elastic (set e)'] as const
export const cartColors = [palette.rose, palette.blue, palette.lime]
const SUB = ['₁', '₂', '₃']
const SLOW_FACTOR = 0.3
/** Smooth 0 → 1 as u goes from −½ to ½. */
const plateauStep = (u: number) => ease.smooth(u + 0.5)

export const restitution = (v: Values) => (v.type === 0 ? 1 : v.type === 1 ? 0 : v.e)

export type CollisionData = {
  n: number
  X: number[]
  /** Drawn centres of mass position and scale. */
  Xcm: number
  s: number
  v: number[]
  p: number[]
  m: number[]
  P: number
  ke: number
  ke0: number
  kc: number
  ledgerK: number
  ledgerO: number
  latched: boolean[]
  latch: boolean
  showArrows: number
  rate: number
  tau: number
  impact: number
}

/**
 * Starting layout in contact coordinates y (metres; gliders i and i + 1 touch when y_i = y_{i+1}).
 * The first approaching pair is placed to meet at the centre of the track (y = 0) at time t_c, with
 * t_c as long as possible (≤ 3 s) while every glider still starts on the track.
 */
export function initialLayout(n: number, u: number[]) {
  let lead = -1
  for (let i = 0; i + 1 < n; i++)
    if (u[i] > u[i + 1]) {
      lead = i
      break
    }
  const pair = lead < 0 ? (n - 2) / 2 : lead
  const offs = Array.from({ length: n }, (_, i) => (i - pair - 0.5) * D_S)
  const y = Array(n).fill(0)
  const fits = () => y.every((yi, i) => Math.abs(S_SCALE * yi + offs[i]) <= ROOM - 0.08)
  if (lead < 0) {
    for (let i = 0; i < n; i++) y[i] = (i - (n - 1) / 2) * 0.1
    return { y, offs, tc: NaN }
  }
  let tc = 3
  for (let k = 0; k < 60; k++) {
    y[lead] = -u[lead] * tc
    y[lead + 1] = -u[lead + 1] * tc
    if (n === 3) {
      if (lead === 0) y[2] = y[1] + 0.18
      else y[0] = y[1] - 0.18
    }
    if (fits()) break
    tc *= 0.9
  }
  return { y, offs, tc }
}

/** First time any glider's bumper reaches an end stop (the run is stopped there). */
function exitTime(run: CartRun, offs: number[]) {
  const segs = run.segments
  let best = Infinity
  segs.forEach((seg, k) => {
    const t1 = k + 1 < segs.length ? segs[k + 1].t : Infinity
    seg.y.forEach((yi, i) => {
      const X0 = S_SCALE * yi + offs[i],
        V = S_SCALE * seg.v[i]
      if (Math.abs(V) < 1e-12) return
      const dt = ((V > 0 ? ROOM : -ROOM) - X0) / V
      const t = seg.t + Math.max(0, dt)
      if (t <= t1 && t < best) best = t
    })
  })
  return best
}

export function collisionModel(v: Values) {
  const n = v.count === 1 ? 3 : 2
  const e = restitution(v)
  const m = [v.m1, v.m2, v.m3].slice(0, n)
  const u = [v.v1, v.v2, v.v3].slice(0, n)
  const layout = initialLayout(n, u)
  const run = simulateCarts(m, layout.y, u, e)
  const all = run.events
  const exit = exitTime(run, layout.offs)
  const lastAll = all.length ? all[all.length - 1].t : 0
  const tauEnd = Math.max(0.2, Math.min(exit, all.length ? lastAll + 3 : 4, 30))
  const ev = all.filter((x) => x.t <= tauEnd)
  const tFirst = ev[0]?.t ?? tauEnd
  const tLast = ev.length ? ev[ev.length - 1].t : tauEnd
  // Playback: an air-track run lasts a few seconds, so it is replayed in slow motion — about 5.5 s
  // of approach, a slower window around every impact, and ~12 s for the separation.
  const rPre = Math.min(1, Math.max(0.02, tFirst / 5.5))
  const rMid = ev.length > 1 ? Math.min(1, Math.max(0.02, (tLast - tFirst) / (3.2 * (ev.length - 1)))) : rPre
  const rPost = Math.min(1, Math.max(0.02, (tauEnd - tLast) / 12))
  const widths = ev.map((x) => Math.max(0.025, (2.4 * (2 * BUMPER - CONTACT_GAP)) / (S_SCALE * Math.max(x.approach, 1e-3))))
  const blend = (a: number, b: number, tau: number, t0: number, w: number) => a + (b - a) * plateauStep((tau - t0) / w)
  const rate0 = (tau: number) => {
    if (!ev.length) return rPre
    let r = blend(rPre, ev.length > 1 ? rMid : rPost, tau, tFirst, widths[0])
    if (ev.length > 1) r = tau < 0.5 * (tFirst + tLast) ? r : blend(rMid, rPost, tau, tLast, widths[ev.length - 1])
    let slow = 1
    ev.forEach((x, i) => (slow = Math.min(slow, 1 - (1 - SLOW_FACTOR) * plateau((tau - x.t) / widths[i]))))
    return r * slow
  }
  let speed = 1
  let map = timeMap(tauEnd, rate0)
  if (COLLISION_LEAD + map.duration > 52) {
    speed = map.duration / (52 - COLLISION_LEAD)
    map = timeMap(tauEnd, (tau) => rate0(tau) * speed)
  }
  const hold = Math.max(0, 20.5 - COLLISION_LEAD - map.duration)
  const s = S_SCALE
  const X = (y: number[]) => y.map((yi, i) => s * yi + layout.offs[i])
  const LEAD = COLLISION_LEAD
  let duration = LEAD + map.duration + hold
  const tauOf = (t: number) => map.tau(t - LEAD)
  const T = (tau: number) => LEAD + map.t(tau)
  const P0 = run.momentum(u)
  const K0 = run.kinetic(u)
  const Kf = run.kinetic(run.final)
  const M = run.totalMass
  const first = ev[0]
  const approach = first ? first.approach : 0
  // Momentum diagram scales: per-cart arrows and the head-to-tail ledger.
  let pmax = 1e-6,
    lo = Math.min(0, P0),
    hi = Math.max(0, P0)
  for (const seg of run.segments) {
    let acc = 0
    for (let i = 0; i < n; i++) {
      const p = m[i] * seg.v[i]
      pmax = Math.max(pmax, Math.abs(p))
      acc += p
      lo = Math.min(lo, acc)
      hi = Math.max(hi, acc)
    }
  }
  const kc = 1.0 / pmax
  // Head-to-tail ledger lives in x ∈ [−2.7, 0.9] above the track (the KE gauge is to its right).
  const ledgerK = Math.min(3.6 / Math.max(hi - lo, 1e-6), 2.0 / pmax)
  const ledgerO = -0.9 - ledgerK * 0.5 * (lo + hi)

  const typeName = collisionTypes[v.type]
  const noCollision = !first
  const elastic = e === 1
  const b: number[] = [LEAD]
  if (first) {
    b.push(T(first.t - widths[0]), T(first.t + widths[0]))
    const last = ev[ev.length - 1]
    b.push(Math.max(b[2] + 2.5, n === 3 ? T(last.t + widths[ev.length - 1]) + 0.8 : 0))
  } else b.push(LEAD + 3, LEAD + 4, LEAD + 6)
  for (let i = 1; i < b.length; i++) b[i] = Math.max(b[i], b[i - 1] + 0.5)
  duration = Math.max(duration, b[3] + 5)
  const rest = duration - b[3]
  b.push(b[3] + rest * 0.36, b[3] + rest * 0.68)
  const lossPct = K0 > 0 ? (100 * (K0 - Kf)) / K0 : 0
  const fmtV = (vs: number[]) => vs.map((x) => fmt(x, 3)).join(', ')
  const texts = [
    {
      id: 'setup',
      label: `${n === 3 ? 'Three' : 'Two'} gliders on an air track`,
      simple: `Gliders float on a cushion of air, so there is almost no friction. Each carries a brass mass and a spring bumper. Their masses are ${m.map((x) => fmt(x, 2) + ' kg').join(', ')}, and they start with velocities ${fmtV(u)} m/s.`,
      math: `Momentum of each glider p = m v. The coloured arrows above the gliders show p₁ … p${SUB[n - 1]}; added head to tail they give the total P = Σ mᵢvᵢ = ${fmt(P0, 4)} kg·m/s, the gold arrow.`,
      advanced: `Model: one-dimensional motion, no friction or air drag, no external horizontal force, rigid gliders, collisions instantaneous (impulsive) with a coefficient of restitution e. Everything is drawn to scale on a 2.4 m track (gliders 26 cm). A real run is over in ${fmt(tauEnd, 2)} s, so it is replayed in slow motion; the bumper compression is a time-based visual cue around each impact while the velocities change in a single instant.`,
      tex: `\\textcolor{${C.momentum}}{p_i = m_i v_i},\\qquad \\textcolor{${palette.amber}}{P = \\textstyle\\sum_i m_i v_i}`,
      view: 'default',
    },
    {
      id: 'approach',
      label: noCollision ? 'No collision' : 'Approach',
      simple: noCollision ? 'With these velocities the gliders never catch each other: the one behind is not faster than the one ahead. They glide apart forever.' : 'The gliders drift at constant speed: no net force acts on them, so nothing changes until they touch.',
      math: noCollision ? `Contact requires v₁ > v₂ (closing speed > 0); here v₁ − v₂ = ${fmt(u[0] - u[1], 3)} m/s.` : `Closing speed u₁ − u₂ = ${fmt(approach, 3)} m/s. Contact happens at t = ${fmt(first.t, 3)} s.`,
      advanced: 'Between collisions every glider moves uniformly, x(t) = x₀ + v t. The event-driven solver therefore only has to find the next contact time Δt = gap / closing speed for each neighbouring pair and jump straight to the earliest one.',
      tex: `x_i(t) = x_i(0) + \\textcolor{${palette.blue}}{v_i}\\,t`,
      view: 'default',
    },
    {
      id: 'impact',
      label: noCollision ? 'Nothing to collide' : 'Impact (slow motion)',
      simple: noCollision ? 'No impact happens in this run. Try making glider 1 faster than glider 2.' : `The bumper springs squeeze together and push the gliders apart${e === 0 ? ', and the latch snaps shut so they stay together' : ''}. Shown in slow motion.`,
      math: noCollision
        ? 'Without contact, every glider keeps its initial momentum.'
        : `Exact result: v₁′ = (m₁u₁ + m₂u₂ + m₂e(u₂ − u₁))/(m₁ + m₂), v₂′ = (m₁u₁ + m₂u₂ + m₁e(u₁ − u₂))/(m₁ + m₂). Here: (${fmt(first.before[first.i], 3)}, ${fmt(first.before[first.i + 1], 3)}) → (${fmt(first.after[first.i], 3)}, ${fmt(first.after[first.i + 1], 3)}) m/s.`,
      advanced: 'The two equations come from momentum conservation (internal forces are equal and opposite, so their impulses cancel) and Newton’s restitution law v₂′ − v₁′ = −e(v₂ − v₁). Solving the linear system gives the formulas above, valid for any masses and 0 ≤ e ≤ 1.',
      tex: `v_2' - v_1' = -\\textcolor{${palette.amber}}{e}\\,(u_2 - u_1)`,
      view: noCollision ? 'default' : 'impact',
    },
    {
      id: 'after',
      label: n === 3 ? 'Collision sequence' : 'After the collision',
      simple:
        n === 3
          ? `Momentum is passed along the line in ${all.length} collision${all.length === 1 ? '' : 's'}, each between neighbours, one at a time.${all.length > ev.length ? ` Only ${ev.length} happen before a glider reaches the end of the track; the rest are still counted in the final velocities.` : ''}`
          : noCollision
            ? 'The gliders keep their velocities.'
            : e === 0
              ? `The latch holds the gliders together; they move on as one at ${fmt(run.final[0], 3)} m/s.`
              : `The gliders separate. Final velocities ${fmtV(run.final)} m/s.`,
      math:
        n === 3
          ? `Event-driven sequence (time, pair): ${all
              .slice(0, 6)
              .map((x) => `t = ${fmt(x.t, 3)} s (${x.i + 1}–${x.i + 2})`)
              .join(', ')}${all.length > 6 ? ', …' : ''}. Final velocities ${fmtV(run.final)} m/s.`
          : `Separation speed v₂′ − v₁′ = ${noCollision ? '—' : fmt(first.separation, 4)} m/s = e × approach speed (${fmt(e, 2)} × ${fmt(approach, 3)}).`,
      advanced:
        n === 3
          ? `The solver repeatedly finds the earliest contact among neighbouring pairs, advances all gliders uniformly to that instant, applies the two-body formula (to whole latched trains when e = 0) and repeats until no pair is approaching.${run.truncated ? ' This run hit the event cap (inelastic collapse); the remaining approach was merged.' : ''} Each step conserves momentum exactly, so the whole sequence does.`
          : 'Relative to the centre of mass, the gliders simply reverse their velocities and scale them by e. That is why e = 1 swaps velocities between equal masses, and e = 0 leaves both moving with the centre of mass.',
      tex:
        n === 3
          ? `\\text{earliest } \\textcolor{${palette.amber}}{\\Delta t_{i} = \\frac{y_{i+1}-y_i}{v_i - v_{i+1}}}`
          : `\\textcolor{${cartColors[0]}}{v_1'} = \\frac{m_1u_1+m_2u_2+m_2e(u_2-u_1)}{m_1+m_2}`,
      view: 'default',
    },
    {
      id: 'conservation',
      label: 'Momentum conserved, energy maybe not',
      simple: `The gold total-momentum arrow never changes length. Kinetic energy is a different story: ${elastic ? 'with e = 1 none is lost.' : `${fmt(lossPct, 1)}% of it turns into heat, sound and bumper vibration.`}`,
      math: `P before = ${fmt(P0, 4)} kg·m/s, P after = ${fmt(run.momentum(run.final), 4)} kg·m/s. KE before = ${fmt(K0, 4)} J, after = ${fmt(Kf, 4)} J, ΔKE = ${fmt(Kf - K0, 4)} J.`,
      advanced: `For one two-body collision ΔKE = −½ μ (1 − e²)(u₁ − u₂)² with reduced mass μ = m₁m₂/(m₁ + m₂)${first && n === 2 ? ` = ${fmt((m[0] * m[1]) / (m[0] + m[1]), 4)} kg, so ΔKE = ${fmt(-energyLoss(m[0], u[0], m[1], u[1], e), 4)} J` : ''}. It is zero only for e = 1 and largest for e = 0 (perfectly inelastic), where all kinetic energy relative to the centre of mass is lost.`,
      tex: `\\textcolor{${C.lost}}{\\Delta KE} = -\\tfrac12\\,\\mu\\,(1-e^2)(u_1-u_2)^2`,
      view: 'bars',
    },
    {
      id: 'com',
      label: 'Centre of mass moves uniformly',
      simple: 'The white marker is the balance point of all the gliders together. It slides at a steady speed straight through the collisions, as if nothing happened.',
      math: `x_cm = Σ mᵢxᵢ / M, so v_cm = P / M = ${fmt(P0, 4)} / ${fmt(M, 3)} = ${fmt(run.vcm, 4)} m/s, constant.`,
      advanced: 'Internal forces cannot change the total momentum, so the centre of mass moves uniformly. In the centre-of-mass frame the total momentum is zero; the kinetic energy available to be lost in a collision is only the part measured in that frame.',
      tex: `\\textcolor{${palette.white}}{v_{cm}} = \\frac{\\textcolor{${palette.amber}}{P}}{M} = ${tn(run.vcm, 4)}\\,\\text{m/s}`,
      view: 'default',
    },
    {
      id: 'models',
      label: 'Elastic, inelastic and in between',
      simple: `This run is ${typeName.toLowerCase()} (e = ${fmt(e, 2)}). Elastic bumpers return all the energy; a latch keeps the gliders together; real bumpers are somewhere in between.`,
      math: 'e = 1: KE conserved, relative speed reversed. 0 < e < 1: relative speed reduced by e. e = 0: gliders move together with v = P/M. Momentum is conserved in all three.',
      advanced: 'e is a property of the contacting materials and impact speed, not a fundamental constant: real values range from about 0.9 (steel on steel) to near 0 (clay). The impulsive model is accurate when the contact time is much shorter than the time between collisions, which is true for these spring bumpers.',
      tex: `\\textcolor{${palette.amber}}{e} = -\\frac{v_2'-v_1'}{u_2-u_1} = ${tn(e, 2)}`,
      view: 'default',
    },
  ]
  const stages = sequence(texts.map((x, i) => ({ ...x, duration: (i === 0 ? b[0] : (b[i] ?? duration) - b[i - 1]) })))
  stages[stages.length - 1] = { ...stages[stages.length - 1], end: duration }
  const S = Object.fromEntries(stages.map((x) => [x.id, x]))
  const sampleTau = (f: (tau: number) => number, k = 240): [number, number][] => Array.from({ length: k + 1 }, (_, i) => [(tauEnd * i) / k, f((tauEnd * i) / k)])
  return {
    duration,
    stages,
    charts: [
      {
        title: 'Momentum vs time',
        unit: 'kg·m/s',
        xLabel: 't (s)',
        x: tauOf,
        series: [
          ...m.map((mi, i) => ({ label: `p${SUB[i]}`, color: cartColors[i], points: sampleTau((t) => mi * run.at(t).v[i], 400) })),
          { label: 'P total', color: palette.amber, points: sampleTau(() => P0, 2) },
        ],
      },
      {
        title: 'Kinetic energy',
        unit: 'J',
        xLabel: 't (s)',
        x: tauOf,
        series: [{ label: 'KE total', color: palette.teal, points: sampleTau((t) => run.kinetic(run.at(t).v), 400) }],
      },
    ],
    at(t: number) {
      const tau = tauOf(t)
      const st = run.at(tau)
      const p = st.v.map((x, i) => m[i] * x)
      const P = p.reduce((a, x) => a + x, 0)
      const ke = run.kinetic(st.v)
      const done = ev.filter((x) => x.t <= tau)
      const hit = ev.find((x, i) => Math.abs(x.t - tau) <= widths[i] * 0.5)
      const Xs = X(st.y)
      const Xcm = Xs.reduce((a, x, i) => a + m[i] * x, 0) / M
      // With the latch, a pair stays joined from its own collision on.
      const latched = Array.from({ length: n - 1 }, (_, i) => e === 0 && done.some((x) => x.i === i))
      const values: Readout[] = [{ label: 't', value: tau, unit: 's', kind: 'model', digits: 3 }]
      for (let i = 0; i < n; i++) values.push({ label: `v${SUB[i]}`, value: st.v[i], unit: 'm/s', kind: 'exact', digits: 4, emphasis: !!hit && (hit.i === i || hit.i + 1 === i) })
      for (let i = 0; i < n; i++) values.push({ label: `p${SUB[i]} = m${SUB[i]}v${SUB[i]}`, value: p[i], unit: 'kg·m/s', kind: 'exact', digits: 4 })
      values.push(
        { label: 'P total (now)', value: P, unit: 'kg·m/s', kind: 'exact', digits: 6, emphasis: !!hit },
        { label: 'P before', value: P0, unit: 'kg·m/s', kind: 'exact', digits: 6 },
        { label: 'P after (all collisions)', value: run.momentum(run.final), unit: 'kg·m/s', kind: 'exact', digits: 6 },
        { label: 'KE now', value: ke, unit: 'J', kind: 'exact', digits: 5 },
        { label: 'KE before', value: K0, unit: 'J', kind: 'exact', digits: 5 },
        { label: 'KE after', value: Kf, unit: 'J', kind: 'exact', digits: 5 },
        { label: 'ΔKE', value: Kf - K0, unit: 'J', kind: 'exact', digits: 5, emphasis: t >= S.conservation.start && t < S.com.start },
        { label: 'Restitution e', value: e, kind: 'model', digits: 2 },
      )
      if (first && n === 2)
        values.push(
          { label: 'u₂ − u₁ (before)', value: first.before[1] - first.before[0], unit: 'm/s', kind: 'exact', digits: 4 },
          { label: 'v₂′ − v₁′ (after)', value: first.after[1] - first.after[0], unit: 'm/s', kind: 'exact', digits: 4 },
        )
      values.push(
        { label: 'v_cm = P/M', value: run.vcm, unit: 'm/s', kind: 'exact', digits: 4, emphasis: t >= S.com.start && t < S.models.start },
        { label: 'Collisions so far', value: `${done.length} of ${all.length}`, kind: 'exact' },
        { label: 'Collision type', value: typeName, kind: 'model' },
      )
      let tex: string
      const sumTerms = m.map((mi, i) => `(${tn(mi)})(${tn(st.v[i], 3)})`).join(' + ')
      if (t >= S.conservation.start && t < S.com.start) tex = `KE: ${tn(K0, 4)} \\to ${tn(Kf, 4)}\\,\\text{J},\\;\\; \\Delta KE = ${tn(Kf - K0, 4)}\\,\\text{J}`
      else if (t >= S.com.start && t < S.models.start) tex = `x_{cm} = \\frac{\\sum m_i x_i}{M},\\;\\; v_{cm} = \\frac{${tn(P0, 4)}}{${tn(M, 3)}} = ${tn(run.vcm, 4)}\\,\\text{m/s}`
      else if (hit && n >= 2)
        tex = `${tn(hit.before[hit.i] - hit.before[hit.i + 1], 3)}\\,\\text{m/s} \\to v_{${hit.i + 2}}'-v_{${hit.i + 1}}' = ${tn(e, 2)}\\times${tn(hit.approach, 3)} = ${tn(hit.separation, 3)}\\,\\text{m/s}`
      else tex = `P = ${sumTerms} = ${tn(P, 4)}\\,\\text{kg·m/s}`
      let note: string
      const rate = map.rate(tau)
      if (t < LEAD) note = `Gliders ready: velocities ${fmtV(u)} m/s, total momentum ${fmt(P0, 3)} kg·m/s.`
      else if (hit)
        note = `Collision between gliders ${hit.i + 1} and ${hit.i + 2}! Bumpers compress; velocities (${fmt(hit.before[hit.i], 3)}, ${fmt(hit.before[hit.i + 1], 3)}) → (${fmt(hit.after[hit.i], 3)}, ${fmt(hit.after[hit.i + 1], 3)}) m/s.${hit.latched ? ' Latch engaged.' : ''} P stays ${fmt(P0, 3)} kg·m/s (${speedText(rate)}).`
      else if (t >= S.conservation.start && t < S.com.start) note = `P before = P after = ${fmt(P0, 4)} kg·m/s. KE ${fmt(K0, 4)} → ${fmt(Kf, 4)} J${elastic ? ' (conserved, e = 1)' : ` (${fmt(lossPct, 1)}% lost)`}.`
      else if (t >= S.com.start && t < S.models.start) note = `Centre of mass: steady ${fmt(run.vcm, 4)} m/s through every collision.`
      else if (t >= S.models.start) note = `${typeName}: separation speed = e × approach speed${e === 0 ? ' = 0, so the gliders stay latched together' : ''}.`
      else if (noCollision) note = `No contact: glider 1 (${fmt(u[0], 2)} m/s) never catches glider 2 (${fmt(u[1], 2)} m/s).`
      else if (!done.length) note = `Approaching: closing speed ${fmt(approach, 3)} m/s, contact at t = ${fmt(first.t, 3)} s.`
      else note = `${done.length} collision${done.length > 1 ? 's' : ''} so far; velocities now ${fmtV(st.v)} m/s.`
      const data: CollisionData = {
        n,
        X: Xs,
        Xcm,
        s,
        v: st.v,
        p,
        m,
        P,
        ke,
        ke0: K0,
        kc,
        ledgerK,
        ledgerO,
        latched,
        latch: e === 0,
        showArrows: ease.out(phase(t, 0.3, 1.3)),
        rate,
        tau,
        impact: hit ? 1 : 0,
      }
      return { values, tex, note, data }
    },
  }
}

export const collisionConcept: Concept<CollisionData> = {
  id: 'collisions',
  title: 'Collisions on an air track: momentum and restitution',
  category: 'Classical Mechanics',
  difficulty: 'Introductory',
  dimension: '3D',
  kind: 'Experiment',
  objective: 'See momentum conserved exactly in every collision while kinetic energy is conserved only when e = 1, and follow an event-driven chain of collisions between three gliders.',
  summary: 'Aluminium gliders with brass masses ride an air track, compress their spring bumpers and exchange momentum. Per-glider momentum arrows add head-to-tail to a constant total; KE bars show what is lost.',
  formula: "m_1u_1 + m_2u_2 = m_1v_1' + m_2v_2',\\quad v_2'-v_1' = -e\\,(u_2-u_1)",
  expected: [
    'Glider positions follow the exact piecewise-uniform solution; velocities change only at collision instants.',
    'Total momentum is identical before and after every collision; kinetic energy is conserved only for e = 1.',
    'For e = 0 the gliders latch and move together at v = P/M.',
    'The centre-of-mass marker moves at constant speed P/M throughout.',
  ],
  related: ['projectile', 'rotational-motion', 'spring-mass'],
  keywords: [
    'collision',
    'collisions',
    'momentum',
    'conservation of momentum',
    'elastic collision',
    'inelastic collision',
    'perfectly inelastic',
    'coefficient of restitution',
    'restitution',
    'air track',
    'glider',
    'cart',
    'carts',
    'bumper',
    'impulse',
    'newton cradle',
    'centre of mass',
    'center of mass',
    'kinetic energy loss',
  ],
  params: [
    { key: 'count', label: 'Gliders', min: 0, max: 1, step: 1, value: 0, options: ['Two gliders', 'Three gliders'], group: 'Setup' },
    { key: 'type', label: 'Collision type', min: 0, max: 2, step: 1, value: 0, options: [...collisionTypes], group: 'Setup' },
    { key: 'e', label: 'Restitution e (partially elastic)', min: 0, max: 1, step: 0.01, value: 0.6, group: 'Setup' },
    { key: 'm1', label: 'Mass 1', min: 0.2, max: 5, step: 0.1, value: 1, unit: 'kg', group: 'Glider 1' },
    { key: 'v1', label: 'Velocity 1', min: -1.5, max: 1.5, step: 0.05, value: 0.8, unit: 'm/s', group: 'Glider 1' },
    { key: 'm2', label: 'Mass 2', min: 0.2, max: 5, step: 0.1, value: 2, unit: 'kg', group: 'Glider 2' },
    { key: 'v2', label: 'Velocity 2', min: -1.5, max: 1.5, step: 0.05, value: -0.3, unit: 'm/s', group: 'Glider 2' },
    { key: 'm3', label: 'Mass 3 (three gliders)', min: 0.2, max: 5, step: 0.1, value: 1, unit: 'kg', group: 'Glider 3' },
    { key: 'v3', label: 'Velocity 3 (three gliders)', min: -1.5, max: 1.5, step: 0.05, value: 0, unit: 'm/s', group: 'Glider 3' },
  ],
  views: {
    default: { position: [0, 2.75, 9.7], target: [0, 1.45, 0] },
    impact: { position: [0.9, 1.75, 3.6], target: [0, 0.85, 0] },
    bars: { position: [3.9, 2.9, 5.0], target: [1.6, 1.75, -0.6] },
  },
  environment: { ground: 0, radius: 6.5 },
  rebuild: ['count'],
  model: collisionModel,
  scene(kit, values) {
    const n = values.count === 1 ? 3 : 2
    const alu = kit.mat.metal(C.aluminium, 0.3)
    const dark = kit.mat.metal(C.darkSteel, 0.45)
    // Air track: extruded "house" profile, end stops, two stands and an air hose.
    const prof = new THREE.Shape()
    prof.moveTo(-0.075, 0)
    prof.lineTo(0.075, 0)
    prof.lineTo(0.075, 0.1)
    prof.lineTo(0, 0.175)
    prof.lineTo(-0.075, 0.1)
    prof.closePath()
    const beamGeo = new THREE.ExtrudeGeometry(prof, { depth: 2 * HALF_TRACK + 0.4, bevelEnabled: false })
    const beam = kit.mesh(beamGeo, alu)
    beam.rotation.y = Math.PI / 2
    beam.position.set(-HALF_TRACK - 0.2, RIDGE - 0.175, 0)
    beam.name = 'track'
    const holes = kit.instanced('cylinder', kit.mat.matte('#1b1f26', 0.6), 2 * 64)
    {
      const mtx = new THREE.Matrix4(),
        q = new THREE.Quaternion(),
        sc = new THREE.Vector3(0.008, 0.004, 0.008)
      let k = 0
      for (const side of [-1, 1]) {
        q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), side * (Math.PI / 4))
        for (let i = 0; i < 64; i++) {
          const x = -HALF_TRACK + (i + 0.5) * ((2 * HALF_TRACK) / 64)
          mtx.compose(new THREE.Vector3(x, RIDGE - 0.0375, -side * 0.0375 * -1), q, sc)
          holes.setMatrixAt(k++, mtx)
        }
      }
      holes.count = k
      holes.instanceMatrix.needsUpdate = true
      holes.castShadow = false
    }
    for (const x of [-HALF_TRACK - 0.26, HALF_TRACK + 0.26]) {
      kit.box(0.12, 0.26, 0.22, dark).position.set(x, RIDGE - 0.08, 0)
      const pad = kit.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 18), kit.mat.matte('#202329', 0.7))
      pad.rotation.z = Math.PI / 2
      pad.position.set(x - Math.sign(x) * 0.08, RIDGE - 0.05, 0)
    }
    for (const x of [-2.4, 2.4]) {
      kit.box(0.09, RIDGE - 0.2, 0.09, dark).position.set(x, (RIDGE - 0.2) / 2 + 0.03, 0)
      kit.box(0.7, 0.04, 0.42, kit.mat.metal('#2b313a', 0.5)).position.set(x, 0.02, 0)
      kit.box(0.24, 0.03, 0.2, dark).position.set(x, RIDGE - 0.185, 0)
    }
    const blower = kit.box(0.55, 0.36, 0.42, kit.mat.plastic('#3a4250', 0.5))
    blower.position.set(-HALF_TRACK - 0.4, 0.18, 1.0)
    kit.tube([kit.v(-HALF_TRACK - 0.32, RIDGE - 0.08, 0), kit.v(-HALF_TRACK - 0.65, RIDGE - 0.15, 0.25), kit.v(-HALF_TRACK - 0.6, 0.42, 0.8), kit.v(-HALF_TRACK - 0.4, 0.36, 1.0)], 0.035, kit.mat.matte('#2a2f37', 0.7))
    kit.inspect(beam, () => ({ name: 'Air track', lines: ['Air through the holes lifts the gliders', 'Friction neglected; no external horizontal force'] }))

    // Gliders.
    const glider = new THREE.Shape()
    glider.moveTo(0, 0.037)
    glider.lineTo(0.115, -0.078)
    glider.lineTo(0.1, -0.0915)
    glider.lineTo(0, 0.0085)
    glider.lineTo(-0.1, -0.0915)
    glider.lineTo(-0.115, -0.078)
    glider.closePath()
    const gliderGeo = kit.track(new THREE.ExtrudeGeometry(glider, { depth: CART, bevelEnabled: false }))
    const springMat = kit.mat.metal('#d9dde3', 0.18)
    type Cart = { g: THREE.Group; mass: THREE.Mesh; flag: THREE.Mesh; bumpers: { coil: ReturnType<typeof coil>; tip: THREE.Mesh; side: number }[]; hook: THREE.Group; catcher: THREE.Mesh; p: ReturnType<typeof labelled>; tag: ReturnType<typeof kit.label> }
    const carts: Cart[] = []
    let cur: CollisionData | null = null
    for (let i = 0; i < n; i++) {
      const g = kit.add(new THREE.Group())
      g.name = 'cart' + (i + 1)
      const body = kit.mesh(gliderGeo, kit.mat.metal(cartColors[i], 0.38), g)
      body.rotation.y = Math.PI / 2
      body.position.set(-CART / 2, RIDGE, 0)
      const top = kit.box(CART * 0.92, 0.026, 0.17, kit.mat.metal('#3d4450', 0.4), g)
      top.position.set(0, RIDGE + 0.05, 0)
      const mass = kit.mesh(new THREE.CylinderGeometry(0.085, 0.085, 1, 28), kit.mat.metal(C.brass, 0.25), g)
      const flag = kit.box(0.22, 0.16, 0.012, kit.mat.plastic(cartColors[i], 0.4), g)
      flag.position.set(-CART / 2 + 0.16, RIDGE + 0.15, -0.06)
      const bumpers = [-1, 1].map((side) => {
        const bracket = kit.box(0.03, 0.09, 0.12, kit.mat.metal('#2b313a', 0.45), g)
        bracket.position.set((side * CART) / 2, RIDGE + 0.0, 0)
        const c = coil(kit, springMat, { turns: 5, radius: 0.028, wire: 0.0055, deadTurns: 0.5, parent: g })
        const tip = kit.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.018, 18), kit.mat.matte('#1d2026', 0.65), g)
        tip.rotation.z = Math.PI / 2
        return { coil: c, tip, side }
      })
      const hook = kit.add(new THREE.Group(), g)
      const hookBar = kit.box(0.14, 0.018, 0.018, dark, hook)
      hookBar.position.set(0.07, 0, 0)
      const hookTip = kit.box(0.018, 0.045, 0.018, dark, hook)
      hookTip.position.set(0.135, -0.02, 0)
      hook.position.set(CART / 2, RIDGE + 0.085, 0.05)
      const catcher = kit.mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 20), kit.mat.metal('#e0c36a', 0.25), g)
      catcher.position.set(-CART / 2 - 0.01, RIDGE + 0.07, 0.05)
      catcher.rotation.y = Math.PI / 2
      const p = labelled(kit, C.momentum, `p${SUB[i]}`, { radius: 0.03, head: 0.17, kind: 'value' })
      p.arrow.material = kit.mat.plastic(cartColors[i], 0.3)
      p.arrow.group.name = 'momentumArrow' + (i + 1)
      const tag = kit.label('', { kind: 'label' })
      kit.inspect(body, () => ({ name: `Glider ${i + 1}`, lines: cur ? [`m = ${fmt(cur.m[i], 2)} kg`, `v = ${fmt(cur.v[i], 4)} m/s`, `p = ${fmt(cur.p[i], 4)} kg·m/s`] : [] }))
      carts.push({ g, mass, flag, bumpers, hook, catcher, p, tag })
    }
    // Total momentum: head-to-tail ledger of p_i and the constant total P.
    const ledger = Array.from({ length: n }, (_, i) => {
      const a = kit.arrow(kit.mat.plastic(cartColors[i], 0.3), { radius: 0.022, head: 0.14 })
      return a
    })
    const total = labelled(kit, palette.amber, 'P', { radius: 0.04, head: 0.2, kind: 'value' })
    total.arrow.group.name = 'totalMomentum'
    const ledgerTitle = kit.label('Σ p (head to tail) = total momentum P', { kind: 'note' })
    const ledgerZero = kit.rod(kit.mat.glow('#8c96a8', 0.9), 0.006)
    const cm = kit.mesh(new THREE.ConeGeometry(0.075, 0.16, 20), kit.mat.glow(palette.white))
    cm.name = 'centerOfMass'
    cm.rotation.x = Math.PI
    const cmLine = kit.line(palette.white, 1.2, { dashed: true, opacity: 0.6 })
    const cmLabel = kit.label('CM', { kind: 'label' })
    const ticks = Array.from({ length: 41 }, () => kit.box(1, 1, 1, kit.mat.glow('#c9d2df', 0.85)))
    const tickLabels = Array.from({ length: 11 }, () => kit.label('', { kind: 'axis' }))
    const ke = bars(kit, [
      { label: 'before', color: palette.steel },
      { label: 'now', color: palette.teal },
      { label: 'lost', color: C.lost },
    ], { title: 'Kinetic energy (J)', height: 0.95, width: 0.22, gap: 0.36 })
    // The gauge stands on a post behind the track, above the gliders.
    ke.group.position.set(2.35, 1.42, -0.75)
    kit.rod(kit.mat.metal(C.darkSteel, 0.45), 0.03).set(kit.v(2.35, 0, -0.75), kit.v(2.35, 1.42, -0.75))
    kit.box(0.5, 0.03, 0.4, kit.mat.metal('#2b313a', 0.5)).position.set(2.35, 0.015, -0.75)

    return {
      update({ data }, _values, opts) {
        cur = data
        const helpers = opts.helpers
        const gaps = data.X.slice(1).map((x, i) => x - data.X[i] - CART)
        carts.forEach((c, i) => {
          c.g.position.set(data.X[i], 0, 0)
          const h = 0.03 + 0.05 * data.m[i]
          c.mass.scale.set(1, h, 1)
          c.mass.position.set(0.08, RIDGE + 0.063 + h / 2, 0)
          for (const b of c.bumpers) {
            const gap = b.side > 0 ? gaps[i] : gaps[i - 1]
            const len = gap === undefined ? BUMPER : Math.max(0.02, Math.min(BUMPER, gap / 2))
            const from = new THREE.Vector3((b.side * (CART + 0.03)) / 2, RIDGE, 0)
            const to = from.clone().add(new THREE.Vector3(b.side * (len - 0.009), 0, 0))
            b.coil.set(from, to)
            b.tip.position.set(to.x + b.side * 0.0, RIDGE, 0)
          }
          const hasRight = i < data.n - 1,
            hasLeft = i > 0
          c.hook.visible = data.latch && hasRight
          c.catcher.visible = data.latch && hasLeft
          if (data.latch && hasRight) {
            const engaged = data.latched[i]
            c.hook.rotation.z = engaged ? 0 : 0.35
          }
          // Staggered heights keep neighbouring gliders' arrows and labels apart.
          const pFrom = new THREE.Vector3(data.X[i], RIDGE + 0.42 + 0.2 * (i % 2), 0)
          c.p.set(pFrom, pFrom.clone().add(new THREE.Vector3(data.p[i] * data.kc * data.showArrows, 0, 0)), data.showArrows > 0.02, new THREE.Vector3(0, 0.12, 0), 0.03)
          c.p.label.set(`p${SUB[i]} ${fmt(data.p[i], 2)}`).at(pFrom.clone().add(new THREE.Vector3(0, 0.12, 0)))
          c.tag.set(`${fmt(data.m[i], 1)} kg`).at(new THREE.Vector3(data.X[i] - CART * 0.28, RIDGE + 0.1, 0.16))
        })
        // Ledger above the track.
        const y0 = 2.05
        let acc = 0
        ledger.forEach((a, i) => {
          const from = new THREE.Vector3(data.ledgerO + data.ledgerK * acc, y0 + 0.22 + 0.1 * i, 0)
          acc += data.p[i]
          const to = new THREE.Vector3(data.ledgerO + data.ledgerK * acc, y0 + 0.22 + 0.1 * i, 0)
          a.group.visible = data.showArrows > 0.02
          if (a.group.visible) a.set(from, from.clone().lerp(to, data.showArrows))
          if (Math.abs(to.x - from.x) < 0.02) a.group.visible = false
        })
        const tFrom = new THREE.Vector3(data.ledgerO, y0, 0)
        total.set(tFrom, tFrom.clone().add(new THREE.Vector3(data.ledgerK * data.P * data.showArrows, 0, 0)), data.showArrows > 0.02, new THREE.Vector3(0, -0.17, 0), 0.02)
        total.label.set(`P = ${fmt(data.P, 3)} kg·m/s`)
        ledgerZero.set(new THREE.Vector3(data.ledgerO, y0 - 0.12, 0), new THREE.Vector3(data.ledgerO, y0 + 0.24 + 0.1 * data.n, 0))
        ledgerTitle.at(new THREE.Vector3(-0.9, y0 + 0.62 + 0.1 * data.n, 0))
        // Centre of mass.
        cm.position.set(data.Xcm, RIDGE + 1.05, 0)
        cmLabel.at(new THREE.Vector3(data.Xcm + 0.2, RIDGE + 1.12, 0))
        cmLine.set(helpers ? [new THREE.Vector3(data.Xcm, RIDGE + 0.97, 0), new THREE.Vector3(data.Xcm, RIDGE - 0.02, 0.0)] : [])
        // Ruler along the front face of the track: 10 cm ticks, labelled every 0.5 m.
        const step = 0.1
        const count = Math.floor((2 * HALF_TRACK) / (step * data.s) + 1e-9)
        let li = 0
        ticks.forEach((tk, k) => {
          const show = helpers && k <= count && k < ticks.length
          tk.visible = show
          if (!show) return
          const x = -HALF_TRACK + k * step * data.s
          tk.position.set(x, RIDGE - 0.12, 0.078)
          tk.scale.set(0.008, k % 5 ? 0.035 : 0.065, 0.004)
          if (k % 5 === 0 && li < tickLabels.length) tickLabels[li++].set(`${fmt(k * step, 1)} m`).show(true).at(new THREE.Vector3(x, RIDGE - 0.27, 0.09))
        })
        for (; li < tickLabels.length; li++) tickLabels[li].show(false)
        const k0 = data.ke0 > 0 ? data.ke0 : 1
        ke.set([data.ke0, data.ke, Math.max(0, data.ke0 - data.ke)], k0, [short(data.ke0), short(data.ke), short(Math.max(0, data.ke0 - data.ke))], data.ke0)
      },
    }
  },
}

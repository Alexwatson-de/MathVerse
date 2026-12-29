// Vector-field presets with analytic Jacobians, plus deterministic RK4 flow integration.
// Mathematical coordinates (z up). Pure functions, no Three.js.

export type Vec3 = [number, number, number]
/** Row-major Jacobian: J[3*i + j] = ∂F_i/∂x_j. */
export type Mat3 = number[]

export type FieldPreset = {
  name: string
  short: string
  tex: string
  F: (x: number, y: number, z: number) => Vec3
  J: (x: number, y: number, z: number) => Mat3
  divTex: string
  curlTex: string
  /** Flow time shown in the release stages (stops earlier if the particle leaves the box). */
  tauCap: number
  physical: string
}

const A = 1,
  B = 0.8,
  C = 0.6 // ABC (Arnold–Beltrami–Childress) coefficients

export const fieldPresets: FieldPreset[] = [
  {
    name: 'Spiral vortex (x/4 − y, x + y/4, ¼)',
    short: 'spiral',
    tex: '(\\tfrac14 x - y,\\ x + \\tfrac14 y,\\ \\tfrac14)',
    F: (x, y) => [0.25 * x - y, x + 0.25 * y, 0.25],
    J: () => [0.25, -1, 0, 1, 0.25, 0, 0, 0, 0],
    divTex: '\\tfrac14 + \\tfrac14 + 0',
    curlTex: '(0,\\ 0,\\ 1-(-1))',
    tauCap: 2 * Math.PI * 1.1,
    physical: 'a swirling updraft that also spreads outward, so every parcel both rotates and expands',
  },
  {
    name: 'Rotation (−y, x, 0)',
    short: 'rotation',
    tex: '(-y,\\ x,\\ 0)',
    F: (x, y) => [-y, x, 0],
    J: () => [0, -1, 0, 1, 0, 0, 0, 0, 0],
    divTex: '0 + 0 + 0',
    curlTex: '(0,\\ 0,\\ 1-(-1))',
    tauCap: 2 * Math.PI * 1.1,
    physical: 'a rigidly rotating fluid (like a turntable): every parcel circles the z-axis at angular velocity 1',
  },
  {
    name: 'Source (x, y, z)',
    short: 'source',
    tex: '(x,\\ y,\\ z)',
    F: (x, y, z) => [x, y, z],
    J: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
    divTex: '1 + 1 + 1',
    curlTex: '(0,\\ 0,\\ 0)',
    tauCap: 6,
    physical: 'fluid created uniformly everywhere and streaming outward, like an expanding gas',
  },
  {
    name: 'Sink (−x, −y, −z)',
    short: 'sink',
    tex: '(-x,\\ -y,\\ -z)',
    F: (x, y, z) => [-x, -y, -z],
    J: () => [-1, 0, 0, 0, -1, 0, 0, 0, -1],
    divTex: '-1 - 1 - 1',
    curlTex: '(0,\\ 0,\\ 0)',
    tauCap: 3.5,
    physical: 'fluid drained uniformly everywhere and converging on the origin',
  },
  {
    name: 'Saddle (x, −y, 0)',
    short: 'saddle',
    tex: '(x,\\ -y,\\ 0)',
    F: (x, y) => [x, -y, 0],
    J: () => [1, 0, 0, 0, -1, 0, 0, 0, 0],
    divTex: '1 - 1 + 0',
    curlTex: '(0,\\ 0,\\ 0 - 0)',
    tauCap: 5,
    physical: 'a pure strain: stretched along x, squeezed along y, with no net expansion and no spin',
  },
  {
    name: 'Vortex helix (−y, x, 0.3)',
    short: 'vortex',
    tex: '(-y,\\ x,\\ 0.3)',
    F: (x, y) => [-y, x, 0.3],
    J: () => [0, -1, 0, 1, 0, 0, 0, 0, 0],
    divTex: '0 + 0 + 0',
    curlTex: '(0,\\ 0,\\ 1-(-1))',
    tauCap: 2 * Math.PI * 1.1,
    physical: 'a rotation plus a steady updraft, so particles climb along helices like air in a tornado',
  },
  {
    name: 'Shear (y, 0, 0)',
    short: 'shear',
    tex: '(y,\\ 0,\\ 0)',
    F: (_x, y) => [y, 0, 0],
    J: () => [0, 1, 0, 0, 0, 0, 0, 0, 0],
    divTex: '0 + 0 + 0',
    curlTex: '(0,\\ 0,\\ 0 - 1)',
    tauCap: 6,
    physical: 'layers sliding past each other (like a river faster on one bank): straight streamlines, yet it spins paddles',
  },
  {
    name: 'ABC Beltrami flow',
    short: 'ABC',
    tex: '(\\sin z + 0.6\\cos y,\\ 0.8\\sin x + \\cos z,\\ 0.6\\sin y + 0.8\\cos x)',
    F: (x, y, z) => [A * Math.sin(z) + C * Math.cos(y), B * Math.sin(x) + A * Math.cos(z), C * Math.sin(y) + B * Math.cos(x)],
    J: (x, y, z) => [0, -C * Math.sin(y), A * Math.cos(z), B * Math.cos(x), 0, -A * Math.sin(z), -B * Math.sin(x), C * Math.cos(y), 0],
    divTex: '0 + 0 + 0',
    curlTex: '\\mathbf F(x,y,z)',
    tauCap: 8,
    physical: 'a steady incompressible flow whose curl equals the field itself, so the spin axis always points along the motion',
  },
  {
    name: 'Gaussian bump 2r·e^(−r²/2)',
    short: 'bump',
    tex: '2\\,\\mathbf r\\, e^{-|\\mathbf r|^2/2}',
    F: (x, y, z) => {
      const g = 2 * Math.exp(-(x * x + y * y + z * z) / 2)
      return [g * x, g * y, g * z]
    },
    J: (x, y, z) => {
      const g = 2 * Math.exp(-(x * x + y * y + z * z) / 2)
      const p = [x, y, z]
      const out: number[] = []
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(g * ((i === j ? 1 : 0) - p[i] * p[j]))
      return out
    },
    divTex: '2e^{-r^2/2}(3 - r^2)',
    curlTex: '(0,\\ 0,\\ 0)',
    tauCap: 8,
    physical: 'a localized source: fluid is created inside r = √3 and absorbed outside it, so a parcel first swells and then shrinks',
  },
]

export const divergence = (J: Mat3) => J[0] + J[4] + J[8]
export const curl = (J: Mat3): Vec3 => [J[7] - J[5], J[2] - J[6], J[3] - J[1]]

export const BOX: Vec3 = [2.4, 2.4, 1.6]
export const inBox = (p: Vec3, pad = 0) => Math.abs(p[0]) <= BOX[0] + pad && Math.abs(p[1]) <= BOX[1] + pad && Math.abs(p[2]) <= BOX[2] + pad

function mul3(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[3 * i + j] += a[3 * i + k] * b[3 * k + j]
  return o
}
export const det3 = (m: Mat3) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export type FlowSample = {
  tau: number
  p: Vec3
  /** Deformation gradient of the current fluid parcel (reset to I at each window start). */
  D: Mat3
  /** ∫ div F dτ since the parcel was released. */
  divInt: number
  /** ∫ curl F dτ along the whole path (for paddle angles about any fixed axis). */
  curlInt: Vec3
  arc: number
  /** Index of the parcel window this sample belongs to. */
  win: number
  /** Internal: full RK4 state and its derivative (for cubic Hermite interpolation); fresh-parcel versions at window ends. */
  y?: Float64Array
  dy?: Float64Array
  yf?: Float64Array
  dyf?: Float64Array
}
export type Trajectory = {
  samples: FlowSample[]
  tauEnd: number
  window: number
  arc: number
  exited: boolean
  stagnant: boolean
  key: string
}

/**
 * RK4 integration of dr/dτ = F(r) with the deformation gradient dD/dτ = J(r)·D.
 * A fresh parcel (D = I) is released at the start of every window so its
 * deformation over one window stays readable. Stops at the box boundary.
 */
export function trajectory(field: FieldPreset, start: Vec3, dt = 0.005): Trajectory {
  const F = field.F,
    J = field.J
  const s0 = F(...start)
  const stagnant = Math.hypot(...s0) < 1e-9
  // State y = [p (3), D (9), ∫div (1), ∫curl (3)], all advanced together by classical RK4 so the
  // integrals have the same fourth-order accuracy as the path and the deformation gradient.
  // Typed arrays and in-place stages keep the precomputation fast.
  type St = Float64Array
  const NS = 16
  const deriv = (y: St, out: St = new Float64Array(NS)): St => {
    const f = F(y[0], y[1], y[2]),
      j = J(y[0], y[1], y[2])
    out[0] = f[0]
    out[1] = f[1]
    out[2] = f[2]
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) out[3 + 3 * r + c] = j[3 * r] * y[3 + c] + j[3 * r + 1] * y[6 + c] + j[3 * r + 2] * y[9 + c]
    out[12] = j[0] + j[4] + j[8]
    out[13] = j[7] - j[5]
    out[14] = j[2] - j[6]
    out[15] = j[3] - j[1]
    return out
  }
  const k1 = new Float64Array(NS),
    k2 = new Float64Array(NS),
    k3 = new Float64Array(NS),
    k4 = new Float64Array(NS),
    tmp = new Float64Array(NS)
  const step = (y: St, h: number, out: St = new Float64Array(NS)): St => {
    deriv(y, k1)
    for (let i = 0; i < NS; i++) tmp[i] = y[i] + (h / 2) * k1[i]
    deriv(tmp, k2)
    for (let i = 0; i < NS; i++) tmp[i] = y[i] + (h / 2) * k2[i]
    deriv(tmp, k3)
    for (let i = 0; i < NS; i++) tmp[i] = y[i] + h * k3[i]
    deriv(tmp, k4)
    for (let i = 0; i < NS; i++) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])
    return out
  }
  const initial = () => Float64Array.from([...start, ...I3, 0, 0, 0, 0])
  const P = (y: St): Vec3 => [y[0], y[1], y[2]]
  // Path-only pre-pass to find the end of motion.
  let tauEnd = field.tauCap
  let exited = false
  if (!stagnant) {
    let s: St = initial()
    let n: St = new Float64Array(NS)
    for (let tau = 0; tau < field.tauCap - 1e-12; ) {
      const h = Math.min(dt, field.tauCap - tau)
      step(s, h, n)
      if (!inBox(P(n))) {
        // Locate the boundary crossing by bisection on partial RK4 steps (keeps fourth-order accuracy).
        let lo = 0,
          hi = 1
        for (let i = 0; i < 44; i++) {
          const mid = (lo + hi) / 2
          if (inBox(P(step(s, h * mid)))) lo = mid
          else hi = mid
        }
        tauEnd = tau + h * lo
        exited = true
        break
      }
      ;[s, n] = [n, s]
      tau += h
    }
  }
  const windows = Math.max(1, Math.ceil(tauEnd / 2 - 1e-9))
  const window = tauEnd / windows
  // Main pass with fixed steps that land exactly on window boundaries.
  const perWindow = Math.max(4, Math.ceil(window / dt))
  const h = window / perWindow
  const samples: FlowSample[] = []
  let s: St = initial()
  let arc = 0
  samples.push({ tau: 0, p: [...start], D: I3, divInt: 0, curlInt: [0, 0, 0], arc: 0, win: 0, y: s, dy: deriv(s) })
  for (let w = 0; w < windows; w++) {
    // A fresh parcel: reset D and its divergence integral (the curl integral runs along the whole path).
    s = Float64Array.from([...P(s), ...I3, 0, s[13], s[14], s[15]])
    if (w > 0) {
      const last = samples[samples.length - 1]
      last.yf = s
      last.dyf = deriv(s)
    }
    for (let i = 0; i < perWindow; i++) {
      // At a stagnation point p stays fixed (F = 0) but a parcel there still deforms.
      const n = step(s, h)
      arc += Math.hypot(n[0] - s[0], n[1] - s[1], n[2] - s[2])
      s = n
      samples.push({ tau: w * window + (i + 1) * h, p: P(s), D: Array.from(s.subarray(3, 12)), divInt: s[12], curlInt: [s[13], s[14], s[15]], arc, win: w, y: s, dy: deriv(s) })
    }
  }
  return { samples, tauEnd, window, arc, exited, stagnant, key: `${field.short}|${start.join(',')}` }
}

/** State at flow time τ (clamped), by cubic Hermite interpolation of the RK4 samples (O(h⁴), like RK4 itself). */
export function sampleAt(tr: Trajectory, tau: number): FlowSample {
  const s = tr.samples
  const t = Math.min(Math.max(tau, 0), tr.tauEnd)
  const h = tr.tauEnd / (s.length - 1)
  const f = h > 0 ? t / h : 0
  const i = Math.min(s.length - 2, Math.max(0, Math.floor(f)))
  const k = Math.min(1, Math.max(0, f - i))
  const a = s[i],
    b = s[i + 1]
  if (k === 0) return { ...a, p: [...a.p], D: [...a.D], curlInt: [...a.curlInt] }
  // A fresh parcel starts (D = I) right after a window boundary: never blend across the reset.
  const fresh = b.win !== a.win
  const y0 = (fresh ? a.yf : a.y)!,
    d0 = (fresh ? a.dyf : a.dy)!,
    y1 = b.y!,
    d1 = b.dy!
  const k2 = k * k,
    k3 = k2 * k
  const h00 = 2 * k3 - 3 * k2 + 1,
    h10 = (k3 - 2 * k2 + k) * h,
    h01 = -2 * k3 + 3 * k2,
    h11 = (k3 - k2) * h
  const y = y0.map((x, n) => h00 * x + h10 * d0[n] + h01 * y1[n] + h11 * d1[n])
  return {
    tau: t,
    p: [y[0], y[1], y[2]],
    D: Array.from(y.subarray(3, 12)),
    divInt: y[12],
    curlInt: [y[13], y[14], y[15]],
    arc: a.arc + (b.arc - a.arc) * k,
    win: b.win,
  }
}

/** Streamline through a seed: arc-length RK4 in both directions, inside the box. */
export function streamline(field: FieldPreset, seed: Vec3, ds = 0.04, maxArc = 11): Vec3[] {
  const dir = (p: Vec3, sign: number): Vec3 | null => {
    const f = field.F(...p)
    const m = Math.hypot(...f)
    return m < 1e-7 ? null : [(sign * f[0]) / m, (sign * f[1]) / m, (sign * f[2]) / m]
  }
  const trace = (sign: number) => {
    const pts: Vec3[] = []
    let p: Vec3 = [...seed]
    for (let s = 0; s < maxArc; s += ds) {
      const k1 = dir(p, sign)
      if (!k1) break
      const at = (k: Vec3, h: number): Vec3 => [p[0] + k[0] * h, p[1] + k[1] * h, p[2] + k[2] * h]
      const k2 = dir(at(k1, ds / 2), sign),
        k3 = k2 && dir(at(k2, ds / 2), sign),
        k4 = k3 && dir(at(k3, ds), sign)
      if (!k2 || !k3 || !k4) break
      const n: Vec3 = [0, 1, 2].map((i) => p[i] + (ds / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as Vec3
      if (!inBox(n)) break
      pts.push(n)
      p = n
      // Closed orbit: stop once it returns to the seed.
      if (s > 1 && Math.hypot(n[0] - seed[0], n[1] - seed[1], n[2] - seed[2]) < ds * 0.75) {
        pts.push([...seed])
        return { pts, closed: true }
      }
    }
    return { pts, closed: false }
  }
  const fwd = trace(1)
  if (fwd.closed) return [[...seed], ...fwd.pts]
  const back = trace(-1)
  return [...back.pts.reverse(), [...seed], ...fwd.pts]
}

/** Deterministic, well-spread seed points (Halton sequence) inside the box. */
export function seedPoints(count: number, field: FieldPreset): Vec3[] {
  const halton = (i: number, b: number) => {
    let f = 1,
      r = 0
    while (i > 0) {
      f /= b
      r += f * (i % b)
      i = Math.floor(i / b)
    }
    return r
  }
  const out: Vec3[] = []
  const planar = field.short === 'rotation' || field.short === 'saddle' || field.short === 'shear'
  for (let i = 1; out.length < count; i++) {
    const x = (halton(i, 2) * 2 - 1) * BOX[0] * 0.85,
      y = (halton(i, 3) * 2 - 1) * BOX[1] * 0.85,
      z = planar ? ((out.length % 3) - 1) * BOX[2] * 0.62 : (halton(i, 5) * 2 - 1) * BOX[2] * 0.8
    out.push([x, y, z])
  }
  return out
}

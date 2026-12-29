import { fmt, type Frame, type Readout } from '../concepts/types'

// Presentation of readouts: which few values matter most, how they group, and how precisely to show them.

export type Group = { title: string; labels: string[] }

/** Named groups for the flagship concepts. Values not listed fall into "More values". */
export const groupsByConcept: Record<string, Group[]> = {
  projectile: [
    { title: 'Motion', labels: ['t', 'x', 'y'] },
    { title: 'Velocity', labels: ['vₓ', 'v_y', 'speed |v|'] },
    { title: 'Acceleration', labels: ['a_y'] },
    { title: 'Results', labels: ['Max height', 'Flight time T', 'Range R'] },
    { title: 'Second launch', labels: ['B: x, y', 'B: range'] },
  ],
  pendulum: [
    { title: 'Motion', labels: ['t', 'θ', "ω = θ'", 'speed v = L|ω|'] },
    { title: 'Acceleration', labels: ['a_t = Lθ″', 'a_c = v²/L'] },
    { title: 'Energy', labels: ['KE', 'PE', 'E total', 'E / E₀'] },
    { title: 'Period', labels: ['T exact (elliptic K, b = 0)', 'T₀ = 2π√(L/g)', 'T measured (RK4 zero crossings)', 'Small-angle period error'] },
    { title: 'Model check', labels: ['θ small-angle', 'Small-angle model', 'Model'] },
  ],
  derivative: [
    { title: 'Point P', labels: ['x', 'f(x)'] },
    { title: 'Secant', labels: ['h', 'Secant slope Δy/Δx', '|secant − f′(x)|'] },
    { title: 'Derivative', labels: ['Tangent slope f′(x)', 'f″(x)'] },
  ],
  riemann: [
    { title: 'Setup', labels: ['f(x)', 'Interval [a, b]', 'Rule', 'n (strips)', 'Width Δx'] },
    { title: 'Sum', labels: ['Current strip height f(xᵢ*)', 'Strips added', 'Running sum Σ', 'Approximate sum Sₙ'] },
    { title: 'Exact', labels: ['Exact integral F(b) − F(a)', 'Absolute error |Sₙ − ∫|'] },
  ],
  'matrix-3d': [
    { title: 'Matrix', labels: ['Preset', 'A row 1', 'A row 2', 'A row 3', 'rank A'] },
    { title: 'Motion', labels: ['Blend t', 'det M(t)', 'M(t)î', 'M(t)ĵ', 'M(t)k̂'] },
    { title: 'Volume', labels: ['det A', 'Measured volume', 'Handedness'] },
  ],
}

/** The values shown first (at most four), when a lesson scene does not name its own. */
export const primaryByConcept: Record<string, string[]> = {
  projectile: ['t', 'y', 'speed |v|', 'Range R'],
  pendulum: ['θ', 'speed v = L|ω|', 'E total', 'T exact (elliptic K, b = 0)'],
  derivative: ['x', 'f(x)', 'Tangent slope f′(x)'],
  riemann: ['n (strips)', 'Approximate sum Sₙ', 'Exact integral F(b) − F(a)'],
  'matrix-3d': ['det A', 'det M(t)', 'Handedness'],
}

export function primaryLabels(conceptId: string, frame: Frame, scene?: string[]): string[] {
  if (scene?.length) return scene
  // Values the concept highlights at this moment (e.g. v_y = 0 at the top of a throw) come first.
  const emphasised = frame.values.filter((v) => v.emphasis).map((v) => v.label)
  const known = primaryByConcept[conceptId]
  if (known) return [...new Set([...known, ...emphasised])].slice(0, 5)
  // Otherwise: emphasised values first, then results (non-input values), at most four.
  const vals = frame.values
  const pick = [...emphasised.map((l) => vals.find((v) => v.label === l)!), ...vals.filter((v) => v.kind !== 'model'), ...vals]
  return [...new Set(pick.map((v) => v.label))].slice(0, 4)
}

export function grouped(conceptId: string, frame: Frame): Group[] {
  const groups = groupsByConcept[conceptId]
  const labels = frame.values.map((v) => v.label)
  if (!groups) return [{ title: 'Values', labels }]
  const used = new Set(groups.flatMap((g) => g.labels))
  const rest = labels.filter((l) => !used.has(l))
  const out = groups.map((g) => ({ title: g.title, labels: g.labels.filter((l) => labels.includes(l)) })).filter((g) => g.labels.length)
  return rest.length ? [...out, { title: 'More values', labels: rest }] : out
}

/** Readable precision: about four significant figures, no trailing zeros; `precise` adds two digits. */
const sup: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }
/** 1.25×10⁻⁵ instead of 1.25e-5. */
function scientific(x: number) {
  const [m, e] = x.toExponential(2).split('e')
  return `${(+m).toString().replace('-', '−')}×10${String(+e).replace(/./g, (ch) => sup[ch] ?? ch)}`
}

export function niceNumber(x: number, digits = 3, precise = false): string {
  const ax = Math.abs(x)
  // Rounding noise from floating point (e.g. 5.3e-15 at the top of a throw) is zero.
  if (Number.isFinite(x) && ax < 1e-9) return '0'
  if (precise) return ax < 10 ** -(digits + 2) || ax >= 1e6 ? scientific(x) : fmt(x, digits + 2)
  if (ax === 0 || !Number.isFinite(x)) return fmt(x, digits)
  if (ax >= 1e6 || ax < 1e-4) return scientific(x)
  if (ax >= 1000) return fmt(x, 0)
  if (ax >= 1) return fmt(x, Math.min(digits, 2))
  if (ax >= 0.01) return fmt(x, Math.min(digits, 3))
  return fmt(x, Math.max(digits, 4))
}

const approxKinds = new Set(['numerical', 'simulation', 'measured'])
/** Display text for a readout; approximate kinds are marked with ≈ (exact values are not). */
export function display(r: Readout, precise = false): { value: string; unit: string; approx: boolean } {
  const approx = approxKinds.has(r.kind) && typeof r.value === 'number'
  const value = typeof r.value === 'number' ? niceNumber(r.value, r.digits ?? 3, precise) : r.value
  return { value, unit: r.unit ?? '', approx }
}

export const kindLabel: Record<Readout['kind'], string> = {
  exact: 'Exact',
  numerical: 'Approximate (numerical)',
  simulation: 'Simulated',
  measured: 'Measured from the scene',
  model: 'Input',
}

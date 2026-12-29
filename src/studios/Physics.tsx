import { useEffect, useState, type ReactNode } from 'react'
import { Pause, Play, RotateCcw, StepForward, SlidersHorizontal } from 'lucide-react'
import { Icon, Slider } from '../ui/common'
import type { StudioProps } from '../ui/types'
import { fmt } from '../project'
import { bounded, harmonic, launch, tau, wave } from './dyn'
import './dyn.css'

function Clock({ end, dt, children }: { end: number; dt: number; children: (t: number) => ReactNode }) {
  const [t, set] = useState(0),
    [running, run] = useState(false)
  const playing = running && t < end
  useEffect(() => {
    if (!playing) return
    let prev = performance.now(),
      id: number
    function frame(now: number) {
      const elapsed = Math.max(0, Math.min(0.1, (now - prev) / 1000))
      prev = now
      set((time) => Math.min(end, time + elapsed))
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [playing, end])
  function seek(time: number) {
    run(false)
    set(Math.min(time, end))
  }
  return (
    <div className="dynStage">
      {children(t)}
      <div className="dynStrip">
        {end > 0 && <Slider label="Time (s)" min={0} max={end} step={end / 1000} value={t} set={seek} />}
        <div className="row">
          <button
            className="primary"
            disabled={!end}
            onClick={() => {
              if (t === end) set(0)
              run(!playing)
            }}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <Icon icon={StepForward} label="Step forward" disabled={t === end} onClick={() => seek(t + dt)} />
          <Icon icon={RotateCcw} label="Reset" onClick={() => seek(0)} />
          <span>
            {t.toFixed(3)} / {end.toFixed(3)} s
          </span>
        </div>
      </div>
    </div>
  )
}

const models = ['Projectile', 'Pendulum', 'Spring–mass', 'Waves']
const trace = (point: (u: number) => number[], n = 180) =>
  Array.from({ length: n + 1 }, (_, i) => point(i / n).join(',')).join(' ')
const dot = (x: number, y: number, r = 10) => (
  <circle cx={x} cy={y} r={r} stroke="var(--fg)" strokeWidth={2} fill="var(--accent)" />
)

export default function Physics({ p, patch }: StudioProps) {
  const s = p.settings
  const save = (key: string, value: number | string | boolean) =>
    patch({ settings: { ...s, [key]: value } }, key)
  const model = models.find((m) => m === s.dynModel) ?? models[0]
  const flight = model === models[0],
    pend = model === models[1],
    waves = model === models[3],
    standing = s.dynStanding === true
  const controls: ReactNode[] = []
  function knob(
    show: boolean,
    key: string,
    label: string,
    initial: number,
    min: number,
    max: number,
    step: number,
  ) {
    const value = +(min + step * Math.round((bounded(s[key], initial, min, max) - min) / step)).toFixed(2)
    if (show)
      controls.push(
        <div key={key}>
          <div className="row">
            {label}
            <span className="spacer" />
            <b>{fmt(value)}</b>
          </div>
          <Slider {...{ value, label, min, max, step }} set={(n) => save(key, n)} />
        </div>,
      )
    return value
  }
  const speed = knob(flight, 'dynV', 'Launch speed · m/s', 20, 0, 50, 1)
  const angle = knob(flight, 'dynAngle', 'Elevation · °', 45, 0, 90, 1)
  const height = knob(flight, 'dynHeight', 'Release height · m', 3, 0, 40, 1)
  const length = knob(pend, 'dynLength', 'Length · m', 2, 0.25, 5, 0.05)
  const theta = (knob(pend, 'dynTheta', 'Release angle · °', 18, 3, 20, 1) * tau) / 360
  const g = knob(pend || flight, 'dynG', 'Gravity · m/s²', 9.81, 1, 25, 0.01)
  const mass = knob(!waves, 'dynMass', 'Mass · kg', 2, 0.5, 10, 0.1)
  const k = knob(model === models[2], 'dynK', 'Stiffness · N/m', 20, 1, 60, 1)
  const amplitude = knob(!pend && !flight, 'dynAmp', 'Amplitude · m', 0.8, 0.1, 1, 0.05)
  const freq = knob(waves, 'dynFreq', 'Frequency · Hz', 0.5, 0.1, 2, 0.1)
  const wavelength = knob(waves, 'dynLambda', 'Wavelength · m', 4, 1, 8, 0.25)
  const dt = knob(true, 'dynDt', 'Manual step · s', 0.05, 0.01, 0.5, 0.01)
  const shot = launch(speed, angle, height, g)
  const omega = waves ? tau * freq : Math.sqrt(pend ? g / length : k / mass),
    period = tau / omega
  const end = flight ? shot.duration : 4 * period
  const A = pend ? theta * length : amplitude
  const note = flight
    ? 'y = h + vᵧ₀t − gt²/2. Without drag, horizontal speed stays constant until impact. Set speed to zero above ground for free fall.'
    : pend
      ? 'θ ≈ θ₀ cos(√(g/L)t). Small angles only: height gain ≈ Lθ²/2. The string has no mass or friction.'
      : waves
        ? 'An ideal, undamped medium. Two opposite waves of half amplitude form a standing wave with fixed nodes. The dot tracks a particle at x = 3 m.'
        : 'F = −kx. The cart starts at rest, with no friction. Spring energy kx²/2 becomes kinetic energy at equilibrium.'
  return (
    <div className="dyn">
      <div className="dynPanel">
        <h2>
          <SlidersHorizontal size={17} />
          Experiment
        </h2>
        <section>
          <select aria-label="Experiment" value={model} onChange={(e) => save('dynModel', e.target.value)}>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          {waves && (
            <label className="check">
              <input type="checkbox" checked={standing} onChange={() => save('dynStanding', !standing)} />
              Standing wave
            </label>
          )}
          {controls}
        </section>
        <section>
          <h2>Model</h2>
          <p>{note}</p>
          <small>Parameter changes restart the experiment.</small>
        </section>
      </div>
      <Clock
        key={[
          p.id,
          model,
          speed,
          angle,
          height,
          length,
          theta,
          g,
          mass,
          k,
          A,
          freq,
          wavelength,
          +standing,
        ].join(':')}
        {...{ end, dt }}
      >
        {(t) => {
          const q = shot.at(t),
            { x, v } = harmonic(A, omega, t)
          const kinetic = (mass * (flight ? q.speed : v) ** 2) / 2,
            potential = mass * (flight ? g * q.y : (omega * x) ** 2 / 2)
          const scale = Math.min(610 / (shot.range || 0.001), 245 / (shot.peak || 0.001))
          const X = (610 - shot.range * scale) / 2 + 55
          const pos = (u: number) => [X + shot.range * scale * u, 300 - shot.at(u * end).y * scale]
          const cart = 204 + 122 * x,
            swing = (a: number) => [190 + 240 * Math.sin(a), 48 + 240 * Math.cos(a)]
          const bob = swing(x / length)
          const osc = (u: number) => [400 + 280 * u, 174 - 100 * Math.cos(2 * tau * u)]
          const displacement = (z: number) => A * wave((tau * z) / wavelength, t * omega, standing)
          return (
            <>
              <div className="dynStrip row">
                {flight ? (
                  <>
                    <span>x {fmt(q.x)} m</span>
                    <span>y {fmt(q.y)} m</span>
                    <span>Speed {fmt(q.speed)} m/s</span>
                  </>
                ) : waves ? (
                  <>
                    <span>y {fmt(displacement(3))} m</span>
                    <span>Wave speed {fmt(freq * wavelength)} m/s</span>
                  </>
                ) : (
                  <>
                    <span>{pend ? `θ ${fmt(((x / length) * 360) / tau)}°` : `x ${fmt(x)} m`}</span>
                    <span>v {fmt(v)} m/s</span>
                  </>
                )}
                <b>{flight ? `Range ${fmt(shot.range)} m` : `Period ${fmt(period)} s`}</b>
              </div>
              <svg className="dynRig" viewBox="0 0 720 360" role="img" aria-label={model + ' motion'}>
                {flight ? (
                  <>
                    <path d="M30 300H690" />
                    <polyline points={trace(pos)} strokeDasharray="6 7" />
                    <polyline className="dynInk" points={trace((u) => pos(end ? (u * t) / end : 0))} />
                    {dot(X + q.x * scale, 300 - q.y * scale)}
                    <text x="35" y="336">
                      {end ? `Peak ${fmt(shot.peak)} m` : 'Raise the launch height or angle and speed'}
                    </text>
                  </>
                ) : waves ? (
                  <>
                    <path d="M40 180H680M280 40V320" />
                    <polyline
                      className="dynInk"
                      points={trace((u) => [40 + 640 * u, 180 - 125 * displacement(8 * u)], 360)}
                    />
                    {dot(280, 180 - 125 * displacement(3))}
                    <text x="40" y="342">
                      0 m
                    </text>
                    <text x="640" y="342">
                      8 m
                    </text>
                  </>
                ) : (
                  <>
                    {pend ? (
                      <>
                        <path d={`M140 48H240M190 48V288M190 48L${bob}`} />
                        <polyline points={trace((u) => swing(theta * (2 * u - 1)))} strokeDasharray="4 6" />
                        {dot(190, 48, 5)}
                        {dot(bob[0], bob[1], 18)}
                      </>
                    ) : (
                      <>
                        <path d="M30 123V200H365M204 90V245" />
                        <polyline
                          className="dynInk"
                          points={trace(
                            (u) => [30 + (cart - 52) * u, 175 + 14 * Math.sin(u * tau * 10)],
                            120,
                          )}
                        />
                        <rect x={cart - 22} y="151" width="44" height="48" rx="7" fill="var(--accent)" />
                      </>
                    )}
                    <path d="M400 50V298M400 174H680" />
                    <polyline points={trace(osc)} className="dynInk" />
                    {dot(...(osc((t / (2 * period)) % 1) as [number, number]))}
                    <text x="400" y="330">
                      {pend ? 'Angle' : 'Position'} · two periods
                    </text>
                  </>
                )}
              </svg>
              {!waves && (
                <div className="dynStrip">
                  <div className="row">
                    <b>Kinetic {fmt(kinetic)} J</b>
                    <span style={{ color: 'var(--purple)' }}>Potential {fmt(potential)} J</span>
                    <span>Total {fmt(kinetic + potential)} J</span>
                  </div>
                  <div style={{ background: potential ? 'var(--purple)' : 'var(--line)', marginTop: 12 }}>
                    <div
                      style={{
                        height: 4,
                        background: 'var(--accent)',
                        width: `${(100 * kinetic) / (kinetic + potential || 1)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )
        }}
      </Clock>
    </div>
  )
}

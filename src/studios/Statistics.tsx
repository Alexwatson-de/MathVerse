import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChartNoAxesColumn, ChartSpline, Dices, Upload } from 'lucide-react'
import type { StudioProps } from '../ui/types'
import { Num, Slider } from '../ui/common'
import { binomial, density, describe, fit, histogram, normalCDF, parseData, poisson } from './stats'
import './stats.css'

const example = `1,48
2,60
2.5,53
3,65
3,72
4,59
4.5,75
5,68
5,80
5.5,72
6,84
6,75
7,92
8,85
9,98`
const mint = 'var(--accent)',
  violet = 'var(--purple)'
const fmt = (v: number, d = 6) =>
  !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e7 ? v.toExponential(d - 1) : String(+v.toPrecision(d))
const metrics = (values: Record<string, number>) => (
  <div className="statsMetrics">
    {Object.entries(values).map(([label, v]) => (
      <div key={label}>
        <small>{label}</small>
        <strong title={Number.isFinite(v) ? String(v) : 'Undefined'}>{fmt(v)}</strong>
      </div>
    ))}
  </div>
)
const scale = (v: number, min: number, max: number) => (min === max ? 0.5 : (v - min) / (max - min))
function graph(
  left: number,
  right: number,
  bottom: number,
  top: number,
  content: ReactNode,
  discrete = false,
) {
  return (
    <svg viewBox="0 0 450 238" className="statsChart">
      {(top === bottom ? [0.5] : [0, 0.5, 1]).map((t) => (
        <g key={t} transform={`translate(0 ${200 - t * 180})`}>
          <path d="M70 0h360" stroke="var(--line2)" strokeDasharray={t ? '4 5' : ''} />
          <text x="62" y="4" textAnchor="end">
            {fmt(bottom + t * (top - bottom), 4)}
          </text>
        </g>
      ))}
      {content}
      {discrete ? (
        Array.from(
          { length: right + 1 },
          (_, i) =>
            i % Math.ceil((right + 1) / 12) === 0 && (
              <text key={i} x={70 + (360 * (i + 0.5)) / (right + 1)} y="222" textAnchor="middle">
                {i}
              </text>
            ),
        )
      ) : (
        <>
          <text x={left === right ? 250 : 70} y="228">
            {fmt(left)}
          </text>
          {left !== right && (
            <text x="430" y="228" textAnchor="end">
              {fmt(right)}
            </text>
          )}
        </>
      )}
    </svg>
  )
}
function bars(values: number[], cut: number, label: (i: number) => string) {
  const width = 360 / values.length,
    max = Math.max(...values)
  return values.map((v, i) => {
    const h = (180 * v) / max
    return (
      <rect
        key={i}
        x={71 + i * width}
        y={200 - h}
        width={width - 2}
        height={h}
        rx="2"
        fill={i <= cut ? mint : violet}
        opacity=".8"
      >
        <title>
          {label(i)}: {fmt(v)}
        </title>
      </rect>
    )
  })
}

function analysis(x: number[], y: number[], useY: boolean, bins: number, toggle: ReactNode) {
  const a = useY ? y : x,
    s = describe(a),
    { min, max, q1, q3, median, variance, n } = s
  const pos = (v: number) => 70 + 360 * scale(v, min, max),
    counts = histogram(a, bins)
  const edge = (i: number) => fmt(min + ((max - min) * i) / counts.length)
  function scatter() {
    const X = describe(x),
      Y = describe(y),
      line = fit(X, Y)
    const predict = (v: number) => Y.mean + (v - X.mean) * (line?.slope ?? 0)
    const first = predict(X.min),
      last = predict(X.max),
      lo = Math.min(Y.min, first, last),
      hi = Math.max(Y.max, first, last)
    const py = (v: number) => 200 - 180 * scale(v, lo, hi)
    return (
      <section>
        <h2>Regression · Y on X</h2>
        {graph(
          X.min,
          X.max,
          lo,
          hi,
          <>
            {line && <line x1="70" x2="430" y1={py(first)} y2={py(last)} stroke={violet} strokeWidth="2" />}
            {x.map((v, i) => (
              <circle
                key={i}
                cx={70 + 360 * scale(v, X.min, X.max)}
                cy={py(y[i])}
                r="4"
                fill={mint}
                stroke="var(--panel)"
              >
                <title>
                  {v}, {y[i]}
                </title>
              </circle>
            ))}
          </>,
        )}
        {line ? (
          <>
            <div className="reading">
              ŷ = {fmt(line.slope)}x {line.intercept < 0 ? '−' : '+'} {fmt(Math.abs(line.intercept))}
            </div>
            <p>
              r = {fmt(line.r)}　 R² = {fmt(line.r ** 2)}
            </p>
          </>
        ) : (
          <p>Fit needs at least two distinct X values.</p>
        )}
      </section>
    )
  }
  return (
    <div className="statsResults">
      <section>
        <div className="row">
          <h2>Descriptive statistics</h2>
          <div className="spacer" />
          {!!y.length && toggle}
        </div>
        {metrics({
          Count: n,
          Mean: s.mean,
          Median: median,
          'Sample SD': Math.sqrt(variance),
          'Sample var': variance,
          Minimum: min,
          Q1: q1,
          Q3: q3,
          Maximum: max,
          'Population SD': Math.sqrt(s.ss / n),
        })}
      </section>
      <div className="statsPlots">
        <section>
          <h2>Histogram · {useY ? 'Y' : 'X'} frequency</h2>
          {graph(
            min,
            max,
            0,
            Math.max(...counts),
            <>
              {bars(counts, bins, (i) => `[${edge(i)}, ${edge(i + 1)}${i === counts.length - 1 ? ']' : ')'}`)}
              <g stroke={violet} strokeWidth="2">
                <path d={`M${pos(min)} 208H${pos(max)}`} />
                <rect x={pos(q1)} y="204" width={pos(q3) - pos(q1)} height="8" fill={violet} />
                <path stroke={mint} d={`M${pos(median)} 201v14`} />
              </g>
            </>,
          )}
          <p>Box: Q1 to Q3 · median in green</p>
          <small>Min–max whiskers · interpolated quartiles</small>
        </section>
        {!!y.length && scatter()}
      </div>
    </div>
  )
}

export default function Statistics({ p, patch, notify }: StudioProps) {
  const file = useRef<HTMLInputElement>(null),
    s = p.settings
  function set(k: string, v: number | string | boolean) {
    patch({ settings: { ...p.settings, [k]: v } }, k)
  }
  function choice(k: string, options: string[], icons: ReactNode[] = []) {
    const current = options.find((o) => o === s[k]) ?? options[0]
    return [
      current,
      <div className="row">
        {options.map((o, i) => (
          <button
            key={o}
            aria-pressed={current === o}
            className={current === o ? 'active' : ''}
            onClick={() => set(k, o)}
          >
            {icons[i]}
            {o}
          </button>
        ))}
      </div>,
    ] as const
  }
  function control(k: string, label: string, initial: number, min: number, max: number, step = 1) {
    const raw = s[k],
      value =
        typeof raw === 'number' && raw >= min && raw <= max && (step !== 1 || Number.isInteger(raw))
          ? raw
          : initial
    const props = { value, min, max, step, label, set: (v: number) => set(k, step === 1 ? Math.round(v) : v) }
    return [
      value,
      <div key={k}>
        <div className="row">
          {label}
          <div className="spacer" />
          <Num {...props} />
        </div>
        <Slider {...props} label={label + ' slider'} />
      </div>,
    ] as const
  }
  const [tab, tabs] = choice(
    'statsTab',
    ['Data', 'Distributions', 'Experiments'],
    [<ChartNoAxesColumn size={16} />, <ChartSpline size={16} />, <Dices size={16} />],
  )
  function data() {
    const text = typeof s.statsData === 'string' && s.statsData.length <= 30000 ? s.statsData : example
    const first = text.trim().split(/[\r\n]/, 1)[0]
    const header =
      s.statsHeaderRow === first
        ? s.statsHeader === true
        : /^"?(?:x|value)"?(?:\s*[,;\t]\s*"?y"?)?\s*$/i.test(first)
    const parsed = parseData(text, header),
      [col, toggle] = choice('statsColumn', ['Y', 'X']),
      [bins, slider] = control('statsBins', 'Histogram bins', 7, 1, 30)
    function load(v: string) {
      if (v.length > 30000) return notify('Limit: 30,000 characters.')
      set('statsData', v)
    }
    return (
      <>
        <section>
          <div className="row">
            <h2>Observations</h2>
            <div className="spacer" />
            <button onClick={() => file.current?.click()}>
              <Upload size={15} />
              CSV
            </button>
          </div>
          <input
            hidden
            type="file"
            ref={file}
            accept=".csv,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                if (f.size > 90000) throw Error()
                const v = await f.text()
                if (file.current) load(v)
              } catch {
                notify('Use a small UTF-8 CSV file.')
              }
            }}
          />
          <p>One list or one X,Y pair per row.</p>
          <textarea
            aria-label="Data"
            value={text}
            rows={10}
            spellCheck={false}
            onChange={(e) => load(e.target.value)}
          />
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={header}
                onChange={(e) =>
                  patch({ settings: { ...s, statsHeaderRow: first, statsHeader: e.target.checked } })
                }
              />{' '}
              Skip header
            </label>
            <div className="spacer" />
            <button onClick={() => patch({ settings: { ...s, statsData: example, statsHeader: false } })}>
              Example
            </button>
          </div>
          <hr />
          {slider}
        </section>
        {typeof parsed === 'string' ? (
          <section role="alert">{parsed}</section>
        ) : (
          analysis(parsed.x, parsed.y, !!parsed.y.length && col === 'Y', bins, toggle)
        )}
      </>
    )
  }
  function distributions() {
    const [kind, menu] = choice('statsLaw', ['Normal', 'Binomial', 'Poisson']),
      normal = kind === 'Normal',
      bin = kind === 'Binomial'
    const [mu, M] = control('statsMean', 'Mean μ', 0, -5, 5, 0.1),
      [sd, S] = control('statsSD', 'Deviation σ', 1, 0.1, 5, 0.1)
    const [n, N] = control('statsN', 'Trials n', 12, 1, 60),
      [p, P] = control('statsP', 'Success p', 0.5, 0, 1, 0.01),
      [rate, L] = control('statsRate', 'Rate λ', 4, 0.1, 20, 0.1)
    const [x, C] = normal
      ? control('statsX', 'Threshold x', 1, -25, 25, 0.1)
      : control('stats' + kind, 'Threshold k', bin ? Math.floor(n / 2) : 4, 0, bin ? n : 60)
    const z = (x - mu) / sd,
      mass = bin ? binomial(n, p) : poisson(rate),
      shown = bin ? mass : mass.slice(0, Math.max(x + 1, Math.ceil(rate + 5 * Math.sqrt(rate)) + 1))
    const sum = (a: number[]) =>
        Math.min(
          1,
          a.reduce((s, v) => s + v, 0),
        ),
      cut = 70 + 45 * Math.max(0, Math.min(8, z + 4))
    const curve = (end: number) =>
      Array.from({ length: 161 }, (_, i) => {
        const t = -4 + (end * i) / 160
        return `${70 + 45 * (t + 4)},${200 - 180 * Math.exp((-t * t) / 2)}`
      }).join(' ')
    return (
      <>
        <section>
          {menu}
          <hr />
          {normal ? (
            <>
              {M}
              {S}
            </>
          ) : bin ? (
            <>
              {N}
              {P}
            </>
          ) : (
            L
          )}
          <hr />
          {C}
        </section>
        <section>
          <h2>
            {kind} · probability {normal ? 'density' : 'mass'}
          </h2>
          {normal
            ? graph(
                mu - 4 * sd,
                mu + 4 * sd,
                0,
                density(0) / sd,
                <>
                  <polygon points={`70,200 ${curve((cut - 70) / 45)} ${cut},200`} fill={mint} opacity=".3" />
                  <polyline points={curve(8)} fill="none" stroke={mint} strokeWidth="2" />
                  {Math.abs(z) <= 4 && <path d={`M${cut} 20V200`} stroke={violet} strokeDasharray="5 4" />}
                </>,
              )
            : graph(0, shown.length - 1, 0, Math.max(...shown), bars(shown, x, String), true)}
          <small>Green: X ≤ {x} · probabilities include off-chart tails</small>
          {metrics({
            [`P(X ≤ ${x})`]: normal ? normalCDF(z) : sum(mass.slice(0, x + 1)),
            [`P(X > ${x})`]: normal ? normalCDF(-z) : sum(mass.slice(x + 1)),
            [normal ? 'Density' : `P(X = ${x})`]: normal ? density(z) / sd : mass[x],
            Mean: normal ? mu : bin ? n * p : rate,
            SD: normal ? sd : Math.sqrt(bin ? n * p * (1 - p) : rate),
          })}
        </section>
      </>
    )
  }
  const [game, menu] = choice('statsGame', ['Coin', 'Dice', 'Monte Carlo π'])
  return (
    <div className="statsLab">
      {tabs}
      <div className="statsLayout">
        {tab === 'Data' ? (
          data()
        ) : tab === 'Distributions' ? (
          distributions()
        ) : (
          <Experiment key={game} game={game} menu={menu} />
        )}
      </div>
    </div>
  )
}

function Experiment({ game, menu }: { game: string; menu: ReactNode }) {
  const pi = game === 'Monte Carlo π',
    faces = game === 'Dice' ? 6 : 2
  const [running, run] = useState(false),
    [state, update] = useState({ counts: Array<number>(faces).fill(0), dots: [] as number[][] })
  function sample(n: number) {
    const counts = Array<number>(faces).fill(0),
      dots: number[][] = []
    for (let i = 0; i < n; i++) {
      const x = 2 * Math.random() - 1,
        y = 2 * Math.random() - 1,
        k = pi ? Number(x * x + y * y > 1) : Math.floor(((x + 1) * faces) / 2)
      counts[k]++
      if (pi) dots.push([x, y, k])
    }
    update((s) => ({ counts: counts.map((v, i) => v + s.counts[i]), dots: s.dots.concat(dots).slice(-800) }))
  }
  useEffect(() => {
    if (running) {
      const id = setInterval(() => sample(40), 100)
      return () => clearInterval(id)
    }
  }, [running])
  const { counts, dots } = state,
    n = counts.reduce((a, b) => a + b),
    expected = pi ? Math.PI / 4 : 1 / faces,
    observed = counts[0] / n
  return (
    <>
      <section>
        {menu}
        <hr />
        <div className="row">
          <button className="active" onClick={() => run(!running)}>
            {running ? 'Pause' : 'Run'}
          </button>
          {[1, 100, 1000].map((m) => (
            <button key={m} onClick={() => sample(m)}>
              +{m}
            </button>
          ))}
        </div>
        <p>
          {pi
            ? 'π ≈ 4 × fraction inside the circle. Showing the last 800 points.'
            : `Compare ${faces === 2 ? 'heads' : 'rolling a 1'} with the fair model.`}
        </p>
        <button
          onClick={() => {
            run(false)
            update({ counts: counts.map(() => 0), dots: [] })
          }}
        >
          Reset
        </button>
      </section>
      <section>
        <h2>{pi ? 'Inside the unit circle' : faces === 2 ? 'Heads' : 'Rolling a 1'}</h2>
        {metrics({
          Trials: n,
          [pi ? 'Inside' : 'Hits']: counts[0],
          Theoretical: expected,
          Experimental: observed,
          ...(pi ? { 'π estimate': 4 * observed } : { 'Absolute error': Math.abs(observed - expected) }),
        })}
        {pi ? (
          <svg className="statsChart" viewBox="-1 -1 2 2">
            <rect x="-1" y="-1" width="2" height="2" fill="var(--bg)" />
            <circle r=".998" fill="var(--soft)" stroke={mint} strokeWidth=".004" />
            {dots.map(([x, y, k], i) => (
              <circle key={i} cx={x} cy={y} r=".012" fill={k ? violet : mint} />
            ))}
          </svg>
        ) : (
          counts.map((v, i) => (
            <p key={i}>
              {faces === 2 ? ['Heads', 'Tails'][i] : `Face ${i + 1}`} · {v}　
              {n ? fmt((100 * v) / n) + '%' : '—'}
              <span
                className="statsTrack"
                style={{
                  background: `linear-gradient(to right,${mint} ${(100 * v) / (n || 1)}%, var(--line) 0)`,
                }}
              >
                <b style={{ left: `${100 * expected}%` }} />
              </span>
            </p>
          ))
        )}
      </section>
    </>
  )
}

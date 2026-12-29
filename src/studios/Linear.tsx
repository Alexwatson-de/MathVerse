import { useEffect, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Icon, Slider } from '../ui/common'
import type { StudioProps } from '../ui/types'
import type { Point } from '../engine/types'
import { fmt } from '../project'
import { add, mul, dot, norm, points, analyze, apply, project } from './lg'
import { Board, Coords, setting, pair, mint, violet, gold } from './lgUI'

const presets: Record<string, Point[]> = {
  Stretch: [
    [1.5, 0.5],
    [0.5, 1.5],
  ],
  Shear: [
    [1, 1],
    [0, 1],
  ],
  Turn: [
    [0, -1],
    [1, 0],
  ],
  Mirror: [
    [0, 1],
    [1, 0],
  ],
  Collapse: [
    [1, 2],
    [0, 0],
  ],
}
const transpose = ([[a, b], [c, d]]: Point[]): Point[] => [
  [a, c],
  [b, d],
]
const O: Point = [0, 0],
  I: Point[] = [
    [1, 0],
    [0, 1],
  ]
export default function Linear(studio: StudioProps) {
  const s = studio.p.settings,
    vectors = s.lgVectors === true
  const A = points(s.lgMatrix, 2, presets.Stretch, 2),
    uv = points(
      s.lgUV,
      2,
      [
        [3, 1],
        [-1, 2],
      ],
      2,
    ),
    [u, v] = uv
  const t = typeof s.lgTime === 'number' && s.lgTime >= 0 && s.lgTime <= 1 ? s.lgTime : 1
  const [start, run] = useState<number>()
  function seek(n: number) {
    setting(studio, 'lgTime', n, 'lgTime')
  }
  useEffect(() => {
    if (start === undefined) return
    const id = requestAnimationFrame((now) => {
      const n = Math.max(0, Math.min(1, (now - start) / 3000))
      seek(n)
      if (n === 1) run(undefined)
    })
    return () => cancelAnimationFrame(id)
  }, [s, start])
  const matrix = (q: Point[], key?: string) => setting(studio, 'lgMatrix', q, key)
  const change = (q: Point[], key: string) => setting(studio, 'lgUV', q, key)
  const { rank, det, trace, inverse, imag, values, directions, solve } = analyze(A),
    solution = solve(u)
  const B = A.map((r, i) => add(mul(r, t), mul(I[i], 1 - t))),
    cols = transpose(B)
  const projection = project(u, v),
    sum = add(u, v)
  return (
    <Board
      studio={studio}
      dots={vectors ? uv : transpose(A)}
      names={vectors ? 'uv' : 'ab'}
      set={vectors ? change : (q, k) => matrix(transpose(q), k)}
      draw={(xy, m) => {
        const path = (...p: Point[]) => 'M' + p.map(xy).join('L')
        const span = Math.max(...Object.values(m.b).map(Math.abs)) * 2
        const square = ([a, b]: Point[]) => path(O, a, add(a, b), b, O)
        const lattice = (rows: Point[]) =>
          Array.from({ length: 21 }, (_, i) => {
            const k = i - 10,
              f = (x: number, y: number) => apply(rows, [x, y])
            return path(f(k, -10), f(k, 10)) + path(f(-10, k), f(10, k))
          }).join('')
        return (
          <>
            {vectors ? (
              <>
                <path stroke={gold} strokeDasharray="4 5" d={path(u, sum, v)} />
                <g transform={`translate(${xy(sum)})`} fill={gold}>
                  <text x="9" y="18" className="lgLabel">
                    u + v
                  </text>
                </g>
                {projection && (
                  <g stroke="var(--text)" strokeDasharray="3 5">
                    <path d={path(u, projection, O)} />
                    <circle cx={m.X(projection[0])} cy={m.Y(projection[1])} r="4" fill="var(--fg)" />
                  </g>
                )}
              </>
            ) : (
              <>
                <g stroke="var(--tick)">
                  {studio.p.grid && <path opacity=".15" d={lattice(I)} />}
                  <path d={square(I)} strokeDasharray="3 3" />
                </g>
                <g stroke={mint}>
                  <path opacity=".35" d={lattice(B)} />
                  <path d={square(cols)} fill={mint} fillOpacity=".16" />
                </g>
                {directions.map(
                  (p, i) =>
                    p && (
                      <path
                        key={i}
                        stroke={gold}
                        strokeWidth="1.6"
                        strokeDasharray="6 6"
                        d={path(mul(p, span), mul(p, -span))}
                      />
                    ),
                )}
              </>
            )}
            {(vectors ? [sum, u, v] : cols).map(
              (p, i) =>
                norm(p) > 0 && (
                  <g key={i} stroke={(vectors ? [gold, mint, violet] : [mint, violet])[i]} strokeWidth="2.5">
                    <path d={path(O, p)} />
                    <path
                      transform={`translate(${xy(p)}) rotate(${(Math.atan2(-p[1] * m.sy, p[0] * m.sx) * 180) / Math.PI})`}
                      d="M-12 -5L0 0L-12 5"
                    />
                  </g>
                ),
            )}
          </>
        )
      }}
    >
      <div className="lgRow">
        {['Transform', 'Vectors'].map((name, i) => (
          <button
            key={name}
            aria-pressed={vectors === !!i}
            onClick={() => {
              run(undefined)
              setting(studio, 'lgVectors', !!i)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {vectors ? (
        <>
          <section>
            <h2>Input vectors</h2>
            <Coords rows={uv} names="uv" set={change} />
            <small>Drag u or v · white dot projects u onto v.</small>
          </section>
          <section>
            <h2>Vector arithmetic</h2>
            <output>
              |u| {fmt(norm(u))}　 |v| {fmt(norm(v))}
              <br />u · v = {fmt(dot(u, v))}
              <br />u + v = {pair(sum)}
              <br />
              projᵥ u = {projection ? pair(projection) : 'undefined'}
              <br />
              Au = {pair(apply(A, u))}
            </output>
          </section>
          <section>
            <h2>Solve Ax = u</h2>
            <small>A from Transform · rows {A.map(pair).join(', ')}</small>
            <output>{typeof solution === 'string' ? solution : 'x = ' + pair(solution)}</output>
          </section>
        </>
      ) : (
        <>
          <section>
            <h2>
              Matrix A <small>columns a, b</small>
            </h2>
            <Coords rows={A} names="12" set={matrix} />
            <div className="lgRow">
              {Object.entries(presets).map(([name, q]) => (
                <button key={name} onClick={() => matrix(q)}>
                  {name}
                </button>
              ))}
            </div>
            <small>Drag a and b to set the target basis.</small>
          </section>
          <section>
            <h2>
              I → A <small>{Math.round(100 * t)}%</small>
            </h2>
            <div className="lgRow">
              <Icon
                label={start === undefined ? 'Play' : 'Pause'}
                icon={start === undefined ? Play : Pause}
                onClick={() =>
                  run(start === undefined ? performance.now() - (t === 1 ? 0 : t * 3000) : undefined)
                }
              />
              <Slider
                label="Transform progress"
                value={t}
                min={0}
                max={1}
                step={0.001}
                set={(n) => {
                  run(undefined)
                  seek(n)
                }}
              />
            </div>
            <small>Unit lattice ±10 · det((1 − t)I + tA) = {fmt(analyze(B).det)}</small>
          </section>
          <section>
            <h2>Target properties</h2>
            <output>
              det {fmt(det)}　 tr {fmt(trace)}　 rank {rank}
              <br />
              A⁻¹ {inverse ? inverse.map(pair).join(' ') : 'undefined'}
            </output>
            <h2 style={{ color: gold }}>Eigenlines</h2>
            <output>
              {imag
                ? `λ = ${fmt(trace / 2)} ± ${fmt(imag)}i · no real lines`
                : values.map((l, i) => (
                    <div key={i}>
                      λ {fmt(l)}
                      {values.length === 1 ? ' (double)' : ''} →{' '}
                      {directions[i] ? pair(directions[i]) : 'all directions'}
                    </div>
                  ))}
            </output>
          </section>
        </>
      )}
    </Board>
  )
}

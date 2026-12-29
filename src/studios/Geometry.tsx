import type { StudioProps } from '../ui/types'
import type { Point } from '../engine/types'
import { fmt } from '../project'
import { add, sub, mul, norm, points, circumcenter, polygon, perp } from './lg'
import { Board, Coords, setting, pair, mint, violet, gold } from './lgUI'

const modes = ['Triangle', 'Polygon', 'Segment', 'Circle'],
  names = 'ABCDEFGHIJKL'
const examples: Point[][] = [
  [
    [-3, -2],
    [3, -1],
    [0, 3],
  ],
  [
    [-3, 1],
    [0, 3],
    [3, 1],
    [2, -2],
    [-2, -2],
  ],
  [
    [-3, -1],
    [2, 2],
  ],
  [
    [0, 0],
    [2, 2],
  ],
]
export default function Geometry(studio: StudioProps) {
  const s = studio.p.settings,
    i = Math.max(
      0,
      modes.findIndex((v) => v === s.lgShape),
    ),
    key = 'lg' + modes[i]
  const limit = [3, 12, 2, 2][i],
    p = points(s[key], limit, i ? [] : examples[0]),
    n = p.length
  const set = (q: Point[], merge?: string) => setting(studio, key, q, merge)
  const guides = s.lgGuides !== false,
    closed = n >= 3,
    [a, b] = p
  const mid = p.map((v, j) => mul(add(v, p[(j + 1) % n]), 0.5))
  const d = n >= 2 ? sub(b, a) : undefined,
    r = d ? norm(d) : 0,
    shape = closed ? polygon(p) : undefined
  const center = !i && closed ? circumcenter(p) : undefined,
    g = !i && closed ? mul(p.reduce(add), 1 / 3) : undefined
  return (
    <Board
      studio={studio}
      dots={p}
      names={names}
      limit={limit}
      set={set}
      draw={(xy, m) => {
        const line = (...q: Point[]) => 'M' + q.map(xy).join('L')
        const circle = (q: Point, r: number) => (
          <ellipse cx={m.X(q[0])} cy={m.Y(q[1])} rx={r * m.sx} ry={r * m.sy} />
        )
        const base = i === 3 ? b : mid[0],
          v = d && r ? mul(perp(d), (3 * Math.max(...Object.values(m.b).map(Math.abs))) / r) : undefined
        return (
          <>
            <g stroke={mint} strokeWidth="2.4" fill={mint} fillOpacity=".09">
              {n > 1 && <path d={line(...p) + (closed ? 'Z' : '')} />}
              {i === 3 && d && circle(a, r)}
            </g>
            {guides && d && (
              <>
                <g stroke={violet} strokeWidth="1.6" strokeDasharray="6 5">
                  {i > 1 && v && <path d={line(sub(base, v), add(base, v))} />}
                  {i === 1 && closed && <path d={line(...mid) + 'Z'} />}
                  {g && p.map((q, j) => <path key={j} d={line(q, mid[(j + 1) % 3])} />)}
                  {center && <g stroke={gold}>{circle(center, norm(sub(a, center)))}</g>}
                </g>
                {i !== 3 &&
                  mid
                    .slice(0, closed ? n : 1)
                    .map((q, j) => <circle key={j} transform={`translate(${xy(q)})`} r="4" fill={violet} />)}
                {[g, center].map(
                  (q, j) =>
                    q && (
                      <g key={j} transform={`translate(${xy(q)})`} fill={j ? gold : violet}>
                        <circle r="5" />
                        <text className="lgLabel" x="8" y={j ? 17 : -9}>
                          {'GO'[j]}
                        </text>
                      </g>
                    ),
                )}
              </>
            )}
          </>
        )
      }}
    >
      <div className="lgRow">
        {modes.map((name, j) => (
          <button key={name} aria-pressed={j === i} onClick={() => setting(studio, 'lgShape', name)}>
            {name}
          </button>
        ))}
      </div>
      <section>
        <h2>
          {modes[i]}{' '}
          <small>
            {n} / {limit}
          </small>
        </h2>
        <small>
          {n < limit ? `Click to place ${names[n]}. ` : ''}Drag points or edit x, y.{' '}
          {i === 1 ? 'Closes from 3 points.' : i === 3 ? 'A is center, B sets radius.' : ''}
        </small>
        <div className="lgRow">
          <button onClick={() => set([])}>Clear</button>
          <button disabled={!n} onClick={() => set(p.slice(0, -1))}>
            Undo point
          </button>
          <button onClick={() => set(examples[i])}>Example</button>
        </div>
        <label>
          <input type="checkbox" checked={guides} onChange={() => setting(studio, 'lgGuides', !guides)} />{' '}
          {['Medians & circumcircle', 'Midpoint polygon', 'Perpendicular bisector', 'Tangent at B'][i]}
        </label>
      </section>
      {d && (
        <section>
          <h2>Measurements</h2>
          <output>
            {shape ? (
              <>
                {shape.invalid ? 'Crossing or degenerate' : `Area ${fmt(shape.area)}`}
                <br />
                Perimeter {fmt(shape.perimeter)}
                {g && guides && (
                  <div>
                    G {pair(g)}
                    <br />O {center ? pair(center) : 'undefined'}
                  </div>
                )}
                {shape.lengths.map((l, j) => (
                  <div key={j}>
                    {names[j]}
                    {names[(j + 1) % n]} {fmt(l)}　{!shape.invalid && `∠${names[j]} ${fmt(shape.angles[j])}°`}
                  </div>
                ))}
              </>
            ) : i === 3 ? (
              <>
                Radius {fmt(r)}
                <br />
                Area πr² ≈ {fmt(Math.PI * r * r)}
                <br />
                Circumference 2πr ≈ {fmt(2 * Math.PI * r)}
                <br />
                {!r && 'No unique tangent'}
              </>
            ) : (
              <>
                AB {fmt(r)}
                <br />
                Midpoint {pair(mid[0])}
                <br />
                Slope {d[0] ? fmt(d[1] / d[0]) : r ? 'vertical' : 'coincident'}
              </>
            )}
          </output>
        </section>
      )}
      <section>
        <h2>Coordinates</h2>
        <Coords rows={p} names={names} set={set} />
      </section>
    </Board>
  )
}

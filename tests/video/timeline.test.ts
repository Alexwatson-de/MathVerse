// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { byId } from '../../src/concepts/registry'
import { defaults } from '../../src/concepts/types'
import { buildLesson } from '../../src/lessons/registry'
import { cameraAt, compileLesson, stateAt } from '../../src/lessons/compile'
import { formatReadout, formulasOf, subtitleAt } from '../../src/video/draw'
import { estimateRenderSeconds, widenFov } from '../../src/video/render'

const durationOf = (s: string) => s.split(/\s+/).length / 2.6 + 0.3
const lessons = ['projectile', 'derivative', 'riemann', 'matrix-3d', 'pendulum']

describe('every video frame maps to a valid lesson state', () => {
  for (const id of lessons)
    for (const short of [false, true])
      it(`${id}${short ? ' (short)' : ''}`, () => {
        const concept = byId(id)!
        const values = defaults(concept)
        const tl = compileLesson(buildLesson(concept, values), concept, values, { detail: 'standard', durationOf, pause: 0.35, short })
        expect(tl.duration).toBeGreaterThan(5)
        const fps = 30
        const frames = Math.round(tl.duration * fps)
        let lastScene = 0
        for (let i = 0; i < frames; i++) {
          const T = i / fps
          const s = stateAt(tl, T)
          expect(s.index).toBeGreaterThanOrEqual(lastScene)
          lastScene = s.index
          expect(Number.isFinite(s.conceptT)).toBe(true)
          expect(s.frame.values.length).toBeGreaterThan(0)
          for (const label of s.scene.keyValues) {
            const r = s.frame.values.find((v) => v.label === label)
            if (r) expect(formatReadout(r)).not.toMatch(/NaN|undefined/)
          }
          subtitleAt(s, T)
          const v = cameraAt(tl, T)
          for (const n of [...v.position, ...v.target]) expect(Number.isFinite(n)).toBe(true)
        }
        expect(lastScene).toBe(tl.scenes.length - 1)
        expect(formulasOf(tl).length).toBeGreaterThan(0)
      })
})

describe('render helpers', () => {
  it('widens the field of view only for narrower frames', () => {
    expect(widenFov(40, 16 / 9)).toBeCloseTo(40, 6)
    expect(widenFov(40, 1)).toBeGreaterThan(40)
    expect(widenFov(40, 9 / 16)).toBeGreaterThan(widenFov(40, 1))
    expect(widenFov(40, 9 / 16)).toBeLessThan(100)
  })
  it('formats readouts with sensible precision and approximation marks', () => {
    expect(formatReadout({ label: 'v', value: 19.0625, unit: 'm/s', kind: 'exact' })).toBe('19.06 m/s')
    expect(formatReadout({ label: 'T', value: 2.1534, unit: 's', kind: 'simulation', digits: 3 })).toBe('≈ 2.15 s')
    expect(formatReadout({ label: 'θ', value: 52, unit: '°', kind: 'model' })).toBe('52°')
    expect(formatReadout({ label: 'v_y', value: 5.33e-15, unit: 'm/s', kind: 'exact', digits: 3 })).toBe('0 m/s')
    expect(formatReadout({ label: 'err', value: -0.0000125, kind: 'numerical' })).toBe('≈ −1.25×10⁻⁵')
    expect(formatReadout({ label: 'y', value: -3.5, unit: 'm', kind: 'exact' })).toBe('−3.5 m')
    expect(formatReadout({ label: 'h', value: -1.3, kind: 'model', digits: 4 })).toBe('−1.3')
    expect(formatReadout({ label: 'M', value: '[1 0; 0 1]', kind: 'exact' })).toBe('[1 0; 0 1]')
  })
  it('estimates more time for more pixels and frames', () => {
    const a = estimateRenderSeconds(60, { aspect: '16:9', resolution: 720, fps: 30, quality: 'high' })
    const b = estimateRenderSeconds(60, { aspect: '16:9', resolution: 1080, fps: 30, quality: 'high' })
    const c = estimateRenderSeconds(60, { aspect: '16:9', resolution: 720, fps: 60, quality: 'high' })
    expect(b).toBeGreaterThan(a)
    expect(c).toBeGreaterThan(a)
  })
})

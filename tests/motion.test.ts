import { expect, it } from 'vitest'
import { keyed, readTrack, sample, timing, type Track } from '../src/studios/motion'

const track: Track = {
  enabled: true,
  ease: 'Linear',
  keys: [
    [100, -4],
    [500, 12],
    [900, 0],
  ],
}

it('uses segment-local time and holds the first and last values', () => {
  expect([0, 200, 500, 700, 1000].map((t) => sample(track, t))).toEqual([-4, 0, 12, 6, 0])
})

it('eases independently and steps on the exact key', () => {
  const at = (ease: Track['ease'], t = 200) => sample({ ...track, ease }, t)
  expect(at('Smooth')).toBe(-1.5)
  expect(at('Ease in')).toBe(-3)
  expect(at('Ease out')).toBe(3)
  expect(at('Hold', 499)).toBe(-4)
  expect(at('Hold', 500)).toBe(12)
})

it('inserts, replaces and deletes without mutating stored keys', () => {
  const next = keyed(keyed(track, 300, 1), 300, 4)
  expect(readTrack(JSON.stringify(next)).keys[1]).toEqual([300, 4])
  expect(keyed(next, 300)).toEqual(track)
  expect(track.keys).toHaveLength(3)
})

it('rejects malformed, duplicate, out-of-range and nonfinite settings', () => {
  for (const keys of [
    [],
    [
      [0, 1],
      [0, 2],
    ],
    [[1001, 3]],
    [[0, '3']],
    [[0, 1e10]],
  ]) {
    expect(readTrack(JSON.stringify({ ...track, keys }))).toEqual(readTrack(null))
  }
  expect(readTrack('{')).toEqual(readTrack(null))
  expect(timing({ motionDuration: Infinity, motionFps: '24' })).toEqual({ duration: 4, fps: 12 })
})

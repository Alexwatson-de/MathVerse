import { describe, expect, it } from 'vitest'
import { inside, overlaps, pageAt, subtitlePages, videoLayout, videoSizes, wrapLines, type Aspect, type Rect, type Resolution } from '../../src/video/layout'

const aspects = Object.keys(videoSizes) as Aspect[]
const resolutions: Resolution[] = [720, 1080]
// A monospace-like measure: every character is 0.55 em wide (Inter averages ≈ 0.5 em).
const measureAt = (px: number) => (s: string) => s.length * px * 0.55

const long =
  'First, split the launch velocity into two parts: the sideways part is v₀ cos θ, which is 11.08 m/s, and the upward part is v₀ sin θ, which is 14.18 m/s, so the two motions can be studied separately.'

describe('video layout', () => {
  for (const aspect of aspects)
    for (const res of resolutions) {
      const { width, height } = videoSizes[aspect].sizes[res]
      const L = videoLayout(width, height)
      const cards: [string, Rect][] = [
        ['chip', L.chip],
        ['formula', L.formula],
        ['values', L.values],
        ['title', L.title],
        ['result', L.result],
      ]
      it(`${aspect} ${res}p: size, aspect and safe areas`, () => {
        expect(L.aspect).toBe(aspect)
        expect(L.safe).toEqual({ x: Math.round(width * 0.05), y: Math.round(height * 0.05), w: Math.round(width * 0.9), h: Math.round(height * 0.9) })
        expect(inside(L.safe, L.action)).toBe(true)
        expect(L.fonts.subtitle).toBe(Math.round(Math.min(width, height) * 0.042 * 1.1))
      })
      it(`${aspect} ${res}p: every box is inside the title-safe area and none overlaps the subtitles`, () => {
        expect(inside(L.subtitle, L.safe)).toBe(true)
        for (const [name, r] of cards) {
          expect(inside(r, L.safe), name).toBe(true)
          expect(r.w > 0 && r.h > 0, name).toBe(true)
          expect(overlaps(r, L.subtitle), `${name} overlaps subtitles`).toBe(false)
        }
        expect(L.subtitle.y + L.subtitle.h).toBeLessThanOrEqual(L.safe.y + L.safe.h)
        // Cards that show together must not overlap each other.
        expect(overlaps(L.chip, L.formula)).toBe(false)
        expect(overlaps(L.chip, L.values)).toBe(false)
        expect(overlaps(L.formula, L.values)).toBe(false)
        if (aspect !== '9:16') expect(overlaps(L.result, L.values)).toBe(false)
        expect(L.focus.y).toBeGreaterThan(0)
        expect(L.focus.y).toBeLessThan(L.subtitle.y)
      })
      it(`${aspect} ${res}p: long sentences wrap into pages of at most two lines that fit the box`, () => {
        const px = L.fonts.subtitle
        const m = measureAt(px)
        const maxW = L.subtitle.w - Math.round(px * 0.7) * 2
        const pages = subtitlePages(m, long, maxW, L.subtitleLines)
        expect(pages.length).toBeGreaterThanOrEqual(1)
        for (const p of pages) {
          expect(p.length).toBeGreaterThan(0)
          expect(p.length).toBeLessThanOrEqual(2)
          for (const line of p) expect(m(line)).toBeLessThanOrEqual(maxW)
        }
        expect(pages.flat().join(' ')).toBe(long)
        // The box holds two lines plus padding.
        expect(L.subtitle.h).toBeGreaterThanOrEqual(2 * L.subtitleLineHeight)
      })
    }

  it('portrait stacks formula and values at the top with the 3D area in the middle', () => {
    const L = videoLayout(720, 1280)
    expect(L.formula.y).toBeGreaterThan(L.chip.y)
    expect(L.values.y).toBeGreaterThan(L.formula.y)
    expect(L.values.y + L.values.h).toBeLessThan(L.height * 0.45)
    expect(L.subtitle.y).toBeGreaterThan(L.height * 0.8)
    expect(L.focus.y).toBeGreaterThan(L.values.y + L.values.h)
  })

  it('short sentences stay one page, and pages share the cue time in order', () => {
    const m = measureAt(33)
    expect(subtitlePages(m, 'The ball lands.', 900)).toEqual([['The ball lands.']])
    const pages = subtitlePages(m, long, 500)
    expect(pages.length).toBeGreaterThan(1)
    expect(pageAt(pages, 10, 20, 10)).toBe(0)
    expect(pageAt(pages, 10, 20, 19.99)).toBe(pages.length - 1)
    let last = 0
    for (let t = 10; t < 20; t += 0.1) {
      const p = pageAt(pages, 10, 20, t)
      expect(p).toBeGreaterThanOrEqual(last)
      last = p
    }
  })

  it('wrapLines respects the width', () => {
    const m = measureAt(20)
    for (const line of wrapLines(m, long, 300)) expect(m(line) <= 300 || !line.includes(' ')).toBe(true)
  })
})

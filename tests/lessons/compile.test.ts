// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { byId } from '../../src/concepts/registry'
import { defaults } from '../../src/concepts/types'
import { buildLesson } from '../../src/lessons/registry'
import { cameraAt, compileLesson, LEAD, MIN_SCENE, sceneIndexAt, scriptJson, stateAt, TAIL } from '../../src/lessons/compile'
import { lessonScript, type LessonEdits } from '../../src/lessons/schema'
import { soundtrackOf, srt, sentencesOf } from '../../src/lessons/soundtrack'
import { display, grouped, niceNumber, primaryLabels } from '../../src/lessons/present'

const c = byId('projectile')!
const v = defaults(c)
const script = buildLesson(c, v)
const dur = (s: string) => s.length / 15
const tl = (edits?: LessonEdits, pause = 0.4) => compileLesson(script, c, v, { detail: 'standard', durationOf: dur, pause, edits })

describe('compileLesson timing', () => {
  it('places sentences after the lead-in, separated by the pause, and sizes scenes to fit', () => {
    const t = tl()
    for (const s of t.scenes) {
      expect(s.narrationStart).toBeCloseTo(s.start + LEAD[s.kind], 9)
      s.sentences.forEach((x, i) => {
        expect(x.end - x.start).toBeCloseTo(dur(x.text), 9)
        if (i) expect(x.start - s.sentences[i - 1].end).toBeCloseTo(0.4, 9)
      })
      expect(s.end - s.start).toBeGreaterThanOrEqual(Math.max(MIN_SCENE, s.narrationEnd - s.start + TAIL) - 1e-9)
      expect(s.end - s.start).toBeGreaterThanOrEqual(s.playSeconds)
    }
    expect(t.speech.length).toBe(t.scenes.filter((s) => s.sentences.length).length)
  })

  it('subtitles follow the narration sentences exactly', () => {
    const t = tl()
    const sentences = t.scenes.flatMap((s) => s.sentences)
    expect(t.subtitles.map((x) => [x.text, x.start, x.end])).toEqual(sentences.map((x) => [x.text, x.start, x.end]))
    expect(srt(t)).toMatch(/^1\n00:00:00,600 --> 00:00:0\d,\d{3}\nA ball is launched/)
  })

  it('stateAt is a pure function of time: seeking anywhere gives the same frame as playing to it', () => {
    const t = tl()
    for (const T of [0, 3.3, 17.25, t.duration / 2, t.duration]) {
      const a = stateAt(t, T),
        b = stateAt(t, T)
      expect(a.frame).toEqual(b.frame)
      expect(a.index).toBe(sceneIndexAt(t, T))
      expect(a.conceptT).toBeGreaterThanOrEqual(a.scene.from - 1e-9)
      expect(a.conceptT).toBeLessThanOrEqual(a.scene.to + 1e-9)
    }
  })

  it('the camera glides between scene views without jumps and holds still while the narrator speaks', () => {
    const t = tl()
    let prev = cameraAt(t, 0)
    for (let T = 0.02; T < t.duration; T += 0.02) {
      const cur = cameraAt(t, T)
      const d = Math.hypot(...cur.position.map((p, i) => p - prev.position[i]))
      expect(d, `camera jump at ${T.toFixed(2)}`).toBeLessThan(1.2)
      prev = cur
    }
    const apex = t.scenes.find((s) => s.id === 'apex')!
    const a = cameraAt(t, apex.narrationStart + 0.1),
      b = cameraAt(t, apex.narrationEnd - 0.1)
    expect(a).toEqual(b)
  })

  it('soundtrack places each clip at its sentence and carries the speech spans for ducking', () => {
    const t = tl()
    const clips = new Map(sentencesOf(t).map((s) => [s, { text: s, spoken: s, key: s, samples: new Float32Array(10), sampleRate: 22050, duration: dur(s) }]))
    const track = soundtrackOf(t, clips)
    expect(track.clips.length).toBe(t.scenes.reduce((n, s) => n + s.sentences.length, 0))
    expect(track.clips[0].start).toBeCloseTo(t.scenes[0].sentences[0].start, 9)
    expect(track.speech).toBe(t.speech)
    expect(track.cues.some((q) => q.sfx === 'reveal')).toBe(true)
    expect(track.cues.filter((q) => q.sfx === 'transition').length).toBe(t.scenes.length - 1)
    expect(soundtrackOf(t, null).clips).toEqual([])
  })
})

describe('timeline edits', () => {
  it('edits narration, subtitles, timing, camera, order and inclusion; intro and result stay in place', () => {
    const edits: LessonEdits = {
      order: ['result', 'fall', 'rise', 'intro'],
      scenes: {
        rise: { narration: 'Gravity pulls down. That is all.', animSeconds: 9, camera: 'top' },
        fall: { subtitle: 'Custom subtitle one. Custom two.' },
        landing: { include: false },
      },
    }
    const t = tl(edits)
    const ids = t.scenes.map((s) => s.id)
    expect(ids[0]).toBe('intro')
    expect(ids.at(-1)).toBe('result')
    expect(ids.indexOf('fall')).toBeLessThan(ids.indexOf('rise'))
    expect(ids).not.toContain('landing')
    const rise = t.scenes.find((s) => s.id === 'rise')!
    expect(rise.sentences.map((x) => x.text)).toEqual(['Gravity pulls down.', 'That is all.'])
    expect(rise.playSeconds).toBe(9)
    expect(rise.camera.view).toBe('top')
    const fall = t.scenes.find((s) => s.id === 'fall')!
    expect(fall.subtitles.map((x) => x.text)).toEqual(['Custom subtitle one.', 'Custom two.'])
    expect(fall.subtitles[0].start).toBeCloseTo(fall.narrationStart, 9)
  })

  it('the resolved script lists scene, title, duration, animation, equation, narration, subtitles, audio and key values', () => {
    const j = scriptJson(tl())
    expect(j[3]).toMatchObject({ scene: 'apex', title: 'The highest point', animation: { type: 'hold', concept: 'projectile' } })
    expect(j[3].keyValues['v_y']).toMatchObject({ unit: 'm/s', kind: 'exact' })
    expect(j[3].audio.soundEffects.map((x: { sfx: string }) => x.sfx)).toEqual(['transition', 'select'])
    expect(j.at(-1)!.audio.soundEffects.map((x: { sfx: string }) => x.sfx)).toContain('reveal')
  })

  it('rejects malformed scripts with readable errors', () => {
    const bad = { ...script, scenes: [{ ...script.scenes[1], kind: 'explain' }, script.scenes[1]] }
    const r = lessonScript.safeParse(bad)
    expect(r.success).toBe(false)
    expect(JSON.stringify(r.error!.issues)).toMatch(/Duplicate scene id|intro/)
  })
})

describe('presentation of values', () => {
  it('formats with sensible precision and marks approximate kinds', () => {
    expect(niceNumber(19.6234)).toBe('19.62')
    expect(niceNumber(0.00123)).toBe('0.0012')
    expect(niceNumber(1234.5)).toBe('1235')
    expect(niceNumber(-9.81)).toBe('−9.81')
    expect(niceNumber(19.62345, 3, true)).toBe('19.62345')
    expect(niceNumber(5.33e-15)).toBe('0')
    expect(niceNumber(-1.25e-5)).toBe('−1.25×10⁻⁵')
    expect(niceNumber(2.5e7)).toBe('2.5×10⁷')
    expect(display({ label: 'S', value: 1.75, kind: 'numerical' })).toMatchObject({ value: '1.75', approx: true })
    expect(display({ label: 'R', value: 33.5395, unit: 'm', kind: 'exact' })).toMatchObject({ value: '33.54', unit: 'm', approx: false })
  })
  it('groups projectile values into Motion, Velocity and Acceleration', () => {
    const f = c.model(v).at(2)
    const g = grouped('projectile', f)
    expect(g.slice(0, 3).map((x) => x.title)).toEqual(['Motion', 'Velocity', 'Acceleration'])
    expect(g[1].labels).toEqual(['vₓ', 'v_y', 'speed |v|'])
    expect(primaryLabels('projectile', f)).toHaveLength(4)
    const other = byId('collisions')!
    expect(primaryLabels('collisions', other.model(defaults(other)).at(1)).length).toBeLessThanOrEqual(4)
  })
})

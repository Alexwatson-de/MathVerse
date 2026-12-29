import { describe, expect, it } from 'vitest'
import { MAX_SENTENCE, shorten, splitSentences } from '../../src/narration/sentences'

describe('splitSentences', () => {
  const cases: [string, string[]][] = [
    ['One. Two! Three?', ['One.', 'Two!', 'Three?']],
    ['Gravity is 9.81 m/s². The ball falls.', ['Gravity is 9.81 m/s².', 'The ball falls.']],
    ['Use a rule, e.g. Simpson. It converges fast.', ['Use a rule, e.g. Simpson.', 'It converges fast.']],
    ['Take the limit, i.e. let h shrink. Then stop.', ['Take the limit, i.e. let h shrink.', 'Then stop.']],
    ['It is approx. 3 m long. Next.', ['It is approx. 3 m long.', 'Next.']],
    ['Speed vs. time is linear. Done.', ['Speed vs. time is linear.', 'Done.']],
    ['See Fig. 3 for details. Then read on.', ['See Fig. 3 for details.', 'Then read on.']],
    ['Dr. Who met Mr. Smith. They talked.', ['Dr. Who met Mr. Smith.', 'They talked.']],
    ['He moved to the U.S. last year. It was cold.', ['He moved to the U.S. last year.', 'It was cold.']],
    ['J. R. R. Tolkien wrote it. Fine.', ['J. R. R. Tolkien wrote it.', 'Fine.']],
    ['Pick point P. Drag it along the curve.', ['Pick point P.', 'Drag it along the curve.']],
    ['Wait... then it moves. Good.', ['Wait... then it moves.', 'Good.']],
    ['It stops… Then it reverses.', ['It stops…', 'Then it reverses.']],
    ['He said "stop." Then left.', ['He said "stop."', 'Then left.']],
    ['A value (here 0.5). Next one.', ['A value (here 0.5).', 'Next one.']],
    ['Really?! Yes.', ['Really?!', 'Yes.']],
    ['No terminator at the end', ['No terminator at the end']],
    ['  spaces   everywhere.   Two  ', ['spaces everywhere.', 'Two']],
    ['x = 2.5, y = .5 and z = 3. Done.', ['x = 2.5, y = .5 and z = 3.', 'Done.']],
    ['The file name is data.csv and more. End.', ['The file name is data.csv and more.', 'End.']],
    ['', []],
  ]
  it.each(cases)('%s', (input, expected) => {
    expect(splitSentences(input)).toEqual(expected)
  })

  it('splits long sentences at a clause boundary near the middle', () => {
    const long =
      'The projectile leaves the launcher at eighteen metres per second and climbs steadily while gravity slows its rise; ' +
      'after reaching the top of its arc it falls back toward the ground, speeding up all the way, until it finally lands far away.'
    const parts = splitSentences(long)
    expect(parts.length).toBe(2)
    expect(parts[0].endsWith(';')).toBe(true)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(MAX_SENTENCE)
    expect(parts.join(' ')).toBe(long)
  })

  it('never produces chunks above the limit, even without punctuation', () => {
    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ') + '.'
    const parts = splitSentences(words)
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(MAX_SENTENCE)
    expect(parts.join(' ')).toBe(words)
  })

  it('does not split inside brackets or numbers with commas', () => {
    const s = 'a'.repeat(100) + ' (1, 2, 3, 4) and 1,000 ' + 'b'.repeat(80) + ', then ' + 'c'.repeat(60) + '.'
    const parts = shorten(s, 220)
    expect(parts.length).toBe(2)
    expect(parts[0].endsWith(',')).toBe(true)
    expect(parts[0]).toContain('(1, 2, 3, 4)')
  })
})

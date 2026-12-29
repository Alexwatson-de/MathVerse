import { describe, expect, it } from 'vitest'
import { phonemize } from 'phonemizer'
import { fixPhonemes, KOKORO_VOCAB, normalizeKokoro, phonemizeKokoro, splitPunctuation, styleRow, tokenize } from '../../src/narration/engines/kokoro.text'
import { isNoveltyVoice, voiceQuality } from '../../src/narration/engines/system'
import { textToSpeech } from '../../src/narration/speech'

describe('Kokoro text front end', () => {
  it('normalizes numbers, money and abbreviations like kokoro-js (but leaves four-digit numbers alone)', () => {
    expect(normalizeKokoro('g is 9.81 here')).toBe('g is 9 point 8 1 here')
    expect(normalizeKokoro('It costs $3.50.')).toBe('It costs 3 dollars and 50 cents.')
    expect(normalizeKokoro('Dr. Smith met Mr. Jones')).toBe('Doctor Smith met Mister Jones')
    expect(normalizeKokoro('steps 3-5')).toBe('steps 3 to 5')
    expect(normalizeKokoro('n is 1235 strips')).toBe('n is 1235 strips')
    expect(normalizeKokoro('1,000,000')).toBe('1000000')
  })

  it('keeps punctuation as separate runs so the model hears pauses', () => {
    expect(splitPunctuation('Hello, world. Next')).toEqual([
      { punct: false, text: 'Hello' },
      { punct: true, text: ', ' },
      { punct: false, text: 'world' },
      { punct: true, text: '. ' },
      { punct: false, text: 'Next' },
    ])
  })

  it('applies Kokoro phoneme corrections', () => {
    expect(fixPhonemes('ɹˈɛd ɐ x', true)).toBe('ɹˈɛd ɐ k')
    expect(fixPhonemes('nˈaɪnti', true)).toBe('nˈaɪndi')
    expect(fixPhonemes('nˈaɪnti', false)).toBe('nˈaɪnti')
  })

  it('tokenizes with a pad at both ends and caps at 510 tokens', () => {
    expect(tokenize('hˈɛloʊ.')).toEqual([0, 50, 156, 86, 54, 57, 135, 4, 0])
    const long = tokenize('a'.repeat(2000))
    expect(long.length).toBe(512)
    expect(long[0]).toBe(0)
    expect(long.at(-1)).toBe(0)
  })

  it('picks the style row for the token count', () => {
    const pack = Float32Array.from({ length: 510 * 256 }, (_, i) => Math.floor(i / 256))
    expect(styleRow(pack, 12)[0]).toBe(12)
    expect(styleRow(pack, 9999)[255]).toBe(509)
    expect(styleRow(pack, 12).length).toBe(256)
  })

  it('turns lesson narration into phonemes the model knows (real espeak-ng)', async () => {
    for (const sentence of [
      'The derivative of x² is 2x, so at x = 1 the slope is 2.',
      'A ball is launched at 18 m/s, 52° above the horizontal, from a height of 2 m.',
      'Gravity pulls down the whole time, at 9.81 m/s².',
    ]) {
      const ipa = await phonemizeKokoro(textToSpeech(sentence), true, phonemize)
      expect(ipa.length).toBeGreaterThan(20)
      const unknown = [...ipa].filter((ch) => KOKORO_VOCAB[ch] === undefined)
      expect(unknown, ipa).toEqual([])
      expect(tokenize(ipa).length).toBeLessThan(400)
    }
    // "nine point eight one" reaches the model as words, not as a symbol or "nine eighty-one".
    const g = await phonemizeKokoro('9.81', true, phonemize)
    expect(g).toMatch(/pˈɔɪnt/)
    // British voices use the British dictionary.
    expect(await phonemizeKokoro('tomato', false, phonemize)).toMatch(/ɑː/)
  }, 60_000)
})

describe('system voice selection', () => {
  it('never uses novelty voices such as Albert', () => {
    for (const n of ['Albert', 'Bad News', 'Bells', 'Bubbles', 'Cellos', 'Jester', 'Organ', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox']) {
      expect(isNoveltyVoice(n), n).toBe(true)
      expect(voiceQuality(n)).toBeLessThan(-50)
    }
    expect(isNoveltyVoice('Samantha')).toBe(false)
  })
  it('prefers neural, premium and natural voices over robotic ones', () => {
    const ranked = ['Fred', 'Grandpa (English (United States))', 'Samantha', 'Microsoft Aria Online (Natural) - English (United States)', 'Ava (Premium)', 'Google US English', 'Rocko (English (United States))']
      .sort((a, b) => voiceQuality(b) - voiceQuality(a))
    expect(ranked.slice(0, 4)).toEqual(['Microsoft Aria Online (Natural) - English (United States)', 'Ava (Premium)', 'Google US English', 'Samantha'])
    expect(voiceQuality('Grandpa (English (United States))')).toBeLessThan(voiceQuality('Samantha'))
  })
})

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { ClipCache, clipKey, hash } from '../../src/narration/cache'
import { guessGender } from '../../src/narration/engines/system'
import { NarrationService } from '../../src/narration/service'
import { _resetVoiceSettingsCache, loadVoiceSettings, parseVoiceSettings, saveVoiceSettings, STORAGE_KEY, subscribeVoiceSettings } from '../../src/narration/settings'
import { defaultVoiceSettings, type SpokenClip } from '../../src/narration/types'
import { decodeWav, encodeWavBytes } from '../../src/narration/wav'

describe('wav', () => {
  it('round-trips 16-bit mono', () => {
    const x = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.8)
    const pcm = decodeWav(encodeWavBytes(x, 22050))
    expect(pcm.sampleRate).toBe(22050)
    expect(pcm.samples.length).toBe(1000)
    for (let i = 0; i < 1000; i += 37) expect(pcm.samples[i]).toBeCloseTo(x[i], 3)
  })
  function wav(format: number, bits: number, channels: number, frames: number[][], rate = 16000): ArrayBuffer {
    const bytes = bits / 8
    const n = frames.length
    const buf = new ArrayBuffer(44 + n * channels * bytes)
    const v = new DataView(buf)
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
    w(0, 'RIFF')
    v.setUint32(4, 36 + n * channels * bytes, true)
    w(8, 'WAVE')
    w(12, 'fmt ')
    v.setUint32(16, 16, true)
    v.setUint16(20, format, true)
    v.setUint16(22, channels, true)
    v.setUint32(24, rate, true)
    v.setUint32(28, rate * channels * bytes, true)
    v.setUint16(32, channels * bytes, true)
    v.setUint16(34, bits, true)
    w(36, 'data')
    v.setUint32(40, n * channels * bytes, true)
    frames.forEach((f, i) =>
      f.forEach((s, c) => {
        const o = 44 + (i * channels + c) * bytes
        if (format === 3) v.setFloat32(o, s, true)
        else v.setInt16(o, Math.round(s * 32767), true)
      }),
    )
    return buf
  }
  it('decodes float32 stereo to mono', () => {
    const pcm = decodeWav(wav(3, 32, 2, [[0.5, -0.5], [1, 0], [0.2, 0.4]]))
    expect(Array.from(pcm.samples).map((x) => +x.toFixed(3))).toEqual([0, 0.5, 0.3])
    expect(pcm.sampleRate).toBe(16000)
  })
  it('decodes PCM16 stereo and rejects junk', () => {
    const pcm = decodeWav(wav(1, 16, 2, [[0.5, 0.5]]))
    expect(pcm.samples[0]).toBeCloseTo(0.5, 3)
    expect(() => decodeWav(new TextEncoder().encode('<html>error</html>'))).toThrow(/WAV/)
  })
})

describe('settings', () => {
  beforeEach(() => {
    localStorage.clear()
    _resetVoiceSettingsCache()
  })
  it('clamps and drops untrusted values', () => {
    const s = parseVoiceSettings({ engine: 'evil', rate: 99, pitch: -40, volume: '0.5', lang: '<script>', pauseMs: -5, detail: 'x', voice: 7, http: { url: 'javascript:alert(1)', key: 'k' }, extra: 1 })
    expect(s.engine).toBe('auto')
    expect(s.rate).toBe(1.6)
    expect(s.pitch).toBe(-6)
    expect(s.volume).toBe(0.5)
    expect(s.lang).toBe('en-US')
    expect(s.pauseMs).toBe(0)
    expect(s.detail).toBe('standard')
    expect(s.voice).toBe('')
    expect(s.http.url).toBe(defaultVoiceSettings.http.url)
    expect(s.http.key).toBe('k')
    expect('extra' in s).toBe(false)
    expect(parseVoiceSettings('garbage')).toEqual(defaultVoiceSettings)
  })
  it('persists, survives corrupt storage and notifies', () => {
    localStorage.setItem(STORAGE_KEY, '{not json')
    expect(loadVoiceSettings()).toEqual(defaultVoiceSettings)
    const seen: number[] = []
    const off = subscribeVoiceSettings((s) => seen.push(s.rate))
    saveVoiceSettings({ rate: 1.25, engine: 'system' })
    off()
    saveVoiceSettings({ rate: 0.8 })
    expect(seen).toEqual([1.25])
    _resetVoiceSettingsCache()
    const back = loadVoiceSettings()
    expect(back.rate).toBe(0.8)
    expect(back.engine).toBe('system')
  })
})

describe('cache', () => {
  const clip = (key: string, n = 1000): SpokenClip => ({ key, text: 't', spoken: 't', samples: new Float32Array(n), sampleRate: 22050, duration: n / 22050 })
  it('hashes stably and keys on every parameter', () => {
    expect(hash('abc')).toBe(hash('abc'))
    expect(hash('abc')).not.toBe(hash('abd'))
    const base = { engine: 'piper', voice: 'v', rate: 1, pitch: 0, spoken: 'hello' }
    const k = clipKey(base)
    expect(clipKey({ ...base })).toBe(k)
    for (const change of [{ voice: 'w' }, { rate: 1.1 }, { pitch: 1 }, { spoken: 'hullo' }, { engine: 'openai' }]) expect(clipKey({ ...base, ...change })).not.toBe(k)
  })
  it('works in memory without IndexedDB and evicts least recently used', async () => {
    const c = new ClipCache({ indexedDB: null, memoryBytes: 10_000 })
    await c.put(clip('a'))
    await c.put(clip('b'))
    expect(await c.get('a')).toBeDefined() // a is now most recent
    await c.put(clip('c'))
    expect(await c.get('b')).toBeUndefined()
    expect(await c.get('a')).toBeDefined()
    expect(await c.get('c')).toBeDefined()
  })
})

describe('service without engines', () => {
  it('estimates duration from spoken words', () => {
    const s = new NarrationService({ cache: new ClipCache({ indexedDB: null }) })
    const short = s.estimate('The derivative of x² is 2x.', defaultVoiceSettings)
    const long = s.estimate('The derivative of x² is 2x, so the slope doubles as x doubles; the tangent turns with it.', defaultVoiceSettings)
    expect(short).toBeGreaterThan(1.5)
    expect(short).toBeLessThan(4)
    expect(long).toBeGreaterThan(short)
    expect(s.estimate('Same text.', { ...defaultVoiceSettings, rate: 1.5 })).toBeLessThan(s.estimate('Same text.', defaultVoiceSettings))
    expect(s.estimate('', defaultVoiceSettings)).toBe(0)
  })
  it('cannot render with system-only settings when no Piper voice is deployed', async () => {
    const s = new NarrationService({ cache: new ClipCache({ indexedDB: null }) })
    // happy-dom has no server: the voice index fails to load → no Piper voices.
    ;(s.piper as unknown as { index: Promise<unknown[]> }).index = Promise.resolve([])
    expect(await s.canRender({ ...defaultVoiceSettings, engine: 'system' })).toBe(false)
    expect(await s.canRender({ ...defaultVoiceSettings, engine: 'openai' })).toBe(false)
    expect((await s.engine(defaultVoiceSettings)).id).toBe('system')
  })
})

describe('system voices', () => {
  it.each([
    ['Samantha', 'female'],
    ['Microsoft Zira - English (United States)', 'female'],
    ['Google US English', 'female'],
    ['Google UK English Male', 'male'],
    ['Google UK English Female', 'female'],
    ['Daniel', 'male'],
    ['Microsoft David Desktop', 'male'],
    ['Karen', 'female'],
    ['Alex', 'male'],
    ['Zarvox', undefined],
  ])('%s → %s', (name, gender) => {
    expect(guessGender(name)).toBe(gender)
  })
})

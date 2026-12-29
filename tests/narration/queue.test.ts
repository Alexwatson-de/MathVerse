import { describe, expect, it } from 'vitest'
import { NarrationService } from '../../src/narration/service'
import { ClipCache } from '../../src/narration/cache'
import { defaultVoiceSettings, type SpokenClip } from '../../src/narration/types'

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('narration queue order', () => {
  it('synthesizes in request order, and prioritize() moves texts to the very front in the given order', async () => {
    const svc = new NarrationService({ cache: new ClipCache({ indexedDB: null }), ttsBase: 'http://localhost/tts/' })
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    // Replace synthesis with a recorder; the first text blocks until released.
    ;(svc as unknown as { render: (t: string) => Promise<SpokenClip> }).render = async (text: string) => {
      order.push(text)
      if (text === 's1') await gate
      return { text, spoken: text, key: text, samples: new Float32Array(1), sampleRate: 24000, duration: 1 }
    }
    const jobs = ['s1', 's2', 's3', 's4', 's5', 's6'].map((t) => svc.clip(t, defaultVoiceSettings))
    await tick()
    expect(svc.queued).toBe(5)
    // The learner jumps ahead: s5 and s6 first, then (waiting at s2) s2 and s3.
    svc.prioritize(['s5', 's6'])
    svc.prioritize(['s2', 's3'])
    release()
    await Promise.all(jobs)
    expect(order).toEqual(['s1', 's2', 's3', 's5', 's6', 's4'])
  })
})

// Live fallback: the browser/OS SpeechSynthesis voices. They speak directly to the
// speakers and cannot be captured, so they are used for live lessons only.

import { splitSentences } from '../sentences'
import type { Gender, SpeakEvents, SpeakHandle, SpeechEngine, VoiceInfo, VoiceSettings } from '../types'

const FEMALE = [
  'samantha', 'victoria', 'karen', 'moira', 'tessa', 'fiona', 'veena', 'allison', 'ava', 'susan', 'zira', 'hazel', 'heera',
  'catherine', 'serena', 'kate', 'nicky', 'joana', 'paulina', 'monica', 'amelie', 'anna', 'alice', 'ellen', 'kyoko', 'linda',
  'aria', 'jenny', 'michelle', 'emma', 'libby', 'sonia', 'natasha', 'clara', 'elsa', 'sara', 'salli', 'joanna', 'kendra',
  'kimberly', 'ivy', 'nicole', 'olivia', 'amy', 'raveena', 'female', 'woman', 'google us english', 'google uk english female',
  'flo', 'shelley', 'sandy', 'grandma', 'kathy', 'princess', 'zoe', 'isha', 'neerja', 'rishi_female',
]
const MALE = [
  'alex', 'daniel', 'fred', 'tom', 'aaron', 'david', 'mark', 'george', 'james', 'richard', 'oliver', 'arthur', 'rishi', 'lee',
  'gordon', 'thomas', 'jorge', 'diego', 'juan', 'luca', 'xander', 'yuri', 'guy', 'ryan', 'eric', 'brian', 'christopher',
  'roger', 'steffan', 'william', 'liam', 'matthew', 'justin', 'joey', 'russell', 'geraint', 'male', 'man',
  'google uk english male', 'reed', 'rocko', 'eddy', 'grandpa', 'ralph', 'albert', 'bruce', 'junior', 'prabhat', 'ravi',
]

/** Gender guess from well-known macOS/iOS, Windows, Android/Chrome and Edge voice names. */
export function guessGender(name: string): Gender | undefined {
  const n = name.toLowerCase()
  if (/\bfemale\b/.test(n)) return 'female'
  if (/\bmale\b/.test(n)) return 'male'
  const words = n.split(/[^a-z_]+/).filter(Boolean)
  if (n.includes('google us english')) return 'female'
  for (const w of words) {
    if (FEMALE.includes(w)) return 'female'
    if (MALE.includes(w)) return 'male'
  }
  return undefined
}

function synth(): SpeechSynthesis | undefined {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined
}

// macOS novelty and character voices (Albert is the croaky "old man"); never used for teaching.
const NOVELTY = new Set([
  'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester', 'organ', 'superstar',
  'trinoids', 'whisper', 'wobble', 'zarvox', 'deranged', 'hysterical', 'pipe organ', 'princess',
])
// Older robotic formant voices (Eloquence and classic MacinTalk): understandable but not natural.
const ROBOTIC = new Set(['eddy', 'flo', 'grandma', 'grandpa', 'reed', 'rocko', 'sandy', 'shelley', 'fred', 'junior', 'ralph', 'kathy', 'agnes', 'vicki', 'victoria', 'bruce'])
// Voices that sound natural on common systems, best first.
const NATURAL = ['ava', 'zoe', 'evan', 'nathan', 'allison', 'samantha', 'susan', 'tom', 'alex', 'serena', 'daniel', 'kate', 'karen', 'moira', 'tessa', 'fiona', 'rishi', 'veena']

const baseName = (name: string) => name.toLowerCase().replace(/\s*\(.*\)\s*$/, '').trim()

/** Novelty voices (singing, whispering, croaking…) are hidden from the voice list and never chosen. */
export function isNoveltyVoice(name: string): boolean {
  return NOVELTY.has(baseName(name))
}

/** Higher is more natural: neural/online voices, then Premium/Enhanced, then good standard voices; robotic voices last. */
export function voiceQuality(name: string): number {
  const n = name.toLowerCase()
  const b = baseName(name)
  if (NOVELTY.has(b)) return -100
  if (/natural|neural/.test(n)) return 90 // Edge / Windows "Online (Natural)" neural voices
  if (/premium/.test(n)) return 80
  if (/enhanced/.test(n)) return 70
  if (n.startsWith('google')) return 60
  const i = NATURAL.indexOf(b)
  if (i >= 0) return 50 - i
  if (ROBOTIC.has(b)) return -10
  return 0
}

/** Voices load asynchronously in Chrome; wait for 'voiceschanged' (up to `ms`). */
export function loadSystemVoices(ms = 3000): Promise<SpeechSynthesisVoice[]> {
  const s = synth()
  if (!s) return Promise.resolve([])
  const now = s.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      s.removeEventListener?.('voiceschanged', changed)
      resolve(s.getVoices())
    }
    const changed = () => {
      if (s.getVoices().length) finish()
    }
    s.addEventListener?.('voiceschanged', changed)
    // Some browsers never fire voiceschanged: poll as well.
    const started = Date.now()
    const poll = setInterval(() => {
      if (s.getVoices().length || Date.now() - started > ms) {
        clearInterval(poll)
        finish()
      }
    }, 200)
  })
}

const langMatch = (voiceLang: string, wanted: string) => {
  const a = voiceLang.toLowerCase().replace('_', '-')
  const b = wanted.toLowerCase()
  return a === b || a.startsWith(b.split('-')[0])
}

export class SystemEngine implements SpeechEngine {
  readonly id = 'system' as const

  async available(): Promise<boolean> {
    if (!synth() || typeof SpeechSynthesisUtterance === 'undefined') return false
    return (await loadSystemVoices()).length > 0
  }

  async voices(settings: VoiceSettings): Promise<VoiceInfo[]> {
    const all = await loadSystemVoices()
    const prefix = settings.lang.split('-')[0].toLowerCase()
    const score = (v: SpeechSynthesisVoice) => voiceQuality(v.name) + (v.lang.toLowerCase().replace('_', '-') === settings.lang.toLowerCase() ? 5 : 0)
    return all
      .filter((v) => v.lang.toLowerCase().startsWith(prefix) && !isNoveltyVoice(v.name))
      .sort((a, b) => score(b) - score(a))
      .map((v) => ({
        id: v.voiceURI,
        engine: 'system' as const,
        name: v.name,
        gender: guessGender(v.name),
        lang: v.lang.replace('_', '-'),
        description: v.localService ? 'System voice on this device (live only, not included in exported videos)' : 'Online system voice (live only)',
        download: 0,
        local: v.localService,
      }))
  }

  /** The SpeechSynthesisVoice for an id, or the most natural voice for the language (never a novelty voice). */
  async resolve(voiceId: string, settings: VoiceSettings): Promise<SpeechSynthesisVoice | undefined> {
    const all = await loadSystemVoices()
    const exact = all.find((v) => (v.voiceURI === voiceId || v.name === voiceId) && !isNoveltyVoice(v.name))
    if (exact) return exact
    const usable = all.filter((v) => !isNoveltyVoice(v.name))
    const lang = usable.filter((v) => langMatch(v.lang, settings.lang))
    const same = lang.filter((v) => v.lang.toLowerCase().replace('_', '-') === settings.lang.toLowerCase())
    const pool = same.length ? same : lang
    const best = [...pool].sort((a, b) => voiceQuality(b.name) - voiceQuality(a.name) || Number(b.localService) - Number(a.localService))[0]
    return best ?? usable.find((v) => v.default) ?? usable[0]
  }

  /** Speak sentence by sentence (long utterances are cut off by some engines). */
  speak(spoken: string, voice: string, settings: VoiceSettings, events?: SpeakEvents): SpeakHandle {
    const s = synth()
    let cancelled = false
    let current: SpeechSynthesisUtterance | undefined
    let resolveDone!: () => void
    let rejectDone!: (e: Error) => void
    const done = new Promise<void>((res, rej) => {
      resolveDone = res
      rejectDone = rej
    })
    if (!s || typeof SpeechSynthesisUtterance === 'undefined') {
      rejectDone(new Error('Speech synthesis is not supported in this browser'))
      return { cancel() {}, pause() {}, resume() {}, done }
    }
    const sentences = splitSentences(spoken)
    let offset = 0
    const run = async () => {
      const v = await this.resolve(voice, settings)
      for (const text of sentences) {
        if (cancelled) return
        const start = spoken.indexOf(text, offset)
        const base = start >= 0 ? start : offset
        offset = base + text.length
        await new Promise<void>((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(text)
          current = u
          if (v) {
            u.voice = v
            u.lang = v.lang
          } else u.lang = settings.lang
          u.rate = Math.min(2, Math.max(0.5, settings.rate))
          u.pitch = Math.min(2, Math.max(0, 2 ** (settings.pitch / 12)))
          u.volume = Math.min(1, Math.max(0, settings.volume))
          u.onboundary = (e) => events?.onBoundary?.(base + e.charIndex)
          u.onend = () => resolve()
          u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? resolve() : reject(new Error(`Speech failed: ${e.error}`)))
          s.speak(u)
        })
      }
    }
    run().then(
      () => resolveDone(),
      (e: Error) => rejectDone(e),
    )
    return {
      cancel() {
        cancelled = true
        if (current) s.cancel()
      },
      pause() {
        s.pause()
      },
      resume() {
        s.resume()
      },
      done,
    }
  }
}

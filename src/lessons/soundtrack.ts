import type { Soundtrack } from '../audio/types'
import type { SpokenClip } from '../narration/types'
import type { LessonTimeline } from './compile'

/** Place synthesized sentences, sound cues and speech spans on the lesson timeline.
 *  The live player and the video exporter both use this, so preview and export sound the same. */
export function soundtrackOf(tl: LessonTimeline, clips: Map<string, SpokenClip> | null): Soundtrack {
  const placed: Soundtrack['clips'] = []
  if (clips)
    for (const s of tl.scenes)
      for (const x of s.sentences) {
        const c = clips.get(x.text)
        if (c) placed.push({ start: x.start, samples: c.samples, sampleRate: c.sampleRate })
      }
  return {
    duration: tl.duration,
    clips: placed,
    cues: tl.cues.map((c) => ({ at: Math.min(Math.max(0, c.at), Math.max(0, tl.duration - 0.05)), sfx: c.sfx })),
    speech: tl.speech,
  }
}

/** Every sentence the narrator will say, in lesson order (scene order first, so the current scene can be prioritised). */
export function sentencesOf(tl: LessonTimeline, fromScene = 0): string[] {
  const order = [...tl.scenes.slice(fromScene), ...tl.scenes.slice(0, fromScene)]
  return [...new Set(order.flatMap((s) => s.sentences.map((x) => x.text)))]
}

/** SubRip subtitles for the compiled lesson (exported next to videos and from the transcript). */
export function srt(tl: LessonTimeline) {
  const ts = (t: number) => {
    const ms = Math.max(0, Math.round(t * 1000))
    const h = Math.floor(ms / 3600000),
      m = Math.floor(ms / 60000) % 60,
      s = Math.floor(ms / 1000) % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`
  }
  return tl.subtitles.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n')
}

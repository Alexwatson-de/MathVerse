# Writing a narrated lesson

A lesson is a short script that plays a concept's existing, verified animation in scenes, with narration, subtitles, camera moves and sound cues. It never computes new mathematics: every number it says is read from the concept's model.

## Structure (every lesson)

| Part | Field |
| --- | --- |
| A. What are we learning | `lead` (one plain sentence) and `question` |
| B. Main formula | `formula` (KaTeX), plus one `formula` per scene |
| C. 3D demonstration | each scene's `from` / `to` window on the concept timeline, `values` overrides, `camera` |
| D. Step-by-step explanation | the explain scenes, with `narration.simple`, `.standard` and optional `.detailed` |
| E. Result | `result`, `resultFormula` and the final `kind: 'result'` scene |
| F. Real-world application | `application` (also `concept.application`, see `src/concepts/extras.ts`) |

The first scene must be `kind: 'intro'` and the last `kind: 'result'`; the schema (`schema.ts`) rejects anything else.

## A scene

```ts
{
  id: 'apex',
  title: 'The highest point',
  from: { t: apexT }, to: { t: apexT },           // or { stage: 'apex', at: 0.5 }
  narration: { simple: '…', standard: `It reaches ${num(H)} m after ${num(t)} s.` },
  formula: 'v_y = 0',
  keyValues: ['v_y', 'Max height'],               // readout labels shown large (max 4)
  camera: { view: 'default', mode: 'glide' },     // glide | cut | orbit (degrees) | dolly (to)
  cues: [{ at: 'narration', sfx: 'select' }],     // select, transition, rotate, connect, accumulate, reveal
  pace: 'natural',                                // or 'fit' to stretch the window (0.5–2×) to the narration
  rate: 0.25,                                     // optional slow motion for fast physical events
  optional: false,                                // short videos skip optional scenes
}
```

Timing is automatic: each sentence is synthesized (or estimated for the system voice) and the scene lasts for its lead-in, its sentences with pauses, and a short tail, or for its animation, whichever is longer. A transition sound is added between scenes and a reveal chime at the result.

## Rules

- Read numbers with `read(frame, label)` and format them with `num(x, digits)` from `facts.ts`; find events in the motion with `crossing()` (for example where a velocity changes sign). `tests/lessons/lessons.test.ts` fails if a lesson states a number the model cannot produce.
- Write for the ear and the eye at once: subtitles show the written text ("9.81 m/s²"), the narrator hears the spoken form ("9.81 meters per second squared"). Plain sentences, one idea each, about 8–25 words.
- Keep the camera still while the narrator explains; move it in the lead-in between scenes.
- Register a hand-written lesson in `registry.ts`. Concepts without one get a lesson built from their stage texts.

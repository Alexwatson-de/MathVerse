// Just-in-time node creation for OfflineAudioContext renders.
//
// Browsers process every connected node on every render quantum, including sources that have
// not started yet, so a score with hundreds of notes created up front renders slowly (≈ 10 s for
// a 36 s phrase in Chromium). Instead the render suspends once per `step` seconds and only the
// events starting within the next window are created. The next suspend is registered while the
// context is suspended (always safe); if an engine rejects a suspend, every remaining event is
// added at once (correct, just slower). Creation order is fixed, so the render is repeatable.
export type TimedEvent = { t: number; add: () => void }

/** Set `justInTime = false` to create every node up front. The Node test engine
 *  (node-web-audio-api) registers suspends asynchronously, so tests render up front. */
export const offlineOptions = { justInTime: true }

export function renderJustInTime(
  ctx: OfflineAudioContext,
  events: readonly TimedEvent[],
  step = 1,
): Promise<AudioBuffer> {
  const ev = [...events].sort((a, b) => a.t - b.t)
  let i = 0
  const addBefore = (limit: number) => {
    while (i < ev.length && ev[i].t < limit) ev[i++].add()
  }
  const duration = ctx.length / ctx.sampleRate
  // Events are added one step ahead of each suspend point, so quantum rounding of the suspend
  // time can never put a start in the past.
  const arm = (k: number) => {
    if (i >= ev.length || k >= duration) return
    ctx
      .suspend(k)
      .then(
        () => {
          addBefore(k + 2 * step)
          arm(k + step)
          return ctx.resume()
        },
        () => addBefore(Infinity),
      )
      .catch(() => {})
  }
  addBefore(offlineOptions.justInTime && typeof ctx.suspend === 'function' ? 2 * step : Infinity)
  arm(step)
  return ctx.startRendering()
}

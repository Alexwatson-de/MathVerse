import type {} from '../src/explorer/Viewport'
import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

// Learn mode (narrated lessons), Present mode and the video studio.
test.describe.configure({ timeout: 120_000 })

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on('pageerror', (e) => list.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/GL Driver|GPU stall|WebGL: INVALID|AudioContext was not allowed/.test(m.text())) list.push(m.text())
  })
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

type Opts = { narration?: boolean; fakeVoice?: boolean }
async function openLesson(p: Page, id: string, o: Opts = {}) {
  await p.addInitScript(
    ({ narration, fakeVoice }) => {
      // First load only, so reloads keep whatever mode the test switched to.
      if (!sessionStorage.getItem('mv-test-init')) {
        sessionStorage.setItem('mv-test-init', '1')
        localStorage.setItem('mv3d-mode', 'learn')
      }
      // Timing-sensitive checks run with narration muted: the clock then only depends on the audio player.
      if (!narration) localStorage.setItem('mv-mix', JSON.stringify({ narration: { on: false, volume: 0.9 }, music: { on: true, volume: 0.28, track: 'calm' }, sfx: { on: true, volume: 0.5 }, duckDb: 14 }))
      if (fakeVoice) {
        // This test covers the live system-voice path (the natural voice is the default otherwise).
        localStorage.setItem('mv-voice', JSON.stringify({ engine: 'system' }))
        // A deterministic stand-in for the system voice that records what it is asked to say.
        const w = window as unknown as { __spoken: string[] }
        w.__spoken = []
        class U {
          text: string
          onend?: () => void
          onerror?: () => void
          onboundary?: () => void
          voice: unknown = null
          lang = 'en-US'
          rate = 1
          pitch = 1
          volume = 1
          constructor(t: string) {
            this.text = t
          }
        }
        const voice = { name: 'Test Voice', lang: 'en-US', voiceURI: 'test-voice', default: true, localService: true }
        const synth = {
          speaking: false,
          getVoices: () => [voice],
          speak(u: U) {
            w.__spoken.push(u.text)
            setTimeout(() => u.onend?.(), 400)
          },
          cancel() {},
          pause() {},
          resume() {},
          addEventListener() {},
          removeEventListener() {},
        }
        Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
        Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: U, configurable: true })
      }
    },
    { narration: !!o.narration, fakeVoice: !!o.fakeVoice },
  )
  await p.goto(`./#concept=${id}`)
  await p.waitForFunction((c) => window.__mv3d?.concept === c, id, { timeout: 30000 })
}
const position = async (p: Page) => {
  const [m, s] = (await p.getByLabel('Lesson position').innerText()).split('/')[0].trim().split(':')
  return +m * 60 + +s
}
const start = (p: Page) => p.getByRole('button', { name: 'Start lesson', exact: true }).click()

test('opens as a distraction-free lesson: large 3D view, one step, the formula and a few key values', async ({ page: p }) => {
  await openLesson(p, 'projectile')
  await expect(p.getByRole('tab', { name: 'Learn' })).toHaveAttribute('aria-selected', 'true')
  await expect(p.locator('.mvStart')).toContainText('A thrown ball moves sideways')
  await expect(p.locator('.mvStart .question')).toContainText('where does it land')
  await expect(p.locator('.mv3dLibrary')).toHaveCount(0)
  const stage = await p.locator('.mvLearnStage').boundingBox()
  expect((stage!.width * stage!.height) / (1440 * 900)).toBeGreaterThan(0.5)
  await expect(p.locator('.mvStep')).toContainText('Step 1 of 8')
  await expect(p.locator('.mvGoal')).toContainText("What we're learning")
  await expect(p.locator('.mvFormula .katex')).toBeVisible()
  expect(await p.locator('.mv3dValues.key tr').count()).toBeLessThanOrEqual(4)
  await expect(p.locator('.mvDetails')).not.toHaveAttribute('open', '')
  await p.locator('.mvDetails summary').click()
  await expect(p.locator('.mv3dDetailGroup > small')).toHaveText(['Motion', 'Velocity', 'Acceleration', 'Results', 'Second launch'])
})

test('lesson playback: subtitles follow the narration, pause/resume/seek/steps stay in sync', async ({ page: p }) => {
  await openLesson(p, 'projectile')
  await start(p)
  await expect(p.locator('.mvSubtitle')).toContainText('A ball is launched at 18 m/s, 52°')
  // The highlighted sentence in the step panel is the subtitle on screen.
  await expect(p.locator('.mvSay .now')).toHaveText(/A ball is launched/)
  await p.getByRole('button', { name: 'Pause', exact: true }).click()
  const t = await position(p)
  await p.waitForTimeout(1200)
  expect(await position(p)).toBe(t)
  await p.getByRole('button', { name: 'Play', exact: true }).click()
  await p.getByRole('button', { name: 'Next step', exact: true }).click()
  await expect(p.locator('.mvStep h3')).toHaveText('Split the launch velocity')
  await expect(p.locator('.mvSubtitle')).toContainText('First, split the launch velocity', { timeout: 8000 })
  await expect(p.locator('.mvFormula')).toContainText('v')
  await p.getByRole('button', { name: /^Step 4: The highest point/ }).click()
  await expect(p.locator('.mvStep h3')).toHaveText('The highest point')
  await expect(p.locator('.mvSubtitle')).toContainText('vertical velocity is exactly zero', { timeout: 8000 })
  // At the apex the vertical velocity readout shows zero.
  await expect(p.locator('.mv3dValues.key tr').filter({ hasText: 'v_y' }).locator('td').nth(1)).toHaveText(/^0\s*m\/s$/)
  await p.getByRole('button', { name: 'Replay narration of this step' }).click()
  await expect(p.locator('.mvSubtitle')).toContainText('vertical velocity is exactly zero')
  await p.getByLabel('Lesson speed').selectOption('1.5')
  await p.getByRole('button', { name: 'Hide subtitles' }).click()
  await expect(p.locator('.mvSubtitle')).toHaveCount(0)
  await p.getByRole('button', { name: 'Show subtitles' }).click()
  await p.getByRole('button', { name: 'Transcript' }).click()
  await p.locator('.mvTranscript button', { hasText: 'The ball lands after' }).click()
  await expect(p.locator('.mvStep h3')).toHaveText('Landing')
  await expect(p.locator('.mvTranscript button.now')).toContainText('The ball lands after', { timeout: 8000 })
  await p.getByRole('button', { name: 'Pause', exact: true }).click()
  await p.getByRole('button', { name: /^Step 6: Landing/ }).click()
  await p.getByRole('button', { name: 'Previous step', exact: true }).click()
  await expect(p.locator('.mvStep h3')).toHaveText('Falling along a parabola')
})

test('live narration speaks words, never symbols, and waits for the voice', async ({ page: p }) => {
  await openLesson(p, 'derivative', { narration: true, fakeVoice: true })
  await start(p)
  await expect.poll(() => p.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length), { timeout: 15000 }).toBeGreaterThan(2)
  const said = await p.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)
  expect(said.join(' ')).toContain('f of x equals x squared')
  for (const s of said) expect(s).not.toMatch(/[\\{}^_$²=′]/)
})

for (const id of ['projectile', 'derivative', 'riemann', 'matrix-3d', 'pendulum']) {
  test(`${id}: every lesson step shows its title, formula, key values, subtitles and a rendered scene`, async ({ page: p }) => {
    await openLesson(p, id)
    await start(p)
    const steps = p.locator('.mvLessonTrack > button')
    const n = await steps.count()
    expect(n).toBeGreaterThanOrEqual(7)
    for (let i = 0; i < n; i++) {
      const title = (await steps.nth(i).getAttribute('title'))!
      await steps.nth(i).click()
      await expect(p.locator('.mvStep h3')).toHaveText(title)
      await expect(p.locator('.mvStep small')).toHaveText(`Step ${i + 1} of ${n}`)
      await expect(p.locator('.mvFormula .katex').first()).toBeVisible()
      await expect(p.locator('.mvSubtitle')).not.toBeEmpty({ timeout: 6000 })
      expect(await p.locator('.mv3dValues.key tr').count()).toBeLessThanOrEqual(4)
    }
    const painted = await p.evaluate(async () => {
      const img = new Image()
      img.src = window.__mv3d!.snapshot()
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 120
      c.height = 80
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0, 120, 80)
      const d = g.getImageData(0, 0, 120, 80).data
      let k = 0
      for (let j = 0; j < d.length; j += 4) if (Math.abs(d[j] - 13) + Math.abs(d[j + 1] - 16) + Math.abs(d[j + 2] - 21) > 30) k++
      return k / (d.length / 4)
    })
    expect(painted).toBeGreaterThan(0.01)
  })
}

test('Present and Interactive modes: minimal controls, then every original tool', async ({ page: p }) => {
  await openLesson(p, 'pendulum')
  await start(p)
  await p.getByRole('tab', { name: 'Present' }).click()
  await expect(p.locator('.mvLearnSide')).toHaveCount(0)
  await expect(p.locator('.mvPresentHead')).toBeVisible()
  await expect(p.locator('.mvSubtitle')).toBeVisible({ timeout: 8000 })
  await p.keyboard.press('Escape')
  await expect(p.getByRole('tab', { name: 'Learn' })).toHaveAttribute('aria-selected', 'true')
  await p.getByRole('tab', { name: 'Interactive' }).click()
  await expect(p.locator('.mv3dLibrary')).toBeVisible()
  await expect(p.getByLabel('Length value')).toBeVisible()
  await expect(p.getByLabel('Scrub timeline')).toBeVisible()
  await p.reload()
  await expect(p.getByRole('tab', { name: 'Interactive' })).toHaveAttribute('aria-selected', 'true')
})

test('Create video: preview, edit the timeline, export one MP4 with picture and sound', async ({ page: p, browserName }) => {
  test.skip(browserName !== 'chromium', 'Video export needs WebCodecs audio + video encoders (checked in Chromium).')
  test.setTimeout(600_000)
  await openLesson(p, 'projectile', { narration: true })
  await p.getByRole('button', { name: 'Create video' }).click()
  const studio = p.getByRole('dialog', { name: 'Create explanation video' })
  await expect(studio).toBeVisible({ timeout: 30_000 }) // the studio code loads on demand
  await studio.getByRole('radio', { name: '720p' }).click()
  await studio.getByRole('radio', { name: '16:9' }).click()
  // A natural voice is required to record narration; it is served from this site (no network services).
  const install = studio.getByRole('button', { name: /Use natural voice: Heart/ })
  if (await install.isVisible().catch(() => false)) await install.click()
  await expect(studio.getByText('Natural voice ready')).toBeVisible({ timeout: 120_000 })
  // Keep the export short: only the first explanation scene plus intro and result.
  const boxes = studio.getByRole('checkbox', { name: /^Include / })
  const count = await boxes.count()
  for (let i = 1; i < count; i++) await boxes.nth(i).uncheck()
  // Edit one scene's narration; the timeline re-times it.
  await studio.getByRole('button', { name: 'Edit', exact: true }).nth(1).click()
  const text = studio.getByLabel('Narration for Split the launch velocity')
  await text.fill('First, split the launch velocity into a sideways part and an upward part.')
  await expect(studio.locator('li.active, li').filter({ hasText: 'Split the launch velocity' })).toBeVisible()
  await studio.getByRole('button', { name: /^Export MP4/ }).click()
  const dl = studio.getByRole('button', { name: /^Download MP4/ })
  await expect(dl).toBeVisible({ timeout: 480_000 }) // software WebGL renders ~3–8 frames/s
  const [download] = await Promise.all([p.waitForEvent('download'), dl.click()])
  const file = test.info().outputPath('lesson.mp4')
  await download.saveAs(file)
  const ffprobe = ['/opt/homebrew/bin/ffprobe', '/usr/bin/ffprobe', '/usr/local/bin/ffprobe'].find(existsSync)
  test.skip(!ffprobe, 'ffprobe not installed')
  const info = JSON.parse(execFileSync(ffprobe!, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString())
  const video = info.streams.find((s: { codec_type: string }) => s.codec_type === 'video')
  const audio = info.streams.find((s: { codec_type: string }) => s.codec_type === 'audio')
  expect(video).toMatchObject({ codec_name: 'h264', width: 1280, height: 720 })
  expect(audio).toMatchObject({ sample_rate: '48000' })
  expect(['aac', 'opus']).toContain(audio.codec_name)
  expect(+info.format.duration).toBeGreaterThan(10)
  // The edited narration is in the exported subtitles (burned in) and the downloadable .srt.
  const [srt] = await Promise.all([p.waitForEvent('download'), studio.getByRole('button', { name: /Subtitles \.srt/ }).click()])
  const srtPath = test.info().outputPath('lesson.srt')
  await srt.saveAs(srtPath)
  expect(execFileSync('cat', [srtPath]).toString()).toContain('a sideways part and an upward part')
})

// First-visit natural voice check (fresh profile, dev server): the lesson downloads the Kokoro voice by
// itself, shows progress, then narrates with Heart; the system-voice fallback is a natural system voice.
// Usage: node browser/voice-check.mjs [conceptId]
import { chromium } from '@playwright/test'

const id = process.argv[2] || 'derivative'
const base = process.env.MV_URL || 'http://127.0.0.1:5273'
// channel 'chromium' exposes the operating system's speech voices (the headless shell has none).
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && !/GPU stall|GL Driver/.test(m.text()) && errors.push(m.text().slice(0, 300)))
await page.addInitScript(() => localStorage.setItem('mv3d-mode', 'learn'))
const t0 = Date.now()
const since = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s'
await page.goto(`${base}/#concept=${id}`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction((c) => window.__mv3d?.concept === c, id, { timeout: 60000 })
console.log('crossOriginIsolated:', await page.evaluate(() => crossOriginIsolated))

// 1. The start card reports the first-time download, then the natural voice by name.
const progress = page.locator('[aria-label="Natural voice download"]')
const sawProgress = await progress.waitFor({ timeout: 15000 }).then(() => true, () => false)
if (sawProgress) console.log(`${since()}  start card: ${await progress.innerText()}`)
await page.locator('.mvStart small', { hasText: 'Heart · natural voice' }).waitFor({ timeout: 240000 })
await progress.waitFor({ state: 'detached', timeout: 240000 })
console.log(`${since()}  voice ready: ${(await page.locator('.mvStart small').first().innerText()).replace(/\s+/g, ' ')}`)
await page.screenshot({ path: 'artifacts/tmp-voice-start.png' })

// 2. Start: narration is synthesized by Kokoro (Heart) and the lesson advances with subtitles.
const t1 = Date.now()
await page.getByRole('button', { name: 'Start lesson', exact: true }).click()
await page.locator('.mvSubtitle').waitFor({ timeout: 60000 })
await page.waitForFunction(() => {
  const [m, s] = document.querySelector('[aria-label="Lesson position"]').textContent.split('/')[0].trim().split(':')
  return +m * 60 + +s >= 6
}, null, { timeout: 120000 })
console.log(`first 6 s of the lesson played ${((Date.now() - t1) / 1000).toFixed(1)} s after Start`)
const used = await page.evaluate(async () => {
  const svc = window.__mvNarration
  return { kokoro: svc.kokoro.lastTiming ?? null, piper: svc.piper.lastTiming ?? null }
})
console.log('engine used:', used.kokoro ? `Kokoro (last sentence ${(used.kokoro.samples / used.kokoro.sampleRate).toFixed(2)} s in ${(used.kokoro.ms / 1000).toFixed(2)} s)` : 'NOT Kokoro', used.piper ? '+ Piper' : '')
console.log('subtitle:', await page.locator('.mvSubtitle').innerText())
await page.screenshot({ path: 'artifacts/tmp-voice-playing.png' })

// 3. Sound and voice settings: natural voices first, Female/Male choose Heart/Michael, no novelty voices.
await page.getByRole('button', { name: 'Pause', exact: true }).click()
await page.getByRole('button', { name: 'Sound and voice settings' }).click()
const panel = page.getByRole('dialog', { name: 'Sound and voice settings' })
await panel.getByText('Speaking: Heart').waitFor({ timeout: 10000 })
await page.waitForFunction(() => document.querySelectorAll('[aria-label="Voice"] option').length > 5, null, { timeout: 15000 })
const options = await panel.getByLabel('Voice', { exact: true }).locator('option').allInnerTexts()
console.log('voice list (first 12):', options.slice(0, 12).join(' | '))
console.log('novelty voices offered:', options.filter((o) => /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/.test(o)))
await panel.getByRole('radio', { name: 'Male', exact: true }).click()
await panel.getByText('Speaking: Michael').waitFor({ timeout: 60000 })
console.log('Male →', await panel.locator('.hint').first().innerText())
await panel.getByRole('radio', { name: 'Female', exact: true }).click()
await panel.getByText('Speaking: Heart').waitFor({ timeout: 60000 })
// System voice choice: the most natural system voice, never Albert.
await panel.getByLabel('Speech engine').selectOption('system')
await panel.getByText(/Speaking: (?!Heart\b)[A-Z][^(]*\(system voice/).waitFor({ timeout: 10000 })
console.log('System →', await panel.locator('.hint').first().innerText())
await page.screenshot({ path: 'artifacts/tmp-voice-panel.png' })
await panel.getByLabel('Speech engine').selectOption('auto')
console.log('page errors:', errors.slice(0, 8))
await browser.close()

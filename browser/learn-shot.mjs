// Screenshots of Learn / Present / Interactive modes and the video studio for one concept.
// Usage: node browser/learn-shot.mjs [conceptId] [seconds-to-play]
// Output: artifacts/tmp-learn-*.png, prints page errors and the lesson state.
import { chromium } from '@playwright/test'

const id = process.argv[2] || 'projectile'
const playFor = +(process.argv[3] || 6)
const base = process.env.MV_URL || 'http://127.0.0.1:5273'
const args = process.env.MV_GL === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ args })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
await page.addInitScript(() => localStorage.setItem('mv3d-mode', 'learn'))
await page.goto(`${base}/#concept=${id}`, { waitUntil: 'networkidle' })
await page.waitForFunction((c) => window.__mv3d?.concept === c, id, { timeout: 30000 })
await page.waitForTimeout(800)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-0-start.png` })
await page.getByRole('button', { name: 'Start lesson', exact: true }).click()
await page.waitForTimeout(playFor * 1000)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-1-playing.png` })
const info = await page.evaluate(() => ({
  position: document.querySelector('[aria-label="Lesson position"]')?.textContent,
  subtitle: document.querySelector('.mvSubtitle')?.textContent ?? null,
  step: document.querySelector('.mvStep')?.textContent,
  waiting: !!document.querySelector('.mvWaiting'),
}))
console.log(JSON.stringify(info))
await page.getByRole('button', { name: 'Next step', exact: true }).click()
await page.getByRole('button', { name: 'Next step', exact: true }).click()
await page.waitForTimeout(2500)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-2-step3.png` })
await page.getByRole('button', { name: 'Sound and voice settings' }).click()
await page.waitForTimeout(600)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-3-audio.png` })
await page.getByRole('button', { name: 'Close sound settings' }).click()
await page.getByRole('tab', { name: 'Present' }).click()
await page.waitForTimeout(2500)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-4-present.png` })
await page.getByRole('tab', { name: 'Interactive' }).click()
await page.waitForTimeout(1500)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-5-explore.png` })
await page.getByRole('button', { name: 'Create explanation video' }).click()
await page.waitForTimeout(3000)
await page.screenshot({ path: `artifacts/tmp-learn-${id}-6-studio.png` })
console.log(JSON.stringify(errors.filter((e) => !/GPU stall|GL Driver|AudioContext was not allowed/.test(e)).slice(0, 12)))
await browser.close()

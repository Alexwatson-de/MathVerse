// Capture real browser renders of a concept at chosen timeline positions.
// Usage: node browser/concept-shot.mjs <conceptId> <t1,t2,...> [extra=hash&params] [--view=name]
// Output: artifacts/tmp-<id>-<t>.png (full window) and prints stats/page errors.
import { chromium } from '@playwright/test'

const [id, times = '1', extra = ''] = process.argv.slice(2)
const view = process.argv.find((a) => a.startsWith('--view='))?.slice(7)
const base = process.env.MV_URL || 'http://127.0.0.1:5273'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 240)))
await page.addInitScript(() => matchMedia('(prefers-reduced-motion: reduce)'))
await page.goto(`${base}/#concept=${id}${extra ? '&' + extra : ''}&t=0.001`, { waitUntil: 'networkidle' })
await page.waitForFunction((c) => window.__mv3d?.concept === c, id, { timeout: 20000 })
const pause = page.getByRole('button', { name: 'Pause', exact: true })
if (await pause.isVisible().catch(() => false)) await pause.click()
if (view) await page.getByLabel('Camera view').selectOption(view)
for (const t of times.split(',')) {
  await page.getByLabel('Scrub timeline').fill(t)
  await page.waitForTimeout(view ? 1100 : 350)
  await page.screenshot({ path: `artifacts/tmp-${id}-${t}${view ? '-' + view : ''}.png` })
}
const stats = await page.evaluate(() => window.__mv3d.stats())
console.log(JSON.stringify(stats), errors.filter((e) => !/GPU stall|GL Driver/.test(e)).slice(0, 10))
await browser.close()

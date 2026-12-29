// Render every concept at a representative timeline position and compose a contact sheet.
// Usage: node browser/concept-sheet.mjs [fraction=0.55] [ids…]   (needs MV_URL or the preview on 5274)
import { chromium } from '@playwright/test'
import fs from 'node:fs'
const base = process.env.MV_URL || 'http://127.0.0.1:5274'
const [fraction = '0.55', ...only] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(base + '/#concept=derivative')
await page.waitForFunction(() => !!window.__mv3d?.concept)
const items = page.locator('.mv3dItem:not(.preset):not(.path) > button')
const shots = []
fs.mkdirSync('artifacts/concepts', { recursive: true })
for (let i = 0; i < (await items.count()); i++) {
  const before = await page.evaluate(() => window.__mv3d.rebuilds)
  const title = await items.nth(i).locator('b').innerText()
  if (title !== (await page.locator('.mv3dTitle h2').innerText())) {
    await items.nth(i).click()
    await page.waitForFunction((n) => window.__mv3d.rebuilds > n, before, { timeout: 30000 })
  }
  const id = await page.evaluate(() => window.__mv3d.concept)
  if (only.length && !only.includes(id)) continue
  const pause = page.getByRole('button', { name: 'Pause', exact: true })
  if (await pause.isVisible()) await pause.click()
  const end = +(await page.getByLabel('Scrub timeline').getAttribute('max'))
  await page.getByLabel('Scrub timeline').fill(String(+(end * +fraction).toFixed(3)))
  // Jump to the stage's camera view, as playback would.
  await page.waitForTimeout(250)
  const stage = page.locator('.mv3dSteps button.active')
  await stage.click()
  await page.getByLabel('Scrub timeline').fill(String(+(end * +fraction).toFixed(3)))
  await page.waitForTimeout(1300)
  const path = `artifacts/concepts/${id}.png`
  await page.screenshot({ path })
  shots.push([id, path])
}
console.log('captured', shots.length, 'errors', errors)
if (!only.length) {
  const sheet = await browser.newPage({ viewport: { width: 1920, height: 100 } })
  const cells = shots.map(([id, p]) => `<figure><img src="data:image/png;base64,${fs.readFileSync(p, 'base64')}"><figcaption>${id}</figcaption></figure>`).join('')
  await sheet.setContent(`<style>body{margin:0;background:#0d1015;display:grid;grid-template-columns:repeat(5,1fr);gap:4px;font:13px sans-serif;color:#ccd}figure{margin:0}img{width:100%;display:block}figcaption{padding:2px 6px}</style>${cells}`)
  await sheet.screenshot({ path: 'artifacts/Concept-Library.png', fullPage: true })
}
await browser.close()

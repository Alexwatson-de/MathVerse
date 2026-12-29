import { chromium } from '@playwright/test'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('error', e.stack))
page.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 140))
})
await page.setDefaultTimeout(4000)
await page.goto('http://127.0.0.1:5274', { waitUntil: 'networkidle' })
const shot = async (name) => {
  await page.locator('.loading').waitFor({ state: 'hidden' })
  await page.waitForTimeout(200)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `artifacts/${name}.png` })
  console.log(
    name,
    await page
      .locator('.content')
      .innerText()
      .then((s) => s.slice(0, 72).replaceAll('\n', ' ')),
  )
}
await shot('Canvas')
await page.getByText('3D View', { exact: true }).click()
await shot('Space')
for (const [name, mode] of [
  ['Calculus', 'Calculus Studio'],
  ['Linear', 'Linear Algebra'],
  ['Geometry', 'Geometry Studio'],
  ['Probability', 'Probability & Statistics'],
  ['ODE', 'Differential Equations'],
  ['Physics', 'Physics Laboratory'],
  ['Sound', 'Formula Orchestra'],
  ['Formulas', 'Formula Explorer'],
  ['Transform', 'Equation Surgery'],
  ['Motion', 'Animation Studio'],
  ['Notebook', 'Notebook'],
  ['Lessons', 'Learning Library'],
  ['Tutor', 'AI Tutor'],
]) {
  await page.getByLabel(mode, { exact: true }).first().click({ timeout: 3000 })
  await shot(name)
}
await browser.close()

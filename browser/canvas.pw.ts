import { test, expect } from '@playwright/test'
import fs from 'node:fs'
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('./')
  // MathVerse opens on the 3D Concept Explorer; reach the Canvas through the navigation like a user.
  await page.getByRole('button', { name: 'Mathematical Canvas', exact: true }).click()
  await expect(page.locator('[data-curve]')).toHaveCount(3)
})
test('linked sliders, undo, redo, save and reload', async ({ page: p }) => {
  const a = p.getByLabel('a value'),
    d = p.locator('[data-curve] path').first(),
    old = await d.getAttribute('d')
  await a.fill('2')
  await a.blur()
  await expect(d).not.toHaveAttribute('d', old!)
  await p.getByLabel('Undo', { exact: true }).click()
  await expect(a).toHaveValue('3')
  await p.getByLabel('Redo', { exact: true }).click()
  await expect(a).toHaveValue('2')
  await p.getByLabel('Save project version').click()
  await p.reload()
  await expect(p.getByLabel('a value')).toHaveValue('2')
})
test('edit and analyze a polynomial; discard invalid inputs', async ({ page: p }) => {
  await p.locator('.eqText').first().click()
  const input = p.getByLabel('Edit expression', { exact: true })
  await input.fill('f(x) = x^2 - 4x + 3')
  await input.press('Enter')
  await expect(p.locator('.metrics')).toContainText('1, 3')
  await p.getByTitle('Symbolic', { exact: true }).click()
  await expect(p.locator('.symbolic .formula').first()).toBeVisible({ timeout: 12000 })
  await p.getByText('Add expression', { exact: true }).click()
  await input.fill('y = x + (')
  await expect(p.locator('.warning')).toBeVisible()
  await input.fill('r = 4cos(3theta)')
  await input.press('Enter')
  await expect(p.locator('[data-curve]')).toHaveCount(4)
})
test('project roundtrip and graph exports', async ({ page: p }) => {
  for (const [name, ext] of [
    ['MathVerse project', 'json'],
    ['Vector graph', 'svg'],
    ['Graph image', 'png'],
    ['Function samples', 'csv'],
    ['Equations', 'tex'],
  ]) {
    await p.getByText('Export', { exact: true }).click()
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.getByText(name, { exact: false }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(new RegExp(ext + '$'))
    const data = fs.readFileSync(await download.path())
    expect(data.length).toBeGreaterThan(40)
    if (ext === 'json') {
      const q = JSON.parse(data.toString())
      q.name = 'Imported'
      await p
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'doc.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(q)),
        })
      await expect(p.locator('.projectName')).toContainText('Imported')
    }
    if (ext === 'svg') expect(data.toString()).not.toContain('var(--')
  }
})
test('hiding graphs, split, resizing, settings and presentation', async ({ page: p }) => {
  await p.getByLabel('Hide expression', { exact: true }).first().click()
  await expect(p.locator('[data-curve]')).toHaveCount(2)
  await p.getByLabel('Compare in separate graphs').click()
  await expect(p.locator('.plot')).toHaveCount(2)
  await p.getByLabel('Compare in separate graphs').click()
  await p.getByLabel('Dock right').click()
  await expect(p.locator('.analysis.side')).toBeVisible()
  await p.getByLabel('Presentation mode').click()
  await expect(p.locator('aside')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 1080, height: 710 })
  await expect(p.locator('aside')).toBeVisible()
  await p.getByLabel('Graph settings').click()
  await p.getByLabel('xmin', { exact: true }).fill('-20')
  await p.getByText('Apply bounds').click()
  await expect(p.locator('.footnote')).toContainText('-20')
})
test('discard stale estimates during edits and calculate intersections in a worker', async ({ page: p }) => {
  await p.locator('.eqText').first().click()
  const input = p.getByLabel('Edit expression', { exact: true })
  for (const formula of ['f(x)=x^2', 'f(x)=sin(500*x)', 'f(x)=0.5x+1']) await input.fill(formula)
  await input.press('Enter')
  await expect(p.locator('.metrics')).toContainText('(0, 1)')
  await p.getByTitle('Intersections', { exact: true }).click()
  await expect(p.locator('.meet')).toContainText('None detected')
})

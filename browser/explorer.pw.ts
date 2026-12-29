import type {} from '../src/explorer/Viewport'
import { test, expect, type Page } from '@playwright/test'

// Headless browsers render WebGL in software; on a busy machine or over the network a
// workflow can take well over 30 s. Assertions are unchanged; only the time budget grows.
test.describe.configure({ timeout: 90_000 })

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  // These workflows cover the Interactive mode (Learn mode, the default, is covered in learn.pw.ts).
  await page.addInitScript(() => localStorage.setItem('mv3d-mode', 'explore'))
  const list: string[] = []
  errors.set(page, list)
  page.on('pageerror', (e) => list.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/GL Driver|GPU stall|WebGL: INVALID/.test(m.text())) list.push(m.text())
  })
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(p: Page, hash = '') {
  await p.goto('./' + hash)
  await p.waitForFunction(() => !!window.__mv3d?.concept, null, { timeout: 30000 })
}
const pause = async (p: Page) => {
  // Autoplay starts in an effect just after the first render. Let two frames pass so it
  // cannot begin after this check, then pause and confirm the timeline is stopped.
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const b = p.getByRole('button', { name: 'Pause', exact: true })
  if (await b.isVisible()) await b.click()
  await expect(p.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
}
const readout = (p: Page, label: string) => p.locator('.mv3dValues tr').filter({ has: p.getByRole('cell', { name: label, exact: true }) })
const time = async (p: Page) => +(await p.getByLabel('Timeline position').innerText()).split('/')[0]
/** Fraction of sampled canvas pixels that differ from the background colour. */
const painted = (p: Page) =>
  p.evaluate(async () => {
    const url = window.__mv3d!.snapshot()
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 100
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0, 160, 100)
    const d = g.getImageData(0, 0, 160, 100).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 13) + Math.abs(d[i + 1] - 16) + Math.abs(d[i + 2] - 21) > 30) n++
    return n / (d.length / 4)
  })

test('opens on a playing 3D demonstration with the full library', async ({ page: p }) => {
  await open(p)
  await expect(p.locator('.mv3dCanvas')).toBeVisible()
  await expect(p.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  const t0 = await time(p)
  await p.waitForTimeout(800)
  expect(await time(p)).toBeGreaterThan(t0)
  expect(await painted(p)).toBeGreaterThan(0.01)
  await expect(p.locator('.mv3dItem:not(.preset):not(.path)')).toHaveCount(41)
  await expect(p.locator('.mv3dCat > .mv3dHead')).toHaveCount(13)
  expect((await p.evaluate(() => window.__mv3d!.stats())).geometries).toBeGreaterThan(3)
})

test('timeline: pause, step, scrub, stages, speed, loop and restart stay synchronized', async ({ page: p }) => {
  await open(p, '#concept=projectile&compare=0')
  await pause(p)
  // Scrub to the apex of the default launch: v_y = 0 is highlighted together with the height.
  const apex = await p.evaluate(() => {
    const m = window.__mv3d!.frame()
    return m.values.find((v) => v.label === 'Max height')!.value as number
  })
  const stage = p.getByRole('button', { name: /^Stage \d+: Highest point$/ })
  await stage.click()
  await p.getByRole('button', { name: 'Step forward', exact: true }).click()
  await p.waitForTimeout(100)
  const tStage = await time(p)
  for (let i = 0; i < 6; i++) await p.getByRole('button', { name: 'Step forward', exact: true }).click()
  expect(await time(p)).toBeCloseTo(tStage + 6 / 30, 1)
  await expect(readout(p, 'v_y')).toHaveClass(/emphasis/)
  await expect(p.locator('.mv3dStage')).toContainText('Highest point')
  await expect(p.locator('.mv3dExplain')).toContainText('Highest point')
  await expect(readout(p, 'y')).toContainText(String(apex).slice(0, 4))
  await p.getByLabel('Scrub timeline').fill('0.5')
  await expect(p.locator('.mv3dStage')).toContainText('Launch conditions')
  await expect(p.getByLabel('Timeline position')).toContainText('0.50')
  await p.getByLabel('Playback speed').selectOption('2')
  await p.getByRole('button', { name: 'Play', exact: true }).click()
  await p.waitForTimeout(600)
  await pause(p)
  expect(await time(p)).toBeGreaterThan(1.2)
  await p.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(p.getByRole('button', { name: 'Loop', exact: true })).toHaveClass(/active/)
  await p.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(p.getByLabel('Timeline position')).toContainText('0.00')
  await p.getByRole('button', { name: 'Restart', exact: true }).click()
  await expect(p.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
})

test('changing parameters while paused updates scene, equation and values, and persists', async ({ page: p }) => {
  await open(p, '#concept=projectile&compare=0')
  await pause(p)
  await p.getByLabel('Scrub timeline').fill('3')
  const range = async () => (await readout(p, 'Range R').locator('td').nth(1).innerText()).trim()
  const before = await range()
  const before3d = await p.evaluate(() => window.__mv3d!.screen('ballA'))
  await p.getByLabel('Launch angle value').fill('30')
  await p.getByLabel('Launch angle value').press('Enter')
  await expect.poll(range).not.toBe(before)
  expect(await p.evaluate(() => window.__mv3d!.screen('ballA'))).not.toEqual(before3d)
  await expect(p.getByLabel('Timeline position')).toContainText(/^3\.00/)
  await p.reload()
  await p.waitForFunction(() => window.__mv3d?.concept === 'projectile')
  await expect(p.getByLabel('Launch angle value')).toHaveValue('30')
})

test('drag a point in the 3D scene to move along the curve', async ({ page: p }) => {
  await open(p, '#concept=derivative&t=14')
  await pause(p)
  await p.getByLabel('Scrub timeline').fill('14')
  await p.waitForTimeout(400)
  const P = await p.evaluate(() => window.__mv3d!.screen('P'))
  expect(P).not.toBeNull()
  await p.mouse.move(P!.x, P!.y)
  await p.mouse.down()
  await p.mouse.move(P!.x - 70, P!.y, { steps: 8 })
  await p.mouse.up()
  // The control and the readout must settle on the same dragged value.
  const field = p.getByLabel('Point P (x) value')
  const shown = async () => +(await readout(p, 'x').locator('td').nth(1).innerText()).replace('\u2212', '-')
  await expect.poll(async () => Math.abs(+(await field.inputValue()) - (await shown()))).toBeLessThan(0.006)
  expect(+(await field.inputValue())).toBeLessThan(0.9)
})

test('natural-language request builds a verified scene with validated parameters', async ({ page: p }) => {
  await open(p)
  await p.getByPlaceholder(/pendulum/).fill('Show how a pendulum behaves when its length is doubled')
  await p.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(p.locator('.mv3dIntent')).toContainText(/pendulum/i)
  await expect(p.locator('.mv3dIntent')).toContainText('doubled')
  await p.getByRole('button', { name: 'Build this scene', exact: true }).click()
  await p.waitForFunction(() => window.__mv3d?.concept === 'pendulum')
  expect(+(await p.getByLabel('Length value').inputValue())).toBeGreaterThan(1.5)
  await p.getByPlaceholder(/pendulum/).fill('teach me knitting')
  await p.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(p.locator('.mv3dAsk')).toContainText('No verified animation template')
})

test('panels collapse, explanation levels switch, inspect objects, presets and guided paths', async ({ page: p }) => {
  await open(p, '#concept=derivative')
  await pause(p)
  for (const [name, text] of [
    ['Mathematical', /difference quotient|f\(x\)|slope/],
    ['Advanced', /differentiable|limit|assum/i],
    ['Simple', /./],
  ] as const) {
    await p.getByRole('tab', { name }).click()
    await expect(p.locator('.mv3dExplain p')).toHaveText(text)
  }
  await p.getByRole('button', { name: /^3 Introduce a second point/ }).click()
  await expect(p.locator('.mv3dStage')).toContainText('Introduce a second point')
  // Click an object to inspect it.
  await p.getByLabel('Scrub timeline').fill('14')
  await p.waitForTimeout(300)
  const P = await p.evaluate(() => window.__mv3d!.screen('P'))
  await p.mouse.click(P!.x, P!.y)
  await expect(p.getByRole('dialog', { name: 'Selected object' })).toContainText('Point P')
  // Save a personal preset and reopen it.
  await p.getByRole('button', { name: 'Save to My library' }).click()
  await p.getByLabel('Preset name').fill('My tangent study')
  await p.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(p.locator('.mv3dItem.preset')).toContainText('My tangent study')
  // Maximize, restore, hide library.
  await p.getByRole('button', { name: 'Maximize viewport' }).click()
  await expect(p.locator('.mv3dLibrary')).toHaveCount(0)
  await expect(p.locator('.mv3dPanel')).toHaveCount(0)
  await p.getByRole('button', { name: 'Restore panels' }).click()
  await expect(p.locator('.mv3dPanel')).toBeVisible()
  // Guided path → end card → next concept.
  await p.getByRole('button', { name: /^Guided paths/ }).click()
  await p.getByRole('button', { name: /^Calculus from motion to volume/ }).click()
  await p.waitForFunction(() => window.__mv3d?.concept === 'limits')
  await expect(p.locator('.mv3dPath')).toContainText('Step 1 of 8')
  await pause(p)
  const end = await p.getByLabel('Scrub timeline').getAttribute('max')
  await p.getByLabel('Scrub timeline').fill(end!)
  await expect(p.getByRole('dialog', { name: 'Demonstration complete' })).toBeVisible()
  await p.getByRole('button', { name: /^Next: / }).click()
  await p.waitForFunction(() => window.__mv3d?.concept === 'derivative')
  await expect(p.locator('.mv3dPath')).toContainText('Step 2 of 8')
})

test('every concept builds, renders and releases its geometry', async ({ page: p }) => {
  test.setTimeout(720000)
  await open(p, '#concept=derivative&t=5')
  await pause(p)
  await p.waitForTimeout(300)
  const baseline = (await p.evaluate(() => window.__mv3d!.stats())).geometries
  const items = p.locator('.mv3dItem:not(.preset):not(.path) > button')
  const seen = new Set<string>()
  for (let i = 0; i < (await items.count()); i++) {
    const before = await p.evaluate(() => window.__mv3d!.rebuilds)
    const same = (await items.nth(i).locator('b').innerText()) === (await p.locator('.mv3dTitle h2').innerText())
    await items.nth(i).click()
    if (!same) await p.waitForFunction((n) => window.__mv3d!.rebuilds > n, before, { timeout: 30000 })
    const id = await p.evaluate(() => window.__mv3d!.concept)
    seen.add(id)
    await pause(p)
    const end = +(await p.getByLabel('Scrub timeline').getAttribute('max'))!
    for (const k of [0.35, 0.8]) {
      await p.getByLabel('Scrub timeline').fill(String(+(end * k).toFixed(3)))
      await p.waitForTimeout(120)
    }
    expect(await painted(p), id).toBeGreaterThan(0.01)
    expect(await p.locator('.mv3dValues tr').count(), id).toBeGreaterThan(0)
  }
  expect(seen.size).toBe(41)
  // Switching concepts in one session must not accumulate geometry.
  await items.filter({ hasText: 'The derivative: from secant to tangent' }).click()
  await pause(p)
  await p.getByLabel('Scrub timeline').fill('5')
  await p.waitForTimeout(400)
  expect((await p.evaluate(() => window.__mv3d!.stats())).geometries).toBeLessThanOrEqual(baseline + 2)
})

test('the existing graphing workspace still works alongside the explorer', async ({ page: p }) => {
  await open(p, '#concept=pendulum&L=2')
  await p.getByRole('button', { name: 'Mathematical Canvas', exact: true }).click()
  await expect(p.locator('[data-curve]')).toHaveCount(3)
  // Reloading keeps the chosen workspace even though the Explorer wrote a concept link earlier.
  await p.reload()
  await expect(p.locator('[data-curve]')).toHaveCount(3)
  await p.getByRole('button', { name: '3D Concept Explorer', exact: true }).click()
  await p.waitForFunction(() => !!window.__mv3d?.concept)
  await p.waitForTimeout(800)
  expect(await painted(p)).toBeGreaterThan(0.01)
})

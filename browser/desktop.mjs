import { _electron as electron } from '@playwright/test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'three/addons/libs/fflate.module.js'
const dir = await mkdtemp(join(tmpdir(), 'mathverse-smoke-'))
const app = await electron.launch({
  executablePath: process.env.MV_APP || undefined,
  args: [`--user-data-dir=${dir}`, ...(process.env.MV_APP ? [] : ['desktop'])],
  timeout: 20000,
})
try {
  const p = await app.firstWindow()
  p.setDefaultTimeout(18000)
  p.on('pageerror', console.log)
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 150))
  })
  p.on('requestfailed', (r) => console.log('failed', r.url(), r.failure()))
  // The packaged app opens on the 3D Concept Explorer: WebGL scene, playback and a pixel check.
  await p.waitForFunction(() => !!window.__mv3d?.concept, null, { timeout: 30000 })
  await p.getByRole('button', { name: 'Pause', exact: true }).click()
  await p.getByLabel('Scrub timeline').fill('14')
  await p.waitForTimeout(500)
  const lit = await p.evaluate(async () => {
    const img = new Image()
    img.src = window.__mv3d.snapshot()
    await img.decode()
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 100
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0, 160, 100)
    const d = g.getImageData(0, 0, 160, 100).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 13) + Math.abs(d[i + 1] - 16) + Math.abs(d[i + 2] - 21) > 30) n++
    return n / (d.length / 4)
  })
  if (!(lit > 0.01)) throw Error('3D Concept Explorer rendered an empty scene: ' + lit)
  await p.getByRole('button', { name: /^The pendulum/i }).first().click()
  await p.waitForFunction(() => window.__mv3d?.concept === 'pendulum')
  await p.getByRole('button', { name: 'Mathematical Canvas', exact: true }).click()
  await p.locator('.metrics').waitFor()
  await p.locator('svg.plot').waitFor()
  await p.getByLabel('a value', { exact: true }).fill('4')
  await p.getByLabel('Save project version').click()
  await p.reload()
  await p.locator('svg.plot').waitFor()
  if ((await p.getByLabel('a value', { exact: true }).inputValue()) !== '4') throw Error('Save mismatch')
  await p.getByTitle('Symbolic', { exact: true }).click()
  await p.locator('.symbolic .formula').first().waitFor()
  await p.getByText('3D View', { exact: true }).click()
  await p.getByLabel('Interactive 3D viewport').waitFor()
  await p.getByLabel('Animation Studio', { exact: true }).click()
  await p.getByLabel('Duration in seconds').fill('0.5')
  // Electron owns its save dialog. Set the test destination at the host boundary,
  // then inspect the real bytes emitted by the unmodified packaged renderer.
  const file = join(dir, 'sequence.zip')
  await app.evaluate(({ session }, file) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(file))
  }, file)
  await p.getByRole('button', { name: 'PNG sequence', exact: true }).click()
  await p.locator('.toast').waitFor()
  const message = await p.locator('.toast').innerText()
  console.log(message)
  if (!message.includes('frames exported')) throw Error(message)
  const data = await (async (file) => {
    const fs = await import('node:fs/promises')
    for (let i = 0; i < 100; ++i) {
      try {
        return (await fs.stat(file)).size
      } catch {
        await new Promise((r) => setTimeout(r, 50))
      }
    }
    return 0
  })(file)
  if (!data || Object.keys(unzipSync(await readFile(file))).length !== 6)
    throw Error('Expected six exported frames')
  console.log(
    `Desktop 3D Concept Explorer (scene coverage ${(lit * 100).toFixed(1)}%), canvas, numerical worker, edit, save/reload, symbolic worker, 3D and PNG sequence: passed`,
    p.url(),
  )
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true })
}

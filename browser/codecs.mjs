import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
const b = await chromium.launch()
const p = await b.newPage()
p.setDefaultTimeout(12000)
p.on('pageerror', (e) => console.log(e))
p.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 130))
})
await p.goto('http://127.0.0.1:5274')
await p.getByLabel('Animation Studio', { exact: true }).click()
await p.getByLabel('Duration in seconds').fill('.5')
for (const fmt of ['gif', 'webm', 'mp4']) {
  await p.getByLabel('Animation format').selectOption(fmt)
  const [result] = await Promise.all([
    Promise.race([
      p.waitForEvent('download'),
      p.locator('.toast').filter({ hasText: 'failed' }).waitFor({ state: 'visible' }),
    ]),
    p.getByRole('button', { name: 'Export ' + fmt.toUpperCase(), exact: true }).click(),
  ])
  if (!result) {
    console.log(fmt, await p.locator('.toast').innerText())
    await p.locator('.toast').waitFor({ state: 'hidden' })
    continue
  }
  const name = 'artifacts/Waves.' + fmt
  await result.saveAs(name)
  console.log(
    fmt,
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-show_entries',
      'stream=codec_name,width,height,nb_read_frames,duration',
      '-of',
      'csv',
      name,
    ]).toString(),
  )
}
await b.close()

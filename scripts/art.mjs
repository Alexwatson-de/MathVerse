import { chromium } from '@playwright/test'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
const mark = fs.readFileSync('public/mark.svg', 'utf8')
await page.setContent(
  `<style>body{margin:0;padding:88px}div{display:grid;place-items:center;background:linear-gradient(145deg,#202630,#0e1116);box-shadow:inset 0 0 10px #454d5e,0 18px 22px #0003;border-radius:190px;width:848px;height:848px}svg{width:752px}</style><div>${mark}</div>`,
)
fs.mkdirSync('artifacts/tmp.iconset', { recursive: true })
await page.screenshot({ path: 'artifacts/tmp-icon.png', omitBackground: true })
for (const size of [16, 32, 128, 256, 512])
  for (const factor of [1, 2])
    execFileSync('sips', [
      '-Z',
      String(size * factor),
      'artifacts/tmp-icon.png',
      '--out',
      `artifacts/tmp.iconset/icon_${size}x${size}${factor === 1 ? '' : '@2x'}.png`,
    ])
execFileSync('iconutil', ['-c', 'icns', 'artifacts/tmp.iconset', '-o', 'scripts/MathVerse.icns'])
const files = [
  'Canvas',
  'Space',
  'Calculus',
  'Linear',
  'Geometry',
  'Probability',
  'ODE',
  'Physics',
  'Sound',
  'Formulas',
  'Transform',
  'Motion',
  'Notebook',
  'Lessons',
  'Tutor',
]
if (files.every((s) => fs.existsSync(`artifacts/${s}.png`))) {
  await page.setViewportSize({ width: 1800, height: 1875 })
  await page.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:repeat(3,1fr);background:#111}</style>` +
      files
        .map(
          (s) =>
            `<img width="600" height="375" src="data:image/png;base64,${fs.readFileSync('artifacts/' + s + '.png', 'base64')}">`,
        )
        .join(''),
  )
  await page.screenshot({ path: 'artifacts/Workspaces.png' })
}
await browser.close()

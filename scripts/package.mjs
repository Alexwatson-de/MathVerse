import { packager } from '@electron/packager'
import { readFileSync, cpSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
const electronVersion = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version
if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('This packaging script targets Apple silicon Macs.')
rmSync('desktop/dist', { recursive: true, force: true })
cpSync('dist', 'desktop/dist', { recursive: true })
const licenses = []
for (const [name, entry] of Object.entries(JSON.parse(readFileSync('package-lock.json', 'utf8')).packages)) {
  if (entry.dev || !name.startsWith('node_modules/')) continue
  const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT', 'LICENSE-MIT.txt', 'License.md']
    .map((k) => path.join(name, k))
    .find(existsSync)
  licenses.push(
    [name.slice(13) + ' ' + entry.version, entry.license, license ? readFileSync(license, 'utf8') : ''].join(
      '\n',
    ),
  )
}
writeFileSync('desktop/dist/THIRD_PARTY.txt', licenses.join('\n\n'))
const [dir] = await packager({
  dir: 'desktop',
  name: 'MathVerse',
  platform: 'darwin',
  arch: 'arm64',
  out: 'artifacts',
  appBundleId: 'studio.mathverse.desktop',
  icon: 'scripts/MathVerse.icns',
  electronVersion,
  overwrite: true,
  prune: false,
  asar: true,
  osxSign: false,
})
const app = path.join(dir, 'MathVerse.app')
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })
run('codesign', ['--force', '--deep', '--sign', '-', app])
run('codesign', ['--verify', '--deep', '--strict', app])
run('ditto', ['-c', '-k', '--keepParent', app, 'artifacts/MathVerse-macOS-arm64.zip'])
console.log('Created ' + app)

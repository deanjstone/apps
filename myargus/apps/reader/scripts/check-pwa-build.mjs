// Post-build guard for the installable PWA. Fails the build when:
// - a manifest icon named in manifest.webmanifest is not in dist/,
// - the apple-touch-icon is not in dist/,
// - index.html does not link the manifest with crossorigin="use-credentials" (Cloudflare Access).
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(appRoot, 'dist')
const base = '/reader/'

const failures = []

const manifest = JSON.parse(readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'))
const icons = Array.isArray(manifest.icons) ? manifest.icons : []
if (icons.length === 0) failures.push('manifest.webmanifest lists no icons')

for (const icon of icons) {
  if (!icon.src?.startsWith(base)) {
    failures.push(`manifest icon ${icon.src} is outside ${base}`)
    continue
  }
  const file = path.join(distDir, icon.src.slice(base.length))
  if (!existsSync(file)) failures.push(`manifest icon missing from build: ${icon.src}`)
}

const html = readFileSync(path.join(distDir, 'index.html'), 'utf8')
const manifestLink = /<link[^>]*rel="manifest"[^>]*>/.exec(html)?.[0] ?? ''
if (!manifestLink) failures.push('index.html has no manifest link')
else if (!manifestLink.includes('crossorigin="use-credentials"')) {
  failures.push(`manifest link lacks crossorigin="use-credentials": ${manifestLink}`)
}

const touchIcon = /<link[^>]*rel="apple-touch-icon"[^>]*href="([^"]+)"[^>]*>/.exec(html)?.[1] ?? ''
if (!touchIcon) failures.push('index.html has no apple-touch-icon link')
else {
  const file = path.join(distDir, touchIcon.replace(/^\/reader\//, '').replace(/^\//, ''))
  if (!existsSync(file)) failures.push(`apple-touch-icon missing from build: ${touchIcon}`)
}

if (failures.length > 0) {
  console.error(`check-pwa-build: ${failures.length} failure(s)`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`check-pwa-build: ${icons.length} manifest icons and apple-touch-icon present; manifest link uses credentials`)

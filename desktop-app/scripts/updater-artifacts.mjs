// The app's self-update files for a release (docs/desktop-app-updates.md), run after scripts/sign-adhoc.sh:
//   <out>/Agentbox-UI-vX.Y.Z-aarch64.app.tar.gz      the final, re-signed app bundle
//   <out>/Agentbox-UI-vX.Y.Z-aarch64.app.tar.gz.sig  its updater signature (bound to version X.Y.Z)
//   <out>/latest.json                                what the installed apps fetch (from the release desktop-latest)
// The archive is made here, not by `tauri build` (createUpdaterArtifacts): sign-adhoc.sh re-signs the bundle
// after the build, and the archive must carry that signature (stable identity → permissions survive updates).
//
//   node scripts/updater-artifacts.mjs <out dir> <download base URL, e.g. https://github.com/o/r/releases/download/vX.Y.Z>
//
// Needs TAURI_SIGNING_PRIVATE_KEY (and TAURI_SIGNING_PRIVATE_KEY_PASSWORD if the key has one). Without the key,
// or while tauri.conf.json carries the placeholder public key, it explains why and exits 0: no update is published.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const here = path.dirname(new URL(import.meta.url).pathname)
const desktop = path.resolve(here, '..')
const [outDir, baseUrl] = process.argv.slice(2)
if (!outDir || !baseUrl) { console.error('usage: updater-artifacts.mjs <out dir> <download base URL>'); process.exit(2) }

const conf = JSON.parse(fs.readFileSync(path.join(desktop, 'src-tauri', 'tauri.conf.json'), 'utf8'))
const skip = (why) => {
  // A GitHub Actions notice shows on the run's summary page; locally it is a plain line.
  console.log(`${process.env.GITHUB_ACTIONS ? '::notice title=Desktop updates skipped::' : ''}${why} No update files made; see docs/desktop-app-updates.md.`)
  process.exit(0)
}
if (!process.env.TAURI_SIGNING_PRIVATE_KEY) skip('TAURI_SIGNING_PRIVATE_KEY is not set (repository secret missing).')
const pubkey = String(conf.plugins?.updater?.pubkey || '')
if (!pubkey || pubkey.startsWith('PLACEHOLDER')) skip('tauri.conf.json still has the placeholder updater public key, so no installed app could verify an update.')

const version = conf.version
const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
const app = path.join(desktop, 'src-tauri', 'target', 'release', 'bundle', 'macos', `${conf.productName}.app`)
if (!fs.existsSync(app)) { console.error(`no app bundle at ${app} (run npm run build first)`); process.exit(1) }

// The updater unpacks the archive's top folder as the new bundle: it must be "<productName>.app/…".
// COPYFILE_DISABLE / --no-mac-metadata: no AppleDouble (._*) files that would land inside the bundle.
fs.mkdirSync(outDir, { recursive: true })
const name = `Agentbox-UI-v${version}-${arch}.app.tar.gz`
const archive = path.resolve(outDir, name)
execFileSync('tar', ['--no-mac-metadata', '-czf', archive, '-C', path.dirname(app), path.basename(app)], { stdio: 'inherit', env: { ...process.env, COPYFILE_DISABLE: '1' } })

// Bound to the version, so the apps (requireSignedVersion) reject a manifest that pairs it with another one.
execFileSync('npx', ['tauri', 'signer', 'sign', '--app-version', version, archive], { cwd: desktop, stdio: 'inherit' })
const signature = fs.readFileSync(`${archive}.sig`, 'utf8').trim()

const manifest = {
  version,
  notes: `Agentbox UI ${version}: see CHANGELOG.md`,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  platforms: { [`darwin-${arch}`]: { signature, url: `${baseUrl.replace(/\/$/, '')}/${name}` } },
}
fs.writeFileSync(path.resolve(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`updater: ${name} (+ .sig) and latest.json for ${version} in ${outDir}`)

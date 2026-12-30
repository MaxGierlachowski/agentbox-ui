// Prepares the backend sidecar for `tauri build` / `tauri dev`:
//   1. bundles the backend (server/, ESM + its npm dependencies) into one file with esbuild,
//      src-tauri/resources/server/agentbox-ui.mjs (a Tauri resource),
//   2. copies the Node.js binary running this script to src-tauri/binaries/node-<target triple>
//      (a Tauri "externalBin" sidecar), so the app runs the backend without a Node install,
//   3. macOS: compiles the dictation helper (dictation/main.swift) to src-tauri/binaries/dictation-<target triple>.
//      It needs Xcode 26 or newer; AGENTBOX_UI_SWIFT_XCODE names one that is not the default.
// The Node version is the repo's pin (.nvmrc). All outputs are git-ignored build artefacts.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import * as esbuild from 'esbuild'

const here = path.dirname(new URL(import.meta.url).pathname)
const tauri = path.resolve(here, '..', 'src-tauri')
const repo = path.resolve(here, '..', '..')

const out = path.join(tauri, 'resources', 'server', 'agentbox-ui.mjs')
await esbuild.build({
  entryPoints: [path.join(repo, 'server', 'bin', 'agentbox-ui.mjs')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // Optional native speed-ups of `ws`; it falls back to plain JS without them.
  external: ['bufferutil', 'utf-8-validate'],
  // CommonJS dependencies call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  minify: true,
  legalComments: 'linked',
  logLevel: 'warning',
})
console.log(`backend → ${path.relative(repo, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`)

const triple = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
const bin = path.join(tauri, 'binaries', `node-${triple}`)
fs.mkdirSync(path.dirname(bin), { recursive: true })
fs.copyFileSync(process.execPath, bin)
fs.chmodSync(bin, 0o755)
console.log(`node ${process.version} → ${path.relative(repo, bin)} (${(fs.statSync(bin).size / 1048576).toFixed(0)} MB)`)

if (process.platform === 'darwin') {
  const helper = path.join(tauri, 'binaries', `dictation-${triple}`)
  const target = `${triple.startsWith('aarch64') ? 'arm64' : 'x86_64'}-apple-macosx13.0`
  const xcode = process.env.AGENTBOX_UI_SWIFT_XCODE
  execFileSync('xcrun', ['--sdk', 'macosx', 'swiftc', '-O', '-swift-version', '5', '-target', target, path.join(here, '..', 'dictation', 'main.swift'), '-o', helper,
    // Its own copy of the app's microphone text, in case macOS asks the helper instead of the app.
    ...['-sectcreate', '__TEXT', '__info_plist', path.join(tauri, 'Info.plist')].flatMap((x) => ['-Xlinker', x])],
    { stdio: 'inherit', env: { ...process.env, ...(xcode ? { DEVELOPER_DIR: `${xcode}/Contents/Developer` } : {}) } })
  console.log(`dictation → ${path.relative(repo, helper)}`)
}

// Puts the prototype together as one static folder: the app's web build, the dashboard bundle and the shared state.
//   node proto/assemble.mjs <dist-web> <saas.js> <out>
import fs from 'node:fs'
import path from 'node:path'

const [web, saas, out] = process.argv.slice(2).map((p) => path.resolve(p))
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'app'), { recursive: true })
fs.cpSync(path.join(import.meta.dirname, 'core.js'), path.join(out, 'core.js'))
fs.cpSync(saas, path.join(out, 'saas.js'))

// Flat, relative names: the page may live under any path, and folders with a leading underscore may not be served.
const names = new Map()
const walk = (d, f) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name), f) : f(path.join(d, e.name))))
// The same names in every build, so a new version replaces the files of the last one.
const used = new Set()
walk(path.join(web, '_expo/static'), (f) => {
  const [, name, ext] = path.basename(f).match(/^_*(.+?)-[0-9a-f]{32}(\.\w+)$/)
  let to = `app/${name}${ext}`
  for (let i = 2; used.has(to); i++) to = `app/${name}-${i}${ext}`
  names.set(`/${path.relative(web, f)}`, to)
  used.add(to)
})

let changed = 0
const fix = (text, js) => {
  for (const [from, to] of names) text = text.split(from).join(js ? to : to.replace('app/', ''))
  if (!js) return text
  return text
    // Parts of the app that load later: next to this page, not at the stand-in address.
    .replace(/(\w)\.src=(\w),(\w&&0!==\1\.src\.indexOf)/, (_, el, url, rest) => (changed++, `${el}.src=new URL(String(${url}).replace(/^.*\\/(?=app\\/)/,''),document.baseURI).href,${rest}`))
    .replace(/(?<![\w$.])(?:window|globalThis|self)\.location\b/g, () => (changed++, 'window.__loc'))
    .replace(/(?<![\w$.'"])location\.(?=(?:href|pathname|search|hash|origin|protocol|host|hostname|port|reload|replace|assign)\b)/g, () => (changed++, 'window.__loc.'))
    .replace(/(?<![\w$.])window\.history\b/g, () => (changed++, 'window.__hist'))
    .replace(/(?<![\w$.'"])history\.(?=(?:pushState|replaceState|state|back|go|forward)\b)/g, () => (changed++, 'window.__hist.'))
}
for (const [from, to] of names) {
  const src = path.join(web, from)
  if (/\.(js|css)$/.test(from)) fs.writeFileSync(path.join(out, to), fix(fs.readFileSync(src, 'utf8'), from.endsWith('.js')))
  else fs.cpSync(src, path.join(out, to))
}
fs.cpSync(path.join(web, 'vendor/fonts'), path.join(out, 'vendor/fonts'), { recursive: true })
fs.renameSync(path.join(out, 'vendor/fonts/LICENSE'), path.join(out, 'vendor/fonts/LICENSE.txt'))
fs.cpSync(path.join(web, 'favicon.svg'), path.join(out, 'favicon.svg'))

const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8')
const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => names.get(m[1]))
const js = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => names.get(m[1]))
if (!css[0] || js.some((x) => !x)) throw new Error('index.html of the web build looks different')
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Agentbox: the whole journey</title>
<meta name="claude:search" content="Clickable prototype of Agentbox from sign up to the first task. It holds the dashboard for boxes, access, billing and account, the introduction with Ace, the setup conversation, the board and the settings.">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<meta name="color-scheme" content="dark light">
<style>
html, body { height: 100%; margin: 0; background: #09090b; }
body { overflow: hidden; }
#root { display: flex; height: 100%; flex: 1; }
</style>
${css.map((c) => `<link rel="stylesheet" href="${c}">`).join('\n')}
</head>
<body>
<div id="root"></div>
<script src="core.js"></script>
<script src="saas.js" defer></script>
${js.map((s) => `<script src="${s}" defer></script>`).join('\n')}
</body>
</html>
`)
let n = 0, size = 0
walk(out, (f) => { n++; size += fs.statSync(f).size })
console.log(`${n} files, ${(size / 1e6).toFixed(1)} MB, ${changed} uses of location and history replaced`)

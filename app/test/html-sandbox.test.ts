// node --test (Node strips the types): the HTML preview's isolation (src/lib/html-sandbox.ts, ADR 0044) and the
// hidden `::preview` directive while a reply streams (shared/media-tags.ts). The browser side (a hostile page
// cannot read the token, call /api or navigate the app) is e2e/artifacts.spec.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SANDBOX_CSP, SANDBOX_FLAGS, allowedNavigation, assetRefs, sandboxDoc } from '../src/lib/html-sandbox.ts'
import { stripMediaTags } from '../../shared/media-tags.ts'

test('the frame runs scripts and nothing else: never same-origin, no top navigation, popups or forms', () => {
  const flags = SANDBOX_FLAGS.split(/\s+/)
  assert.deepEqual(flags, ['allow-scripts'])
  for (const f of ['allow-same-origin', 'allow-top-navigation', 'allow-popups', 'allow-forms', 'allow-modals', 'allow-downloads']) assert.ok(!flags.includes(f), f)
})

test('the policy blocks the network by default and leaves inline only', () => {
  const p = Object.fromEntries(SANDBOX_CSP.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]))
  assert.equal(p['default-src'], "'none'")
  assert.equal(p['connect-src'], "'none'")
  assert.equal(p['frame-src'], "'none'")
  assert.equal(p['form-action'], "'none'")
  assert.equal(p['base-uri'], "'none'")
  assert.equal(p['script-src'], "'unsafe-inline'")
  for (const [k, v] of Object.entries(p)) assert.ok(!/https?:|\*|'self'/.test(v), `${k} allows ${v}`)
})

test('the document starts with the policy, before any markup of the page; refresh and <base> are gone', () => {
  const doc = sandboxDoc('<html><head><meta http-equiv="refresh" content="0;url=https://example.com"><base href="https://example.com/"></head><body><script>fetch("/api/sessions")</script></body></html>')
  assert.ok(doc.startsWith('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"'))
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('<html>'))
  assert.ok(!/http-equiv="refresh"/i.test(doc))
  assert.ok(!/<base\b/i.test(doc))
  assert.ok(doc.includes('<meta name="referrer" content="no-referrer">'))
})

test('an SVG is wrapped and centred, its XML prolog dropped', () => {
  const doc = sandboxDoc('<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>', { svg: true })
  assert.ok(!doc.includes('<?xml'))
  assert.ok(doc.includes('display:flex'))
  assert.ok(doc.includes('<svg'))
})

test('assets the page cannot load: relative files and remote URLs, not links or inline data', () => {
  const refs = assetRefs(`
    <link rel="stylesheet" href="style.css"><script src="https://cdn.example.com/x.js"></script>
    <img src="img/a.png" srcset="img/a@2x.png 2x, https://cdn.example.com/b.png 3x"><img src="data:image/png;base64,AAAA">
    <a href="https://example.com/page">a link</a><a href="other.html">another</a>
    <style>body{background:url('bg.jpg')} @import "https://fonts.example.com/f.css";</style>`)
  assert.deepEqual(refs, { relative: 4, remote: 3 })
  assert.deepEqual(assetRefs('<script>const data = [1]; el.src = "x.png"</script>'), { relative: 0, remote: 0 })
})

test('the native WebView may only show its own document', () => {
  assert.ok(allowedNavigation('about:blank'))
  assert.ok(allowedNavigation('about:srcdoc'))
  for (const u of ['https://example.com', 'http://127.0.0.1:8787/api/sessions', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'agentbox://open', '']) assert.ok(!allowedNavigation(u), u)
})

// The desktop app (desktop-app/src-tauri/src/html_frame.rs) serves the same document from its own scheme, with this
// policy and the sandbox as response headers; its own policy allows that scheme as the one frame source.
const desktop = new URL('../../desktop-app/', import.meta.url)

test('desktop: the frame scheme sends the same page policy, plus the sandbox', () => {
  const rs = fs.readFileSync(new URL('src-tauri/src/html_frame.rs', desktop), 'utf8')
  assert.equal(rs.match(/pub const PAGE_CSP: &str = "([^"]+)";/)?.[1], SANDBOX_CSP)
  assert.match(rs, /format!\("\{PAGE_CSP\}; sandbox allow-scripts"\)/)
  assert.equal(SANDBOX_FLAGS, 'allow-scripts')
})

test('desktop: the app keeps its strict script policy; frames only from the preview scheme', () => {
  const csp = JSON.parse(fs.readFileSync(new URL('src-tauri/tauri.conf.json', desktop), 'utf8')).app.security.csp
  assert.equal(csp['script-src'], "'self' 'wasm-unsafe-eval'")
  assert.equal(csp['frame-src'], 'agentbox-frame:')
  assert.equal(csp['default-src'], "'self'")
})

test("desktop: only the desktop copy of index.html allows the scheme; the browser build keeps frame-src 'none'", () => {
  const index = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(index, /<meta http-equiv="Content-Security-Policy" content="frame-src 'none'" \/>/)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-csp-'))
  try {
    fs.writeFileSync(path.join(dir, 'index.html'), index)
    execFileSync(process.execPath, [new URL('scripts/frame-csp.mjs', desktop).pathname, dir], { stdio: 'pipe' })
    const out = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
    assert.match(out, /content="frame-src agentbox-frame:"/)
    assert.ok(!out.includes("frame-src 'none'"))
    assert.equal(out.replace('frame-src agentbox-frame:', "frame-src 'none'"), index)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a ::preview line is hidden while streaming, also half arrived; in code it stays', () => {
  assert.equal(stripMediaTags('Here:\n::preview{file=~/out/page.html}\nDone.'), 'Here:\nDone.')
  assert.equal(stripMediaTags('Here:\n::previ'), 'Here:')
  assert.equal(stripMediaTags('Here:\n::preview{file=~/ou'), 'Here:')
  assert.equal(stripMediaTags('```\n::preview{file=x.html}\n```'), '```\n::preview{file=x.html}\n```')
  assert.equal(stripMediaTags('inline ::preview{file=x} stays'), 'inline ::preview{file=x} stays')
})

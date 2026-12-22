// HTML and SVG artifacts, rendered in isolation (ADR 0044). The page never runs on the app's origin:
//
//   web / desktop  an <iframe srcdoc> with sandbox="allow-scripts" and nothing else: an opaque origin (no access to the
//                  app's DOM, storage, cookies or token), no top navigation, no popups, no forms, no modals, no
//                  downloads. The app page's own CSP has frame-src 'none' (public/index.html), so the frame cannot
//                  navigate itself anywhere either (a srcdoc document is not fetched and still loads).
//   native         a WebView with an HTML string, no bridge, every navigation refused (HtmlView.tsx).
//   both           a CSP in the document itself, before any of its own markup: no network at all (connect, images,
//                  fonts, frames, workers, forms, <base>), inline scripts and styles only. Meta refresh is removed.
//
// Pure (node --test checks it: test/html-sandbox.test.ts).

/** The page's own policy. Inline only: relative or remote assets stay unloaded (the preview says so). */
export const SANDBOX_CSP = [
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline' data:", 'img-src data: blob:', 'font-src data:',
  'media-src data: blob:', "connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "manifest-src 'none'",
  "form-action 'none'", "base-uri 'none'",
].join('; ')

/** The frame's sandbox: scripts may run (charts, tabs in a report), nothing else. Never allow-same-origin. */
export const SANDBOX_FLAGS = 'allow-scripts'

const REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh\b[^>]*>/gi
const BASE = /<base\b[^>]*>/gi
// URL-bearing attributes and CSS url(); srcset lists several.
const ATTR_URL = /\s(?:src|href|poster|data|action|formaction|xlink:href|background)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi
const SRCSET = /\ssrcset\s*=\s*("([^"]*)"|'([^']*)')/gi
const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi
const IMPORT = /@import\s+(['"])([^'"]+)\1/gi

type Refs = { relative: number; remote: number }

function classify(url: string, refs: Refs) {
  const u = url.trim()
  if (!u || u.startsWith('#') || /^(data|blob|about|javascript|mailto|tel):/i.test(u)) return
  if (/^(https?:)?\/\//i.test(u)) refs.remote++
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) refs.relative++
}

/** References the page cannot load here: files next to it (relative) and anything on the network. */
export function assetRefs(html: string): Refs {
  const refs: Refs = { relative: 0, remote: 0 }
  // Inside a script only its src counts: code like `const data = [...]` is no attribute.
  html = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1</script>')
  for (const m of html.matchAll(ATTR_URL)) {
    // A link the user would click is no asset: only <a>/<area> hrefs are skipped.
    const before = html.slice(Math.max(0, html.lastIndexOf('<', m.index!)), m.index!)
    if (/^<(a|area)\b/i.test(before) && /^\shref/i.test(m[0])) continue
    classify(m[2] ?? m[3] ?? m[4] ?? '', refs)
  }
  for (const m of html.matchAll(SRCSET)) for (const part of (m[2] ?? m[3] ?? '').split(',')) classify(part.trim().split(/\s+/)[0] || '', refs)
  for (const m of html.matchAll(CSS_URL)) classify(m[2], refs)
  for (const m of html.matchAll(IMPORT)) classify(m[2], refs)
  return refs
}

/**
 * The document the frame / WebView loads: the policy first (so it holds before any of the page's own markup), then
 * the page without meta refresh and <base>. An SVG is wrapped in a page that centres it.
 */
export function sandboxDoc(source: string, { svg = false }: { svg?: boolean } = {}): string {
  let body = String(source ?? '').replace(REFRESH, '').replace(BASE, '')
  if (svg) {
    body = body.replace(/<\?xml[^>]*\?>/gi, '').replace(/<!doctype[^>]*>/gi, '')
    body = `<style>html,body{margin:0;height:100%}body{display:flex;align-items:center;justify-content:center}svg{max-width:100%;max-height:100%}</style>${body}`
  }
  const esc = SANDBOX_CSP.replace(/"/g, '&quot;')
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${esc}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1">${body}`
}

/** A navigation the native WebView may start: only its own document (about:blank / srcdoc), never the network. */
export const allowedNavigation = (url: string) => /^about:(blank|srcdoc)$/i.test(String(url || ''))

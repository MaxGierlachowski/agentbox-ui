// An HTML or SVG file, rendered in a sandboxed frame (web and the desktop app; native: HtmlView.tsx). See
// lib/html-sandbox.ts for what keeps the page away from the app: opaque origin, no navigation, no network.
// Browser: the document as srcdoc. Desktop app (macOS): the same document from the shell's own scheme, because a
// srcdoc document inherits the app's script-src 'self' and its scripts would not run (desktop-app/src-tauri/src/
// html_frame.rs); where the shell cannot do that, srcdoc as in the browser.
import { createElement, useEffect, useMemo, useState } from 'react'
import { closeHtmlFrame, isDesktop, openHtmlFrame } from '@/lib/desktop'
import { SANDBOX_FLAGS, sandboxDoc } from '@/lib/html-sandbox'

export const canRenderHtml = true

// White like a browser tab: pages expect it (the app's dark theme would leave their text unreadable).
const style = { border: 0, width: '100%', height: '100%', background: 'Canvas', colorScheme: 'light' } as const

export function HtmlView({ source, title, svg = false }: { source: string; title: string; svg?: boolean }) {
  const doc = useMemo(() => sandboxDoc(source, { svg }), [source, svg])
  // Desktop: null while the shell takes the document, then its URL, or '' for srcdoc.
  const [frame, setFrame] = useState<{ doc: string; src: string } | null>(isDesktop ? null : { doc, src: '' })
  useEffect(() => {
    if (!isDesktop) return
    let url = ''
    let gone = false
    setFrame(null)
    openHtmlFrame(doc).then((u) => {
      if (gone) { if (u) closeHtmlFrame(u); return }
      url = u || ''
      setFrame({ doc, src: url })
    })
    return () => { gone = true; if (url) closeHtmlFrame(url) }
  }, [doc])
  const shown = isDesktop ? frame : { doc, src: '' }
  if (!shown) return createElement('div', { style, 'data-testid': 'html-frame-pending' })
  return createElement('iframe', {
    // A new document is a new frame (no history entries inside the frame between previous / next).
    key: shown.src || 'srcdoc',
    ...(shown.src ? { src: shown.src } : { srcDoc: shown.doc }),
    sandbox: SANDBOX_FLAGS,
    title,
    referrerPolicy: 'no-referrer',
    allow: '',
    loading: 'lazy',
    'data-testid': 'html-frame',
    style,
  })
}

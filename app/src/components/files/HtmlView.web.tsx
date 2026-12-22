// An HTML or SVG file, rendered in a sandboxed frame (web and the desktop app; native: HtmlView.tsx). See
// lib/html-sandbox.ts for what keeps the page away from the app: opaque origin, no navigation, no network.
import { createElement, useMemo } from 'react'
import { SANDBOX_FLAGS, sandboxDoc } from '@/lib/html-sandbox'

export const canRenderHtml = true

export function HtmlView({ source, title, svg = false }: { source: string; title: string; svg?: boolean }) {
  const doc = useMemo(() => sandboxDoc(source, { svg }), [source, svg])
  return createElement('iframe', {
    srcDoc: doc,
    sandbox: SANDBOX_FLAGS,
    title,
    referrerPolicy: 'no-referrer',
    allow: '',
    loading: 'lazy',
    'data-testid': 'html-frame',
    // White like a browser tab: pages expect it (the app's dark theme would leave their text unreadable).
    style: { border: 0, width: '100%', height: '100%', background: 'Canvas', colorScheme: 'light' },
  })
}

// An HTML or SVG file on iOS / Android: a WebView with the page as a string (web: HtmlView.web.tsx). Locked down
// like the web's frame (lib/html-sandbox.ts): no bridge to the app (no onMessage, nothing injected), no files, no
// storage or cookies, no windows, and every navigation refused, the first load of the string aside. The page's own
// CSP blocks the network. originWhitelist is '*' on purpose: a URL outside it would be handed to the system browser.
import { useMemo } from 'react'
import { WebView } from 'react-native-webview'
import { allowedNavigation, sandboxDoc } from '@/lib/html-sandbox'

export const canRenderHtml = true

export function HtmlView({ source, svg = false }: { source: string; title: string; svg?: boolean }) {
  const html = useMemo(() => sandboxDoc(source, { svg }), [source, svg])
  return (
    <WebView
      testID="html-frame"
      source={{ html, baseUrl: 'about:blank' }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(r) => allowedNavigation(r.url)}
      javaScriptEnabled
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      allowsLinkPreview={false}
      domStorageEnabled={false}
      incognito
      cacheEnabled={false}
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      mixedContentMode="never"
      mediaPlaybackRequiresUserAction
      // An array: Android hands the prop as it is to the New Architecture's parser, which reads an array and
      // crashes the app on a string (SIGSEGV on the JS thread). iOS wraps a string itself.
      dataDetectorTypes={['none']}
      geolocationEnabled={false}
      style={{ flex: 1, backgroundColor: 'white' }} // the page's own canvas, like a browser tab (not app chrome)
    />
  )
}

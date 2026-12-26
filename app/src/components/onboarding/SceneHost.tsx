// The onboarding's stage on iOS / Android: scene.ts (compiled into scene-doc.ts) in a WebView, full screen,
// talking to the app over postMessage. The web variant (SceneHost.web.tsx) runs scene.ts in the page.
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { WebView } from 'react-native-webview'
import type { SceneEvent, SceneInit } from '@shared/ace/scene'
import { GEIST_LATIN_WOFF2, SCENE_JS } from './scene-doc'

export type SceneControl = { advance(): void }
type Props = { init: SceneInit; onEvent: (e: SceneEvent) => void; control: RefObject<SceneControl | null> }

const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')
const doc = (init: SceneInit) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<style>@font-face{font-family:'Geist Variable';font-style:normal;font-weight:100 900;src:url(data:font/woff2;base64,${GEIST_LATIN_WOFF2}) format('woff2')}
html,body{margin:0;height:100%;overflow:hidden;background:#07070c}</style></head><body><script>${SCENE_JS}
window.__onb=mountScene(document.body,${json(init)},function(e){window.ReactNativeWebView.postMessage(JSON.stringify(e))})</script></body></html>`

export function SceneHost({ init, onEvent, control }: Props) {
  const web = useRef<WebView<object>>(null)
  const html = useMemo(() => doc(init), [init])
  useEffect(() => {
    control.current = { advance: () => web.current?.injectJavaScript('window.__onb&&window.__onb.advance();true;') }
  }, [control])
  return (
    <WebView
      ref={web}
      source={{ html }}
      originWhitelist={['*']}
      onMessage={(e) => onEvent(JSON.parse(e.nativeEvent.data) as SceneEvent)}
      style={{ flex: 1, backgroundColor: '#07070c' }}
      containerStyle={{ backgroundColor: '#07070c' }}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      allowsLinkPreview={false}
      setSupportMultipleWindows={false}
      textZoom={100}
    />
  )
}

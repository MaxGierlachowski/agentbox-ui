// Ace as the introduction's sphere (shared/ace/sphere.ts) on iOS / Android. The still picture is SVG and there at
// once; while someone waits, a small WebView (as the introduction itself) takes over and turns it. At rest it stays
// the picture: a chat shows many of them, and a WebView each would cost memory and battery.
import { useEffect, useMemo, useState } from 'react'
import { AccessibilityInfo, StyleSheet, View } from 'react-native'
import { useColorScheme } from 'nativewind'
import Svg, { Path } from 'react-native-svg'
import { WebView } from 'react-native-webview'
import { spherePaths, type SphereTone } from '@shared/ace/sphere'
import { SPHERE_JS } from '@/components/onboarding/scene-doc'

export type AceSphereProps = {
  /** 28 in a chat, 120 on a page that waits. */
  size?: number
  /** Someone waits for Ace: the sphere breathes. */
  waiting?: boolean
  /** The background it stands on; without it the app's theme. */
  tone?: SphereTone
}

const doc = (size: number, tone: SphereTone) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;overflow:hidden;background:transparent}canvas{display:block;width:${size}px;height:${size}px}</style></head><body><canvas id="c"></canvas><script>${SPHERE_JS}
mountSphere(document.getElementById('c'),${JSON.stringify({ size, waiting: true, tone })});window.ReactNativeWebView.postMessage('ready')</script></body></html>`

export function AceSphere({ size = 28, waiting = false, tone }: AceSphereProps) {
  const { colorScheme } = useColorScheme()
  const shown = tone ?? (colorScheme === 'dark' ? 'dark' : 'light')
  const [reduced, setReduced] = useState(true)
  const [turning, setTurning] = useState(false)
  const moves = waiting && !reduced
  const paths = useMemo(() => spherePaths(size, shown), [size, shown])
  const source = useMemo(() => ({ html: doc(size, shown) }), [size, shown])
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => sub.remove()
  }, [])
  useEffect(() => { if (!moves) setTurning(false) }, [moves])
  return (
    <View style={{ width: size, height: size, flexShrink: 0 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="ace-sphere">
      {!turning && <Svg width={size} height={size}>{paths.map((p, i) => <Path key={i} d={p.d} fill={p.color} fillOpacity={p.opacity} />)}</Svg>}
      {moves && (
        <WebView
          source={source}
          originWhitelist={['*']}
          onMessage={() => setTurning(true)}
          style={styles.web}
          containerStyle={StyleSheet.absoluteFill}
          scrollEnabled={false}
          setSupportMultipleWindows={false}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({ web: { flex: 1, backgroundColor: 'transparent' } })

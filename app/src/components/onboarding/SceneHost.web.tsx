// The onboarding's stage on the web and in the desktop app: scene.ts runs in the page, in a shadow root (its
// class names stay its own). No iframe, no inline script: the desktop app's CSP allows scripts from 'self' only.
import { useEffect, useRef, type ComponentRef, type RefObject } from 'react'
import { StyleSheet, View } from 'react-native'
import { mountScene, type SceneEvent, type SceneInit } from '@shared/ace/scene'

export type SceneControl = { advance(): void }
type Props = { init: SceneInit; onEvent: (e: SceneEvent) => void; control: RefObject<SceneControl | null> }

export function SceneHost({ init, onEvent, control }: Props) {
  const box = useRef<ComponentRef<typeof View>>(null)
  const handler = useRef(onEvent)
  handler.current = onEvent
  useEffect(() => {
    const el = box.current as unknown as HTMLElement
    const scene = mountScene(el.shadowRoot ?? el.attachShadow({ mode: 'open' }), init, (e) => handler.current(e))
    control.current = scene
    // window.__onbScene.seek(t): the frame's moment t, for screenshots next to the Doop frame (e2e).
    ;(window as { __onbScene?: unknown }).__onbScene = scene
    return () => { scene.destroy(); control.current = null }
  }, [init, control])
  return <View ref={box} style={StyleSheet.absoluteFill} />
}

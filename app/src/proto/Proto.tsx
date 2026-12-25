// The prototype's layer over the app: the introduction, the wait for the box, the conversation and the setup pages.
import { useEffect, useSyncExternalStore } from 'react'
// @ts-expect-error the app carries no types for react-dom
import { createPortal } from 'react-dom'
import { Pressable, View } from 'react-native'
import { router, usePathname } from 'expo-router'
import { showSettings, showTab, isWide } from '@/lib/nav'
import { startDemo, toast } from '@/lib/store'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import type { SettingsSection } from '@/lib/nav'
import { onQuestion, question } from './ask'
import { Chat } from './Chat'
import { anim } from './kit'
import { Intro, Waiting } from './Intro'
import { SetupPage } from './SetupPage'
import { proto, useProto } from './state'

export const startProto = () => startDemo({ plugins: false, places: true, quick: false, backend: '1.0.0' })

/** A question or notice over everything, in place of the browser's own dialogs. */
function Ask() {
  const q = useSyncExternalStore(onQuestion, question)
  useEffect(() => {
    if (!q) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); q.answer(false) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [q])
  if (!q) return null
  return createPortal(
    <View className="items-center justify-center p-5" style={{ position: 'fixed' as never, top: 0, right: 0, bottom: 0, left: 0, zIndex: 60000, backgroundColor: 'rgba(0,0,0,.6)' }} {...anim('fade')}>
      <Pressable accessibilityLabel="Cancel" className="absolute inset-0" onPress={() => q.answer(false)} />
      <View className="w-full max-w-[400px] gap-3 rounded-2xl border border-border bg-card p-5" {...anim('rise')} accessibilityViewIsModal testID="ask">
        <Text className="text-lg font-semibold">{q.title}</Text>
        <Text className="text-sm leading-5 text-muted-foreground">{q.message}</Text>
        <View className="flex-row justify-end gap-2 pt-2">
          {q.cancel && <Button variant="ghost" size="sm" onPress={() => q.answer(false)}><Text>Cancel</Text></Button>}
          <Button size="sm" onPress={() => q.answer(true)} testID="ask-yes"><Text>{q.action}</Text></Button>
        </View>
      </View>
    </View>,
    document.body,
  )
}

export function Proto() { return <><Layer /><Ask /></> }

function Layer() {
  const stage = useProto((s) => s.stage)
  const setup = useProto((s) => s.setup)
  const settings = useProto((s) => s.settings)
  const run = useProto((s) => `${s.run} ${s.sample}`)
  // A fresh start or the other board: the sample backend begins again.
  useEffect(() => { void startProto() }, [run])
  // The dashboard opens the box, or one page of its settings.
  useEffect(() => {
    if (stage !== 'app' || !settings) return
    proto!.set({ settings: null })
    if (settings === 'overview') { if (isWide()) showSettings('overview'); else { if (router.canGoBack()) router.dismissTo('/'); showSettings() } }
    else showSettings(settings as SettingsSection)
  }, [stage, settings])
  useEffect(() => { if (stage === 'chat') { showTab('board'); if (router.canGoBack()) router.dismissTo('/') } }, [stage])
  // Nothing opens outside the prototype: say where the link would lead.
  useEffect(() => {
    window.open = ((url?: string | URL) => { toast(`In the real product this opens ${String(url ?? 'a new window').replace(/^https?:\/\//, '').slice(0, 60)}`); return null }) as typeof window.open
  }, [])
  // The box was forgotten in this browser: opening it again starts on the board.
  const path = usePathname()
  useEffect(() => { if (stage === 'app' && path === '/pair') router.replace('/') }, [stage, path])
  if (stage === 'intro') return <Intro />
  if (stage === 'waiting') return <Waiting />
  if (stage === 'chat') return <Chat key={run} />
  if (stage === 'app' && setup) return <SetupPage key={setup} id={setup} />
  return null
}

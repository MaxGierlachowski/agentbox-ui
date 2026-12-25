// The prototype's layer over the app: the introduction, the wait for the box, the conversation and the setup pages.
import { useEffect } from 'react'
import { router } from 'expo-router'
import { showSettings, showTab, isWide } from '@/lib/nav'
import { startDemo } from '@/lib/store'
import type { SettingsSection } from '@/lib/nav'
import { Chat } from './Chat'
import { Intro, Waiting } from './Intro'
import { SetupPage } from './SetupPage'
import { proto, useProto } from './state'

export const startProto = () => startDemo({ plugins: false, places: true, quick: false, backend: '1.0.0' })

export function Proto() {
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
  if (stage === 'intro') return <Intro />
  if (stage === 'waiting') return <Waiting />
  if (stage === 'chat') return <Chat key={run} />
  if (stage === 'app' && setup) return <SetupPage key={setup} id={setup} />
  return null
}

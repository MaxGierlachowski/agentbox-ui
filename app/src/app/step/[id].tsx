import { useEffect } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { PageHeader } from '@/components/PageHeader'
import { SetupPage } from '@/components/setup/SetupPage'
import { loadSetup, SETUP_IDS, useSetup, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { useLayer } from '@/lib/nav'
import { useStore } from '@/lib/store'

const close = () => { if (router.canGoBack()) router.back(); else router.replace('/') }

/** One part of the box's setup as a page: opened from its card on the board, or by its address. */
export default function StepScreen() {
  const id = useLocalSearchParams<{ id: string }>().id as SetupId
  const auth = useStore((s) => s.auth)
  const setup = useSetup()
  const known = SETUP_IDS.includes(id)
  useLayer(true) // the board below leaves the keys alone
  useEffect(() => {
    if (auth === 'unpaired' || auth === 'refused') router.replace('/signin')
    // Not a box, or one from before these pages.
    else if (auth === 'ok') loadSetup().then((found) => { if (!known || !found?.onboarding) router.replace('/') })
  }, [auth, known])
  if (known && setup?.onboarding) return <SetupPage key={id} id={id} setup={setup} onClose={close} />
  return <View className="flex-1 bg-background"><PageHeader title="" onBack={close} /><AceWaiting label={t('Einen Moment …')} /></View>
}

// The first-start onboarding (app/onboarding.tsx): shown once per device, after its first connection.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { resetNav } from './nav'

const KEY = 'hk_onboarded'

export const onboarded = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) === '1'
export const finishOnboarding = () => AsyncStorage.setItem(KEY, '1').catch(() => {})

/** After a connection made on the pairing screen: the onboarding the first time, else the board. */
export async function afterConnect() {
  const adding = router.canGoBack() // from Settings → Accounts: the home screen of the account before is still below
  if (adding) resetNav()
  if (!(await onboarded())) router.replace('/onboarding')
  else if (adding) router.dismissTo('/')
  else router.replace('/')
}

// The first-start onboarding (app/onboarding.tsx): shown once per device, after its first connection.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'

const KEY = 'hk_onboarded'

export const onboarded = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) === '1'
export const finishOnboarding = () => AsyncStorage.setItem(KEY, '1').catch(() => {})

/** After a connection made on the pairing screen: the onboarding the first time, else the board. */
export async function afterConnect() {
  router.replace((await onboarded()) ? '/' : '/onboarding')
}

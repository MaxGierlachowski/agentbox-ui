// Update prompts of the native app (docs/app-updates.md). The rules and the native module are @mxgi/app-kit; the
// prompt is components/AppUpdatePrompt.tsx (native only; the web app and the desktop app have their own,
// components/NewVersionHint.tsx).
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { createAppUpdater } from '@mxgi/app-kit/native'

export const updater = createAppUpdater({
  // Where the newest TestFlight build is announced; a build without the address does not ask there.
  feedUrl: String(Constants.expoConfig?.extra?.testflightFeed || ''),
  storage: AsyncStorage,
  storageKey: 'hk_app_update_later',
})

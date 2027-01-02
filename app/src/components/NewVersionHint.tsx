// "New version available": the backend serves a newer UI build than the one running in this tab (plain
// web served by the backend only; never in the desktop app or a native app, see lib/ui-build.web.ts).
// Stays until reloaded or dismissed (once per build). In the desktop app the same place offers a new
// version of the app itself (lib/desktop-update.ts). Bottom right on wide screens (toasts are bottom
// left), above the tab bar and the new-chat button on a phone.
import type { ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Download, RefreshCw } from 'lucide-react-native'
import { useColorScheme } from 'nativewind'
import { Notice } from '@/components/ui/notice'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { dismissNewBuild, reloadForBuild, useStore } from '@/lib/store'
import { unsentState } from '@/lib/unsent'
import { dismissUpdate, installUpdate, updateNotice, useAppUpdate } from '@/lib/desktop-update'
import { shadow } from '@/lib/shadow'
import { TOAST } from './Toast'
import { BOTTOM_BAR } from '@/components/ui/page'
import { isWebDesktop as D } from '@/lib/web-input'

async function reload() {
  // Keyed composer text survives the reload; attachments, voice notes and recordings would not.
  if (unsentState() === 'lost' && !(await confirm(t('Jetzt neu laden?'), t('Anhänge, Sprachnachrichten und Aufnahmen, die noch nicht gesendet sind, gehen dabei verloren.'), t('Neu laden')))) return
  reloadForBuild()
}

export function NewVersionHint() {
  const build = useStore((s) => s.newBuild)
  const onBox = useStore((s) => s.onBox)
  const update = useAppUpdate()
  const offer = updateNotice()
  if (offer) {
    const installing = update.phase === 'installing'
    return (
      <Floating>
        <Notice tone="info" icon={Download} title={t('Agentbox {version} ist verfügbar', { version: offer.version })} testID="app-update-hint">
          <Text className="text-xs leading-4 text-muted-foreground">
            {installing
              ? (update.progress == null ? t('Update wird geladen …') : t('Update wird geladen … {percent} %', { percent: update.progress }))
              : t('Die App lädt das Update, prüft seine Signatur und startet neu (jetzt {current}).', { current: offer.currentVersion })}
            {!installing && onBox && ` ${t('Danach aktualisiert sich auch deine Agentbox.')}`}
          </Text>
          <View className="flex-row gap-2">
            <Button size="sm" disabled={installing} onPress={installUpdate} testID="app-update-install"><Text>{t('Installieren und neu starten')}</Text></Button>
            {!installing && <Button size="sm" variant="ghost" onPress={dismissUpdate} testID="app-update-later"><Text>{t('Später')}</Text></Button>}
          </View>
        </Notice>
      </Floating>
    )
  }
  if (!build) return null
  return (
    <Floating>
      <Notice tone="info" icon={RefreshCw} title={t('Neue Version verfügbar')} testID="new-version-hint">
        <Text className="text-xs leading-4 text-muted-foreground">{t('Das Backend liefert eine neuere Oberfläche. Ungesendeter Text bleibt beim Neuladen erhalten.')}</Text>
        <View className="flex-row gap-2">
          <Button size="sm" onPress={reload} testID="new-version-reload"><Text>{t('Neu laden')}</Text></Button>
          <Button size="sm" variant="ghost" onPress={dismissNewBuild} testID="new-version-later"><Text>{t('Später')}</Text></Button>
        </View>
      </Notice>
    </Floating>
  )
}

/** Bottom right on wide screens, above the tab bar on a phone; an opaque card under the tinted notice: it floats over the board. */
export function Floating({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const wide = useWindowDimensions().width >= 700
  const { colorScheme } = useColorScheme()
  return (
    <View
      pointerEvents="box-none"
      style={wide
        ? { position: 'absolute', right: 16, bottom: 16, width: TOAST.width, maxWidth: '90%' }
        : { position: 'absolute', left: 12, right: 12, bottom: insets.bottom + BOTTOM_BAR + (D ? 84 : 76) }}
    >
      <View className="rounded-xl bg-popover" style={shadow('md', colorScheme === 'dark')}>{children}</View>
    </View>
  )
}

// "Backend is older than the app": e.g. the app is 0.17.0 but the box still runs 0.12.1, so nothing new
// of the backend (Ace, Heute, …) arrives. Stays until the backend is updated or it is closed for this run.
// Shows the update command for how the backend is installed (hello.install), with a copy button.
// In the desktop app an offered update of the app itself (NewVersionHint, same spot) goes first.
import { View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUpCircle } from 'lucide-react-native'
import { useColorScheme } from 'nativewind'
import { backendBehind, RELEASES_URL, UPDATE_COMMAND } from '@shared/backend-version'
import { Notice } from '@/components/ui/notice'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { copyText } from '@/lib/clipboard'
import { openExternal } from '@/lib/desktop'
import { updateNotice, useAppUpdate } from '@/lib/desktop-update'
import { t } from '@/lib/i18n'
import { closeBackendHint, useStore } from '@/lib/store'
import { shadow } from '@/lib/shadow'
import { TOAST } from './Toast'
import APP from '../../version.json'

export function BackendVersionHint() {
  const backend = useStore((s) => s.backend)
  const closed = useStore((s) => s.backendHintClosed)
  const insets = useSafeAreaInsets()
  const wide = useWindowDimensions().width >= 700
  const { colorScheme } = useColorScheme()
  useAppUpdate()
  if (updateNotice() || !backend || closed || !backendBehind(APP.version, backend.version)) return null
  // An older backend says nothing about how it is installed: agentbox is the common case.
  const command = UPDATE_COMMAND[backend.install || 'agentbox']
  const where = backend.install === 'git' ? t('Im Ordner des Backends ausführen:') : t('Auf der Box ausführen:')
  return (
    <View
      pointerEvents="box-none"
      style={wide
        ? { position: 'absolute', right: 16, bottom: 16, width: TOAST.width, maxWidth: '90%' }
        : { position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 140 }}
    >
      <View className="rounded-xl bg-popover" style={shadow('md', colorScheme === 'dark')}>
        <Notice tone="warning" icon={ArrowUpCircle} title={t('Backend ist älter als die App')} testID="backend-version-hint">
          <Text className="text-xs leading-4 text-muted-foreground">
            {t('App {app}, Backend {backend}. Neues aus dem Backend kommt erst nach dem Update an.', { app: APP.version, backend: backend.version || t('älter als 0.17.1') })}
          </Text>
          {command ? (
            <>
              <Text className="text-xs leading-4 text-muted-foreground">{where}</Text>
              <Text selectable className="font-mono text-xs leading-4" testID="backend-version-command">{command}</Text>
            </>
          ) : null}
          <View className="flex-row gap-2">
            {command
              ? <Button size="sm" onPress={() => copyText(command)} testID="backend-version-copy"><Text>{t('Befehl kopieren')}</Text></Button>
              : <Button size="sm" onPress={() => openExternal(RELEASES_URL)} testID="backend-version-release"><Text>{t('Release öffnen')}</Text></Button>}
            <Button size="sm" variant="ghost" onPress={closeBackendHint} testID="backend-version-later"><Text>{t('Später')}</Text></Button>
          </View>
        </Notice>
      </View>
    </View>
  )
}

// An accepted update of the phone app from its download to the installation, above the bottom bar (docs/app-updates.md).
// Google Play only: TestFlight and the App Store load updates themselves and report no progress.
import { View } from 'react-native'
import { X } from 'lucide-react-native'
import { useUpdateProgress } from '@mxgi/app-kit/native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { updater } from '@/lib/app-update'
import { wishBoxUpdates } from '@/lib/box-update'
import { confirm } from '@/lib/confirm'
import { hasAnyEdits } from '@/lib/item-edits'
import { unsentState } from '@/lib/unsent'
import { t } from '@/lib/i18n'

const HEIGHT = 60

/** Room the new-chat button leaves for the banner. */
export const useUpdateBannerSpace = () => (useUpdateProgress(updater) ? HEIGHT : 0)

/** Installing ends the app, and drafts live only in memory. */
async function install() {
  const unsent = unsentState() !== 'none' || hasAnyEdits()
  if (unsent && !(await confirm(t('Jetzt installieren?'), t('Die App startet neu. Ungesendeter Text und ungespeicherte Änderungen gehen dabei verloren.'), t('Installieren')))) return
  await wishBoxUpdates()
  await updater.proceed()
}

/** `bottom`: the system inset, on a wide tablet, where no bottom bar follows. */
export function UpdateBanner({ bottom = 0 }: { bottom?: number }) {
  const progress = useUpdateProgress(updater)
  if (!progress) return null
  const { phase, percent } = progress
  const failed = phase === 'failed'
  const title = { downloading: t('Update wird geladen …'), ready: t('Update bereit'), installing: t('Update wird installiert …'), failed: t('Update fehlgeschlagen') }[phase]
  return (
    <View className={`flex-row items-center gap-3 border-t border-border bg-popover pl-4 ${failed ? 'pr-2' : 'pr-4'}`} style={{ height: HEIGHT + bottom, paddingBottom: bottom }} testID="update-banner">
      <View className="min-w-0 flex-1 gap-2">
        <Text className="text-touch font-medium" numberOfLines={1} accessibilityLiveRegion="polite">{title}</Text>
        {phase === 'downloading' && (
          <View className="h-1 overflow-hidden rounded-full bg-muted" accessible accessibilityRole="progressbar" accessibilityLabel={title} accessibilityValue={{ min: 0, max: 100, now: percent ?? 0 }}>
            <View className="h-full bg-primary" style={{ width: `${percent ?? 0}%` }} />
          </View>
        )}
      </View>
      {phase === 'downloading' && percent !== null && <Text className="text-touch text-muted-foreground">{percent} %</Text>}
      {phase === 'ready' && <Button size="sm" onPress={() => void install()} testID="update-banner-install"><Text>{t('Installieren')}</Text></Button>}
      {failed && <Button size="sm" onPress={() => void updater.proceed()}><Text>{t('Erneut versuchen')}</Text></Button>}
      {failed && <Button size="icon-sm" variant="ghost" onPress={updater.close} accessibilityLabel={t('Schließen')}><Icon as={X} /></Button>}
    </View>
  )
}

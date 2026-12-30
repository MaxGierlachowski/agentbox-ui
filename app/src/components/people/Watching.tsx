// What stands where somebody has no right to write or to start something.
import { View } from 'react-native'
import { Eye, Lock } from 'lucide-react-native'
import { EmptyState } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

/** In place of the composer. */
export function Watching() {
  return (
    <View className="m-3 flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-border px-3 py-3" testID="watching">
      <Icon as={Eye} size={16} tone="muted-foreground" />
      <Text className="shrink text-sm text-muted-foreground">{t('Du siehst hier zu')}</Text>
    </View>
  )
}

/** A page somebody reached through a link, but may not use. `who`: "wer Karten anlegen darf". */
export function NotAllowed({ who }: { who: string }) {
  return <EmptyState icon={Lock} title={t('Das darf in diesem Team nur, {who}.', { who })} text={t('Frag, wer das Team verwaltet.')} testID="not-allowed" />
}

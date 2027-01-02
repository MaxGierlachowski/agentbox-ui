// What stands where somebody has no right to write or to start something.
import { View } from 'react-native'
import { Eye, Lock } from 'lucide-react-native'
import { EmptyState } from '@/components/ui/empty'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { PHONE_EDGE } from '@/components/ui/page'

/** In place of the composer (touch: its frame on the composer's edge, COMPOSER_PAD_X). */
export function Watching() {
  return (
    <View style={D ? undefined : { marginHorizontal: PHONE_EDGE }} className={cn(D ? 'm-3' : 'my-3', 'flex-row items-center justify-center gap-2 rounded-xl border border-dashed border-border px-3 py-3')} testID="watching">
      <Icon as={Eye} size={16} tone="muted-foreground" />
      <Text className="shrink text-sm text-muted-foreground">{t('Du siehst hier zu')}</Text>
    </View>
  )
}

/** A page somebody reached through a link, but may not use. `who`: "wer Karten anlegen darf". */
export function NotAllowed({ who }: { who: string }) {
  return <EmptyState icon={Lock} title={t('Das darf in diesem Team nur, {who}.', { who })} text={t('Frag, wer das Team verwaltet.')} testID="not-allowed" />
}

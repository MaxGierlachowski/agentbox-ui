// The parts of the box's setup that are still open: a card each in the board's first column. A card opens the part's
// own page (SetupPage.tsx, app/step/[id].tsx).
import { useEffect } from 'react'
import { AppState, View } from 'react-native'
import { StatusDot } from '@/components/status'
import { CardShell } from '@/components/ui/card'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { clearSetup, loadSetup, showSetup, useOpenSetups, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { tourTarget } from '@/lib/tour'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { usePartOf } from './parts'

const META = D ? 'text-meta' : 'text-xs'
/** While cards wait, a part finished on another device goes from this one too. */
const REFRESH_MS = 20_000

export function SetupCards({ ids, className }: { ids: SetupId[]; className?: string }) {
  const partOf = usePartOf()
  if (!ids.length) return null
  return (
    <View className={className}>
      <View ref={tourTarget('setup-cards')} collapsable={false} className="gap-2" testID="setup-cards">
        <Text className={cn('px-1 text-muted-foreground', D ? 'text-xs' : 'text-dense')} testID="setup-left">
          <Text className={cn('font-medium', D ? 'text-xs' : 'text-dense')}>{ids.length === 1 ? t('Noch 1 Schritt,') : t('Noch {n} Schritte,', { n: ids.length })}</Text> {t('bis Ace fertig eingerichtet ist')}
        </Text>
        {ids.map((id) => {
          const { icon, title, minutes } = partOf(id)
          return (
            <CardShell key={id} onPress={() => showSetup(id)} className="gap-2" testID={`setup-card-${id}`}>
              <View className={cn('flex-row items-start', D ? 'gap-2' : 'gap-2.5')}>
                <StatusDot column="new" className={D ? 'mt-[5px]' : 'mt-1.5'} />
                <Text className={cn('min-w-0 flex-1 font-medium', D ? 'text-dense leading-[18px]' : 'text-touch leading-snug')} numberOfLines={2}>{title}</Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <Icon as={icon} size={D ? 12 : 13} tone="primary" />
                <Text className={cn(META, 'flex-1 text-primary')}>{t('Einrichten')}</Text>
                <Text className={cn(META, 'text-muted-foreground')}>{t('Etwa {n} Min.', { n: minutes })}</Text>
              </View>
            </CardShell>
          )
        })}
      </View>
    </View>
  )
}

/** Keeps the cards up to date. */
export function SetupHost() {
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox')
  const waiting = useOpenSetups().length > 0
  useEffect(() => {
    if (!onBox) return
    loadSetup()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') loadSetup() })
    return () => { sub.remove(); clearSetup() }
  }, [onBox])
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => { if (AppState.currentState === 'active') loadSetup() }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [waiting])
  return null
}

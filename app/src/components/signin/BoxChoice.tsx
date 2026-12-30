import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { CloudBox } from '@/lib/signin'
import { cn } from '@/lib/utils'

/** The boxes somebody may use, from all of their teams. One that is still being made waits here without a way in. */
export function BoxChoice({ boxes, onPick }: { boxes: CloudBox[]; onPick: (b: CloudBox) => void }) {
  return (
    <View className="gap-2.5" testID="signin-boxes">
      {boxes.map((b) => {
        const ready = b.ready && !!b.ticket
        return (
          <Pressable
            key={b.id}
            onPress={() => onPick(b)}
            disabled={!ready}
            className={cn('min-h-16 flex-row items-center gap-3 rounded-xl border border-border bg-background px-3.5 py-3 active:bg-accent', ready ? 'web:hover:bg-muted/50' : 'opacity-60')}
            accessibilityRole="button"
            accessibilityLabel={ready ? t('{box} öffnen, Team {team}', { box: b.name, team: b.team }) : t('{box} wird noch eingerichtet', { box: b.name })}
            testID={`signin-box-${b.id}`}
          >
            <View className="h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><Text className="font-semibold text-primary">{[...b.name][0]?.toUpperCase()}</Text></View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="font-medium" numberOfLines={1}>{b.name}</Text>
              <Text className="text-sm text-muted-foreground" numberOfLines={1}>{ready ? b.team : t('Wird noch eingerichtet')}</Text>
            </View>
            {ready && <Icon as={ChevronRight} size={18} tone="muted-foreground" />}
          </Pressable>
        )
      })}
    </View>
  )
}

// What a slash command answered (/status, /usage): it is no message of the chat and is kept nowhere, so it stands
// above the message field until it is closed or the next message goes out.
import { Pressable, ScrollView, View } from 'react-native'
import { X } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Markdown } from '@/components/Markdown'
import { closeCommandAnswer, useStore } from '@/lib/store'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { PHONE_EDGE } from '@/components/ui/page'

export function CommandAnswer({ sessionId }: { sessionId: string }) {
  const answer = useStore((s) => (s.commandAnswer?.sessionId === sessionId ? s.commandAnswer : null))
  if (!answer) return null
  return (
    // Touch: on the composer's edge (COMPOSER_PAD_X; the thread adds a tablet's wider edge around it).
    <View className={cn('mt-2 rounded-lg border border-border bg-card', D ? 'mx-3' : 'mb-2')} style={D ? undefined : { marginHorizontal: PHONE_EDGE }} testID="command-answer" role="status">
      <View className="flex-row items-center gap-2 pl-3 pr-1">
        <Text className="shrink-0 text-dense font-medium">{answer.name}</Text>
        <Text className="min-w-0 flex-1 text-xs text-muted-foreground" numberOfLines={1}>{t('Wird nicht im Chat gespeichert')}</Text>
        <Pressable accessibilityRole="button" onPress={closeCommandAnswer} accessibilityLabel={t('Schließen')} className={cn('items-center justify-center rounded-md active:bg-accent web:hover:bg-muted', D ? 'h-8 w-8' : 'h-11 w-11')}>
          <Icon as={X} size={D ? 14 : 18} tone="muted-foreground" />
        </Pressable>
      </View>
      <ScrollView className="max-h-60" contentContainerClassName="gap-2 px-3 pb-3">
        <Markdown chat text={answer.unanswered ? t('Keine Antwort erhalten. Der Befehl läuft vielleicht noch: Prüfe das, bevor du ihn noch einmal sendest.') : answer.output || t('Ausgeführt')} />
        {answer.attachmentsUnused && <Text className="text-dense text-warning-foreground">{t('Dieser Befehl nimmt keine Anhänge an. Sie wurden nicht gesendet.')}</Text>}
      </ScrollView>
    </View>
  )
}

import { View } from 'react-native'
import { StatusDot } from '@/components/status'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { Program } from '@/lib/programs'

/** Signed in or not; nothing for a program that needs no sign in. */
export function ProgramState({ program: { signIn } }: { program: Program }) {
  if (!signIn) return null
  const { state, account } = signIn
  const text = state === 'checking' ? t('Wird geprüft …') : state === 'out' ? t('Nicht angemeldet') : account ? t('Angemeldet als {name}', { name: account }) : t('Angemeldet@@program')
  return <View className="flex-row items-center gap-1.5" testID={`program-state-${state}`}><StatusDot tone={state === 'in' ? 'success' : state === 'out' ? 'warning' : 'default'} /><Text className="text-xs text-muted-foreground">{text}</Text></View>
}

// How much Ace may decide alone. Agentbox Cloud asks this in the introduction, before the box is there: the answer
// comes along in the address and is only saved once the owner confirms it here. That also switches Ace on: a new box has him off.
import { useState } from 'react'
import { View } from 'react-native'
import type { HermesSettings } from '@shared/types'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { errorText } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { saveBotSettings } from '@/lib/store'
import { Foot, Problem } from './kit'

export type Autonomy = HermesSettings['systemBot']['autonomy']
const LEVELS: { id: Autonomy; label: () => string; note: () => string }[] = [
  { id: 'cautious', label: () => t('Vorsichtig'), note: () => t('Ace fragt dich vor jedem Schritt.') },
  { id: 'normal', label: () => t('Normal'), note: () => t('Ace räumt auf und bereitet Entwürfe vor. Alles andere fragt er dich.') },
  { id: 'full', label: () => t('Voll'), note: () => t('Ace startet auch Aufgaben und schreibt in deinen Chats mit.') },
]
export const autonomyOf = (value: unknown) => LEVELS.find((l) => l.id === value)?.id
export const autonomyName = (level: Autonomy) => LEVELS.find((l) => l.id === level)!.label()

export function StepAutonomy({ level, onDone, onLater }: { level: Autonomy; onDone: (level: Autonomy) => void; onLater: () => void }) {
  const [picked, setPicked] = useState(level)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setProblem(null)
    try { await saveBotSettings({ systemBot: { enabled: true, autonomy: picked } }); onDone(picked) } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-3">
      <Text className="text-sm text-muted-foreground">{t('Das hast du in der Einführung gewählt. Bestätige es, oder ändere es hier.')}</Text>
      <Segmented value={picked} onChange={setPicked} options={LEVELS.map((l) => ({ id: l.id, label: l.label(), testID: `autonomy-${l.id}` }))} />
      <Text className="text-sm">{LEVELS.find((l) => l.id === picked)!.note()}</Text>
      {!!problem && <Problem text={problem} />}
      <Foot action={t('So machen wir es')} busy={busy} onPress={save} onLater={onLater} />
    </View>
  )
}

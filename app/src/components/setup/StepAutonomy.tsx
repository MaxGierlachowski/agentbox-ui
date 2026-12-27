// How much Ace may decide alone. The introduction asks this first (on Agentbox Cloud before the box is there: the
// answer comes along in the address); here it is asked only where nobody chose yet, and changed. Choosing a level also
// switches Ace on: a new box has him off.
import { useState } from 'react'
import { View } from 'react-native'
import { Check, Hand } from 'lucide-react-native'
import type { HermesSettings } from '@shared/types'
import { Icon } from '@/components/ui/icon'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { errorText } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { saveBotSettings } from '@/lib/store'
import { Foot, Problem } from './kit'

type Bot = HermesSettings['systemBot']
export type Autonomy = Bot['autonomy']
/** `off`: the owner goes on without Ace. */
export type Chosen = Autonomy | 'off'
type Level = { id: Autonomy; label: () => string; alone: () => string[]; asks: () => string[] }
const LEVELS: Level[] = [
  { id: 'cautious', label: () => t('Vorsichtig'), alone: () => [t('Liest mit und macht dir Vorschläge')], asks: () => [t('Karten verschieben und aufräumen'), t('Aufgaben starten')] },
  { id: 'normal', label: () => t('Normal'), alone: () => [t('Räumt Karten auf'), t('Bereitet Entwürfe vor')], asks: () => [t('Aufgaben starten')] },
  { id: 'full', label: () => t('Voll'), alone: () => [t('Räumt Karten auf'), t('Startet Aufgaben und schreibt in deinen Chats mit')], asks: () => [t('Löschen, Bezahlen und alles, was nach außen geht')] },
]
export const chosenOf = (value: unknown) => (value === 'off' ? value : LEVELS.find((l) => l.id === value)?.id)
export const autonomyName = (level: Autonomy) => LEVELS.find((l) => l.id === level)!.label()
export const saveAutonomy = (level: Chosen) => saveBotSettings({ systemBot: level === 'off' ? { enabled: false } : { enabled: true, autonomy: level } })

export function StepAutonomy({ level, onDone, onLater }: { level: Autonomy; onDone: (level: Autonomy) => void; onLater: () => void }) {
  const [picked, setPicked] = useState(level)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { alone, asks } = LEVELS.find((l) => l.id === picked)!
  const save = async () => {
    setBusy(true)
    setProblem(null)
    try { await saveAutonomy(picked); onDone(picked) } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-4">
      {/* The row keeps the frame as wide as its buttons. */}
      <View className="flex-row"><Segmented value={picked} onChange={setPicked} options={LEVELS.map((l) => ({ id: l.id, label: l.label(), testID: `autonomy-${l.id}` }))} /></View>
      <View className="gap-2" accessibilityLiveRegion="polite" testID="autonomy-means">
        {alone().map((text) => <Line key={text} icon={Check} tone="success" who={t('macht selbst')} text={text} />)}
        {asks().map((text) => <Line key={text} icon={Hand} tone="muted-foreground" who={t('fragt vorher')} text={text} />)}
      </View>
      {!!problem && <Problem text={problem} />}
      <Foot action={t('So machen wir es')} busy={busy} onPress={save} onLater={onLater} />
    </View>
  )
}

const Line = ({ icon, tone, who, text }: { icon: typeof Check; tone: 'success' | 'muted-foreground'; who: string; text: string }) => (
  <View className="flex-row items-start gap-2">
    <View className="h-5 justify-center"><Icon as={icon} size={15} tone={tone} /></View>
    <Text className="w-24 text-sm text-muted-foreground">{who}</Text>
    <Text className="min-w-0 flex-1 text-sm">{text}</Text>
  </View>
)

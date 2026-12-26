// What Ace may do alone and where he has to ask: a few sentences to tick, and the owner's own.
import { useState } from 'react'
import { View } from 'react-native'
import { Plus } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox } from '@/lib/box-api'
import { saveSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { Foot, Loading, Pick, Problem, toggle, type StepProps } from './kit'

const IDEAS = () => [
  t('Mach Kleinigkeiten, ohne zu fragen.'),
  t('Frag, bevor etwas nach außen geht.'),
  t('Frag immer, wenn es Geld kostet.'),
  t('Schreib mir nichts zwischen 22:00 und 07:00 Uhr.'),
]
const MAX_RULES = 30

export function StepRules({ onDone, onLater, action }: StepProps) {
  const saved = useBox<{ rules: string[] }>('soul/rules')
  const before = useSetup()?.areas.find((a) => a.id === 'soul')?.done
  const [picked, setPicked] = useState<string[] | null>(null)
  const [own, setOwn] = useState<string[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!saved.data) return saved.error ? <Problem text={saved.error} action={t('Nochmal versuchen')} onPress={saved.reload} /> : <Loading />

  const { rules } = saved.data
  const ideas = IDEAS()
  const all = [...new Set([...ideas, ...rules, ...own])]
  const on = picked ?? [...new Set([...rules, ...(before ? [] : ideas.slice(0, 3))])]
  const typed = text.trim()
  const add = () => {
    if (!typed) return
    setOwn([...own, typed])
    setPicked([...new Set([...on, typed])])
    setText('')
  }
  const save = async () => {
    setBusy(true)
    setProblem(null)
    // A sentence that is typed but not added yet counts too.
    const next = [...new Set([...all.filter((rule) => on.includes(rule)), ...(typed ? [typed] : [])])]
    try {
      await boxPost('soul/saveRules', { rules: next.slice(0, MAX_RULES) })
      await saveSetup({ completed: ['soul'] })
      onDone()
    } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-2.5">
      {all.map((rule, i) => <Pick key={rule} on={on.includes(rule)} onPress={() => setPicked(toggle(on, rule))} title={rule} testID={`rule-${i}`} />)}
      <View className="flex-row gap-2">
        <Input className="min-w-0 flex-1" value={text} onChangeText={setText} onSubmitEditing={add} maxLength={300} placeholder={t('Eigene Regel, ein Satz')} accessibilityLabel={t('Eigene Regel, ein Satz')} testID="rule-new" />
        <Button variant="outline" disabled={!typed} onPress={add} testID="rule-add"><Icon as={Plus} size={15} /><Text>{t('Hinzufügen')}</Text></Button>
      </View>
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('So machen wir es')} busy={busy} onPress={save} onLater={onLater} />
    </View>
  )
}

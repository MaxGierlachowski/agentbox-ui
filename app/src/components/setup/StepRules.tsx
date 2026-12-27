// What Ace may do alone and where he has to ask: a few sentences to tick, and the owner's own.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Plus } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { QUIET, RULE_IDEAS, parseRule, ruleLine } from '@/lib/ace-rules'
import { errorText, saveRules, useBox } from '@/lib/box-api'
import { saveSetup, useSetup } from '@/lib/box-setup'
import { saveBot, useBotSettings } from '@/lib/bot-settings'
import { t } from '@/lib/i18n'
import { Foot, Loading, Pick, Problem, toggle, type StepProps } from './kit'

const IDEAS = () => RULE_IDEAS.slice(0, 3).map((idea) => ruleLine({ title: t(idea.title), detail: t(idea.detail) }))
const titleOf = (line: string) => parseRule(line).title
const MAX_RULES = 30

export function StepRules({ onDone, onLater, action }: StepProps) {
  const saved = useBox<{ rules: string[] }>('soul/rules')
  const before = useSetup()?.areas.find((a) => a.id === 'soul')?.done
  const quietNow = useBotSettings().view?.settings.systemBot.quietHours
  const [quiet, setQuiet] = useState<boolean>()
  const [open, setOpen] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [own, setOwn] = useState<string[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!saved.data) return saved.error ? <Problem text={saved.error} action={t('Nochmal versuchen')} onPress={saved.reload} /> : <Loading />

  const { rules } = saved.data
  // A suggestion that is saved already, maybe with the owner's changes, stands there once.
  const ideas = IDEAS().map((idea) => rules.find((rule) => titleOf(rule) === titleOf(idea)) ?? idea)
  const all = [...new Set([...ideas, ...rules, ...own])]
  const on = picked ?? [...new Set([...rules, ...(before ? [] : ideas)])]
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
      await saveRules(next.slice(0, MAX_RULES))
      if (quiet !== undefined && quiet !== !!quietNow) await saveBot({ systemBot: { quietHours: quiet ? QUIET : null } })
      await saveSetup({ completed: ['soul'] })
      onDone()
    } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-2.5">
      {all.map((rule, i) => {
        const { title, detail } = parseRule(rule)
        return (
          <View key={rule} className="gap-1">
            <Pick on={on.includes(rule)} onPress={() => setPicked(toggle(on, rule))} title={title} testID={`rule-${i}`} />
            {!!detail && (
              <Pressable onPress={() => setOpen(open === rule ? null : rule)} accessibilityRole="button" aria-expanded={open === rule} className="self-start px-1 py-0.5" testID={`rule-more-${i}`}>
                <Text className="text-xs text-muted-foreground underline">{open === rule ? t('Weniger') : t('Was Ace dazu genau liest')}</Text>
              </Pressable>
            )}
            {open === rule && <Text className="px-1 pb-1 text-sm text-muted-foreground" testID={`rule-detail-${i}`}>{detail}</Text>}
          </View>
        )
      })}
      {quietNow !== undefined && <Pick on={quiet ?? !!quietNow} onPress={() => setQuiet(!(quiet ?? !!quietNow))} title={t('Keine Meldungen von {name} zwischen {from} und {to} Uhr', { name: 'Ace', ...(quietNow ?? QUIET) })} testID="rule-quiet" />}
      <View className="flex-row gap-2">
        <Input className="min-w-0 flex-1" value={text} onChangeText={setText} onSubmitEditing={add} maxLength={300} placeholder={t('Eigene Regel, ein Satz')} accessibilityLabel={t('Eigene Regel, ein Satz')} testID="rule-new" />
        <Button variant="outline" disabled={!typed} onPress={add} testID="rule-add"><Icon as={Plus} size={15} /><Text>{t('Hinzufügen')}</Text></Button>
      </View>
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('So machen wir es')} busy={busy} onPress={save} onLater={onLater} />
    </View>
  )
}

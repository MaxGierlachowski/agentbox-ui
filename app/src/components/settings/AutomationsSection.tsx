// Settings → Automations: what Ace does on a schedule. New ones are made by asking in a chat, so the
// examples open one with the text filled in.
import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import { ChevronRight, Play, Trash2 } from 'lucide-react-native'
import type { Automation, AutomationOp } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { confirm } from '@/lib/confirm'
import { LOCALE, atTime, t } from '@/lib/i18n'
import { showNewChat } from '@/lib/nav'
import { scheduleText } from '@/lib/schedule'
import { setSharedDraft } from '@/lib/share'
import { changeAutomation, loadAutomations, toast } from '@/lib/store'
import { SettingRow, SettingsGroup } from './parts'

const EXAMPLES = [
  'Fass mir jeden Werktag um 8 Uhr zusammen, was auf meinem Board offen ist und was heute wichtig ist.',
  'Such jeden Montag um 9 Uhr nach Neuigkeiten zu [Thema] und schick mir die drei wichtigsten.',
  'Prüf jede Stunde, ob [Website] erreichbar ist, und melde dich nur, wenn etwas nicht stimmt.',
]

function startWith(text: string) {
  setSharedDraft({ text, imageUri: null })
  showNewChat()
}

function state(a: Automation) {
  if (!a.active) return t('pausiert')
  return a.nextRunAt ? t('nächster Lauf {time}', { time: atTime(Date.parse(a.nextRunAt) / 1000) }) : ''
}

function Row({ item, busy, onChange }: { item: Automation; busy: boolean; onChange: (op: AutomationOp) => void }) {
  const failed = item.lastError || (item.lastStatus && item.lastStatus !== 'ok' ? item.lastStatus : '')
  const remove = async () => {
    if (await confirm(t('Automation löschen?'), t('„{name}“ läuft dann nicht mehr. Bisherige Ergebnisse bleiben.', { name: item.name }), t('Löschen'))) onChange('remove')
  }
  return (
    <SettingRow
      testID={`automation-${item.id}`}
      label={item.name}
      description={[scheduleText(item.schedule, t, LOCALE), state(item), failed && t('zuletzt fehlgeschlagen: {error}', { error: failed })].filter(Boolean).join(' · ')}
    >
      <Button variant="ghost" size="icon" disabled={busy} onPress={() => onChange('run')} accessibilityLabel={t('{name} jetzt ausführen', { name: item.name })} testID={`automation-run-${item.id}`}><Icon as={Play} size={16} tone="muted-foreground" /></Button>
      <Button variant="ghost" size="icon" disabled={busy} onPress={remove} accessibilityLabel={t('{name} löschen', { name: item.name })} testID={`automation-remove-${item.id}`}><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>
      <Switch value={item.active} disabled={busy} onValueChange={(on) => onChange(on ? 'resume' : 'pause')} testID={`automation-on-${item.id}`} />
    </SettingRow>
  )
}

export function AutomationsSection() {
  const [items, setItems] = useState<Automation[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    loadAutomations().then((r) => setItems(r.automations), (e) => setError(String(e?.message || e)))
  }, [])
  async function change(item: Automation, op: AutomationOp) {
    setBusy(item.id)
    try {
      setItems((await changeAutomation(item.id, op)).automations)
      if (op === 'run') toast(t('Läuft. Das Ergebnis kommt in die Inbox.'), 'success')
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error') }
    setBusy('')
  }
  if (error) return <Text className="text-sm text-muted-foreground">{t('Automationen nicht geladen: {error}', { error })}</Text>
  if (!items) return <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>
  return (
    <>
      {!!items.length && (
        <SettingsGroup testID="automations">
          {items.map((a) => <Row key={a.id} item={a} busy={busy === a.id} onChange={(op) => change(a, op)} />)}
        </SettingsGroup>
      )}
      <SettingsGroup title={t('Neue Automation')} description={t('Sag Ace in einem Chat, was wann passieren soll. Zum Beispiel:')} testID="automation-examples">
        {EXAMPLES.map((text) => (
          <Pressable key={text} accessibilityRole="button" onPress={() => startWith(t(text))} className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-accent web:hover:bg-accent">
            <Text className="flex-1 text-sm">{t(text)}</Text>
            <Icon as={ChevronRight} size={16} tone="muted-foreground" />
          </Pressable>
        ))}
      </SettingsGroup>
    </>
  )
}

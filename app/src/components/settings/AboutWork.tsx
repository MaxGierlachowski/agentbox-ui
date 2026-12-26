// Settings → Ace on a box: how he should work (rules and the whole instructions behind them) and who he works for.
import { useState } from 'react'
import { View } from 'react-native'
import { Clock, Languages, Plus, Trash2 } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Chip } from '@/components/setup/kit'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { loadSetup } from '@/lib/box-setup'
import { MORE_ROLES, ROLES } from '@/lib/setup-roles'
import { confirm } from '@/lib/confirm'
import { toast } from '@/lib/store'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from './parts'
import { OptionPicker } from './OptionPicker'
import { useBotName } from './SystemBotSection'

// What the box offers; a rule is saved as one sentence in English or in the owner's words.
const IDEAS = ['Antworte kurz und komm zum Punkt.', 'Erkläre Technisches in einfachen Worten.', 'Zeig mir einen kurzen Plan, bevor du etwas Größeres anfängst.', 'Frag mich, bevor du etwas änderst, verschickst, veröffentlichst oder löschst.']
const MAX_RULES = 30
// The box keeps a language by its English name.
const LANGUAGES: Record<string, string> = { English: 'Englisch', German: 'Deutsch', French: 'Französisch', Spanish: 'Spanisch', Italian: 'Italienisch', Dutch: 'Niederländisch', Polish: 'Polnisch', Portuguese: 'Portugiesisch', Japanese: 'Japanisch', Chinese: 'Chinesisch' }

function RuleRow({ text, onSave }: { text: string; onSave: (next: string) => void }) {
  const [value, setValue] = useState(text)
  const commit = () => { const next = value.trim(); if (next && next !== text) onSave(next); else setValue(text) }
  return (
    <SettingRow label={<Input value={value} onChangeText={setValue} onBlur={commit} onSubmitEditing={commit} maxLength={300} accessibilityLabel={t('Regel')} testID="work-rule" />}>
      <Button variant="ghost" size="icon" onPress={() => onSave('')} accessibilityLabel={t('Regel löschen')} testID="work-rule-delete"><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>
    </SettingRow>
  )
}

type Soul = { markdown: string; generated: boolean }

/** The whole text; rules are a part of it, so a change here can change them. */
function Instructions({ onChanged }: { onChanged: () => void }) {
  const soul = useBox<Soul>('soul/get')
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!soul.data) return <Text className="p-4 text-xs text-muted-foreground">{soul.error || t('Lädt …')}</Text>
  const value = text ?? soul.data.markdown
  const write = async (change: Promise<Soul>) => {
    setBusy(true)
    const saved = await tryBox(change)
    setBusy(false)
    if (!saved) return
    soul.setData(saved)
    setText(null)
    onChanged()
    toast(t('Gespeichert'), 'success')
  }
  const reset = async () => {
    if (await confirm(t('Anweisungen zurücksetzen?'), t('Der Text wird aus deinen Angaben neu geschrieben. Eigene Änderungen gehen dabei verloren.'), t('Zurücksetzen'))) write(boxPost('soul/regenerate', undefined, 90_000))
  }
  return (
    <View className="gap-3 p-4" testID="work-instructions">
      <Input multiline value={value} onChangeText={setText} className="h-80 py-2 font-mono text-xs" style={{ textAlignVertical: 'top' }} accessibilityLabel={t('Alle Anweisungen')} testID="work-instructions-text" />
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" onPress={() => write(boxPost('soul/save', { markdown: value }))} disabled={busy || value === soul.data.markdown} testID="work-instructions-save">{busy && <Spinner />}<Text>{t('Speichern')}</Text></Button>
        <Button size="sm" variant="ghost" onPress={reset} disabled={busy} testID="work-instructions-reset"><Text>{t('Zurücksetzen')}</Text></Button>
      </View>
    </View>
  )
}

function Rules() {
  const box = useBox<{ rules: string[] }>('soul/rules')
  const name = useBotName()
  const [text, setText] = useState('')
  const [all, setAll] = useState(false)
  if (!box.data) return null
  const { rules } = box.data
  const save = async (next: string[]) => {
    const saved = await tryBox(boxPost<{ rules: string[] }>('soul/saveRules', { rules: next.filter(Boolean) }))
    if (saved) box.setData(saved)
    return !!saved
  }
  const add = async () => { if (text.trim() && await save([...new Set([...rules, text.trim()])])) setText('') }
  const ideas = IDEAS.map((idea) => t(idea)).filter((idea) => !rules.includes(idea))
  const full = rules.length >= MAX_RULES
  return (
    <SettingsGroup title={t('Deine Regeln für {name}', { name })} description={t('Gilt für alles, was {name} tut. Ein Satz pro Regel.', { name })} testID="work-rules">
      {rules.map((rule, i) => <RuleRow key={rule} text={rule} onSave={(next) => save(rules.map((r, j) => (j === i ? next : r)))} />)}
      {!full && (
        <SettingRow label={<Input value={text} onChangeText={setText} onSubmitEditing={add} maxLength={300} placeholder={t('z. B. „Schreib Mails immer per Du“')} accessibilityLabel={t('Neue Regel')} testID="work-rule-new" />}>
          <Button variant="outline" size="sm" onPress={add} disabled={!text.trim()} testID="work-rule-add"><Icon as={Plus} size={14} /><Text>{t('Hinzufügen')}</Text></Button>
        </SettingRow>
      )}
      {!full && ideas.length > 0 && (
        <View className="flex-row flex-wrap gap-2 px-4 py-3" testID="work-rule-ideas">
          {ideas.map((idea) => <Button key={idea} variant="outline" size="sm" className="h-auto min-h-8 max-w-full shrink py-1" onPress={() => save([...rules, idea])}><Icon as={Plus} size={14} /><Text className="shrink">{idea}</Text></Button>)}
        </View>
      )}
      <SettingRow label={t('Alle Anweisungen')} description={t('Der ganze Text, nach dem {name} arbeitet. Für alle, die es genau wissen wollen.', { name })}>
        <Button variant="outline" size="sm" onPress={() => setAll(!all)} testID="work-instructions-open"><Text>{all ? t('Schließen') : t('Öffnen')}</Text></Button>
      </SettingRow>
      {all && <Instructions onChanged={box.reload} />}
    </SettingsGroup>
  )
}

type You = { name?: string; roles: string[]; about: string; language: string; timezone: string }

const WORK = [...ROLES, ...MORE_ROLES].map(({ id, label }) => ({ id: id as string, label: `${label}@@role` })).concat({ id: 'custom', label: 'Etwas anderes' })

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
function zones(current: string) {
  const { supportedValuesOf } = Intl as { supportedValuesOf?: (key: string) => string[] }
  return [...new Set([current, deviceZone(), ...(supportedValuesOf?.('timeZone') ?? [])])].filter(Boolean).map((id) => ({ id, name: id.replaceAll('_', ' ') }))
}
const languages = (current: string) => [...new Set([current, ...Object.keys(LANGUAGES)])].filter(Boolean).map((id) => ({ id, name: t(LANGUAGES[id] ?? id) }))

function AboutYou() {
  const box = useBox<You>('onboarding/get')
  const bot = useBotName()
  const [draft, setDraft] = useState<Partial<You>>({})
  if (!box.data) return null
  const you = { ...box.data, ...draft }
  const save = async (patch: Partial<You>) => {
    const saved = await tryBox(boxPost<You>('onboarding/save', patch))
    // A click on a role that did not get through is taken back; typed text stays to try again.
    if (!saved) { setDraft(({ roles: _, ...typed }) => typed); return }
    box.setData(saved)
    // Whatever changed while this was on its way stays and is saved next.
    setDraft((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => (typeof value === 'string' ? value.trim() : value) !== patch[key as keyof You])))
    toast(t('Gespeichert'), 'success')
    // The cards and the suggestions follow the answers.
    loadSetup()
  }
  const toggle = (id: string) => {
    const roles = you.roles.includes(id) ? you.roles.filter((r) => r !== id) : [...you.roles, id]
    setDraft({ ...draft, roles })
    save({ roles })
  }
  const commit = (key: 'name' | 'about') => { if (draft[key] !== undefined && draft[key].trim() !== box.data![key]) save({ [key]: draft[key].trim() }) }
  return (
    <SettingsGroup title={t('Über dich')} description={t('Damit {name} weiß, für wen er arbeitet.', { name: bot })} testID="work-you">
      {/* Boxes before rc.15 keep no name. */}
      {you.name !== undefined && (
        <SettingRow label={t('Dein Name')} stack>
          <Input value={you.name} onChangeText={(name) => setDraft({ ...draft, name })} onBlur={() => commit('name')} onSubmitEditing={() => commit('name')} maxLength={80} placeholder={t('Wie soll {name} dich nennen?', { name: bot })} className="web:md:w-60" testID="you-name" />
        </SettingRow>
      )}
      <View className="gap-2 px-4 py-3">
        <Text className="text-sm font-medium">{t('Wofür du {name} nutzt', { name: bot })}</Text>
        <View className="flex-row flex-wrap gap-2" role="group" accessibilityLabel={t('Wofür du {name} nutzt', { name: bot })} testID="you-roles">
          {WORK.map(({ id, label }) => <Chip key={id} multi on={you.roles.includes(id)} label={t(label)} onPress={() => toggle(id)} testID={`you-role-${id}`} />)}
        </View>
      </View>
      <View className="gap-2 px-4 py-3">
        <Text className="text-sm font-medium">{t('Was du machst')}</Text>
        <Input multiline value={you.about} onChangeText={(about) => setDraft({ ...draft, about })} onBlur={() => commit('about')} placeholder={t('z. B. „Ich leite eine kleine Webagentur und betreue zwölf Kunden.“')} className="min-h-20 py-2" style={{ textAlignVertical: 'top' }} accessibilityLabel={t('Was du machst')} testID="you-about" />
      </View>
      <SettingRow label={t('Sprache')} description={t('In dieser Sprache antwortet {name}', { name: bot })}>
        <OptionPicker label={t('Sprache')} options={languages(you.language)} value={you.language} onChange={(language) => save({ language })} icon={Languages} testID="you-language" />
      </SettingRow>
      <SettingRow label={t('Zeitzone')} description={t('Für Termine und alles, was zu festen Zeiten läuft')}>
        <OptionPicker label={t('Zeitzone')} options={zones(you.timezone)} value={you.timezone} onChange={(timezone) => save({ timezone })} icon={Clock} testID="you-timezone" />
      </SettingRow>
    </SettingsGroup>
  )
}

export function AboutWork() {
  return <><Rules /><AboutYou /></>
}

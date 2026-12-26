// Settings → Agents on a box: specialists the owner's AI suggests from what they do; one tap creates one.
import { useState } from 'react'
import { View } from 'react-native'
import { Sparkles } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from './parts'

/** Skills, tools and routines of a draft go back to the box as they came. */
type Draft = { slug: string; name: string; purpose: string; soul: string }

function DraftCard({ draft, onCreated, onDrop }: { draft: Draft; onCreated: () => void; onDrop: () => void }) {
  const [value, setValue] = useState(draft)
  const [own, setOwn] = useState(false)
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    const created = await tryBox(boxPost('profiles/create', value, 120_000))
    setBusy(false)
    if (created) onCreated()
  }
  return (
    <View className="gap-2 p-4" testID={`agent-idea-${draft.slug}`}>
      <Input value={value.name} onChangeText={(name) => setValue({ ...value, name })} accessibilityLabel={t('Name')} testID="agent-idea-name" />
      <Input multiline value={value.purpose} onChangeText={(purpose) => setValue({ ...value, purpose })} className="min-h-16 py-2" style={{ textAlignVertical: 'top' }} accessibilityLabel={t('Aufgabe@@agent')} />
      {own && <Input multiline value={value.soul} onChangeText={(soul) => setValue({ ...value, soul })} className="min-h-32 py-2" style={{ textAlignVertical: 'top' }} placeholder={t('Leer lassen: Dann entstehen die Anweisungen aus Name und Aufgabe.')} accessibilityLabel={t('Eigene Anweisungen')} />}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" onPress={create} disabled={busy || !value.name.trim()} testID="agent-idea-create">{busy && <Spinner />}<Text>{t('Anlegen')}</Text></Button>
        <Button size="sm" variant="ghost" onPress={onDrop} disabled={busy}><Text>{t('Nicht nötig')}</Text></Button>
        {!own && <Button size="sm" variant="ghost" onPress={() => setOwn(true)}><Text>{t('Eigene Anweisungen')}</Text></Button>}
      </View>
    </View>
  )
}

export function AgentIdeas({ onCreated }: { onCreated: () => void }) {
  const known = useBox<{ slug: string }[]>('profiles/list')
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const [busy, setBusy] = useState(false)
  if (!known.data) return null
  const suggest = async () => {
    setBusy(true)
    const answer = await tryBox(boxPost<{ profiles: Draft[] }>('profiles/draft', undefined, 120_000))
    setBusy(false)
    if (answer) setDrafts(answer.profiles.filter((d) => !known.data!.some((p) => p.slug === d.slug)))
  }
  const drop = (slug: string) => setDrafts((list) => list!.filter((d) => d.slug !== slug))
  return (
    <SettingsGroup title={t('Vorschläge')} testID="agent-ideas">
      <SettingRow label={t('Weitere Assistenten vorschlagen')} description={busy ? t('Deine KI überlegt, das dauert bis zu einer Minute …') : drafts?.length === 0 ? t('Gerade gibt es keine neuen Vorschläge.') : t('Spezialisten neben Ace, passend zu dem, was du machst')}>
        <Button size="sm" variant="outline" onPress={suggest} disabled={busy} testID="agent-ideas-start">{busy ? <Spinner /> : <Icon as={Sparkles} size={14} />}<Text>{t('Vorschlagen')}</Text></Button>
      </SettingRow>
      {drafts?.map((d) => <DraftCard key={d.slug} draft={d} onDrop={() => drop(d.slug)} onCreated={() => { drop(d.slug); known.reload(); onCreated() }} />)}
    </SettingsGroup>
  )
}

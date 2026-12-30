// Settings → Team → Connected boxes → one of them: what Ace may answer it himself, whose it is, and disconnecting.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Check, Info, User, X } from 'lucide-react-native'
import { can } from '@shared/rights'
import { FACT_LIMITS, type ReleasedFact } from '@shared/boxes'
import { PEER_LIMITS } from '@shared/peer'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { useBox } from '@/lib/box-api'
import { boxChats, boxLinks, type BoxLink } from '@/lib/boxes'
import { deviceDate } from '@/lib/devices'
import { t } from '@/lib/i18n'
import { useCan, useMe } from '@/lib/me'
import { usePeople } from '@/lib/people'
import { toast, toastAction } from '@/lib/store'
import type { TeamPerson } from '@/lib/team'
import { isWebDesktop as D } from '@/lib/web-input'
import { OptionPicker } from '../OptionPicker'
import { SaveInput, SettingRow, SettingsGroup } from '../parts'
import { BackTo } from '../team/parts'
import { Waiting } from '../work/SetupWidget'
import { BoxBadge } from './BoxesSection'
import { problemText, tryChange, useBoxLinks, useConnectedBoxes, useMayRelease } from './data'
import { RelationChoice } from './dialogs'

function Released({ box }: { box: string }) {
  const [facts, setFacts] = useState<ReleasedFact[]>()
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => boxChats.released(box).then((all) => { setFacts(all); setError('') }, (e) => setError(problemText(e)))
  useEffect(() => { load() }, [box])
  if (!facts) return <Waiting error={error} reload={load} />

  const release = async () => {
    const value = text.trim()
    if (!value || busy) return
    setBusy(true)
    if (await tryChange(boxChats.release(box, value))) { setText(''); toast(t('Freigegeben. Ace darf das jetzt selbst beantworten.'), 'success'); await load() }
    setBusy(false)
  }
  const takeBack = async (fact: ReleasedFact) => {
    if (!await tryChange(boxChats.takeBack(box, fact.id))) return
    load()
    toastAction(t('Zurückgenommen. Ace fragt dich wieder.'), 'info', { label: t('Rückgängig'), run: async () => { await tryChange(boxChats.release(box, fact.text)); load() } })
  }
  return (
    <SettingsGroup title={t('Was Ace selbst beantworten darf')} description={t('Alles andere kommt zuerst zu dir. Entscheidungen immer.')} testID="box-released">
      {!facts.length && <Text className="px-4 py-3.5 text-dense text-muted-foreground">{t('Noch nichts. Ace fragt dich vor jeder Antwort.')}</Text>}
      {facts.map((fact) => (
        <View key={fact.id} className="min-h-12 flex-row items-center gap-3 py-1.5 pl-4 pr-2" testID={`fact-${fact.id}`}>
          <Icon as={Check} size={16} tone="success" />
          <Text className="min-w-0 flex-1 text-dense">{fact.text}</Text>
          <Button variant="ghost" size="icon-sm" onPress={() => takeBack(fact)} accessibilityLabel={t('Zurücknehmen: {text}', { text: fact.text })}><Icon as={X} size={16} tone="muted-foreground" /></Button>
        </View>
      ))}
      {facts.length < FACT_LIMITS.facts && (
        <View className="flex-row items-center gap-2 p-2">
          <Input value={text} onChangeText={setText} onSubmitEditing={release} maxLength={FACT_LIMITS.text} className="min-w-0 flex-1" placeholder={D ? t('Zum Beispiel: Kostenstelle für IT Dienste ist 4210') : t('Kostenstelle ist 4210')} accessibilityLabel={t('Was Ace selbst beantworten darf')} testID="fact-text" />
          <Button variant="outline" onPress={release} disabled={!text.trim() || busy} testID="fact-release"><Text>{t('Freigeben@@box')}</Text></Button>
        </View>
      )}
    </SettingsGroup>
  )
}

/** Who can answer for this box. Only whoever manages the team knows everybody's rights; for the others the box checks. */
function useContacts() {
  const people = Object.values(usePeople())
  const team = useBox<TeamPerson[]>(useCan('members.manage') ? 'members/list' : null)
  return team.data ? team.data.filter((p) => p.status === 'active' && can(p, 'approvals.answer')) : people.filter((p) => !p.gone)
}

function Connection({ box, onChange }: { box: BoxLink; onChange: () => void }) {
  const me = useMe()
  const contacts = useContacts()
  const { ownName, label, relation, contact } = box.details!
  const update = async (changes: Parameters<typeof boxLinks.update>[1]) => { const ok = await tryChange(boxLinks.update(box.id, changes)); if (ok) onChange(); return ok }
  // Whoever is in charge now stays in the list, also after losing the right to answer.
  const people = !contact || contacts.some((p) => p.id === contact.id) ? contacts : [contact, ...contacts]
  return (
    <SettingsGroup title={t('Verbindung')} testID="box-connection">
      <SettingRow label={t('Name auf dieser Box')} stack>
        <SaveInput value={label ?? ''} optional placeholder={ownName} maxLength={PEER_LIMITS.name} errorOf={problemText} className={D ? 'w-56' : undefined} testID="box-label"
          onSave={async (name) => { await boxLinks.update(box.id, { label: name || null }); onChange() }} />
      </SettingRow>
      <SettingRow label={t('Wem gehört die Box?')} stack>
        <RelationChoice value={relation} onChange={async (next) => { if (next !== relation && await update({ relation: next })) toast(next === 'own' ? t('Auf Meine Box gesetzt') : t('Auf Mein Team gesetzt'), 'success') }} />
      </SettingRow>
      {!!me && (
        <SettingRow label={t('Offene Fragen gehen an')}>
          <OptionPicker label={t('Offene Fragen gehen an')} icon={User} value={contact?.id} options={people.map((p) => ({ id: p.id, name: p.id === me.id ? t('Dich@@box') : p.name }))} onChange={(id) => update({ contact: id })} testID="box-contact" />
        </SettingRow>
      )}
      <SettingRow label={t('Neue Fragen am Tag')} description={t('Danach muss {box} bis morgen warten.', { box: box.name })}>
        <Text className="text-dense text-muted-foreground">{t('höchstens {n}', { n: PEER_LIMITS.questionsPerDay })}</Text>
      </SettingRow>
    </SettingsGroup>
  )
}

function Disconnect({ box, onChange }: { box: BoxLink; onChange: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const end = async () => {
    setBusy(true)
    if (await tryChange(boxLinks.end(box.id))) { setAsking(false); toast(t('Getrennt. Die andere Box kann nicht mehr fragen oder antworten.')); onChange() }
    setBusy(false)
  }
  return (
    <>
      <SettingsGroup>
        <SettingRow label={t('Trennen@@box')} description={t('Der Chat bleibt zum Lesen. Niemand kann mehr fragen oder antworten.')}>
          <Button size="sm" variant="ghost" onPress={() => setAsking(true)} testID="box-end"><Text className="text-destructive">{t('Trennen@@box')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
      <DeviceDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Von {box} trennen?', { box: box.name })}
        testID="box-end-dialog"
        footer={<>
          <Button variant="ghost" onPress={() => setAsking(false)}><Text>{t('Abbrechen')}</Text></Button>
          <Button variant="destructive" onPress={end} disabled={busy} testID="box-end-confirm"><Text>{t('Trennen@@box')}</Text></Button>
        </>}
      >
        <Text className="text-sm text-muted-foreground">{t('Das wirkt sofort und auf beiden Boxen. Offene Fragen werden geschlossen. Zum Verbinden brauchst du danach eine neue Einladung.')}</Text>
      </DeviceDialog>
    </>
  )
}

export function BoxPage({ id }: { id: string }) {
  const connect = useCan('boxes.connect')
  const mayRelease = useMayRelease()
  const list = useBoxLinks()
  const chat = useConnectedBoxes().find((c) => c.id === id)
  if (!list.data) return <Waiting error={list.error} reload={list.reload} />
  const box = list.data.find((b) => b.id === id && (b.state === 'active' || b.state === 'ended'))
  if (!box) return <><BackTo label={t('Verbundene Boxen')} /><Notice icon={Info} title={t('Diese Verbindung gibt es nicht mehr.')} testID="box-gone" /></>
  const person = box.details?.person ?? chat?.person
  const active = box.state === 'active'
  return (
    <>
      <BackTo label={t('Verbundene Boxen')} />
      <View className="gap-1" testID="box-head">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-lg font-semibold tracking-tight">{box.name}</Text>
          <BoxBadge box={box} />
        </View>
        {active && !!person && !!box.details && <Text className="text-sm text-muted-foreground">{t('Gehört zu {person}. Verbunden seit {date}.', { person, date: deviceDate(Date.parse(box.details.createdAt)) })}</Text>}
      </View>
      {!active && <Notice icon={Info} title={t('Diese Verbindung ist beendet. Der Chat bleibt hier zum Lesen.')} testID="box-ended" />}
      {active && mayRelease(chat) && <Released box={id} />}
      {active && connect && !!box.details && <Connection box={box} onChange={list.reload} />}
      {active && connect && <Disconnect box={box} onChange={list.reload} />}
    </>
  )
}

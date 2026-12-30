// Settings → Team → Members → one person: their role and projects, their devices, and keeping them out.
import { useState } from 'react'
import { View } from 'react-native'
import { ArrowUpRight, Copy, Info, ShieldCheck, Trash2 } from 'lucide-react-native'
import { mayManage } from '@shared/rights'
import { DEFAULT_PROJECT } from '@shared/types'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Text } from '@/components/ui/text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { boxPost, tryBox, useBox, type BoxDevice } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { relTime, t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { closeSettings } from '@/lib/nav'
import { loadMe, loadPeople } from '@/lib/people'
import { toast, useStore } from '@/lib/store'
import type { PersonChanges, TeamPerson, TeamRole } from '@/lib/team'
import { isWebDesktop as D } from '@/lib/web-input'
import { Unconfirmed } from '../BoxDevices'
import { OptionPicker } from '../OptionPicker'
import { SettingRow, SettingsGroup } from '../parts'
import { useBotName } from '../SystemBotSection'
import { Waiting } from '../work/SetupWidget'
import { seenText } from './MembersSection'
import { BackTo, needsTrust, ProjectsChoice, RightsForm, roleHint, rolesToGive, trustText } from './parts'
import { roleLabel, roleOf } from './texts'

type ResetLink = { link: string; lanLink?: string | null; expiresAt: string }
type Edit = 'rights' | 'projects' | null

function Head({ person }: { person: TeamPerson }) {
  const login = [person.email, person.username].filter(Boolean).join(' · ')
  return (
    <View className="flex-row items-center gap-3.5" testID="person-head">
      <PersonAvatar person={person} size={48} />
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-lg font-semibold tracking-tight">{person.name}</Text>
          {person.status === 'suspended' && <Badge variant="danger"><Text>{t('Gesperrt')}</Text></Badge>}
          {person.source === 'cloud' && <Badge variant="muted"><Text>{t('Aus deinem Agentbox Team')}</Text></Badge>}
        </View>
        <Text className="text-sm text-muted-foreground" selectable>{[login, seenText(person.lastSeenAt)].filter(Boolean).join(' · ')}</Text>
      </View>
    </View>
  )
}

function useProjectNames(ids: string[] | null) {
  const projects = useStore((s) => s.places?.projects) ?? []
  if (!ids) return t('Alle, auch spätere')
  return projects.filter((p) => ids.includes(p.id)).map((p) => (p.id === DEFAULT_PROJECT ? t('Standard') : p.name)).join(', ') || t('Keine')
}

/** The devices that are signed in as this person. */
function PersonDevices({ person, onChange }: { person: TeamPerson; onChange: () => void }) {
  const list = useBox<BoxDevice[]>('devices/list', { person: person.id })
  const remove = async (d: BoxDevice) => {
    if (!await confirm(t('„{name}“ entfernen?', { name: d.name }), t('{name} ist auf diesem Gerät sofort abgemeldet und kann sich dort neu anmelden.', { name: person.name }), t('Entfernen'))) return
    await tryBox(boxPost('devices/revoke', { id: d.id }))
    list.reload(); onChange()
  }
  if (!list.data?.length) return null
  return (
    <SettingsGroup title={t('Geräte')} testID="person-devices">
      {list.data.map((d) => (
        <SettingRow key={d.id} label={d.name} description={d.lastSeenAt ? t('zuletzt {when}', { when: relTime(Date.parse(d.lastSeenAt) / 1000) }) : t('noch nie benutzt')} testID={`person-device-${d.id}`}>
          <Unconfirmed device={d} />
          <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => remove(d)} accessibilityLabel={t('„{name}“ entfernen', { name: d.name })}><Icon as={Trash2} size={16} tone="destructive" /></Button>
        </SettingRow>
      ))}
    </SettingsGroup>
  )
}

export function PersonPage({ id }: { id: string }) {
  const me = useMe()!
  const bot = useBotName()
  const people = useBox<TeamPerson[]>('members/list')
  const roles = useBox<TeamRole[]>('members/roles')
  const [edit, setEdit] = useState<Edit>(null)
  const [projects, setProjects] = useState<string[] | null>(null)
  const [reset, setReset] = useState<ResetLink | null>(null)
  const person = people.data?.find((p) => p.id === id)
  const projectNames = useProjectNames(person?.projects ?? null)
  if (!people.data || !roles.data) return <Waiting error={people.error ?? roles.error} reload={() => { people.reload(); roles.reload() }} />
  if (!person) return <><BackTo label={t('Mitglieder')} /><Notice icon={Info} title={t('Diese Person ist nicht mehr im Team.')} testID="person-gone" /></>

  const manage = mayManage(me, person)
  const name = person.name
  const reload = () => { people.reload(); loadMe().then(loadPeople) }
  /** True when the box took it. */
  const run = async (route: string, input: object) => {
    const done = await tryBox(boxPost(`members/${route}`, input).then(() => true))
    if (done) reload()
    return !!done
  }
  const update = (changes: Omit<PersonChanges, 'id'>) => run('update', { id, ...changes })

  if (edit === 'rights') {
    return (
      <>
        <Head person={person} />
        <Text className="text-sm text-muted-foreground">{t('Diese Rechte gelten nur für {name}. Die Rolle bleibt für alle anderen, wie sie ist.', { name })}</Text>
        <RightsForm saved={person.rights} onSave={async (rights) => { if (await update({ rights })) setEdit(null) }} onCancel={() => setEdit(null)} />
      </>
    )
  }

  const offered = rolesToGive(me, roles.data)
  const pickRole = async (role: string) => {
    const next = roles.data!.find((r) => r.id === role)!
    if (needsTrust(next.rights) && !needsTrust(person.rights) && !await confirm(t('{name} wird {role}', { name, role: roleLabel(role, next.name) }), trustText(bot), t('Rolle geben'))) return
    await update({ role })
  }
  const suspend = async () => {
    const on = person.status === 'active'
    if (on && !await confirm(t('{name} sperren?', { name }), t('{name} ist sofort überall abgemeldet und kommt nicht mehr hinein, bis du die Sperre aufhebst. Karten und Nachrichten bleiben.', { name }), t('Sperren'))) return
    await run('suspend', { id, suspended: on })
  }
  const remove = async () => {
    if (!await confirm(t('{name} entfernen?', { name }), t('{name} ist sofort überall abgemeldet. Karten und Nachrichten bleiben, mit dem Namen. Zurück geht es nur mit einer neuen Einladung.', { name }), t('Entfernen'))) return
    if (await run('remove', { id })) { toast(t('{name} ist entfernt', { name }), 'success'); closeSettings() }
  }
  const transfer = async () => {
    if (!await confirm(t('Besitz an {name} übergeben?', { name }), t('{name} darf danach alles. Du wirst Admin und kannst das nicht selbst rückgängig machen.', { name }), t('Übergeben'))) return
    if (await run('transfer', { id })) toast(t('{name} ist jetzt Besitzer', { name }), 'success')
  }
  const resetPassword = async () => setReset(await tryBox(boxPost<ResetLink>('members/resetLink', { id })) ?? null)

  return (
    <>
      <BackTo label={t('Mitglieder')} />
      <Head person={person} />
      {!manage && <Notice icon={Info} title={person.role === 'owner' ? t('{name} ist Besitzer dieser Box. Das ändert nur {name} selbst.', { name }) : t('{name} darf mehr als du. Deshalb kannst du hier nichts ändern.', { name })} testID="person-fixed" />}
      <SettingsGroup title={t('Was {name} darf', { name })} testID="person-rights">
        <SettingRow label={t('Rolle')} description={roleHint(roles.data.find((r) => r.id === person.role)!)} testID="person-role-row">
          {manage && !person.adjusted
            ? <OptionPicker label={t('Rolle')} icon={ShieldCheck} value={person.role} options={offered.map((r) => ({ id: r.id, name: roleLabel(r.id, r.name), hint: roleHint(r) }))} onChange={pickRole} testID="person-role" />
            : <Text className="text-dense text-muted-foreground" testID="person-role-text">{roleOf(person)}</Text>}
        </SettingRow>
        {manage && (
          <SettingRow label={t('Eigene Rechte')} description={person.adjusted ? t('{name} hat andere Rechte als die Rolle.', { name }) : t('Einzelne Rechte nur für {name} ändern', { name })} stack>
            <View className="flex-row gap-2">
              {person.adjusted && <Button size="sm" variant="ghost" onPress={() => update({ rights: null })} testID="person-rights-reset"><Text>{t('Wieder wie die Rolle')}</Text></Button>}
              <Button size="sm" variant="outline" onPress={() => setEdit('rights')} testID="person-rights-open"><Text>{t('Anpassen')}</Text></Button>
            </View>
          </SettingRow>
        )}
        <SettingRow label={t('Projekte')} description={projectNames}>
          {manage && edit !== 'projects' && <Button size="sm" variant="outline" onPress={() => { setProjects(person.projects); setEdit('projects') }} testID="person-projects-open"><Text>{t('Ändern')}</Text></Button>}
        </SettingRow>
        {edit === 'projects' && (
          <View className="gap-3 p-4" testID="person-projects">
            <ProjectsChoice value={projects} onChange={setProjects} />
            <View className="flex-row gap-2">
              <Button size="sm" disabled={projects?.length === 0} onPress={async () => { if (await update({ projects })) setEdit(null) }} testID="person-projects-save"><Text>{t('Speichern')}</Text></Button>
              <Button size="sm" variant="outline" onPress={() => setEdit(null)}><Text>{t('Abbrechen')}</Text></Button>
            </View>
          </View>
        )}
        {manage && person.source === 'cloud' && person.setHere && (
          <SettingRow label={t('Rechte hier festgelegt')} description={t('Ändert sich die Rolle in deinem Agentbox Team, bleibt es hier trotzdem so.')} stack>
            <Button size="sm" variant="outline" className="self-start" onPress={() => update({ asInCloud: true })} testID="person-as-in-cloud"><Text>{t('Wieder wie im Team')}</Text></Button>
          </SettingRow>
        )}
      </SettingsGroup>
      {manage && <PersonDevices person={person} onChange={reload} />}
      {(manage || me.role === 'owner') && (
        <SettingsGroup title={t('Zugang')} testID="person-access">
          {manage && (
            <SettingRow label={t('Passwort vergessen')} description={t('Erstellt einen Link, mit dem {name} ein neues Passwort setzt. Er gilt eine Stunde.', { name })}>
              <Button size="sm" variant="outline" onPress={resetPassword} testID="person-reset"><Text>{t('Link erstellen')}</Text></Button>
            </SettingRow>
          )}
          {me.role === 'owner' && !me.team.cloud && person.status === 'active' && (
            <SettingRow label={t('Besitz übergeben')} description={t('{name} wird Besitzer, du wirst Admin.', { name })}>
              <Button size="sm" variant="outline" onPress={transfer} testID="person-transfer"><Text>{t('Übergeben')}</Text></Button>
            </SettingRow>
          )}
          {manage && (
            <SettingRow label={person.status === 'active' ? t('Sperren') : t('Gesperrt')} description={person.status === 'active' ? t('Kommt nicht mehr hinein, bleibt aber im Team') : t('Kommt gerade nicht hinein')}>
              <Button size="sm" variant="outline" onPress={suspend} testID="person-suspend"><Text>{person.status === 'active' ? t('Sperren') : t('Sperre aufheben')}</Text></Button>
            </SettingRow>
          )}
          {manage && (person.source === 'box' ? (
            <SettingRow label={t('Aus dem Team entfernen')} description={t('Der Name bleibt an Karten und Nachrichten stehen.')}>
              <Button size="sm" variant="destructive" onPress={remove} testID="person-remove"><Text>{t('Entfernen')}</Text></Button>
            </SettingRow>
          ) : (
            <SettingRow label={t('Aus dem Team entfernen')} description={t('{name} kommt aus deinem Agentbox Team. Nimm dort den Zugriff auf diese Box weg.', { name })}>
              {me.team.cloud && <Button size="sm" variant="outline" accessibilityRole="link" onPress={() => openExternal(me.team.cloud!.access)} testID="person-cloud"><Text>{t('Zugriff verwalten')}</Text><Icon as={ArrowUpRight} size={14} /></Button>}
            </SettingRow>
          ))}
        </SettingsGroup>
      )}
      <DeviceDialog open={!!reset} onClose={() => setReset(null)} title={t('Neues Passwort für {name}', { name })} testID="reset-dialog">
        <Text className="text-sm">{t('Schick {name} diesen Link. Er gilt eine Stunde und nur einmal.', { name })}</Text>
        {reset && <Text className="rounded-md bg-muted px-3 py-2 font-mono text-xs" selectable testID="reset-link">{reset.link}</Text>}
        <Button className="self-start" onPress={() => reset && copyText(reset.link)} testID="reset-copy"><Icon as={Copy} size={16} tone="primary-foreground" /><Text>{t('Link kopieren')}</Text></Button>
        {!!reset?.lanLink && <Button variant="outline" className="self-start" onPress={() => copyText(reset.lanLink!)} testID="reset-copy-lan"><Icon as={Copy} size={16} /><Text>{t('Link fürs Heimnetz kopieren')}</Text></Button>}
      </DeviceDialog>
    </>
  )
}

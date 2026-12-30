// Settings → Team → Members: who may use this box, who is invited, and how invitations can go out as a mail.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowUpRight, ChevronRight, UserPlus } from 'lucide-react-native'
import { PersonAvatar } from '@/components/people/PersonAvatar'
import { Text } from '@/components/ui/text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { boxPost, errorText, tryBox, useBox } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { deviceDate } from '@/lib/devices'
import { relTime, t } from '@/lib/i18n'
import { useMe, type Me } from '@/lib/me'
import { showSettings } from '@/lib/nav'
import { loadMe, loadPeople } from '@/lib/people'
import type { Invite, InviteLink, MailState, TeamPerson, TeamRole } from '@/lib/team'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SaveInput, SettingRow, SettingsGroup } from '../parts'
import { Waiting } from '../work/SetupWidget'
import { InviteDialog } from './InviteDialog'
import { MailGroup } from './MailGroup'
import { roleOf } from './texts'

export const seenText = (at: string | null) => (at ? t('zuletzt aktiv: {when}', { when: relTime(Date.parse(at) / 1000) }) : t('noch nie hier'))

export function PersonRow({ person, self }: { person: TeamPerson; self: boolean }) {
  return (
    <Pressable onPress={() => (self ? showSettings('profile') : showSettings('members', person.id))} accessibilityRole="button" testID={`member-${person.id}`}
      className={cn('flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50', D ? 'min-h-14' : 'min-h-16')}>
      <PersonAvatar person={person} size={32} />
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{person.name}</Text>
          {self && <Badge variant="info" size="sm"><Text>{t('Du')}</Text></Badge>}
          {person.status === 'suspended' && <Badge variant="danger" size="sm"><Text>{t('Gesperrt')}</Text></Badge>}
        </View>
        <Text className="text-xs text-muted-foreground">{`${roleOf(person)} · ${seenText(person.lastSeenAt)}`}</Text>
      </View>
      <Icon as={ChevronRight} size={16} tone="muted-foreground" />
    </Pressable>
  )
}

/** A hosted box: who has access comes from the owner's Agentbox account. */
function CloudRow({ cloud }: { cloud: NonNullable<Me['team']['cloud']> }) {
  return (
    <SettingRow label={t('Verbunden mit deinem Agentbox Team')} description={t('Wer dort Zugriff auf diese Box hat, ist hier automatisch dabei. Was jemand darf, legst du hier fest.')} testID="team-cloud">
      <Button size="sm" variant="outline" accessibilityRole="link" onPress={() => openExternal(cloud.access)}><Text>{t('Zugriff verwalten')}</Text><Icon as={ArrowUpRight} size={14} /></Button>
    </SettingRow>
  )
}

export function MembersSection() {
  const me = useMe()!
  const people = useBox<TeamPerson[]>('members/list')
  const invites = useBox<Invite[]>('members/invites')
  const roles = useBox<TeamRole[]>('members/roles')
  const mail = useBox<MailState | null>('members/mail')
  const [dialog, setDialog] = useState<{ link: InviteLink | null } | null>(null)
  const hosted = !!me.team.cloud
  // The Cloud's team as it is now, not as of its last report.
  useEffect(() => { if (hosted) boxPost<TeamPerson[]>('members/sync').then(people.setData, () => {}) }, [hosted])
  // Somebody has joined or left: names and the settings for several people follow without a restart.
  const count = people.data?.length
  useEffect(() => { if (count) loadMe().then(loadPeople) }, [count])
  if (!people.data || !invites.data || !roles.data || mail.data === undefined) {
    return <Waiting error={people.error ?? invites.error ?? roles.error ?? mail.error} reload={() => { people.reload(); invites.reload(); roles.reload(); mail.reload() }} />
  }
  const renew = async (i: Invite) => {
    const link = await tryBox(boxPost<InviteLink>('members/inviteRenew', { id: i.id }))
    if (link) { setDialog({ link }); invites.reload() }
  }
  const revoke = async (i: Invite) => {
    if (!await confirm(t('Einladung zurückziehen?'), t('Der Link für {name} geht danach nicht mehr.', { name: i.name }), t('Zurückziehen'))) return
    await tryBox(boxPost('members/inviteRevoke', { id: i.id }))
    invites.reload()
  }
  const sorted = [...people.data].sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || a.name.localeCompare(b.name))
  return (
    <>
      <SettingsGroup>
        <SettingRow label={t('Name des Teams')} description={t('Steht in Einladungen')} stack>
          <SaveInput value={me.team.name} onSave={async (name) => { await boxPost('members/saveTeam', { name }); await loadMe() }} errorOf={errorText} className={D ? 'w-56' : undefined} testID="team-name" />
        </SettingRow>
        {me.team.cloud && <CloudRow cloud={me.team.cloud} />}
      </SettingsGroup>
      <SettingsGroup title={t('Mitglieder · {n}', { n: sorted.length })} testID="members">
        <SettingRow label={t('Person einladen')} description={hosted ? t('Auch Leute, die kein Agentbox Konto haben. Mit einem Link oder QR Code.') : t('Mit einem Link oder QR Code')}>
          <Button size="sm" onPress={() => setDialog({ link: null })} testID="invite-open"><Icon as={UserPlus} size={16} tone="primary-foreground" /><Text>{t('Einladen')}</Text></Button>
        </SettingRow>
        {sorted.map((p) => <PersonRow key={p.id} person={p} self={p.id === me.id} />)}
      </SettingsGroup>
      {invites.data.length > 0 && (
        <SettingsGroup title={t('Offene Einladungen')} testID="invites">
          {invites.data.map((i) => (
            <SettingRow
              key={i.id}
              label={i.name}
              description={`${roleOf(i)} · ${i.expired ? t('abgelaufen am {date}', { date: deviceDate(Date.parse(i.expiresAt)) }) : t('gilt bis {date}', { date: deviceDate(Date.parse(i.expiresAt)) })} · ${t('von {name}', { name: i.invitedBy })}`}
              stack
              testID={`invite-${i.id}`}
            >
              <View className="flex-row gap-2">
                <Button size="sm" variant="outline" onPress={() => renew(i)} accessibilityLabel={t('Neuer Link für {name}', { name: i.name })} testID={`invite-renew-${i.id}`}><Text>{t('Neuer Link')}</Text></Button>
                <Button size="sm" variant="ghost" onPress={() => revoke(i)} accessibilityLabel={t('Einladung für {name} zurückziehen', { name: i.name })} testID={`invite-revoke-${i.id}`}><Text className="text-destructive">{t('Zurückziehen')}</Text></Button>
              </View>
            </SettingRow>
          ))}
        </SettingsGroup>
      )}
      <MailGroup saved={mail.data} onSaved={mail.setData} me={me} />
      <InviteDialog open={!!dialog} link={dialog?.link ?? null} roles={roles.data} team={me.team.name} mailServer={!!mail.data} onClose={() => setDialog(null)} onChange={() => { invites.reload(); roles.reload(); loadPeople() }} />
    </>
  )
}

// Inviting somebody: a name and a role, then the link as a QR code, to copy, to share or as a mail. The box shows a
// link only once, a later one is a new one.
import { useEffect, useState } from 'react'
import { Platform, Share, View } from 'react-native'
import { Copy, Mail, Share2 } from 'lucide-react-native'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { QrCode } from '@/components/devices/QrCode'
import { qr } from '@/components/setup/StepPhone'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { boxPost, errorText, tryBox } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { openExternal } from '@/lib/desktop'
import { deviceDate } from '@/lib/devices'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { toast } from '@/lib/store'
import type { InviteLink, TeamRole } from '@/lib/team'
import { ProjectsChoice, RoleChoice, rolesToGive, TrustNote } from './parts'

const canShare = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && !!navigator.share)
const isMail = (text: string) => /^\S+@\S+\.\S+$/.test(text)

function Field({ label, note, ...props }: { label: string; note?: string } & React.ComponentProps<typeof Input>) {
  return (
    <View className="gap-1.5">
      <Text className="text-dense font-medium">{label}</Text>
      <Input accessibilityLabel={label} {...props} />
      {!!note && <Text className="text-xs text-muted-foreground">{note}</Text>}
    </View>
  )
}

function InviteForm({ roles, onDone }: { roles: TeamRole[]; onDone: (link: InviteLink) => void }) {
  const me = useMe()!
  const offered = rolesToGive(me, roles)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState(offered.some((r) => r.id === 'member') ? 'member' : offered[0]?.id ?? '')
  const [projects, setProjects] = useState<string[] | null>(me.projects)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mail = email.trim()
  const ready = !!name.trim() && !!role && (!mail || isMail(mail)) && projects?.length !== 0 && !busy
  const invite = async () => {
    if (!ready) return
    setBusy(true); setError('')
    try { onDone(await boxPost<InviteLink>('members/invite', { name: name.trim(), ...(mail ? { email: mail } : {}), role, projects })) } catch (e) { setError(errorText(e)) }
    setBusy(false)
  }
  return (
    <>
      <Field label={t('Name')} value={name} onChangeText={setName} onSubmitEditing={invite} maxLength={60} autoFocus autoComplete="off" testID="invite-name" />
      <Field label={t('Mail (freiwillig)')} value={email} onChangeText={setEmail} onSubmitEditing={invite} maxLength={200} inputMode="email" autoCapitalize="none" autoComplete="off" note={t('Nur nötig, wenn du den Link per Mail schicken willst.')} testID="invite-email" />
      <View className="gap-1.5"><Text className="text-dense font-medium">{t('Rolle')}</Text><RoleChoice roles={offered} value={role} onChange={setRole} /></View>
      <TrustNote rights={offered.find((r) => r.id === role)?.rights ?? []} />
      <View className="gap-1.5"><Text className="text-dense font-medium">{t('Projekte')}</Text><ProjectsChoice value={projects} onChange={setProjects} /></View>
      {!!error && <Text className="text-sm text-destructive" accessibilityRole="alert" testID="invite-error">{error}</Text>}
      <Button onPress={invite} disabled={!ready} testID="invite-create"><Text>{t('Link erstellen')}</Text></Button>
    </>
  )
}

function InviteReady({ made, team, mailServer }: { made: InviteLink; team: string; mailServer: boolean }) {
  const { invite, link, lanLink } = made
  const [sending, setSending] = useState(false)
  const viaBox = mailServer && !!invite.email
  const mail = async () => {
    if (!viaBox) {
      const subject = t('Einladung zu {team}', { team })
      const body = t('Hallo {name},\n\nhier ist dein Zugang zu {team}. Öffne den Link auf dem Gerät, das du benutzen willst:\n\n{link}\n\nEr gilt bis {date} und nur einmal.', { name: invite.name, team, link, date: deviceDate(Date.parse(invite.expiresAt)) })
      void openExternal(`mailto:${encodeURIComponent(invite.email ?? '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`)
      return
    }
    setSending(true)
    if (await tryBox(boxPost('members/inviteSend', { id: invite.id, link }))) toast(t('Mail an {mail} ist unterwegs', { mail: invite.email! }), 'success')
    setSending(false)
  }
  return (
    <View className="gap-4" testID="invite-ready">
      <View className="flex-row flex-wrap items-center gap-5">
        <QrCode qr={qr(link)} size={176} label={t('Code für {name}', { name: invite.name })} testID="invite-qr" />
        <View className="min-w-[180px] flex-1 gap-2">
          <Text className="text-sm">{t('Lass {name} den Code mit der Handykamera scannen oder schick den Link.', { name: invite.name })}</Text>
          <Text className="text-xs text-muted-foreground">{t('Gilt bis {date}, für eine Person, einmal.', { date: deviceDate(Date.parse(invite.expiresAt)) })}</Text>
        </View>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button onPress={() => copyText(link)} testID="invite-copy"><Icon as={Copy} size={16} tone="primary-foreground" /><Text>{t('Link kopieren')}</Text></Button>
        {canShare && <Button variant="outline" onPress={() => Share.share({ message: link }).catch(() => {})} testID="invite-share"><Icon as={Share2} size={16} /><Text>{t('Teilen')}</Text></Button>}
        <Button variant="outline" onPress={mail} disabled={sending} testID="invite-mail"><Icon as={Mail} size={16} /><Text>{viaBox ? t('Per Mail senden') : t('In meinem Mailprogramm öffnen')}</Text></Button>
      </View>
      {!!lanLink && (
        <View className="gap-2 border-t border-border pt-4">
          <Text className="text-sm text-muted-foreground">{t('Seid ihr im selben Netzwerk, geht es auch direkt im Browser. Er warnt beim ersten Mal vor dem Zertifikat der Box.')}</Text>
          <Button variant="outline" size="sm" className="self-start" onPress={() => copyText(lanLink)} testID="invite-copy-lan"><Icon as={Copy} size={16} /><Text>{t('Link fürs Heimnetz kopieren')}</Text></Button>
        </View>
      )}
      <Text className="text-xs text-muted-foreground">{t('Du siehst den Link nur jetzt. Später kannst du unter Mitglieder einen neuen erstellen.')}</Text>
    </View>
  )
}

/** `link`: one that was just renewed, shown at once. */
export function InviteDialog({ open, link, roles, team, mailServer, onClose, onChange }: { open: boolean; link: InviteLink | null; roles: TeamRole[]; team: string; mailServer: boolean; onClose: () => void; onChange: () => void }) {
  const [made, setMade] = useState<InviteLink | null>(null)
  useEffect(() => { if (open) setMade(link) }, [open, link])
  return (
    <DeviceDialog open={open} onClose={onClose} title={made ? t('Einladung für {name}', { name: made.invite.name }) : t('Person einladen')} testID="invite-dialog">
      {made ? <InviteReady made={made} team={team} mailServer={mailServer} /> : <InviteForm roles={roles} onDone={(l) => { setMade(l); onChange() }} />}
    </DeviceDialog>
  )
}

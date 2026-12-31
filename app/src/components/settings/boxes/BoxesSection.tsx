// Settings → Team → Connected boxes: the boxes this one is connected with, inviting one and taking an invitation.
import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { ChevronRight, Info, Link2, QrCode } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { dropBoxLink, useHeldBoxLink } from '@/lib/box-link'
import { boxLinks, type BoxLink } from '@/lib/boxes'
import { deviceDate } from '@/lib/devices'
import { t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { showSettings } from '@/lib/nav'
import { toast, toastAction } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from '../parts'
import { Waiting } from '../work/SetupWidget'
import { relationText, tryChange, useBoxLinks, useConnectedBoxes, useMayRelease } from './data'
import { AcceptDialog, CodeDialog, InviteDialog } from './dialogs'

/** Links made since the app started, by connection: the box tells a link only once. */
const madeLinks = new Map<string, string>()

/** `id`: a connection that is being made. `link`: one that came in, empty while it is to be pasted. */
type Dialog = { id: string } | { link: string } | null

export function BoxBadge({ box }: { box: BoxLink }) {
  if (box.state === 'ended') return <Badge variant="muted" size="sm"><Text>{t('Getrennt@@box')}</Text></Badge>
  if (box.outdated) return <Badge variant="warning" size="sm"><Text>{t('Die andere Box braucht ein Update.')}</Text></Badge>
  if (box.online === false) return <Badge variant="warning" size="sm"><Text>{t('Gerade nicht erreichbar')}</Text></Badge>
  return null
}

function ConnectedRow({ box, person, open }: { box: BoxLink; person: string | null | undefined; open: boolean }) {
  return (
    <Pressable disabled={!open} onPress={() => showSettings('boxes', box.id)} accessibilityRole={open ? 'button' : 'none'} testID={`box-${box.id}`}
      className={cn('flex-row items-center gap-3 px-4 py-2.5', D ? 'min-h-14' : 'min-h-16', open && 'active:bg-accent web:hover:bg-accent/50')}>
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{box.name}</Text>
          <BoxBadge box={box} />
        </View>
        <Text className="text-xs text-muted-foreground">{[person, box.details && relationText(box.details.relation)].filter(Boolean).join(' · ')}</Text>
      </View>
      {open && <Icon as={ChevronRight} size={16} tone="muted-foreground" />}
    </Pressable>
  )
}

/** A link that is out, or a code that somebody has to compare. */
function PendingRow({ box, onOpen, onWithdraw }: { box: BoxLink; onOpen: () => void; onWithdraw: () => void }) {
  const { person: name, expiresAt } = box.details!
  const person = name ?? box.name
  if (box.state === 'invited') {
    const date = expiresAt ? deviceDate(Date.parse(expiresAt)) : ''
    const expired = !!expiresAt && Date.parse(expiresAt) < Date.now()
    return (
      <SettingRow label={t('Offene Einladung')} description={expired ? t('abgelaufen am {date}', { date }) : t('Gilt einmal, bis {date}.', { date })} stack testID={`box-${box.id}`}>
        <View className="flex-row gap-2">
          <Button size="sm" variant="ghost" onPress={onWithdraw} testID={`box-withdraw-${box.id}`}><Text>{t('Zurückziehen@@box')}</Text></Button>
          {!expired && madeLinks.has(box.id) && <Button size="sm" variant="outline" onPress={onOpen} testID={`box-show-${box.id}`}><Text>{t('Anzeigen')}</Text></Button>}
        </View>
      </SettingRow>
    )
  }
  const mine = box.state === 'confirm'
  return (
    <SettingRow label={box.name} description={mine ? t('{person} hat angenommen. Vergleich den Code.', { person }) : t('{person} muss den Code noch bestätigen.', { person })} testID={`box-${box.id}`}>
      <Button size="sm" variant={mine ? 'default' : 'outline'} onPress={onOpen} testID={`box-code-${box.id}`}><Text>{mine ? t('Bestätigen@@box') : t('Ansehen@@box')}</Text></Button>
    </SettingRow>
  )
}

export function BoxesSection() {
  const connect = useCan('boxes.connect')
  const mayRelease = useMayRelease()
  const list = useBoxLinks()
  const chats = useConnectedBoxes()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [busy, setBusy] = useState(false)
  const boxes = list.data
  const current = dialog && 'id' in dialog ? boxes?.find((b) => b.id === dialog.id) : undefined

  // Kept until its dialog closes: opening a link starts the home screen over, and this page with it.
  const held = useHeldBoxLink()
  useEffect(() => {
    if (!held) return
    if (connect) setDialog({ link: held })
    else dropBoxLink()
  }, [held])
  const leaveLink = (next: Dialog = null) => { dropBoxLink(); setDialog(next) }

  // The other side confirmed or stopped while the dialog is open.
  const before = useRef<BoxLink>(undefined)
  useEffect(() => {
    const was = before.current
    before.current = current
    if (current?.state === 'active') { setDialog(null); toast(t('Mit {box} verbunden', { box: current.name }), 'success') }
    else if (was && dialog && 'id' in dialog && dialog.id === was.id && (!current || current.state === 'ended')) { setDialog(null); toast(t('Abgebrochen. Es wurde nichts verbunden.')) }
  }, [current, dialog])

  if (!boxes) return <Waiting error={list.error} reload={list.reload} />

  const invite = async () => {
    setBusy(true)
    await tryChange(boxLinks.invite().then(async ({ box, link }) => {
      madeLinks.set(box.id, link)
      await list.reload()
      setDialog({ id: box.id })
    }))
    setBusy(false)
  }
  const withdraw = async (id: string) => {
    setDialog(null)
    if (!await tryChange(boxLinks.withdraw(id))) return
    list.reload()
    toastAction(t('Zurückgezogen. Der Link gilt nicht mehr.'), 'info', { label: t('Rückgängig'), run: async () => { await tryChange(boxLinks.restore(id)); list.reload() } })
  }
  const reject = async (id: string) => {
    setDialog(null)
    if (!await tryChange(boxLinks.reject(id))) return
    list.reload()
    toast(t('Abgebrochen. Es wurde nichts verbunden.'))
  }
  const openConnected = () => {
    leaveLink()
    const active = boxes.filter((b) => b.state === 'active')
    if (active.length === 1) showSettings('boxes', active[0].id)
  }
  const madeLink = current && madeLinks.get(current.id)

  return (
    <>
      {connect && (
        <SettingsGroup title={t('Verbinden')}>
          <SettingRow label={t('Box verbinden')} description={t('Eine weitere Box von dir oder eine aus deinem Team. Andere Firmen kommen später.')}>
            <Button size="sm" onPress={invite} disabled={busy} testID="box-connect"><Icon as={Link2} size={16} tone="primary-foreground" /><Text>{t('Verbinden')}</Text></Button>
          </SettingRow>
          <SettingRow label={t('Link einer anderen Box einfügen')} description={t('Wenn dich jemand eingeladen hat')}>
            {Platform.OS !== 'web' && <Button size="icon-sm" variant="outline" onPress={() => router.push('/scan')} accessibilityLabel={t('QR-Code scannen')} testID="box-scan"><Icon as={QrCode} size={16} /></Button>}
            <Button size="sm" variant="outline" onPress={() => setDialog({ link: '' })} testID="box-paste-open"><Text>{t('Einfügen')}</Text></Button>
          </SettingRow>
        </SettingsGroup>
      )}
      <SettingsGroup title={t('Deine Verbindungen')} testID="boxes">
        {!boxes.length && <Text className="px-4 py-3.5 text-dense text-muted-foreground" testID="boxes-empty">{t('Noch keine andere Box.')}</Text>}
        {boxes.map((box) => {
          if (box.state !== 'active' && box.state !== 'ended') return <PendingRow key={box.id} box={box} onOpen={() => setDialog({ id: box.id })} onWithdraw={() => withdraw(box.id)} />
          const chat = chats.find((c) => c.id === box.id)
          return <ConnectedRow key={box.id} box={box} person={box.details?.person ?? chat?.person} open={mayRelease(chat)} />
        })}
      </SettingsGroup>
      <Notice icon={Info} title={t('Eine Nachricht einer anderen Box ist eine Frage an Ace, nie ein Auftrag. Sie kann auf deiner Box keine Arbeit starten und keine Dateien öffnen.')} />
      {current?.state === 'invited' && madeLink && <InviteDialog link={madeLink} onWithdraw={() => withdraw(current.id)} onClose={() => setDialog(null)} />}
      {(current?.state === 'confirm' || current?.state === 'waiting') && <CodeDialog key={current.id} box={current} onReject={() => reject(current.id)} onChange={list.reload} onClose={() => setDialog(null)} />}
      {dialog && 'link' in dialog && (
        <AcceptDialog key={dialog.link} link={dialog.link} onClose={() => leaveLink()} onConnected={openConnected} onAccepted={async (box) => { await list.reload(); leaveLink({ id: box.id }) }} />
      )}
    </>
  )
}

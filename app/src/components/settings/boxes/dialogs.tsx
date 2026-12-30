// The dialogs of connecting two boxes: the link that goes out, a link that came in, and the six digits both sides compare.
import { useEffect, useState } from 'react'
import { Platform, Share, View } from 'react-native'
import { Copy, Info, Share2 } from 'lucide-react-native'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { QrCode } from '@/components/devices/QrCode'
import { qr } from '@/components/setup/StepPhone'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Segmented } from '@/components/ui/segmented'
import { Spinner } from '@/components/ui/spinner'
import { holdBoxLink } from '@/lib/box-link'
import { boxLinks, problemOf, type BoxLink, type BoxOffer, type BoxRelation } from '@/lib/boxes'
import { copyText } from '@/lib/clipboard'
import { t } from '@/lib/i18n'
import { openAccount, showSettings } from '@/lib/nav'
import { toast, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { problemText, relationText, tryChange } from './data'

const canShare = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && !!navigator.share)

export function RelationChoice({ value, onChange }: { value: BoxRelation; onChange: (relation: BoxRelation) => void }) {
  return <Segmented fit value={value} options={(['own', 'team'] as const).map((id) => ({ id, label: relationText(id), testID: `relation-${id}` }))} onChange={onChange} />
}

function WhoseBox(props: { value: BoxRelation; onChange: (relation: BoxRelation) => void }) {
  return (
    <View className={cn(D ? 'flex-row items-center justify-between gap-4' : 'gap-2')}>
      <Text className="text-dense font-medium">{t('Wem gehört die Box?')}</Text>
      <RelationChoice {...props} />
    </View>
  )
}

function Waits({ children }: { children: string }) {
  return <View className="flex-row items-center justify-center gap-2" accessibilityLiveRegion="polite"><Spinner /><Text className="text-sm text-muted-foreground">{children}</Text></View>
}

// ---------- the link that goes out ----------
export function InviteDialog({ link, onWithdraw, onClose }: { link: string; onWithdraw: () => void; onClose: () => void }) {
  return (
    <DeviceDialog
      open
      onClose={onClose}
      title={t('Box verbinden')}
      testID="box-invite"
      footer={<>
        <Button variant="ghost" onPress={onWithdraw} testID="box-invite-withdraw"><Text>{t('Link zurückziehen')}</Text></Button>
        <Button onPress={onClose} testID="box-invite-done"><Text>{t('Fertig')}</Text></Button>
      </>}
    >
      <Text className="text-sm text-muted-foreground">{t('Schick den Link an die Person mit der anderen Box oder lass sie den Code scannen. Er gilt einmal und 7 Tage lang.')}</Text>
      <View className="items-center"><QrCode qr={qr(link)} size={200} label={t('Code zum Scannen')} testID="box-invite-qr" /></View>
      <View className="flex-row items-center gap-2 rounded-lg border border-border bg-background py-1.5 pl-3 pr-1.5">
        <Text className="min-w-0 flex-1 text-dense" numberOfLines={1} testID="box-invite-link">{link}</Text>
        {canShare && <Button variant="ghost" size="icon-sm" onPress={() => Share.share({ message: link }).catch(() => {})} accessibilityLabel={t('Teilen')} testID="box-invite-share"><Icon as={Share2} size={16} /></Button>}
        <Button variant="outline" size="sm" onPress={() => copyText(link)} testID="box-invite-copy"><Icon as={Copy} size={14} /><Text>{t('Kopieren')}</Text></Button>
      </View>
      <Text className="text-xs text-muted-foreground">{t('Die andere Person braucht dafür die neueste Version der App.')}</Text>
      <Waits>{t('Wartet auf die andere Box')}</Waits>
    </DeviceDialog>
  )
}

// ---------- comparing the code ----------
/** `confirm`: somebody here decides. `waiting`: this box took the link, somebody over there decides. */
export function CodeDialog({ box, onReject, onChange, onClose }: { box: BoxLink; onReject: () => void; onChange: () => Promise<unknown>; onClose: () => void }) {
  const { person: name, code, relation: saved } = box.details!
  const person = name ?? box.name
  const [relation, setRelation] = useState(saved)
  const [busy, setBusy] = useState(false)
  const mine = box.state === 'confirm'
  const connect = async () => {
    setBusy(true)
    if (await tryChange((relation === saved ? Promise.resolve() : boxLinks.update(box.id, { relation }).then(() => {})).then(() => boxLinks.confirm(box.id)))) await onChange()
    setBusy(false)
  }
  return (
    <DeviceDialog
      open
      onClose={onClose}
      title={mine ? t('Ist das die richtige Box?') : box.name}
      testID="box-code"
      footer={<>
        <Button variant="ghost" onPress={onReject} disabled={busy} testID="box-reject"><Text>{mine ? t('Nicht diese') : t('Abbrechen')}</Text></Button>
        {mine
          ? <Button onPress={connect} disabled={busy} testID="box-confirm"><Text>{t('Verbinden')}</Text></Button>
          : <Button onPress={onClose} testID="box-code-done"><Text>{t('Fertig')}</Text></Button>}
      </>}
    >
      <Text className="text-sm text-muted-foreground">{mine ? t('{person} hat die Einladung mit {box} angenommen.', { person, box: box.name }) : t('Angenommen. {person} bestätigt den Code, dann seid ihr verbunden.', { person })}</Text>
      {!!code && (
        <View className="items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-4">
          <Text className="text-3xl font-semibold tabular-nums tracking-wider" accessibilityLabel={code.split('').join(' ')} testID="box-code-digits">{`${code.slice(0, 3)} ${code.slice(3)}`}</Text>
          <Text className="text-center text-xs text-muted-foreground">{t('{person} sieht denselben Code. Vergleicht ihn im Zweifel.', { person })}</Text>
        </View>
      )}
      {mine ? <WhoseBox value={relation} onChange={setRelation} /> : <Waits>{t('{person} muss den Code noch bestätigen.', { person })}</Waits>}
    </DeviceDialog>
  )
}

// ---------- a link that came in ----------
/** Another Agentbox of this device: often the link was opened in the account it comes from. */
function OtherBoxes({ link, onClose }: { link: string; onClose: () => void }) {
  const here = useStore((s) => s.account)
  const others = useStore((s) => s.accounts).filter((a) => a.id !== here)
  if (!others.length) return null
  const open = async (id: string) => { onClose(); await openAccount(id); holdBoxLink(link) }
  return (
    <View className="gap-2" testID="box-accept-others">
      <Text className="text-sm text-muted-foreground">{t('Oder nimm den Link mit einer deiner anderen Agentboxen an:')}</Text>
      {others.map((a) => <Button key={a.id} variant="outline" onPress={() => open(a.id)}><Text>{a.name}</Text></Button>)}
    </View>
  )
}

/** `link`: empty when it is still to be pasted. `onConnected`: this box is connected already. */
export function AcceptDialog({ link: given, onAccepted, onConnected, onClose }: { link: string; onAccepted: (box: BoxLink) => void; onConnected: () => void; onClose: () => void }) {
  const [link, setLink] = useState(given)
  const [text, setText] = useState('')
  const [offer, setOffer] = useState<BoxOffer | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [relation, setRelation] = useState<BoxRelation>('team')
  const [busy, setBusy] = useState(!!given)

  const look = async (value: string) => {
    if (!value.trim()) return
    setLink(value); setFailed(null); setBusy(true)
    try { setOffer(await boxLinks.look(value)) } catch (e) { setFailed(e) }
    setBusy(false)
  }
  useEffect(() => { if (given) look(given) }, [])
  const accept = async () => {
    setBusy(true); setFailed(null)
    try { onAccepted(await boxLinks.accept(link, relation)) } catch (e) { setFailed(e); setBusy(false) }
  }
  const decline = () => { onClose(); toast(t('Abgelehnt. Es wurde nichts verbunden.')) }

  const code = failed ? problemOf(failed) : ''
  const problem = !!failed && (
    <Notice tone="danger" icon={Info} title={problemText(failed)} testID="box-accept-problem">
      {code === 'connected' && <Button size="sm" variant="outline" className="self-start" onPress={onConnected}><Text>{t('Verbindung öffnen')}</Text></Button>}
      {code === 'update' && <Button size="sm" variant="outline" className="self-start" onPress={() => { onClose(); showSettings('about') }}><Text>{t('Zum Update')}</Text></Button>}
      {(code === 'offline' || !code) && <Button size="sm" variant="outline" className="self-start" disabled={busy} onPress={() => (offer ? accept() : look(link))} testID="box-accept-again"><Text>{t('Nochmal versuchen')}</Text></Button>}
    </Notice>
  )

  if (!offer) {
    return (
      <DeviceDialog
        open
        onClose={onClose}
        title={t('Box verbinden')}
        testID="box-accept"
        footer={given ? undefined : <Button onPress={() => look(text)} disabled={busy || !text.trim()} testID="box-paste-look"><Text>{t('Ansehen@@box')}</Text></Button>}
      >
        {!given && (
          <Input value={text} onChangeText={(v) => { setText(v); setFailed(null) }} onSubmitEditing={() => look(text)} placeholder="https://…" autoFocus autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!busy}
            accessibilityLabel={t('Link einer anderen Box einfügen')} testID="box-paste" />
        )}
        {busy && <Waits>{t('Sieht nach, von wem der Link ist …')}</Waits>}
        {problem}
        {code === 'own' && <OtherBoxes link={link} onClose={onClose} />}
      </DeviceDialog>
    )
  }
  return (
    <DeviceDialog
      open
      onClose={onClose}
      title={t('{person} möchte eine Box verbinden', { person: offer.person })}
      testID="box-accept"
      footer={<>
        <Button variant="ghost" onPress={decline} disabled={busy} testID="box-decline"><Text>{t('Ablehnen@@box')}</Text></Button>
        <Button onPress={accept} disabled={busy} testID="box-accept-connect"><Text>{t('Verbinden')}</Text></Button>
      </>}
    >
      <Text className="text-sm text-muted-foreground" testID="box-offer">{t('{box} möchte deinem Ace Fragen stellen, und deiner kann zurückfragen.', { box: offer.name })}</Text>
      <WhoseBox value={relation} onChange={setRelation} />
      <Notice icon={Info} title={t('Noch nichts freigegeben. Ace fragt dich vor jeder Antwort.')} />
      {busy && <Waits>{t('Verbindet …')}</Waits>}
      {problem}
    </DeviceDialog>
  )
}

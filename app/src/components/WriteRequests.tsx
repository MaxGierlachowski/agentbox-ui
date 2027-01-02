// An agent wants to change or create something in the owner's Gmail, Calendar or Drive: what exactly, and a yes or no.
import { useEffect, useState } from 'react'
import { AppState, Modal, View } from 'react-native'
import { Check, Plug, ShieldAlert, X } from 'lucide-react-native'
import { EntryMark } from '@/components/library/finder-parts'
import { Panel } from '@/components/library/parts'
import { BUTTON_ICON, Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useBox } from '@/lib/box-api'
import { targetName, type Target } from '@/lib/finder'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { useCarMode } from '@/lib/car-mode'
import { useCarOffline, useStore } from '@/lib/store'
import { useMe } from '@/lib/me'
import { isWebDesktop as D } from '@/lib/web-input'
import { actionLabel, answerLater, answerWrite, clearWrites, fieldLabel, loadWrites, useNextWrite, valuesOf, type WriteRequest } from '@/lib/write-requests'

const REFRESH_MS = 6000
const SIZE = D ? 'sm' : 'default'

export function WriteCard({ request }: { request: WriteRequest }) {
  const [sending, setBusy] = useState(false)
  const busy = useCarOffline() || sending
  const { data: targets } = useBox<{ id: Target; name: string }[]>('toolkit/targets')
  const target = targets?.find((x) => x.id === request.target)
  const who = target ? targetName(target) : request.target === 'ace' ? 'Ace' : t('Ein Agent')
  const answer = async (allow: boolean) => {
    haptic()
    setBusy(true)
    await answerWrite(request.id, allow)
    setBusy(false)
  }
  return (
    <View className="gap-3" testID="write-request">
      <View className="flex-row items-center gap-3">
        <EntryMark id={request.connector} icon={Plug} />
        <View className="min-w-0 flex-1">
          <Text className="font-medium">{t('{who} möchte in {name} etwas ändern', { who, name: request.name })}</Text>
          <Text className="text-sm text-muted-foreground">{actionLabel(request.tool)}</Text>
        </View>
      </View>
      <View className="gap-2 rounded-lg border border-border bg-background px-3 py-2.5" testID="write-values">
        {valuesOf(request.args).map(({ name, value }) => (
          <View key={name} className="gap-0.5">
            {!!name && <Text className="text-xs text-muted-foreground">{fieldLabel(name)}</Text>}
            <Text selectable className="text-sm">{value}</Text>
          </View>
        ))}
        {!valuesOf(request.args).length && <Text className="text-sm text-muted-foreground">{t('Ohne weitere Angaben')}</Text>}
      </View>
      <Text className="text-xs text-muted-foreground">{t('Dein Ja gilt nur für dieses eine Mal und genau diese Angaben.')}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <Button size={SIZE} disabled={busy} onPress={() => answer(true)} testID="write-allow"><Icon as={Check} size={BUTTON_ICON - 2} tone="primary-foreground" /><Text>{t('Erlauben')}</Text></Button>
        <Button size={SIZE} variant="ghost" className="ml-auto" disabled={busy} onPress={() => answer(false)} testID="write-deny"><Icon as={X} size={BUTTON_ICON - 2} tone="destructive" /><Text className="text-destructive">{t('Ablehnen')}</Text></Button>
      </View>
    </View>
  )
}

/** Keeps the questions up to date and brings a new one up; closing it leaves it under "Needs you". */
export function WriteRequestHost() {
  const car = useCarMode()
  const me = useMe()
  // They belong to no card and no project: only for whoever may answer everywhere.
  const may = !me || (me.projects === null && me.rights.includes('approvals.answer') && me.rights.includes('cards.all'))
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox') && may
  const request = useNextWrite()
  useEffect(() => {
    if (!onBox) return
    const load = async () => { if (AppState.currentState === 'active' && !(await loadWrites())) clearInterval(timer) }
    const timer = setInterval(load, REFRESH_MS)
    const sub = AppState.addEventListener('change', load)
    load()
    return () => { clearInterval(timer); sub.remove(); clearWrites() }
  }, [onBox])
  // In Car mode the inbox presents one request at a time without interrupting dictation.
  if (!request || car) return null
  const title = <View className="flex-row items-center gap-2"><Icon as={ShieldAlert} size={16} tone="warning-foreground" /><Text className="text-base font-medium leading-none">{t('Darf das passieren?')}</Text></View>
  return (
    <Modal visible transparent animationType="none">
      <Panel open width={480} title={title} onClose={() => answerLater(request.id)} testID="write-dialog"><WriteCard key={request.id} request={request} /></Panel>
    </Modal>
  )
}

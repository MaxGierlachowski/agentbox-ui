import { useEffect, useState } from 'react'
import { ActivityIndicator, Platform, View } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { ClipboardPaste, Laptop, LifeBuoy, LogIn, PlayCircle, QrCode } from 'lucide-react-native'
import { parsePairingLink } from '@shared/pairing'
import { bootstrap, connectLocal, pair, signInHere, startDemo, unknownLink, useStore } from '@/lib/store'
import { pageConfig, startBuiltInBackend } from '@/lib/connection'
import { isDesktop } from '@/lib/desktop'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OtherAccounts } from '@/components/settings/AccountsSection'
import { ACCOUNT_NAME_MAX } from '@/lib/accounts'
import { Page, Problem } from '@/components/signin/parts'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { t } from '@/lib/i18n'
import { holdBoxLink } from '@/lib/box-link'
import { holdInvitation } from '@/lib/join'
import { haptic } from '@/lib/haptics'
import { afterConnect } from '@/lib/onboarding'
import { supportEnabled } from '@/lib/support'

/**
 * The side way in: a QR code or link from another device (`agentbox-ui pair`, Settings → Devices), an invitation (goes
 * on to /join), or a backend on this machine. Deep links hermesui://pair?iroh=…&relay=…&pair=… and https://<ui>/#iroh=…
 * land here. A page that a backend serves signs in to that one here.
 */
export default function PairScreen() {
  const params = useLocalSearchParams<{ iroh?: string; relay?: string; rt?: string; pair?: string; link?: string; unknown?: string; add?: string }>()
  // From Settings → Accounts: one more next to the open one, which stays signed in.
  const add = !!params.add
  const auth = useStore((s) => s.auth)
  const storeError = useStore((s) => s.error)
  const [link, setLink] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [local, setLocal] = useState(false)

  const submit = async (value: string) => {
    setError('')
    if (holdInvitation(value)) { router.replace('/join'); return }
    if (holdBoxLink(value)) return
    if (!parsePairingLink(value)) { setError(t('Das ist kein Link einer Agentbox.')); return }
    setBusy(true)
    try {
      await pair(value, name)
      haptic('success')
      await afterConnect()
    } catch (e) {
      haptic('warning')
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  // Opened through a deep link: pair right away.
  useEffect(() => {
    const fromLink = params.link ? decodeURIComponent(params.link) : params.iroh ? `#${new URLSearchParams(Object.entries(params).filter(([k, v]) => v && !['link', 'unknown', 'add', '#'].includes(k)) as [string, string][])}` : ''
    if (fromLink) { setLink(fromLink); submit(fromLink) } else if (params.unknown) setError(unknownLink())
  }, [params.link, params.iroh, params.pair, params.unknown])

  if (auth === 'ok' && !busy && !add && !params.iroh && !params.link && !params.unknown) return <Redirect href="/" />

  const here = !!pageConfig && !add
  const back = () => (router.canGoBack() ? router.back() : router.replace(auth === 'ok' ? '/' : '/signin'))
  return (
    <Page
      title={here ? t('Anmelden') : t('QR-Code oder Link')}
      text={here ? undefined : t('Hast du eine Einladung bekommen? Dann füge ihren Link hier ein. Oder öffne Agentbox auf einem Gerät, auf dem du schon angemeldet bist: Einstellungen, Geräte, neues Gerät.')}
      onBack={here || busy ? undefined : back}
      testID="pair-screen"
      below={(
        <View className="items-center gap-3">
          {!add && auth === 'unpaired' && <OtherAccounts />}
          <View className="flex-row flex-wrap justify-center gap-x-1">
            {here && <Button variant="ghost" size="sm" className="h-11" disabled={busy} onPress={async () => { await startDemo(); router.replace('/') }} testID="signin-demo"><Icon as={PlayCircle} size={16} tone="muted-foreground" /><Text className="text-muted-foreground">{t('Demo ansehen')}</Text></Button>}
            {supportEnabled && <Button variant="ghost" size="sm" className="h-11" onPress={() => router.push('/support')} testID="pair-support"><Icon as={LifeBuoy} size={16} tone="muted-foreground" /><Text className="text-muted-foreground">{t('Hilfe beim Verbinden')}</Text></Button>}
          </View>
        </View>
      )}
    >
      {here && <SignInHere busy={busy} setBusy={setBusy} />}
      {here && <Text className="text-sm leading-5 text-muted-foreground">{t('Oder öffne hier eine andere Agentbox mit einem Link:')}</Text>}
      {Platform.OS !== 'web' && (
        <Button size="lg" className="h-12" onPress={() => router.push('/scan')} disabled={busy}><Icon as={QrCode} tone="primary-foreground" /><Text>{t('QR-Code scannen')}</Text></Button>
      )}
      <View className="gap-3">
        {add && <Input value={name} onChangeText={setName} placeholder={t('Name, z. B. Arbeit (optional)')} maxLength={ACCOUNT_NAME_MAX} editable={!busy} accessibilityLabel={t('Name')} testID="pair-name" />}
        <Input className="min-h-12 px-3 text-base" value={link} onChangeText={setLink} placeholder={t('Link einfügen')} accessibilityLabel={t('Link')} autoCapitalize="none" autoCorrect={false} editable={!busy} onSubmitEditing={() => submit(link)} testID="pair-link" />
        {!!(error || storeError) && <Problem>{error || storeError}</Problem>}
        <View className="flex-row gap-2">
          <Button variant="outline" className="h-11 flex-1" disabled={busy} onPress={async () => { const v = await Clipboard.getStringAsync(); setLink(v); if (parsePairingLink(v)) submit(v) }}><Icon as={ClipboardPaste} size={18} /><Text>{t('Einfügen')}</Text></Button>
          <Button className="h-11 flex-1" disabled={busy || !link.trim()} onPress={() => submit(link)} testID="pair-submit">{busy ? <ActivityIndicator /> : <Text>{t('Verbinden')}</Text>}</Button>
        </View>
      </View>
      {Platform.OS === 'web' && !pageConfig && (local
        ? <LocalBackend busy={busy} setBusy={setBusy} name={name} />
        : <Button variant="ghost" size="sm" className="self-start" onPress={() => setLocal(true)} testID="pair-local"><Icon as={Laptop} size={16} tone="muted-foreground" /><Text className="text-muted-foreground">{t('Für Entwickler')}</Text></Button>)}
    </Page>
  )
}

/**
 * Web, served by the backend: sign in to that backend. Token mode: the board token (AGENTBOX_UI_TOKEN),
 * once per browser (device cookie). Proxy mode (an agentbox): the proxy signs users in, nothing to enter.
 */
function SignInHere({ busy, setBusy }: { busy: boolean; setBusy: (b: boolean) => void }) {
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  if (pageConfig?.auth === 'proxy') {
    return (
      <View className="gap-3 border-b border-border pb-5" testID="sign-in-proxy">
        <Text className="text-sm text-muted-foreground">{t('Agentbox läuft hier hinter einem Proxy, der die Anmeldung übernimmt. Melde dich dort an und öffne sie erneut.')}</Text>
        <Button disabled={busy} onPress={() => bootstrap()}><Text>{t('Erneut versuchen')}</Text></Button>
      </View>
    )
  }
  const submit = async () => {
    setError('')
    setBusy(true)
    try { await signInHere(token.trim()); await afterConnect() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <View className="gap-2 border-b border-border pb-5" testID="sign-in-token">
      <Input value={token} onChangeText={setToken} placeholder={t('Token (AGENTBOX_UI_TOKEN aus .env)')} secureTextEntry autoCapitalize="none" autoCorrect={false} autoFocus editable={!busy} onSubmitEditing={() => token.trim() && submit()} />
      <Button disabled={busy || !token.trim()} onPress={submit}><Icon as={LogIn} size={16} tone="primary-foreground" /><Text>{t('Anmelden')}</Text></Button>
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
      <Text className="text-xs text-muted-foreground">{t('Am Handy einfacher: am Rechner unter Fernzugriff „Gerät koppeln“ und den QR-Code scannen.')}</Text>
    </View>
  )
}

/** Web / desktop: a backend on this machine, over plain HTTP with its token (AGENTBOX_UI_TOKEN in .env). */
function LocalBackend({ busy, setBusy, name }: { busy: boolean; setBusy: (b: boolean) => void; name: string }) {
  const [url, setUrl] = useState('http://127.0.0.1:8787')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const submit = async () => {
    setError('')
    setBusy(true)
    try { await connectLocal(url.trim(), token.trim(), name); await afterConnect() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const builtIn = async () => {
    setError('')
    setBusy(true)
    try { const b = await startBuiltInBackend(); if (b.kind === 'http') await connectLocal(b.baseUrl, b.token, name); await afterConnect() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <View className="gap-2 border-t border-border pt-5">
      {isDesktop && (
        <View className="gap-2 pb-3">
          <Button disabled={busy} onPress={builtIn}><Icon as={Laptop} size={16} tone="primary-foreground" /><Text>{t('Eingebautes Backend starten')}</Text></Button>
          <Text className="text-xs text-muted-foreground">{t('Startet das Backend in dieser App (eigener Datenordner, Port 8799). Der Agent muss auf diesem Rechner schon laufen.')}</Text>
        </View>
      )}
      <View className="flex-row items-center gap-2">
        <Icon as={Laptop} size={16} tone="muted-foreground" />
        <Text className="text-sm font-medium">{t('Backend auf diesem Rechner')}</Text>
      </View>
      <Input value={url} onChangeText={setUrl} placeholder="http://127.0.0.1:8787" autoCapitalize="none" autoCorrect={false} editable={!busy} />
      <Input value={token} onChangeText={setToken} placeholder="AGENTBOX_UI_TOKEN" secureTextEntry autoCapitalize="none" autoCorrect={false} editable={!busy} onSubmitEditing={submit} />
      <Button variant="secondary" disabled={busy || !url.trim() || !token.trim()} onPress={submit}><Text>{t('Lokal verbinden')}</Text></Button>
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
      <Text className="text-xs text-muted-foreground">{t('Direkt auf diesem Rechner. Das Backend muss diese Oberfläche per AGENTBOX_UI_CORS_ORIGINS zulassen; die Desktop-App ist immer zugelassen.')}</Text>
    </View>
  )
}

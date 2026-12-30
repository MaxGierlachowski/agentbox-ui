import { useEffect, useState } from 'react'
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import { ArrowLeft, ClipboardPaste, Laptop, LifeBuoy, LogIn, PlayCircle, QrCode } from 'lucide-react-native'
import { parsePairingLink } from '@shared/pairing'
import { bootstrap, connectLocal, pair, signInHere, startDemo, useStore } from '@/lib/store'
import { pageConfig, startBuiltInBackend } from '@/lib/connection'
import { isDesktop } from '@/lib/desktop'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OtherAccounts } from '@/components/settings/AccountsSection'
import { ACCOUNT_NAME_MAX } from '@/lib/accounts'
import { BrandTile } from '@/components/BrandTile'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { afterConnect } from '@/lib/onboarding'
import { supportEnabled } from '@/lib/support'

/**
 * Pairing: scan the QR code of `agentbox-ui pair` (or Remote access → Pair device), open the link,
 * or paste it. Deep links hermesui://pair?iroh=…&relay=…&pair=… and https://<ui>/#iroh=… land here.
 */
export default function PairScreen() {
  const params = useLocalSearchParams<{ iroh?: string; relay?: string; rt?: string; pair?: string; link?: string; add?: string }>()
  // From Settings → Accounts: one more next to the open one, which stays signed in.
  const add = !!params.add
  const insets = useSafeAreaInsets()
  const auth = useStore((s) => s.auth)
  const storeError = useStore((s) => s.error)
  const [link, setLink] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (value: string) => {
    setError('')
    if (!parsePairingLink(value)) { setError(t('Das ist kein Kopplungslink (#iroh=…).')); return }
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
    const fromLink = params.link ? decodeURIComponent(params.link) : params.iroh ? `#${new URLSearchParams(Object.entries({ iroh: params.iroh, relay: params.relay, rt: params.rt, pair: params.pair }).filter(([, v]) => !!v) as [string, string][])}` : ''
    if (fromLink) { setLink(fromLink); submit(fromLink) }
  }, [params.link, params.iroh, params.pair])

  if (auth === 'ok' && !busy && !add && !params.iroh && !params.link) return <Redirect href="/" />

  return (
    <SafeAreaView className="flex-1 bg-background">
      {add && (
        <Button variant="ghost" size="icon" className="absolute left-2 z-10" style={{ top: insets.top + 8 }} disabled={busy} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityLabel={t('Zurück')} testID="pair-back"><Icon as={ArrowLeft} /></Button>
      )}
      <KeyboardAvoider className="flex-1">
        <ScrollView contentContainerClassName="w-full max-w-[560px] flex-grow justify-center gap-6 self-center p-6" keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center gap-3">
            <BrandTile size={48} />
            <View>
              <Text className="text-xl font-semibold">Agentbox</Text>
              <Text className="text-sm text-muted-foreground">{busy ? t('Gerät wird gekoppelt …') : add ? t('Account hinzufügen') : pageConfig ? t('Anmelden') : t('Nicht verbunden')}</Text>
            </View>
          </View>
          {pageConfig && !add && <SignInHere busy={busy} setBusy={setBusy} />}
          <Text className="text-touch leading-6 text-muted-foreground">
            {add ? t('Öffne auf der anderen Agentbox Einstellungen → Geräte, kopple ein neues Gerät und scanne den Code oder füge den Link hier ein.') : pageConfig ? t('Oder dieses Gerät mit einem anderen Agentbox-Backend über iroh koppeln: den Kopplungslink (#iroh=…) hier einfügen.') : t('Diese Oberfläche enthält keine Daten. Sie verbindet sich per iroh mit deinem Agentbox-Backend. Starte dort {cmd} (oder Fernzugriff → Gerät koppeln) und scanne den QR-Code – oder füge den Link hier ein.', { cmd: 'agentbox-ui pair' })}
          </Text>
          {Platform.OS !== 'web' && (
            <Button size="lg" onPress={() => router.push('/scan')} disabled={busy}>
              <Icon as={QrCode} tone="primary-foreground" />
              <Text>{t('QR-Code scannen')}</Text>
            </Button>
          )}
          <View className="gap-2">
            {add && <Input value={name} onChangeText={setName} placeholder={t('Name, z. B. Arbeit (optional)')} maxLength={ACCOUNT_NAME_MAX} editable={!busy} accessibilityLabel={t('Name')} testID="pair-name" />}
            <Input value={link} onChangeText={setLink} placeholder={t('Kopplungslink einfügen')} autoCapitalize="none" autoCorrect={false} editable={!busy} onSubmitEditing={() => submit(link)} />
            <View className="flex-row gap-2">
              <Button variant="outline" className="flex-1" disabled={busy} onPress={async () => { const v = await Clipboard.getStringAsync(); setLink(v); if (parsePairingLink(v)) submit(v) }}>
                <Icon as={ClipboardPaste} size={18} />
                <Text>{t('Einfügen')}</Text>
              </Button>
              <Button variant="secondary" className="flex-1" disabled={busy || !link.trim()} onPress={() => submit(link)}>
                {busy ? <ActivityIndicator /> : <Text>{t('Verbinden')}</Text>}
              </Button>
            </View>
            {!!(error || storeError) && <Text className="text-sm text-destructive">{error || storeError}</Text>}
          </View>
          {Platform.OS === 'web' && !pageConfig && <LocalBackend busy={busy} setBusy={setBusy} name={name} />}
          {!add && auth === 'unpaired' && <OtherAccounts />}
          {!add && <View className="gap-2 border-t border-border pt-5">
            <Button variant="ghost" disabled={busy} onPress={async () => { await startDemo(); router.replace('/') }} accessibilityHint={t('Zeigt die App mit Beispieldaten, ohne Backend.')}>
              <Icon as={PlayCircle} size={18} />
              <Text>{t('Demo ansehen')}</Text>
            </Button>
            <Text className="text-center text-xs text-muted-foreground">{t('Ohne eigenes Backend: Beispieldaten, die das Gerät nie verlassen.')}</Text>
          </View>}
          {supportEnabled && (
            <Button variant="ghost" onPress={() => router.push('/support')} testID="pair-support">
              <Icon as={LifeBuoy} size={18} />
              <Text>{t('Hilfe beim Verbinden')}</Text>
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoider>
    </SafeAreaView>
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
      <Text className="text-xs text-muted-foreground">{t('Direkt über HTTP, ohne iroh. Das Backend muss diese Oberfläche per AGENTBOX_UI_CORS_ORIGINS zulassen; die Desktop-App ist immer zugelassen.')}</Text>
    </View>
  )
}

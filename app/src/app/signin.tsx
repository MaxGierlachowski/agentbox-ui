// The first page of the app: sign in with a mail address or username and a password, at Agentbox Cloud or at an
// agentbox of one's own (lib/signin.ts). The server lets this device in and says how to reach the box; from then on
// the app talks to the box alone. Side ways: the code or link of an invitation (/pair), the demo, support.
//   ?add=1        one more account next to the open one (Settings → Accounts)
//   ?server=<h>   sign in there: the domain of an own agentbox leads here with it (/#server=…)
import { useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Pressable, View, TextInput } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { ExternalLink, LifeBuoy, PlayCircle, QrCode, type LucideIcon } from 'lucide-react-native'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { ServerField } from '@/components/ServerField'
import { OtherAccounts } from '@/components/settings/AccountsSection'
import { BoxChoice } from '@/components/signin/BoxChoice'
import { BrowserWay } from '@/components/signin/BrowserWay'
import { LoginField, Page, PasswordField, Problem } from '@/components/signin/parts'
import { signInProblem } from '@/components/signin/reasons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { pageConfig } from '@/lib/connection'
import { openExternal } from '@/lib/desktop'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { afterConnect } from '@/lib/onboarding'
import { enterBox, serverUrl, signIn, SignInError, type CloudAnswer, type CloudBox, type Entered, type Server } from '@/lib/signin'
import { useServer } from '@/lib/signin-server'
import { connectBox, startDemo, toast, useStore } from '@/lib/store'
import { supportEnabled } from '@/lib/support'
import { thisDevice } from '@/lib/this-device'

type Step =
  | { at: 'form' }
  | { at: 'browser' }
  | { at: 'boxes'; answer: CloudAnswer }
  | { at: 'connecting'; name: string }
  /** The device is let in already: only the connection is tried again. */
  | { at: 'unreachable'; entered: Entered }

export default function SignInScreen() {
  const params = useLocalSearchParams<{ add?: string; server?: string }>()
  const add = !!params.add
  const auth = useStore((s) => s.auth)
  const [server, setServer] = useServer()
  const [step, setStep] = useState<Step>({ at: 'form' })
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ text: string; browser?: boolean } | null>(null)
  const [forgot, setForgot] = useState(false)
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)

  const toForm = () => { setProblem(null); setStep({ at: 'form' }) }

  const connectTo = async (entered: Entered) => {
    setStep({ at: 'connecting', name: entered.box.name })
    try {
      await connectBox(entered.box, server!.host)
      haptic('success')
      toast(t('Angemeldet als {name}', entered.person), 'success')
      await afterConnect()
    } catch {
      haptic('warning')
      setStep({ at: 'unreachable', entered })
    }
  }

  const open = async (box: CloudBox) => {
    setStep({ at: 'connecting', name: box.name })
    try { await connectTo(await enterBox(box)) } catch (e) { toForm(); setProblem({ text: signInProblem(e, { ...server!, name: box.name }) }) }
  }

  const choose = (answer: CloudAnswer) => {
    setPassword(''); setProblem(null)
    const [only] = answer.boxes
    if (answer.boxes.length === 1 && only.ready && only.ticket) return open(only)
    setStep({ at: 'boxes', answer })
  }

  const submit = async () => {
    if (busy || !server || !login.trim() || !password) return
    setBusy(true); setProblem(null)
    try {
      const answer = await signIn(server.host, login, password, await thisDevice())
      if ('boxes' in answer) await choose(answer)
      else { setPassword(''); await connectTo(answer) }
    } catch (e) {
      haptic('warning')
      const reason = e instanceof SignInError ? e.reason : null
      if (reason === 'browser') setStep({ at: 'browser' })
      else setProblem({ text: signInProblem(e, server), browser: reason === 'password' && server.kind === 'cloud' })
    }
    setBusy(false)
  }

  // A page that a backend serves signs in to that one, on /pair.
  if (pageConfig && !add) return <Redirect href="/pair" />
  if (auth === 'ok' && step.at === 'form' && !busy && !add && !params.server) return <Redirect href="/" />
  if (server === undefined) return <View className="flex-1 bg-background" />

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))
  switch (step.at) {
    case 'connecting':
      return <View className="flex-1 bg-background" testID="signin-connecting"><AceWaiting now label={t('{name} wird geöffnet …', { name: step.name })} /></View>
    case 'unreachable':
      return (
        <Page title={t('Fast geschafft')} text={t('Du bist angemeldet, aber {name} antwortet gerade nicht.', { name: step.entered.box.name })} onBack={toForm} testID="signin-unreachable">
          <Button size="lg" onPress={() => connectTo(step.entered)} testID="signin-retry"><Text>{t('Noch einmal versuchen')}</Text></Button>
        </Page>
      )
    case 'browser':
      return (
        <Page title={t('Im Browser anmelden')} text={t('Öffne den Browser, melde dich bei {server} an und gib dort diesen Code ein.', { server: server!.name })} onBack={toForm}>
          <BrowserWay server={server!} onDone={choose} />
        </Page>
      )
    case 'boxes': {
      const { boxes, person } = step.answer
      if (!boxes.length) {
        return (
          <Page title={t('Hallo {name}', person)} text={t('Zu diesem Konto gehört noch keine Agentbox. Wurdest du auf eine einzelne Agentbox eingeladen, trage bei Server ihre Adresse ein.')} onBack={toForm} testID="signin-no-box">
            <Button size="lg" variant="outline" onPress={toForm}><Text>{t('Zurück zur Anmeldung')}</Text></Button>
          </Page>
        )
      }
      return (
        <Page title={t('Hallo {name}', person)} text={boxes.length > 1 ? t('Welche Agentbox möchtest du öffnen?') : t('Deine Agentbox ist gleich so weit.')} onBack={toForm}>
          <BoxChoice boxes={boxes} onPick={open} />
        </Page>
      )
    }
  }

  return (
    <Page
      title={add ? t('Account hinzufügen') : t('Willkommen')}
      text={add ? t('Deine anderen Accounts bleiben angemeldet.') : t('Melde dich an deiner Agentbox an.')}
      onBack={add ? back : undefined}
      below={<Sideways add={add} busy={busy} />}
      testID="signin-screen"
    >
      <View className="gap-5" accessibilityRole={'form' as 'none'}>
        <LoginField value={login} onChangeText={setLogin} editable={!busy} onSubmitEditing={() => passwordField.current?.focus()} />
        <PasswordField ref={passwordField} value={password} onChangeText={setPassword} editable={!busy} onSubmitEditing={submit} />
        {problem && (
          <View className="gap-2">
            <Problem>{problem.text}</Problem>
            {problem.browser && <Button variant="ghost" onPress={() => { setProblem(null); setStep({ at: 'browser' }) }} testID="signin-browser-start"><Icon as={ExternalLink} size={16} /><Text>{t('Im Browser anmelden')}</Text></Button>}
          </View>
        )}
        <Button size="lg" className="h-12" onPress={submit} disabled={busy || !server || !login.trim() || !password} testID="signin-submit">
          {busy ? <ActivityIndicator color="#fff" /> : <Text>{t('Anmelden')}</Text>}
        </Button>
        {server && <Forgot server={server} open={forgot} onPress={() => (server.kind === 'cloud' ? openExternal(`${serverUrl(server.host)}/login`) : setForgot(!forgot))} />}
      </View>
      <ServerField server={server} ask={params.server} disabled={busy} onChange={(s) => { setServer(s); setProblem(null); setForgot(false) }} />
    </Page>
  )
}

function Forgot({ server, open, onPress }: { server: Server; open: boolean; onPress: () => void }) {
  return (
    <View className="gap-2">
      <Pressable onPress={onPress} className="min-h-10 justify-center self-center px-3" accessibilityRole={server.kind === 'cloud' ? 'link' : 'button'} aria-expanded={server.kind === 'cloud' ? undefined : open} testID="signin-forgot">
        <Text className="text-sm font-medium text-primary">{t('Passwort vergessen?')}</Text>
      </Pressable>
      {open && server.kind === 'box' && (
        <Text className="rounded-lg bg-muted px-3 py-2.5 text-sm leading-5 text-muted-foreground" testID="signin-forgot-text">
          {t('Bitte jemanden, der das Team verwaltet, um einen Link für ein neues Passwort. Gehört die Agentbox dir, führe auf ihr {cmd} aus.', { cmd: 'sudo agentbox reset-owner' })}
        </Text>
      )}
    </View>
  )
}

/** The ways around the password. */
function Sideways({ add, busy }: { add: boolean; busy: boolean }) {
  const auth = useStore((s) => s.auth)
  return (
    <View className="items-center gap-3">
      <View className="flex-row flex-wrap items-center justify-center gap-x-1">
        <Side icon={QrCode} text={t('QR-Code oder Link')} onPress={() => router.push(add ? { pathname: '/pair', params: { add: '1' } } : '/pair')} disabled={busy} testID="signin-link" />
        {!add && <Side icon={PlayCircle} text={t('Demo ansehen')} onPress={async () => { await startDemo(); router.replace('/') }} disabled={busy} testID="signin-demo" />}
        {supportEnabled && <Side icon={LifeBuoy} text={t('Hilfe')} onPress={() => router.push('/support')} testID="signin-support" />}
      </View>
      {!add && auth === 'unpaired' && <OtherAccounts />}
    </View>
  )
}
const Side = ({ icon, text, ...props }: { icon: LucideIcon; text: string; onPress: () => void; disabled?: boolean; testID: string }) => (
  <Button variant="ghost" size="sm" className="h-11 px-2" {...props}><Icon as={icon} size={16} tone="muted-foreground" /><Text className="text-muted-foreground">{text}</Text></Button>
)

// Connect the AI: the owner's Claude plan (one sign in for Ace and the coding agents) or an API key. It counts as done
// once Ace has really answered; until then his sphere waits.
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, ExternalLink, KeyRound, Sparkles } from 'lucide-react-native'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { errorText, boxGet, boxPost, useBox, type AiStatus, type KeyProvider, type LoginFlow } from '@/lib/box-api'
import { boxText } from '@/lib/box-text'
import { saveSetup } from '@/lib/box-setup'
import { openExternal } from '@/lib/desktop'
import { lang, t } from '@/lib/i18n'
import { modelName } from '@/lib/models'
import { cn } from '@/lib/utils'
import { Chip, Foot, Later, Loading, Mark, Problem, RISE, ROW, Title, type StepProps } from './kit'
import { useSignIn } from './use-sign-in'

/** Every provider has its own prefix, so nobody has to say whose key it is. */
export const keyProvider = (key: string): KeyProvider | null =>
  key.startsWith('sk-ant-') ? 'anthropic' : key.startsWith('sk-or-') ? 'openrouter' : key.startsWith('sk-') ? 'openai' : null
const KEY_PAGES = [
  { name: 'Anthropic', url: 'https://platform.claude.com/settings/keys' },
  { name: 'OpenAI', url: 'https://platform.openai.com/api-keys' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/settings/keys' },
]
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
type SignIn = ReturnType<typeof useSignIn>

export function StepAi({ onDone, onLater, action }: StepProps) {
  const { data: ai, error, reload } = useBox<AiStatus>('ai/status')
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [withKey, setWithKey] = useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  /** Asks Ace something small, then waits until he is up. */
  const check = async () => {
    setProblem(null)
    setWithKey(false)
    setChecking(true)
    try {
      const probe = await boxPost<{ ok: boolean; message: string | null }>('ai/probe')
      if (!probe.ok) throw new Error(probe.message ?? '')
      for (let i = 0; i < 40 && alive.current; i++) {
        if ((await boxGet<{ ready: boolean }>('ai').catch(() => null))?.ready) break
        await sleep(1500)
      }
      if (!alive.current) return
      await saveSetup({ completed: ['ai'] })
      onDone()
    } catch (e) {
      if (!alive.current) return
      setProblem(e instanceof Error && e.constructor === Error && e.message ? boxText(e.message, lang) : errorText(e))
      await reload()
    }
    if (alive.current) setChecking(false)
  }
  const shared = ai?.planForAce === 'shared'
  const signIn = useSignIn('claude', () => boxPost<LoginFlow>('ai/accountLoginStart', { label: 'Claude' }), () => { if (shared || !ai) check(); else reload() })
  // Connected, but never answered yet (a reload in the middle): ask again.
  const source = ai?.hermes.source
  const untested = !!ai && source !== 'none' && !ai.hermes.ready && !ai.hermes.message
  useEffect(() => { if (untested && !checking && !problem) check() }, [untested])

  if (checking) return <View className="min-h-40" testID="ai-checking"><AceWaiting size={72} label={t('Ace meldet sich gleich …')} /></View>
  if (signIn.flow || (signIn.busy && !withKey)) return <PasteCode signIn={signIn} />
  if (!ai) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading />
  const failed = problem ?? (source !== 'none' && !ai.hermes.ready && ai.hermes.message ? boxText(ai.hermes.message, lang) : null)
  const agentsSignedIn = ai.accounts.some((a) => a.status === 'ready')
  const plan = (
    <Pressable accessibilityRole="button" onPress={() => signIn.begin()} className={cn(ROW, 'min-h-16', shared ? 'border-primary/60 bg-primary/10' : 'border-border bg-background')} testID="ai-plan">
      <Mark brand="claude" icon={Sparkles} />
      <Title title={t('Mit Claude anmelden')} note={shared ? t('Nutzt das Abo, das du schon hast') : t('Für deine Coding Agents. Ace selbst braucht einen API Schlüssel.')} />
      <Icon as={ChevronRight} size={18} tone="primary" />
    </Pressable>
  )
  if (ai.hermes.ready && !withKey) {
    return (
      <View className="gap-3" testID="ai-connected">
        <Models ai={ai} onPicked={check} />
        <Foot action={action ?? t('Weiter@@setup')} onPress={async () => { await saveSetup({ completed: ['ai'] }).catch(() => {}); onDone() }} />
        <Button size="sm" variant="ghost" className="self-start" onPress={() => setWithKey(true)}><Text className="text-muted-foreground">{t('Anderen Zugang nutzen')}</Text></Button>
      </View>
    )
  }
  return (
    <View className="gap-2.5">
      {!!failed && <Problem text={failed} action={t('Nochmal versuchen')} onPress={check} />}
      {!!signIn.problem && <Problem text={signIn.problem} />}
      {!!failed && <Models ai={ai} onPicked={check} />}
      {shared && plan}
      {withKey || !shared ? <KeyForm onSaved={check} onBack={shared || ai.hermes.ready ? () => setWithKey(false) : undefined} /> : (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button variant="outline" onPress={() => setWithKey(true)} testID="ai-key"><Icon as={KeyRound} size={15} /><Text>{t('Ich habe einen API Schlüssel')}</Text></Button>
          {onLater && <Later onPress={onLater} />}
        </View>
      )}
      {!shared && (agentsSignedIn ? <Text className="text-sm text-muted-foreground">{t('Deine Coding Agents nutzen dein Claude Abo.')}</Text> : plan)}
      {(withKey || !shared) && onLater && <View className="self-start"><Later onPress={onLater} /></View>}
    </View>
  )
}

/** The Claude page is open in another tab, the code it shows goes here. */
export function PasteCode({ signIn }: { signIn: SignIn }) {
  const [code, setCode] = useState('')
  const url = signIn.flow?.url
  const checking = signIn.busy || (!!url && signIn.flow?.state === 'starting')
  const send = () => { if (code.trim().length >= 4 && !checking) signIn.submit(code) }
  return (
    <View className="gap-3" testID="ai-code">
      {!url ? <Loading text={t('Die Anmeldung wird vorbereitet …')} /> : (
        <>
          <Text className="text-sm">{signIn.blocked ? t('Dein Browser hat die Anmeldung nicht geöffnet.') : t('Melde dich im neuen Tab bei Claude an. Danach zeigt dir Claude einen Code.')}</Text>
          <Button variant={signIn.blocked ? 'default' : 'outline'} size="sm" className="self-start" onPress={signIn.openPage} testID="ai-open"><Text>{signIn.blocked ? t('Anmeldung öffnen') : t('Nochmal öffnen')}</Text><Icon as={ExternalLink} size={14} tone={signIn.blocked ? 'primary-foreground' : 'foreground'} /></Button>
          <View className="gap-1.5">
            <Text className="text-sm font-medium">{t('Code von Claude')}</Text>
            <Input value={code} onChangeText={setCode} onSubmitEditing={send} editable={!checking} autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder={t('Hier einfügen')} accessibilityLabel={t('Code von Claude')} testID="ai-code-input" />
          </View>
        </>
      )}
      {!!signIn.problem && <Problem text={signIn.problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        {!!url && <Foot action={checking ? t('Wird geprüft …') : t('Anmeldung abschließen')} busy={checking} disabled={code.trim().length < 4} onPress={send} testID="ai-code-send" />}
        <Button variant="ghost" onPress={signIn.cancel} testID="ai-cancel"><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
      </View>
    </View>
  )
}

function KeyForm({ onSaved, onBack }: { onSaved: () => void; onBack?: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const provider = keyProvider(key.trim())
  const save = async () => {
    if (!provider) { setProblem(t('Das sieht nicht nach einem Schlüssel von Anthropic, OpenAI oder OpenRouter aus.')); return }
    setBusy(true)
    setProblem(null)
    try { await boxPost<AiStatus>('ai/setApiKey', { provider, key: key.trim(), use: true }); setKey(''); onSaved() } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className={cn('gap-2 rounded-xl border border-border p-3', RISE)} testID="ai-key-form">
      <Text className="text-sm font-medium">{t('API Schlüssel')}</Text>
      <Input value={key} onChangeText={setKey} onSubmitEditing={save} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder="sk-…" accessibilityLabel={t('API Schlüssel')} testID="ai-key-input" />
      <Text className="text-xs text-muted-foreground">{t('Bleibt verschlüsselt auf deiner Agentbox. Du zahlst beim Anbieter, was Ace verbraucht.')}</Text>
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <Text className="text-xs text-muted-foreground">{t('Noch keinen Schlüssel?')}</Text>
        {KEY_PAGES.map((p) => <Pressable key={p.name} accessibilityRole="link" onPress={() => openExternal(p.url)} hitSlop={8}><Text className="text-xs text-primary">{p.name}</Text></Pressable>)}
      </View>
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        <Foot action={t('Schlüssel nutzen')} busy={busy} disabled={key.trim().length < 8} onPress={save} testID="ai-key-save" />
        {onBack && <Button variant="ghost" onPress={onBack}><Text className="text-muted-foreground">{t('Zurück')}</Text></Button>}
      </View>
    </View>
  )
}

/** The models the provider offers right now, newest first. */
function Models({ ai, onPicked }: { ai: AiStatus; onPicked: () => void }) {
  const [all, setAll] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { source, provider, model } = ai.hermes
  const models = (provider && ai.models[provider]) || []
  const pick = async (next: string) => {
    if (next === model) return
    try { await boxPost<AiStatus>('ai/setHermesModel', { source, provider, model: next }); onPicked() } catch (e) { setProblem(errorText(e)) }
  }
  if (!model) return null
  const shown = all ? models : [model, ...models.filter((m) => m !== model)].slice(0, 4)
  return (
    <View className="gap-2" testID="ai-models">
      <Text className="text-sm font-medium">{t('Ace denkt mit')}</Text>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        {shown.map((m) => <Chip key={m} on={m === model} label={modelName(m)} onPress={() => pick(m)} />)}
        {!all && models.length > shown.length && <Button variant="ghost" onPress={() => setAll(true)}><Text className="text-muted-foreground">{t('Alle anzeigen')}</Text></Button>}
      </View>
      {!!problem && <Problem text={problem} />}
    </View>
  )
}

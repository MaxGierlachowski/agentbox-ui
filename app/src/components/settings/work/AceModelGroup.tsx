// Settings → AI account: whose AI Ace uses and which model. A change counts once Ace has answered with it.
import { useState } from 'react'
import { View } from 'react-native'
import { Check, CircleAlert, KeyRound } from 'lucide-react-native'
import { ModelPicker } from '@/components/ModelPicker'
import { PasteCode } from '@/components/setup/StepAi'
import { useSignIn } from '@/components/setup/use-sign-in'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, type AiStatus, type LoginFlow } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { decodeChoice, encodeChoice } from '@/lib/models'
import { showSettings } from '@/lib/nav'
import { isWebDesktop as D } from '@/lib/web-input'
import { OptionPicker } from '../OptionPicker'
import { SettingRow, SettingsGroup } from '../parts'
import { useBotName } from '../SystemBotSection'
import { PROVIDERS } from './ApiKeysGroup'

const PLAN = 'plan'

export function AceModelGroup({ ai, onChange }: { ai: AiStatus; onChange: (ai?: AiStatus) => void }) {
  const bot = useBotName()
  const { source, provider, model, ready, message } = ai.hermes
  const [test, setTest] = useState<{ busy: boolean; ok?: boolean; text: string }>()
  const onPlan = source === 'claude-account'
  const planOffered = onPlan || (ai.planForAce === 'shared' ? ai.accounts.some((a) => a.status === 'ready') : ai.planForAce === 'settings')
  const keys = PROVIDERS.filter((p) => ai.apiKeys.some((k) => k.provider === p.id && k.set))
  const access = onPlan ? PLAN : source === 'api-key' ? provider ?? undefined : undefined
  const models = (provider && ai.models[provider]) || []

  const check = async () => {
    setTest({ busy: true, text: t('{name} wird gefragt …', { name: bot }) })
    try {
      const probe = await boxPost<{ ok: boolean }>('ai/probe', undefined, 120_000)
      setTest({ busy: false, ok: probe.ok, text: probe.ok ? t('{name} hat geantwortet.', { name: bot }) : t('{name} hat nicht geantwortet. Prüfe den Zugang oder nimm ein anderes Modell.', { name: bot }) })
      onChange()
    } catch (e) { setTest({ busy: false, ok: false, text: errorText(e) }) }
  }
  const use = async (input: { source: 'claude-account' | 'api-key'; provider: string; model: string }) => {
    setTest({ busy: true, text: t('{name} wird gefragt …', { name: bot }) })
    try { onChange(await boxPost<AiStatus>('ai/setHermesModel', input)) } catch (e) { setTest({ busy: false, ok: false, text: errorText(e) }); return }
    await check()
  }
  const signIn = useSignIn('claude-ace', () => boxPost<LoginFlow>('ai/hermesLoginStart', {}), () => { onChange(); check() })

  const pickModel = (value: string) => {
    const next = decodeChoice(value)?.model
    if (next && next !== model && provider && source !== 'none') use({ source, provider, model: next })
  }
  const first = (id: string) => ai.defaultModels?.[id] ?? ai.models[id]?.[0]
  const pickAccess = (id: string) => {
    // Where the plan is not shared with the coding agents, Ace signs in himself.
    if (id === PLAN && ai.planForAce !== 'shared') { signIn.begin(); return }
    const from = id === PLAN ? 'anthropic' : id
    const next = first(from)
    if (next) use({ source: id === PLAN ? 'claude-account' : 'api-key', provider: from, model: next })
  }
  const options = [...(planOffered ? [{ id: PLAN, name: t('Claude Abo') }] : []), ...keys.map((k) => ({ id: k.id as string, name: t('{name} Schlüssel', { name: k.name }) }))]
  const failed = test ? !test.busy && !test.ok : source !== 'none' && !ready
  return (
    <SettingsGroup title={t('Womit {name} denkt', { name: bot })} testID="ai-model">
      {options.length > 0 && (
        <SettingRow label={t('Zugang')}>
          <OptionPicker label={t('Zugang')} options={options} value={access} onChange={pickAccess} icon={KeyRound} testID="ace-access" />
        </SettingRow>
      )}
      {(!!signIn.flow || signIn.busy) && <View className="p-4"><PasteCode signIn={signIn} /></View>}
      {!!signIn.problem && !signIn.flow && <Text className="p-4 text-sm text-destructive" accessibilityRole="alert">{signIn.problem}</Text>}
      {source !== 'none' && !!provider && (
        <SettingRow label={t('Modell')}>
          <ModelPicker wide={D} options={{ current: null, providers: [{ slug: provider, name: provider, models }] }} value={encodeChoice({ provider, model: model ?? '' })} onChange={pickModel} withDefault={false} fallbackLabel={model ?? t('Bitte wählen')} testID="ace-model" />
        </SettingRow>
      )}
      {source === 'none' && <Text className="p-4 text-sm text-muted-foreground">{options.length ? t('Wähle einen Zugang, damit {name} antworten kann.', { name: bot }) : t('Dafür braucht {name} einen API Schlüssel.', { name: bot })}</Text>}
      {source !== 'none' && (
        <SettingRow
          label={(
            <View className="flex-row items-center gap-2" accessibilityLiveRegion="polite" testID="ace-state">
              {test?.busy ? <Spinner /> : <Icon as={failed ? CircleAlert : Check} size={16} tone={failed ? 'destructive' : 'success'} />}
              <Text className="flex-1 text-sm">{test?.text ?? (failed ? message ?? t('{name} hat noch nicht geantwortet.', { name: bot }) : t('{name} ist bereit.', { name: bot }))}</Text>
            </View>
          )}
        >
          <Button size="sm" variant="outline" disabled={test?.busy} onPress={check} testID="ace-test"><Text>{t('Testen')}</Text></Button>
        </SettingRow>
      )}
      <SettingRow label={t('Was {name} verbraucht hat', { name: bot })}>
        <Button size="sm" variant="outline" onPress={() => showSettings('usage')}><Text>{t('Ansehen')}</Text></Button>
      </SettingRow>
    </SettingsGroup>
  )
}

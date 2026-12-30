// Settings → AI account: the Claude accounts of the coding agents, what Ace thinks with, and API keys.
import { usePartOf } from '@/components/setup/parts'
import { useBox, type AiStatus } from '@/lib/box-api'
import { loadSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { AceModelGroup } from './AceModelGroup'
import { ApiKeysGroup } from './ApiKeysGroup'
import { ClaudeAccountsGroup } from './ClaudeAccountsGroup'
import { OnBoxPage } from './OnBoxPage'
import { PrivateConnectionsGroup } from './PrivateConnectionsGroup'
import { Note, SetupWidget, Waiting } from './SetupWidget'

export function AiSection() {
  const { data: ai, error, old, reload, setData } = useBox<AiStatus>('ai/status')
  const { safe } = usePartOf()('ai')
  if (old) return <OnBoxPage part="ai" />
  if (!ai) return <Waiting error={error} reload={reload} />
  const changed = (next?: AiStatus) => {
    if (next) setData(next)
    else reload()
    loadSetup()
  }
  const nothing = ai.hermes.source === 'none' && !ai.accounts.length && !ai.apiKeys.some((k) => k.set)
  if (nothing) return <><SetupWidget id="ai" start label={t('KI verbinden')} onChange={changed} /><Note>{safe}</Note></>
  return (
    <>
      <ClaudeAccountsGroup ai={ai} onChange={changed} />
      {ai.accounts.length > 0 && <PrivateConnectionsGroup />}
      <AceModelGroup ai={ai} onChange={changed} />
      <ApiKeysGroup ai={ai} onChange={changed} />
      <Note>{safe}</Note>
    </>
  )
}

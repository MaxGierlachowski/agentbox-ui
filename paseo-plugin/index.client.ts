import type { PluginClientContext } from '@getpaseo/plugin/client'
import { createCard } from './shared/card.ts'

export default function contribute(client: PluginClientContext) {
  return client.addCommandCenterItem({
    id: 'create-card',
    title: 'Create Agentbox card from workspace',
    context: 'workspace',
    icon: 'Plus',
    async onSelect({ workspace, rpc }) {
      await rpc(createCard, { workspaceId: workspace.ref.id })
    },
  })
}

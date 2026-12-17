import { router, useLocalSearchParams } from 'expo-router'
import { AgentPane } from '@/components/agents/AgentPane'

/** The agents of a chat as a screen (phone). The wide layout shows the same pane next to the board. */
export default function AgentsScreen() {
  const { id, agent } = useLocalSearchParams<{ id: string; agent?: string }>()
  return <AgentPane id={decodeURIComponent(id)} agent={agent} onBack={() => router.back()} />
}

import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { confirm } from '@/lib/confirm'
import { unsentState } from '@/lib/unsent'
import { api } from '@/lib/connection'
import { createWorkspaceCard, toast, useStore } from '@/lib/store'
import { showThread } from '@/lib/nav'
import { t } from '@/lib/i18n'

type Workspace = { id: string; title: string; project: string }

export function WorkspacePicker({ edited }: { edited: boolean }) {
  const sources = useStore((state) => state.inbox.agentSources)
  const [picker, setPicker] = useState<{ provider: string; choices: Workspace[] } | null>(null)
  const [busy, setBusy] = useState(false)

  async function choose(provider: string, workspaceId?: string) {
    if (!workspaceId && (edited || unsentState() === 'lost')) {
      const proceed = await confirm(t('Workspace auswählen'), t('Die Workspace-Karte übernimmt keine Eingaben aus diesem Formular. Fortfahren?'), t('Weiter'))
      if (!proceed) return
    }
    setBusy(true)
    try {
      if (workspaceId) {
        const card = await createWorkspaceCard(provider, workspaceId)
        setPicker(null)
        showThread(card.id, { replace: true })
      } else {
        const { workspaces } = await api<{ workspaces: Workspace[] }>('/api/agent-workspaces?provider=' + encodeURIComponent(provider))
        if (workspaces.length) setPicker({ provider, choices: workspaces })
        else toast(t('Keine aktiven Workspaces'))
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally { setBusy(false) }
  }

  return <>
    {sources.filter((source) => source.workspaces).map((source) => (
      <Button key={source.id} variant="outline" size="sm" className="mb-2 self-start" disabled={busy} onPress={() => choose(source.id)}>
        <Text>{t('Aus {source}-Workspace …', { source: source.label })}</Text>
      </Button>
    ))}
    <BottomSheet open={!!picker} onClose={() => setPicker(null)}>
      <View className="gap-1 px-4 pb-2">
        <Text className="font-semibold">{t('Workspace auswählen')}</Text>
        <Text className="text-sm text-muted-foreground">{t('Die Karte folgt allen Agents im Workspace. Ace startet erst mit deiner Nachricht.')}</Text>
      </View>
      <ScrollView className="max-h-80" keyboardShouldPersistTaps="handled">
        {picker?.choices.map((choice) => (
          <Pressable key={choice.id} accessibilityRole="button" disabled={busy} className="px-4 py-3 hover:bg-muted active:bg-muted" onPress={() => choose(picker.provider, choice.id)}>
            <Text>{choice.title}</Text>
            <Text className="text-xs text-muted-foreground">{choice.project} · {choice.id}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </BottomSheet>
  </>
}

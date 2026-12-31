import { useRef, useState, type ComponentRef } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { PanelsTopLeft } from 'lucide-react-native'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { can, useMe } from '@/lib/me'
import { openMenu } from '@/lib/menu'
import { confirm } from '@/lib/confirm'
import { unsentState } from '@/lib/unsent'
import { api } from '@/lib/connection'
import { createWorkspaceCard, toast, useStore } from '@/lib/store'
import { showThread } from '@/lib/nav'
import { t } from '@/lib/i18n'

type Workspace = { id: string; title: string; project: string }

function options(workspaces: Workspace[]) {
  const counts = new Map<string, number>()
  const keyOf = (choice: Workspace) => JSON.stringify([choice.project, choice.title])
  for (const choice of workspaces) counts.set(keyOf(choice), (counts.get(keyOf(choice)) ?? 0) + 1)
  return workspaces.map((choice) => ({
    id: choice.id,
    text: choice.title,
    detail: counts.get(keyOf(choice)) === 1 ? choice.project : choice.project + ' · ' + choice.id,
  }))
}

type Props = { edited: boolean; project: string; wide?: boolean }

export function WorkspacePicker(props: Props) {
  const sources = useStore((state) => state.inbox.agentSources)
  const who = useMe()
  if (who && (who.projects !== null || !can('cards.all', who) || !can('cards.create', who))) return null
  return <>{sources.filter((source) => source.workspaces).map((source) => (
    <WorkspaceButton key={source.id} {...props} provider={source.id} label={source.label} />
  ))}</>
}

function WorkspaceButton({ edited, project, wide, provider, label }: Props & { provider: string; label: string }) {
  const trigger = useRef<ComponentRef<typeof Button>>(null)
  const { height } = useWindowDimensions()
  const [picker, setPicker] = useState<ReturnType<typeof options> | null>(null)
  const [busy, setBusy] = useState(false)

  async function choose(workspaceId?: string) {
    if (busy) return
    if (!workspaceId && (edited || unsentState() === 'lost')) {
      const proceed = await confirm(t('Workspace auswählen'), t('Die Workspace-Karte übernimmt keine Eingaben aus diesem Formular. Fortfahren?'), t('Weiter'))
      if (!proceed) return
    }
    setBusy(true)
    try {
      if (workspaceId) {
        const card = await createWorkspaceCard(provider, workspaceId, project)
        setPicker(null)
        showThread(card.id, { replace: true })
      } else {
        const { workspaces } = await api<{ workspaces: Workspace[] }>('/api/agent-workspaces?provider=' + encodeURIComponent(provider))
        if (!workspaces.length) return toast(t('Keine aktiven Workspaces'))
        const items = options(workspaces)
        if (!wide) setPicker(items)
        else trigger.current?.measureInWindow((left, top, width, buttonHeight) => {
          void openMenu(items, { x: left, y: top + buttonHeight + 4, width: Math.max(width, 260) }, choose)
        })
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally { setBusy(false) }
  }

  return <>
    <Button ref={trigger} variant="outline" size="sm" className="self-start" disabled={busy} onPress={() => choose()}>
      <Text>{t('Aus {source}-Workspace …', { source: label })}</Text>
    </Button>
    <BottomSheet open={!!picker} onClose={() => setPicker(null)}>
      <View className="pb-2">
        <SheetTitle>{t('Workspace auswählen')}</SheetTitle>
        <Text className="px-1 text-sm text-muted-foreground">{t('Die Karte folgt allen Agents im Workspace. Ace startet erst mit deiner Nachricht.')}</Text>
      </View>
      <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu" keyboardShouldPersistTaps="handled">
        {picker?.map((choice) => (
          <SheetItem
            key={choice.id}
            icon={PanelsTopLeft}
            label={choice.text}
            accessibilityLabel={choice.text + ' · ' + choice.detail}
            hint={choice.detail}
            onPress={() => choose(choice.id)}
          />
        ))}
      </ScrollView>
    </BottomSheet>
  </>
}

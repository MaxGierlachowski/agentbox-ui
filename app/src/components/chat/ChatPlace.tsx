// Where a new chat goes and who takes it: its project and its assistant, always in sight and to change (new-chat
// dialog and screen). Another assistant than Ace is a label with that bot (ADR 0038): Ace reads the task and hands it over.
import { usePresentation } from '@/components/ui/presentation'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Animated, ScrollView, View, useWindowDimensions } from 'react-native'
import { Bot, ChevronDown, FolderKanban } from 'lucide-react-native'
import { COLUMNS, DEFAULT_PROJECT, type OutgoingMessage } from '@shared/types'
import { projectName } from '@/components/places/Places'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useOpenSetups } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { openMenu } from '@/lib/menu'
import { foldersText } from '@/lib/places'
import { createChat, createLabel, setPrefs, toast, useStore } from '@/lib/store'
import { newChatKey } from '@/lib/unsent'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

/** The choice for one new chat; starts at the board's project with Ace. */
export function useChatPlace() {
  const account = useStore((state) => state.account)
  const places = useStore((s) => s.places)
  const board = useStore((s) => s.project)
  const cardsOpen = useOpenSetups().length > 0
  const [project, setProject] = useState(board)
  const [label, setLabel] = useState<string | null>(null)
  const [bot, setBot] = useState<string | null>(null)
  /** Counts the ideas taken: the project button lights up. */
  const [hits, setHits] = useState(0)
  const labels = places?.labels ?? []
  const labelFor = (profile: string | null, id: string) => (profile ? labels.find((l) => l.project === id && l.profile === profile)?.id ?? null : null)

  /** Starts the chat; the board goes along to its project, so the card is in sight. */
  const start = async (msg: OutgoingMessage) => {
    let labelId = label
    if (bot && !labelId) {
      const taken = labels.some((l) => l.project === project && l.name.toLowerCase() === bot.toLowerCase())
      labelId = (await createLabel({ project, name: taken ? `${bot} (Bot)` : bot, color: 'violet', profile: bot })).label?.id ?? null
    }
    const chat = await createChat({ ...msg, project, ...(labelId ? { label: labelId } : {}) })
    const landed = chat.project ?? project
    if (places && landed !== board) {
      await setPrefs({ project: landed })
      const name = projectName(places.projects.find((p) => p.id === landed)?.name ?? '', landed)
      toast(t('Du findest es in {project} unter {column}.', { project: name, column: COLUMNS.find((c) => c.id === chat.column)?.label ?? '' }), 'success', null, landed !== DEFAULT_PROJECT && cardsOpen ? t('Deine Einrichtungskarten bleiben in Standard.') : undefined)
    }
    return chat
  }
  return {
    places, project, label, bot, hits, start,
    draftKey: newChatKey(account),
    pickProject: (id: string) => { setProject(id); setLabel(labelFor(bot, id)) },
    pickLabel: (id: string | null) => { setLabel(id); setBot(labels.find((l) => l.id === id)?.profile ?? null) },
    pickBot: (profile: string | null) => { setBot(profile); setLabel(labelFor(profile, project)) },
    /** An idea brings its project along. */
    pickIdea: (id: string) => { setProject(id); setLabel(labelFor(bot, id)); setHits((n) => n + 1) },
  }
}

type Option = { id: string; text: string; detail?: string }

export function ChatPlace({ place, wide, disabled }: { place: ReturnType<typeof useChatPlace>; wide: boolean; disabled?: boolean }) {
  const layout = usePresentation()
  const { width } = useWindowDimensions()
  const { places, project, bot } = place
  const manage = useCan('projects.manage')
  // An older backend has one board and one assistant.
  if (!places) return null
  const projects = places.projects.map((p) => ({ id: p.id, text: projectName(p.name, p.id), detail: p.id === DEFAULT_PROJECT ? t('Für alles ohne Repo') : foldersText(p) }))
  // Where labels cannot hand over to a bot, only Ace takes chats.
  // A bot without a label in this project gets one, which is part of managing projects.
  const hasLabel = (profile: string) => places.labels.some((l) => l.project === project && l.profile === profile)
  const bots = ['error', 'other-backend'].includes(places.handoff.status) ? [] : places.profiles.filter((p) => manage || hasLabel(p))
  const assistants = [{ id: '', text: 'Ace', detail: t('Der Assistent, mit dem du sprichst') }, ...bots.map((name) => ({ id: name, text: name, detail: t('Ace gibt die Aufgabe weiter') }))]
  return (
    <View className={cn('flex-row', layout.placeRow(width, wide))}>
      <Pick disabled={disabled} label={t('Projekt')} icon={FolderKanban} options={projects} value={project} onChange={place.pickProject} wide={wide} hits={place.hits} testID="chat-project" />
      <Pick disabled={disabled} label={t('Assistent')} icon={Bot} options={assistants} value={bot ?? ''} onChange={(id) => place.pickBot(id || null)} wide={wide} testID="chat-assistant" />
    </View>
  )
}

/** A label and a button that shows the choice; it opens a menu (wide) or a sheet (phone). `hits`: lights up when it grows. */
function Pick({ disabled, label, icon, options, value, onChange, wide, hits = 0, testID }: { disabled?: boolean; label: string; icon: typeof Bot; options: Option[]; value: string; onChange: (id: string) => void; wide: boolean; hits?: number; testID: string }) {
  const layout = usePresentation()
  const trigger = useRef<ComponentRef<typeof Button>>(null)
  const [sheet, setSheet] = useState(false)
  const { height, width } = useWindowDimensions()
  const glow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!hits) return
    glow.setValue(1)
    Animated.timing(glow, { toValue: 0, delay: 400, duration: 1000, useNativeDriver: false }).start()
  }, [hits])
  const text = options.find((o) => o.id === value)?.text ?? value
  const open = () => {
    if (!wide) { setSheet(true); return }
    trigger.current?.measureInWindow((x, y, w, h) => openMenu(options.map((o) => ({ ...o, checked: o.id === value })), { x, y: y + h + 4, width: Math.max(w, 260) }, onChange))
  }
  return (
    <View className={width < layout.stackPlacesBelow ? 'min-w-0' : wide ? 'min-w-0 flex-row items-center gap-2' : 'min-w-0 flex-1 gap-1'}>
      {layout.placeLabel === 'text' && <Text className="text-xs text-muted-foreground">{label}</Text>}
      <View className="min-w-0 shrink">
        <Button disabled={disabled} ref={trigger} variant="outline" size="sm" onPress={open} accessibilityRole="combobox" aria-expanded={sheet} accessibilityLabel={`${label}: ${text}`} className={cn('justify-between', wide && 'max-w-48')} testID={testID}>
          {layout.placeLabel === 'icon' && <Icon as={icon} />}
          <Text className={layout.placeLabel === 'icon' ? 'flex-1' : 'shrink'} numberOfLines={1}>{text}</Text>
          <Icon as={ChevronDown} size={14} tone="muted-foreground" />
        </Button>
        <Animated.View pointerEvents="none" className="absolute inset-0 rounded-lg border border-primary bg-primary/30" style={{ opacity: glow }} />
      </View>
      {!wide && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} testID={`${testID}-sheet`}>
          <SheetTitle>{label}</SheetTitle>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {options.map((o) => <SheetItem key={o.id} icon={icon} label={o.text} hint={o.detail} selected={o.id === value} onPress={() => { setSheet(false); onChange(o.id) }} testID={`${testID}-${o.text}`} />)}
          </ScrollView>
        </BottomSheet>
      )}
    </View>
  )
}

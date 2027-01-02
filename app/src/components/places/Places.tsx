// Projects and labels on the board (ADR 0038): the project switcher, the label chip on cards, the label picker
// (new chat, thread) and the board's label filter. Labels belong to the board's project; one per card.
import { memo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Bot, Check, ChevronDown, FolderKanban, Settings2, Tag } from 'lucide-react-native'
import { DEFAULT_PROJECT, type Label } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { BottomSheet, SheetItem, SheetTitle } from '@/components/ui/bottom-sheet'
import { labelOf, setCardLabel, setPrefs, toggleLabelFilter, useStore } from '@/lib/store'
import { LABEL_DOT, LABEL_TINT, foldersText, useProjectLabels } from '@/lib/places'
import { openMenu, type MenuItem } from '@/lib/menu'
import { showSettings } from '@/lib/nav'
import { haptic } from '@/lib/haptics'
import { tourTarget } from '@/lib/tour'
import { isWebDesktop as D } from '@/lib/web-input'
import { useCan, useSeveralPeople } from '@/lib/me'
import { PersonFilter } from '@/components/people/PersonFilter'
import { cn } from '@/lib/utils'
import { HEADER_ICON, usePage } from '@/components/ui/page'
import { t } from '@/lib/i18n'

export const projectName = (name: string, id: string) => (id === DEFAULT_PROJECT ? t('Standard') : name)

/** A label as a small chip: colour dot and name; with a bot, its icon. */
export const LabelChip = memo(function LabelChip({ label, className }: { label: Label; className?: string }) {
  return (
    <View testID={`label-chip-${label.name}`} className={cn('max-w-full flex-row items-center gap-1 self-start rounded-md px-1.5 py-0.5', LABEL_TINT[label.color], className)}>
      <View className={cn('h-1.5 w-1.5 rounded-full', LABEL_DOT[label.color])} />
      <Text className="shrink text-meta font-medium text-foreground/80" numberOfLines={1}>{label.name}</Text>
      {!!label.profile && <Icon as={Bot} size={11} tone="muted-foreground" accessibilityLabel={t('Bot {name}', { name: label.profile })} />}
    </View>
  )
})

/** The label of a card, if it has one. */
export function CardLabel({ id }: { id?: string }) {
  const label = useStore((s) => labelOf(s, id))
  return label ? <LabelChip label={label} /> : null
}

/** A row of chips to pick one label (or none): the new-chat screen and dialog. Nothing while the project has none. */
export function LabelPicker({ project, value, onChange }: { project: string; value: string | null; onChange: (id: string | null) => void }) {
  const labels = useProjectLabels(project)
  if (!labels.length) return null
  const chip = (id: string | null, text: string, l?: Label) => {
    const on = value === id
    return (
      <Pressable
        key={id ?? 'none'}
        onPress={() => { haptic('select'); onChange(id) }}
        accessibilityRole="radio"
        aria-checked={on}
        accessibilityLabel={text}
        testID={`label-pick-${l?.name ?? 'none'}`}
        className={cn('min-h-8 flex-row items-center gap-1.5 rounded-full border px-3 web:transition-colors', on ? 'border-primary bg-primary/10' : 'border-border web:hover:bg-accent', !D && 'min-h-9')}
      >
        {l && <View className={cn('h-2 w-2 rounded-full', LABEL_DOT[l.color])} />}
        <Text className={cn('text-xs', on ? 'font-medium text-primary' : 'text-muted-foreground')}>{text}</Text>
        {l?.profile && <Icon as={Bot} size={12} tone={on ? 'primary' : 'muted-foreground'} />}
      </Pressable>
    )
  }
  return (
    <View className="flex-row flex-wrap items-center gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={t('Label')} testID="label-picker">
      <Icon as={Tag} size={14} tone="muted-foreground" />
      {chip(null, t('Kein Label'))}
      {labels.map((l) => chip(l.id, l.name, l))}
    </View>
  )
}

/** Thread header: the card's label, changed from a menu (wide) or a sheet (phone). */
export function LabelButton({ sessionId, labelId, embedded }: { sessionId: string; labelId?: string; embedded: boolean }) {
  const manage = useCan('projects.manage')
  const labels = useProjectLabels()
  const current = useStore((s) => labelOf(s, labelId))
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [sheet, setSheet] = useState(false)
  if (!labels.length && !current) return null
  const pick = (id: string | null) => { setSheet(false); if (id !== (labelId ?? null)) setCardLabel(sessionId, id) }
  const open = () => {
    if (!embedded) { setSheet(true); return }
    const items: MenuItem[] = [
      { id: 'none', text: t('Kein Label'), checked: !labelId },
      '-',
      ...labels.map((l) => ({ id: l.id, text: l.profile ? `${l.name} · ${l.profile}` : l.name, checked: l.id === labelId })),
      ...(manage ? ['-' as const, { id: 'manage', text: t('Labels verwalten …') }] : []),
    ]
    ref.current?.measureInWindow((x, y, w, h) => openMenu(items, { x: x + w, y: y + h, align: 'right' }, (id) => (id === 'manage' ? showSettings('projects') : pick(id === 'none' ? null : id))))
  }
  return (
    <View ref={ref} collapsable={false}>
      <Button variant="ghost" size={embedded ? 'sm' : 'icon'} style={embedded ? undefined : HEADER_ICON} onPress={open} accessibilityLabel={t('Label')} testID="thread-label" {...({ dataSet: { tip: t('Label') } } as object)}>
        {current && embedded ? <LabelChip label={current} className="self-center" /> : <Icon as={Tag} size={embedded ? 16 : 20} tone={current ? 'primary' : 'foreground'} />}
      </Button>
      {!embedded && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} testID="label-sheet">
          <SheetTitle>{t('Label')}</SheetTitle>
          <SheetItem icon={Tag} label={t('Kein Label')} selected={!labelId} onPress={() => pick(null)} />
          {labels.map((l) => <SheetItem key={l.id} icon={l.profile ? Bot : Tag} label={l.name} hint={l.profile ? t('Bot {name}', { name: l.profile }) : undefined} selected={l.id === labelId} onPress={() => pick(l.id)} testID={`label-sheet-${l.name}`} />)}
          {manage && <><View className="my-1 h-px bg-border" /><SheetItem icon={Settings2} label={t('Labels verwalten')} quiet onPress={() => { setSheet(false); showSettings('projects') }} /></>}
        </BottomSheet>
      )}
    </View>
  )
}

/** The board's filters: whose cards (several people), one chip per label of the project (OR), and the way to manage them. */
export function LabelFilterBar({ className, inset = true }: { className?: string; inset?: boolean }) {
  const labels = useProjectLabels()
  const filter = useStore((s) => s.labelFilter)
  const several = useSeveralPeople()
  const manage = useCan('projects.manage')
  const { pad } = usePage()
  if (!labels.length && !several) return null
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className={cn('grow-0', className)} contentContainerClassName={cn('items-center gap-1.5', inset ? 'py-1.5' : 'px-1', inset && D && 'px-4')} contentContainerStyle={inset && !D ? { paddingHorizontal: pad } : undefined} testID="label-filter">
      {/* Touch: the filter's icon on the page's edge (PHONE_EDGE), not its button's box. */}
      <PersonFilter flush={inset && !D} />
      {labels.length > 0 && <Icon as={Tag} size={14} tone="muted-foreground" />}
      {labels.map((l) => {
        const on = filter.includes(l.id)
        return (
          <Pressable
            key={l.id}
            onPress={() => { haptic('select'); toggleLabelFilter(l.id) }}
            accessibilityRole="checkbox"
            aria-checked={on}
            accessibilityLabel={l.name}
            testID={`label-filter-${l.name}`}
            hitSlop={D ? 0 : 6}
            className={cn('flex-row items-center gap-1.5 rounded-full border px-2.5 web:transition-colors', D ? 'h-7' : 'h-8', on ? 'border-primary bg-primary/10' : 'border-border web:hover:bg-accent')}
          >
            <View className={cn('h-2 w-2 rounded-full', LABEL_DOT[l.color])} />
            <Text className={cn('text-xs', on ? 'font-medium text-primary' : 'text-muted-foreground')}>{l.name}</Text>
          </Pressable>
        )
      })}
      {filter.length > 0 && <Button variant="ghost" size="sm" onPress={() => setPrefs({ labelFilter: [] })} testID="label-filter-clear"><Text className="text-xs text-muted-foreground">{t('Alle')}</Text></Button>}
      {/* 44 px touch target on phones, so it never scrolls out of reach as the last item. */}
      {labels.length > 0 && manage && <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => showSettings('projects')} accessibilityLabel={t('Labels verwalten')} testID="label-filter-manage" {...({ dataSet: { tip: t('Labels verwalten') } } as object)}>
        <Icon as={Settings2} size={D ? 14 : 18} tone="muted-foreground" />
      </Button>}
    </ScrollView>
  )
}

/**
 * The project switcher (top left): the board's project; a menu (wide) or a sheet (phone) to switch, and the way to
 * manage projects. Nothing on a backend without projects.
 */
export function ProjectSwitcher({ wide }: { wide: boolean }) {
  const places = useStore((s) => s.places)
  const project = useStore((s) => s.project)
  const ref = useRef<ComponentRef<typeof Pressable>>(null)
  const target = (v: ComponentRef<typeof Pressable> | null) => { ref.current = v; tourTarget('project-switcher')(v) }
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()
  const manage = useCan('projects.manage')
  if (!places) return null
  const current = places.projects.find((p) => p.id === project) || places.projects[0]
  const pick = (id: string) => { setSheet(false); haptic('select'); setPrefs({ project: id }) }
  const open = () => {
    if (!wide) { setSheet(true); return }
    const items: MenuItem[] = [
      { id: 'header', text: t('Projekte'), header: true },
      ...places.projects.map((p) => ({ id: p.id, text: projectName(p.name, p.id), checked: p.id === current?.id, detail: foldersText(p) })),
      ...(manage ? ['-' as const, { id: 'manage', text: t('Projekte & Labels verwalten …') }] : []),
    ]
    ref.current?.measureInWindow((x, y, _w, h) => openMenu(items, { x, y: y + h + 4, width: 280 }, (id) => (id === 'manage' ? showSettings('projects') : pick(id))))
  }
  return (
    <View className="min-w-0 shrink">
      <Pressable
        ref={target}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={t('Projekt: {name}', { name: projectName(current?.name || '', current?.id || DEFAULT_PROJECT) })}
        testID="project-switcher"
        className={cn('min-w-0 flex-row items-center gap-1.5 rounded-md px-2 web:transition-colors web:hover:bg-accent active:bg-accent', wide ? 'h-7' : 'h-9')}
      >
        <Icon as={FolderKanban} size={wide ? 14 : 16} tone="muted-foreground" />
        <Text className={cn('shrink font-medium', wide ? 'text-dense' : 'text-touch')} numberOfLines={1}>{projectName(current?.name || '', current?.id || DEFAULT_PROJECT)}</Text>
        <Icon as={ChevronDown} size={wide ? 12 : 14} tone="muted-foreground" />
      </Pressable>
      {!wide && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} testID="project-sheet">
          <SheetTitle>{t('Projekte')}</SheetTitle>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {places.projects.map((p) => <SheetItem key={p.id} icon={p.id === current?.id ? Check : FolderKanban} label={projectName(p.name, p.id)} hint={foldersText(p)} selected={p.id === current?.id} onPress={() => pick(p.id)} testID={`project-sheet-${p.name}`} />)}
          </ScrollView>
          {manage && <><View className="my-1 h-px bg-border" /><SheetItem icon={Settings2} label={t('Projekte & Labels verwalten')} quiet onPress={() => { setSheet(false); showSettings('projects') }} testID="project-sheet-manage" /></>}
        </BottomSheet>
      )}
    </View>
  )
}

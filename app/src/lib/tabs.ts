// The home tabs: board, the Chat tab (ADR 0022), inbox, the Skills & MCPs library and the artifacts of all chats
// (ADR 0044), then one tab per tab of every switched-on plugin (in catalog order).
// One list for the phone's bottom bar, the desktop header, the ⌘ shortcuts and the command palette. `more`: on the
// phone the tab sits in the More sheet (lib/bottom-bar.ts), not in the bar.
import { useEffect, useMemo } from 'react'
import { Blocks, Files, Inbox, LayoutGrid, MessagesSquare, type LucideIcon } from 'lucide-react-native'
import { parsePluginTab, type PluginInfo } from '@shared/plugins'
import type { Right } from '@shared/rights'
import type { Tab } from './store'
import { setTab, useStore } from './store'
import { pluginIcon } from './plugins'
import { t } from './i18n'
import { can, useMe } from './me'

export type TabDef = { id: Tab; label: string; right?: Right; icon: LucideIcon; plugin?: string; tab?: string; more?: boolean }

const BUILTIN: TabDef[] = [
  { id: 'board', label: 'Board', icon: LayoutGrid },
  { id: 'chat', label: 'Chat', icon: MessagesSquare },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'library', label: 'Skills & MCPs', icon: Blocks, right: 'apps.manage' },
  { id: 'artifacts', label: t('Artefakte'), icon: Files, more: true, right: 'files.view' },
]

/** Plugin tabs show while a plugin is switched on (also in setup or error, so the tab can say why). */
export function pluginTabs(plugins: PluginInfo[]): TabDef[] {
  return plugins.filter((p) => p.enabled && p.state !== 'off').flatMap((p) => p.tabs.map((t) => ({ id: t.id, label: t.label, icon: pluginIcon(t.icon), plugin: p.id, tab: t.tab, right: 'plugins.use' as const })))
}

/** The tabs somebody may see: one they have no right for is not there at all. */
export function useTabs(): TabDef[] {
  const plugins = useStore((s) => s.plugins)
  const me = useMe()
  return useMemo(() => [...BUILTIN, ...pluginTabs(plugins)].filter((x) => !x.right || can(x.right, me)), [plugins, me])
}

const mayOpen = (id: Tab) => { const right = isPluginTab(id) ? 'plugins.use' : BUILTIN.find((x) => x.id === id)?.right; return !right || can(right) }
/** Back to the board when I may not see the open tab (a role that changed, a link, a key). */
export function useMayOpenTab() {
  const open = useStore((s) => s.tab)
  const me = useMe()
  useEffect(() => { if (!mayOpen(open)) setTab('board') }, [me, open])
}

/** Whether a tab still exists (a plugin switched off elsewhere takes its tab with it). */
export const tabExists = (tabs: TabDef[], id: Tab) => tabs.some((t) => t.id === id)
export const isPluginTab = (id: Tab) => !!parsePluginTab(id)

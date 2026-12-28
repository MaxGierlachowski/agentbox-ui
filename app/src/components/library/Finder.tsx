// The one place to find apps (MCP servers) and skills, look at them and take them: inside a step of the setup, in the
// settings and as a dialog of Skills & MCPs. What is there comes first, the search over the public directories below it,
// and the box's browser last, for what has no connection at all.
import { useState, type ReactNode } from 'react'
import { Modal, View } from 'react-native'
import { ArrowLeft } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { Loading } from '@/components/setup/kit'
import { useBox } from '@/lib/box-api'
import { loadSetup } from '@/lib/box-setup'
import type { Connection, FinderKind } from '@/lib/finder'
import { t } from '@/lib/i18n'
import { FinderEntry } from './FinderEntry'
import { FinderList } from './FinderList'
import { OwnForm } from './OwnForm'
import { RepoSkills } from './RepoSkills'
import { WebsiteForm } from './WebsiteForm'
import { Panel, useWide } from './parts'

export type FinderView =
  | { at: 'list' }
  | { at: 'entry'; id: string; name: string }
  | { at: 'own' }
  | { at: 'website'; url?: string }
  | { at: 'repo' }
const LIST: FinderView = { at: 'list' }

/** The way through the views; `back` is missing on the first one. */
export function useFinderViews(start: FinderView = LIST) {
  const [views, setViews] = useState([start])
  return {
    view: views[views.length - 1],
    go: (view: FinderView) => setViews([...views, view]),
    back: views.length > 1 ? () => setViews(views.slice(0, -1)) : undefined,
    home: () => setViews([LIST]),
  }
}
type Views = ReturnType<typeof useFinderViews>

type Props = {
  kind: FinderKind
  start?: FinderView
  /** A skill is installed, or an app answered. */
  onInstalled?: (id: string) => void
  /** Something came, went or was signed in to. */
  onChanged?: () => void
  /** Starts with a few apps that fit the owner's work. */
  suggest?: boolean
  /** Shown instead on a box from before this. */
  fallback?: ReactNode
}

export function Finder({ start, ...props }: Props) {
  const { kind } = props
  const views = useFinderViews(start)
  return (
    <View className="gap-3" testID={`finder-${kind}`}>
      <Back views={views} />
      <FinderBody {...props} views={views} />
    </View>
  )
}
const Back = ({ views }: { views: Views }) => views.back && <Button variant="ghost" size="sm" className="-ml-2 self-start" onPress={views.back} testID="finder-back"><Icon as={ArrowLeft} size={15} /><Text>{t('Zurück')}</Text></Button>

const titleOf = (kind: FinderKind, view: FinderView) => {
  if (view.at === 'own') return t('Eigene Verbindung')
  if (view.at === 'website') return t('Auf einer Website anmelden')
  if (view.at === 'repo') return t('Aus einem Repository')
  return kind === 'mcps' ? t('Apps und Dienste') : t('Fähigkeiten finden')
}

/** The same as a dialog, from anywhere; `start` with an entry opens its details at once. */
export function FinderDialog({ start, onClose, ...props }: Props & { onClose: () => void }) {
  const { kind } = props
  const views = useFinderViews(start)
  const wide = useWide()
  const panel = (
    <Panel open width={600} title={titleOf(kind, views.view)} onClose={onClose} onBack={views.back} testID="finder-dialog">
      <View className="gap-3" testID={`finder-${kind}`}>{wide && <Back views={views} />}<FinderBody {...props} views={views} /></View>
    </Panel>
  )
  // On a phone the panel is a screen of its own already.
  return wide ? <Modal visible transparent animationType="none">{panel}</Modal> : panel
}

function FinderBody({ kind, views, onInstalled, onChanged, fallback, suggest }: Omit<Props, 'start'> & { views: Views }) {
  const { view, go, back, home } = views
  const [polls, setPolls] = useState(false)
  const connections = useBox<Connection[]>(kind === 'mcps' ? 'toolkit/connections' : null, undefined, polls ? 2000 : 30_000)
  const checking = !!connections.data?.some((c) => c.state === 'checking')
  if (checking !== polls) setPolls(checking)
  // Counts up, so that the list knows what an entry changed, also after somebody left it.
  const [changes, setChanges] = useState(0)
  const changed = async () => {
    setChanges((n) => n + 1)
    await connections.reload()
    loadSetup()
    onChanged?.()
  }
  const page = () => {
    if (view.at === 'entry') {
      // How the app is doing comes in with it, or it would push the buttons down later.
      if (kind === 'mcps' && !connections.data && !connections.error && !connections.old) return <Loading />
      return (
        <FinderEntry
          key={view.id} id={view.id} kind={kind} connection={connections.data?.find((c) => c.id === view.id)}
          onChange={changed} onInstalled={onInstalled} onRemoved={back ?? home} onWebsite={(url) => go({ at: 'website', url })}
        />
      )
    }
    if (view.at === 'own') return <OwnForm onAdded={async (id, name) => { await changed(); go({ at: 'entry', id, name }) }} />
    if (view.at === 'website') return <WebsiteForm url={view.url} onDone={home} />
    if (view.at === 'repo') return <RepoSkills go={go} />
  }
  // The list stays behind the other views: coming back shows it at once, with what was searched for, and nothing below it jumps.
  return (
    <>
      {page()}
      <View className={view.at === 'list' ? undefined : 'hidden'}><FinderList kind={kind} connections={connections} changes={changes} go={go} fallback={fallback} suggest={suggest} /></View>
    </>
  )
}

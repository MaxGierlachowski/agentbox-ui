// The owner's services. One with a connection of its own is connected directly; Google and Slack ask for an app of
// one's own for that, so the owner signs in in the box's browser and Ace works there.
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Check, Globe, Plug } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { errorText, boxPost, useBox, type CatalogHit, type LoginFlow, type ToolkitState } from '@/lib/box-api'
import { dismissSetup, loadSetup, saveSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { BoxBrowser, openBoxBrowser, useBoxBrowser } from './BoxBrowser'
import { BRANDS } from './brands'
import { Foot, Loading, Mark, Problem, RISE, ROW, Title, type StepProps } from './kit'
import { useSignIn } from './use-sign-in'
import { useSuggestion } from './use-suggestion'

/** Services one signs in to in the box's browser, and the connectors they stand for. */
const SITES = [
  { id: 'google', name: 'Google', brand: 'gmail', url: 'https://accounts.google.com/', for: ['mcp.gmail', 'mcp.google-calendar', 'mcp.google-drive'], note: () => t('Gmail, Kalender und Drive') },
  { id: 'slack', name: 'Slack', brand: undefined, url: 'https://slack.com/signin', for: ['mcp.slack'], note: () => t('Kanäle lesen und antworten') },
]
/** Code has a step of its own; these ask for a key or address and are in the settings. */
const ELSEWHERE = /github|gitlab|postgres|posthog|grafana|plane$/

/** What the services do, in the app's language; anything else in the catalog's words. */
const NOTES: Record<string, () => string> = {
  'mcp.notion': () => t('Seiten und Notizen finden und schreiben'),
  'mcp.linear': () => t('Aufgaben werden Karten und bleiben aktuell'),
  'mcp.stripe': () => t('Zahlungen und Rechnungen nachschlagen'),
  'mcp.todoist': () => t('Deine Listen in Ordnung halten'),
  'mcp.intercom': () => t('Anfragen deiner Kunden lesen'),
  'mcp.atlassian': () => t('Aufgaben und Seiten in Jira und Confluence'),
  'mcp.figma': () => t('Entwürfe ansehen und verstehen'),
  'mcp.canva': () => t('Designs finden und erstellen'),
  'mcp.miro': () => t('Boards lesen und ergänzen'),
  'mcp.sentry': () => t('Fehler deiner Software finden'),
}

export function StepApps({ onDone, onLater, action }: StepProps) {
  const setup = useSetup()
  const suggested = useSuggestion()
  const toolkit = useBox<ToolkitState>('toolkit/get')
  // One at a time: the sign in happens in the one browser of the box.
  const [open, setOpen] = useState<string | null>(null)
  const [sites, setSites] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const usable = useBoxBrowser()
  const inBrowser = !!setup?.areas.find((a) => a.id === 'browser')?.done

  if (!suggested.data || !toolkit.data) {
    const error = suggested.error || toolkit.error
    return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={() => { suggested.reload(); toolkit.reload() }} /> : <Loading />
  }
  const items = suggested.data.items.filter((i) => i.kind === 'mcp' && i.needsAuth && !ELSEWHERE.test(i.id))
  const signInSites = SITES.filter((s, i) => i === 0 || items.some((x) => s.for.includes(x.id)))
  const direct = items.filter((i) => !SITES.some((s) => s.for.includes(i.id)))
  const { connected } = toolkit.data
  const any = connected.length > 0 || sites.length > 0 || inBrowser

  const visit = async (site: (typeof SITES)[number]) => {
    setProblem(null)
    setOpen(site.id)
    openBoxBrowser()
    boxPost<{ ok: boolean; message?: string | null }>('browser/open', { url: site.url }).then((r) => { if (!r.ok) setProblem(t('Die Seite ließ sich im Browser deiner Agentbox nicht öffnen.')) }, (e) => setProblem(errorText(e)))
  }
  const signedIn = async (id: string) => {
    try { await saveSetup({ completed: ['browser'] }); setSites([...sites, id]); setOpen(null) } catch (e) { setProblem(errorText(e)) }
  }
  const finish = async () => {
    setBusy(true)
    try {
      await saveSetup({ completed: ['accounts'] })
      // Signed in in the browser is all this step can do then: its card would ask for it again.
      if (!connected.length) await dismissSetup('accounts')
      onDone()
    } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-2.5">
      {signInSites.map((s) => {
        const on = sites.includes(s.id)
        return (
          <View key={s.id} className={cn('gap-3 rounded-xl border px-3 py-2.5', on ? 'border-success/40 bg-success/5' : 'border-border bg-background')} testID={`app-${s.id}`}>
            <View className="min-h-9 flex-row items-center gap-3">
              <Mark brand={s.brand} icon={Globe} /><Title title={s.name} note={on ? t('Von dir angemeldet') : s.note()} />
              {on ? <Icon as={Check} size={18} tone="success" /> : open !== s.id && <Button size="sm" variant="outline" disabled={!!open} accessibilityLabel={t('Bei {name} anmelden', { name: s.name })} onPress={() => visit(s)} testID={`app-open-${s.id}`}><Text>{t('Anmelden')}</Text></Button>}
            </View>
            {open === s.id && (
              <View className={cn('gap-3', RISE)}>
                <BoxBrowser />
                <View className="flex-row flex-wrap gap-2">
                  {usable && <Button onPress={() => signedIn(s.id)} testID={`app-signed-in-${s.id}`}><Text>{t('Ich bin angemeldet')}</Text></Button>}
                  <Button variant="ghost" onPress={() => setOpen(null)}><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
                </View>
              </View>
            )}
          </View>
        )
      })}
      {direct.map((i) => <Connector key={i.id} item={i} toolkit={toolkit.data!} reload={toolkit.reload} open={open === i.id} disabled={!!open && open !== i.id} setOpen={(on) => setOpen(on ? i.id : null)} />)}
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('Weiter@@setup')} disabled={!any || !!open} busy={busy} onPress={finish} onLater={onLater} hint={any ? undefined : t('Verbinde mindestens eins, oder mach es später.')} />
    </View>
  )
}

/** Installed first where it is not there yet, then its page opens in the box's browser. */
export function Connector({ item, toolkit, reload, open, disabled, setOpen }: { item: CatalogHit; toolkit: ToolkitState; reload: () => Promise<unknown>; open: boolean; disabled: boolean; setOpen: (on: boolean) => void }) {
  const [problem, setProblem] = useState<string | null>(null)
  const brand = item.id.slice(4)
  const on = toolkit.connected.includes(item.id)
  const installed = toolkit.installed.mcps.includes(item.id)
  const stuck = toolkit.issues.find((i) => i.id === item.id)
  const signIn = useSignIn(brand, () => boxPost<LoginFlow>('toolkit/connect', { id: item.id }), async () => { await reload(); loadSetup(); setOpen(false) })
  const started = useRef(false)
  const fail = (text: string) => { started.current = false; setProblem(text); setOpen(false) }
  const connect = async () => {
    setProblem(null)
    setOpen(true)
    if (installed) { started.current = true; signIn.begin(false); return }
    try { await boxPost('toolkit/apply', { add: [item.id] }); await reload() } catch (e) { fail(errorText(e)) }
  }
  useEffect(() => {
    if (!open || on || started.current) return
    if (installed) { started.current = true; signIn.begin(false); return }
    const timer = setInterval(reload, 1500)
    return () => clearInterval(timer)
  }, [open, on, installed])
  useEffect(() => { if (open && stuck && !toolkit.run && !started.current) fail(t('{name} ließ sich nicht einrichten. Versuch es später noch einmal.', { name: item.name })) }, [open, stuck, toolkit.run])
  useEffect(() => { if (signIn.problem) fail(signIn.problem) }, [signIn.problem])
  // Back after a reload: the box still waits for this sign in.
  useEffect(() => { if (signIn.flow && !open) { started.current = true; setOpen(true) } }, [signIn.flow])
  const cancel = () => { started.current = false; signIn.cancel(); setOpen(false) }
  return (
    <View className={cn('gap-3 rounded-xl border px-3 py-2.5', on ? 'border-success/40 bg-success/5' : 'border-border bg-background')} testID={`app-${brand}`}>
      <View className="min-h-9 flex-row items-center gap-3">
        <Mark brand={BRANDS[brand] ? brand : undefined} icon={Plug} /><Title title={item.name} note={on ? t('Verbunden') : NOTES[item.id]?.() ?? item.summary} />
        {on ? <Icon as={Check} size={18} tone="success" /> : !open && <Button size="sm" variant="outline" disabled={disabled} accessibilityLabel={t('{name} verbinden', { name: item.name })} onPress={connect} testID={`app-connect-${brand}`}><Text>{t('Verbinden')}</Text></Button>}
      </View>
      {open && !on && (
        <View className={cn('gap-3', RISE)}>
          <View className="flex-row items-center gap-2.5" role="status"><Spinner /><Text className="flex-1 text-sm">{signIn.flow ? t('Stimm im Browser deiner Agentbox zu. Ich merke, wenn du fertig bist.') : t('{name} wird vorbereitet …', { name: item.name })}</Text></View>
          {!!signIn.flow && <BoxBrowser />}
          <Button variant="ghost" size="sm" className="self-start" onPress={cancel}><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
        </View>
      )}
      {!!problem && <Problem text={problem} />}
    </View>
  )
}

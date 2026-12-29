// The backend is older than the app, so nothing new of the backend arrives. An agentbox updates itself: by itself
// after "Update" in the app (lib/box-update.ts), else on a tap, and this card shows how far it is. Any other
// backend gets its command. Stays until the backend is updated or it is closed for this run.
// In the desktop app an offered update of the app itself (NewVersionHint, same spot) goes first.
import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { ArrowUpCircle } from 'lucide-react-native'
import { backendBehind, RELEASES_URL, UPDATE_COMMAND } from '@shared/backend-version'
import { DEFAULT_PROJECT } from '@shared/types'
import { Notice } from '@/components/ui/notice'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { boxUpdateWished, forgetWish, loadBoxUpdate, startBoxUpdate, useBoxUpdate, type BoxUpdate } from '@/lib/box-update'
import { copyText } from '@/lib/clipboard'
import { openExternal } from '@/lib/desktop'
import { updateNotice, useAppUpdate } from '@/lib/desktop-update'
import { t } from '@/lib/i18n'
import { showSettings, showTab, showThread } from '@/lib/nav'
import { closeBackendHint, getState, toast, useStore } from '@/lib/store'
import { useChatPlace } from './chat/ChatPlace'
import { Floating } from './NewVersionHint'
import APP from '../../version.json'

const RUNNING_MS = 2000
const WAITING_MS = 60_000

/** What the card shows, if anything. An agentbox without a newer release has nothing to offer yet. */
export function useBackendHint(): 'command' | 'old' | 'offer' | 'running' | null {
  const backend = useStore((s) => s.backend)
  const closed = useStore((s) => s.backendHintClosed)
  const { box } = useBoxUpdate()
  if (!backend || closed) return null
  if (box && box !== 'old' && box.running) return 'running'
  if (!backendBehind(APP.version, backend.version)) return null
  // An older backend says nothing about how it is installed: agentbox is the common case.
  if ((backend.install || 'agentbox') !== 'agentbox') return 'command'
  if (box === 'old') return 'old'
  return box?.available ? 'offer' : null
}

/** Asks the box while its update runs or is due, and starts it when the user already wanted it and nothing works there. */
function useFollowApp() {
  const account = useStore((s) => s.account)
  const behind = useStore((s) => !!s.backend && (s.backend.install || 'agentbox') === 'agentbox' && backendBehind(APP.version, s.backend.version))
  const { box } = useBoxUpdate()
  const state = box === 'old' ? null : box
  const running = !!state?.running
  const [wished, setWished] = useState(false)
  useEffect(() => {
    if (!behind) return
    boxUpdateWished().then(setWished, () => {})
    loadBoxUpdate()
  }, [behind, account])
  useEffect(() => {
    if (!running && !behind) return
    const timer = setInterval(loadBoxUpdate, running ? RUNNING_MS : WAITING_MS)
    return () => clearInterval(timer)
  }, [running, behind])
  const due = behind && wished && !!state?.available && !running && state.busy === false
  useEffect(() => {
    if (!due) return
    setWished(false)
    startBoxUpdate()
  }, [due])
  return { waiting: wished && !!state?.busy, later: () => { setWished(false); forgetWish(); closeBackendHint() } }
}

// One ordinary session POST. The gateway runs the task independently of the backend's event stream.
// Never resend on reconnect: even a lost response may have started the update.
function UpdateByAgent() {
  const place = useChatPlace(DEFAULT_PROJECT)
  const [starting, setStarting] = useState(false)
  const start = async () => {
    if (starting) return
    setStarting(true)
    const account = getState().account
    try {
      const session = await place.start({
        title: t('Backend aktualisieren'),
        text: t('Aktualisiere dieses Agentbox-Backend. Finde den Git-Ordner des laufenden Backends und führe dort einmal `{command}` aus. Falls der Befehl nicht im PATH ist, nutze `node bin/agentbox-ui.mjs update --yes`. Lass das Update im Hintergrund mit Abschlussmeldung laufen. Es dauert mehrere Minuten. Nicht abbrechen. Prüfe danach die laufende Version, auch bei „aktuell“. Bei unklarem Ordner, fehlenden Rechten, Ablehnung oder ausstehendem Neustart halte an und frag mich. Keine lokalen Änderungen anfassen, auch kein Stash, Reset oder Commit.', { command: `${UPDATE_COMMAND.git} --yes` }),
        images: [], audio: null,
      })
      if (getState().account !== account) return
      closeBackendHint()
      showTab('board')
      showThread(session.id)
    } catch {
      if (getState().account === account) toast(t('Chatstart nicht bestätigt. Prüfe vor einem neuen Versuch das Projekt „Standard“.'), 'error')
    } finally {
      setStarting(false)
    }
  }
  return (
    <Button size="sm" disabled={starting} onPress={start} testID="backend-version-agent">
      <Text>{starting ? t('Chat startet …') : t('Per Agent aktualisieren')}</Text>
    </Button>
  )
}

export function BackendVersionHint() {
  const backend = useStore((s) => s.backend)
  const hint = useBackendHint()
  const { box, error } = useBoxUpdate()
  const { waiting, later } = useFollowApp()
  useAppUpdate()
  if (updateNotice() || !hint) return null

  if (hint === 'running') return <Floating><Running box={box as BoxUpdate} /></Floating>

  if (hint === 'command') {
    const command = backend?.install === 'git' ? UPDATE_COMMAND.git : null
    return (
      <Floating>
        <Notice tone="warning" icon={ArrowUpCircle} title={t('Backend ist älter als die App')} testID="backend-version-hint">
          <Small>{t('App {app}, Backend {backend}. Neues aus dem Backend kommt erst nach dem Update an.', { app: APP.version, backend: backend?.version || t('älter als 0.17.1') })}</Small>
          {command ? (
            <>
              <UpdateByAgent />
              <Small>{t('Oder selbst im Backend-Ordner ausführen:')}</Small>
              <Text selectable className="font-mono text-xs leading-4" testID="backend-version-command">{command}</Text>
            </>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {command
              ? <Button size="sm" variant="outline" onPress={() => copyText(command)} testID="backend-version-copy"><Text>{t('Befehl kopieren')}</Text></Button>
              : <Button size="sm" onPress={() => openExternal(RELEASES_URL)} testID="backend-version-release"><Text>{t('Release öffnen')}</Text></Button>}
            <Later onPress={later} />
          </View>
        </Notice>
      </Floating>
    )
  }

  const failed = hint === 'offer' && (error || (box as BoxUpdate).failed)
  const text = hint === 'old' ? t('Diese Agentbox kann sich noch nicht selbst aktualisieren. In den Einstellungen steht, wie es einmal von Hand geht.')
    : failed ? t('Das Update hat nicht geklappt. Versuch es noch einmal.')
    : waiting ? t('Das Update startet von selbst, sobald Ace und deine Agents fertig sind.')
    : t('Die App ist schon neu, deine Agentbox noch nicht. Das Update dauert ein paar Minuten.')
  return (
    <Floating>
      <Notice tone={failed ? 'warning' : 'info'} icon={ArrowUpCircle} title={t('Update für deine Agentbox')} testID="backend-version-hint">
        <Small>{text}</Small>
        <View className="flex-row gap-2">
          {hint === 'old'
            ? <Button size="sm" onPress={() => { closeBackendHint(); showSettings('about') }} testID="box-update-help"><Text>{t('Einstellungen öffnen')}</Text></Button>
            : <Button size="sm" onPress={startBoxUpdate} testID="box-update-now"><Text>{failed ? t('Erneut versuchen') : t('Jetzt aktualisieren')}</Text></Button>}
          <Later onPress={later} />
        </View>
      </Notice>
    </Floating>
  )
}

const STAGES = ['download', 'install', 'configure', 'restart'] as const

export function stageText(box: BoxUpdate) {
  if (box.stage === undefined) return t('Das dauert ein paar Minuten. Die App verbindet sich danach von selbst neu.')
  return {
    download: t('Die neue Version wird geladen …'),
    install: t('Die neue Version wird installiert …'),
    configure: t('Deine Agentbox wird eingerichtet …'),
    restart: t('Deine Agentbox startet neu, die App verbindet sich gleich wieder …'),
  }[box.stage ?? 'download']
}

function Running({ box }: { box: BoxUpdate }) {
  const step = STAGES.indexOf(box.stage ?? 'download') + 1
  const title = t('Deine Agentbox wird aktualisiert')
  return (
    <Notice tone="info" icon={ArrowUpCircle} title={title} testID="box-update-progress">
      <Text className="text-xs leading-4 text-muted-foreground" accessibilityLiveRegion="polite">{stageText(box)}</Text>
      {box.stage !== undefined && (
        <View className="flex-row gap-1" accessible accessibilityRole="progressbar" accessibilityLabel={title} accessibilityValue={{ min: 0, max: STAGES.length, now: step }}>
          {STAGES.map((stage, i) => <View key={stage} className={`h-1 flex-1 rounded-full ${i < step ? 'bg-primary' : 'bg-primary/20'}`} />)}
        </View>
      )}
      <Button size="sm" variant="ghost" className="self-start" onPress={closeBackendHint} testID="box-update-hide"><Text>{t('Ausblenden')}</Text></Button>
    </Notice>
  )
}

const Small = ({ children }: { children: ReactNode }) => <Text className="text-xs leading-4 text-muted-foreground">{children}</Text>
const Later = ({ onPress }: { onPress: () => void }) => <Button size="sm" variant="ghost" onPress={onPress} testID="backend-version-later"><Text>{t('Später')}</Text></Button>

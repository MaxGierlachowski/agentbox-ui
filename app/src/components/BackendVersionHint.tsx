// The backend is older than the app, so nothing new of the backend arrives. An agentbox updates itself: by itself
// after "Update" in the app (lib/box-update.ts), else on a tap, and this card shows how far it is. Any other
// backend gets its command. Stays until the backend is updated or it is closed for this run.
// In the desktop app an offered update of the app itself (NewVersionHint, same spot) goes first.
import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { ArrowUpCircle } from 'lucide-react-native'
import { backendBehind, RELEASES_URL, UPDATE_COMMAND } from '@shared/backend-version'
import { Notice } from '@/components/ui/notice'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { boxUpdateWished, forgetWish, loadBoxUpdate, startBoxUpdate, useBoxUpdate, type BoxUpdate } from '@/lib/box-update'
import { copyText } from '@/lib/clipboard'
import { openExternal } from '@/lib/desktop'
import { updateNotice, useAppUpdate } from '@/lib/desktop-update'
import { t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { showSettings } from '@/lib/nav'
import { closeBackendHint, useStore } from '@/lib/store'
import { Floating } from './NewVersionHint'
import APP from '../../version.json'

const RUNNING_MS = 2000
const WAITING_MS = 60_000

/** What the card shows, if anything. An agentbox without a newer release has nothing to offer yet. */
export function useBackendHint(): 'command' | 'old' | 'offer' | 'running' | null {
  const backend = useStore((s) => s.backend)
  const closed = useStore((s) => s.backendHintClosed)
  const { box } = useBoxUpdate()
  const update = useCan('box.manage')
  if (!backend || closed || !update) return null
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
  const update = useCan('box.manage')
  const behind = useStore((s) => !!s.backend && (s.backend.install || 'agentbox') === 'agentbox' && backendBehind(APP.version, s.backend.version)) && update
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

export function BackendVersionHint() {
  const backend = useStore((s) => s.backend)
  const hint = useBackendHint()
  const { box, error } = useBoxUpdate()
  const { waiting, later } = useFollowApp()
  useAppUpdate()
  if (updateNotice() || !hint) return null

  if (hint === 'running') return <Floating><Running box={box as BoxUpdate} /></Floating>

  if (hint === 'command') {
    const command = UPDATE_COMMAND[backend?.install || 'agentbox']
    return (
      <Floating>
        <Notice tone="warning" icon={ArrowUpCircle} title={t('Backend ist älter als die App')} testID="backend-version-hint">
          <Small>{t('App {app}, Backend {backend}. Neues aus dem Backend kommt erst nach dem Update an.', { app: APP.version, backend: backend?.version || t('älter als 0.17.1') })}</Small>
          {command ? (
            <>
              <Small>{t('Im Ordner des Backends ausführen:')}</Small>
              <Text selectable className="font-mono text-xs leading-4" testID="backend-version-command">{command}</Text>
            </>
          ) : null}
          <View className="flex-row gap-2">
            {command
              ? <Button size="sm" onPress={() => copyText(command)} testID="backend-version-copy"><Text>{t('Befehl kopieren')}</Text></Button>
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

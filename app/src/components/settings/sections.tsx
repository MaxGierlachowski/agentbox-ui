// Settings' sections, the same on every layout: the desktop shows one at a time next to the section list
// (SettingsShell), a phone one per screen (app/settings/index.tsx). Plugins: PluginsSection.tsx.
import { useEffect, useState } from 'react'
import { Platform, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { useColorScheme } from 'nativewind'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Bell, Blocks, CircleUserRound, DoorOpen, History, ShieldCheck, Users, BookOpen, Bot, BotMessageSquare, Box, Brain, ChartNoAxesColumn, FolderGit2, FolderKanban, Globe, HardDriveDownload, HeartPulse, Info, LayoutGrid, Link2, MonitorSmartphone, Network, Palette, Plug, Repeat, Sparkles, UsersRound, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { Kbd } from '@/components/ui/kbd'
import { PermissionNotice } from '@/components/PermissionNotice'
import { getBackend, type ConnectionPath } from '@/lib/connection'
import { registerRemotePush, setupNotifications, testNotification } from '@/lib/notify'
import { keepAliveMode, setKeepAliveMode, type KeepAliveMode } from '@/lib/keepalive'
import { checkSpeech, checkTranscription, exitDemo, getState, setHostDictation, setVoice, type Voice, setPrefs, unpair, useStore } from '@/lib/store'
import { useLocalLanguages } from '@/lib/read-aloud'
import { setCarMode, useCarMode } from '@/lib/car-mode'
import { toast } from '@/lib/store'
import { applyTheme } from '@/lib/theme-mode'
import { confirm } from '@/lib/confirm'
import { automationPush, loadAutomationPush, saveAutomationPush, type AutomationPush } from '@/lib/push-settings'
import { installState, onInstallChange, promptInstall, webPushEndpoint, type InstallState } from '@/lib/pwa'
import { isDesktop } from '@/lib/desktop'
import { checkForUpdates, useAppUpdate } from '@/lib/desktop-update'
import { supportEnabled } from '@/lib/support'
import { analyticsAvailable, setAnalyticsConsent, useAnalyticsConsent } from '@/lib/analytics'
import { useMe, useSeveralPeople, type Me } from '@/lib/me'
import { setNotify, useNotify } from '@/lib/people'
import { can, type Right } from '@shared/rights'
import { isPluginSection, layoutFor, pluginSectionOf, showSettings, type BuiltinSettingsSection, type SettingsSection } from '@/lib/nav'
import type { PluginInfo } from '@shared/plugins'
import { pluginIcon } from '@/lib/plugins'
import { PluginSection } from './PluginSection'
import { DETAIL_MODES, setDetailMode, useDetailMode } from '@/lib/detail-mode'
import { CHAT_SIZES, DEFAULT_CHAT_SIZE, setChatSize, useChatSizeOffset, useChatText } from '@/lib/chat-size'
import { detailModeLabel } from '@/components/DetailModeButton'
import { t } from '@/lib/i18n'
import { isWebDesktop as D } from '@/lib/web-input'
import { RelayGroup } from './RelayGroup'
import { InfoRow, SectionHead, SettingRow, SettingsGroup } from './parts'
import { PluginsSection } from './PluginsSection'
import { AccountsSection } from './AccountsSection'
import { ProjectsSection } from './ProjectsSection'
import { SystemBotSection, botName, useBotName } from './SystemBotSection'
import { AgentsSection } from './AgentsSection'
import { AutomationsSection } from './AutomationsSection'
import { tryBox } from '@/lib/box-api'
import { MemorySection } from './MemorySection'
import { UsageSection } from './UsageSection'
import { BoxUpdateGroup } from './BoxUpdateGroup'
import { AboutWork } from './AboutWork'
import { Settled } from './Settled'
import { DataSection } from './DataSection'
import { HealthSection } from './HealthSection'
import { SignInGroup } from './SignInGroup'
import { AccountHint } from './AccountLinks'
import { Overview } from './Overview'
import { AiSection } from './work/AiSection'
import { AppsSection } from './work/AppsSection'
import { BrowserSection } from './work/BrowserSection'
import { CodeSection } from './work/CodeSection'
import { SkillsSection } from './work/SkillsSection'
import { DevicesSection } from './DevicesSection'
import { ChangelogGroup } from './ChangelogGroup'
import { BoxesSection } from './boxes/BoxesSection'
import { BoxPage } from './boxes/BoxPage'
import { ActivitySection } from './team/ActivitySection'
import { MembersSection } from './team/MembersSection'
import { NoAccess } from './team/parts'
import { PersonPage } from './team/PersonPage'
import { ProfileSection } from './team/ProfileSection'
import { RolePage, RolesSection } from './team/RolesSection'
import { SignInSection } from './team/SignInSection'
import { RELEASES } from '@/lib/changelog'
import { SECTION_GAP } from '@/components/ui/page'

type SectionMeta = { label: string; description: string; icon: LucideIcon }
export const SECTION_META: Record<BuiltinSettingsSection, SectionMeta> = {
  overview: { label: 'Übersicht', description: 'Deine Agentbox auf einen Blick', icon: Box },
  // What Ace works with (./work): only on a box, the parts of its setup.
  ai: { label: 'KI Konto', description: 'Womit Ace und deine Coding Agents denken', icon: Sparkles },
  code: { label: 'Code und Projekte', description: 'GitHub, GitLab, Bitbucket und deine Projekte', icon: FolderGit2 },
  apps: { label: 'Apps und Dienste', description: 'Mail, Kalender und andere Werkzeuge für Ace', icon: Plug },
  skills: { label: 'Fähigkeiten', description: 'Was Ace gut kann', icon: BookOpen },
  browser: { label: 'Browser Anmeldungen', description: 'Seiten, auf denen Ace angemeldet arbeiten darf', icon: Globe },
  // The people of the box (./team): only on a box that knows them.
  members: { label: 'Mitglieder', description: 'Wer deine Agentbox benutzen darf', icon: Users },
  roles: { label: 'Rollen', description: 'Was welche Rolle darf', icon: ShieldCheck },
  activity: { label: 'Aktivität', description: 'Wer was geändert hat', icon: History },
  boxes: { label: 'Verbundene Boxen', description: 'Boxen, die deine fragen dürfen und die Ace fragen darf', icon: Link2 },
  signin: { label: 'Anmeldung von unterwegs', description: 'Mit Mail und Passwort anmelden, auch außerhalb deines Netzwerks', icon: DoorOpen },
  profile: { label: 'Mein Profil', description: 'Dein Name, deine Anmeldung und deine Geräte', icon: CircleUserRound },
  general: { label: 'Allgemein', description: 'Darstellung und Spracheingabe', icon: Palette },
  // Settings → Accounts (ADR 0049): the Agentboxes this device is signed in to.
  accounts: { label: 'Accounts', description: 'Zwischen deinen Agentboxen wechseln', icon: UsersRound },
  board: { label: 'Board', description: 'Welche Chats das Board zeigt', icon: LayoutGrid },
  projects: { label: 'Projekte & Labels', description: 'Projekte, Labels und welcher Bot eine Karte übernimmt', icon: FolderKanban },
  // The system bot (ADR 0032): titled with its name (default "Ace", changeable in the section).
  bot: { get label() { return botName() }, description: 'Der System-Bot: was er beachtet, darf und gelernt hat', icon: Bot },
  automations: { label: 'Automationen', description: 'Was dein Assistent zu festen Zeiten erledigt', icon: Repeat },
  memory: { label: 'Gedächtnis', description: 'Was sich dein Assistent gemerkt hat', icon: Brain },
  // Settings → Agents (ADR 0040): the Hermes profiles and their default model.
  agents: { label: 'Agents', description: 'Die Profile und ihr Standardmodell', icon: BotMessageSquare },
  usage: { label: 'Verbrauch', description: 'Was dein Assistent verbraucht hat und wofür', icon: ChartNoAxesColumn },
  notifications: { label: 'Benachrichtigungen', description: 'Was auf diesem Gerät meldet', icon: Bell },
  // Settings → Devices (ADR 0048): the paired devices, pairing, renaming, removing.
  devices: { label: 'Geräte', description: 'Gekoppelte Geräte, neues Gerät koppeln', icon: MonitorSmartphone },
  connection: { label: 'Verbindung', description: 'Wie dieses Gerät deine Agentbox erreicht', icon: Network },
  data: { label: 'Deine Daten', description: 'Herunterladen, zurückspielen, umziehen', icon: HardDriveDownload },
  health: { label: 'Zustand', description: 'Ob alles läuft und was zuletzt passiert ist', icon: HeartPulse },
  plugins: { label: 'Plugins', description: 'Erweiterungen, die auf dem Backend laufen', icon: Blocks },
  about: { label: 'Über', description: 'Version, Neuerungen, Support und Tastenkürzel', icon: Info },
}
/**
 * The nav entry of a section: a built-in one (label translated) or one a running plugin adds (its own label).
 * `bot`: the bot's name for its section, passed in by the caller (useBotName) so the React Compiler's memo of
 * this call follows a rename.
 */
export function sectionMeta(s: SettingsSection, bot: string = botName(), plugins: PluginInfo[] = getState().plugins): SectionMeta {
  if (s === 'bot') return { ...SECTION_META.bot, label: bot, description: t(SECTION_META.bot.description) }
  if (!isPluginSection(s)) return { ...SECTION_META[s], label: t(SECTION_META[s].label), description: t(SECTION_META[s].description) }
  const { plugin, section } = pluginSectionOf(s)
  const m = plugins.find((p) => p.id === plugin)?.sections?.find((x) => x.id === section)
  // A plugin's label and description are translation keys too (a key the app does not know is shown as it is).
  return { label: t(m?.label || plugin), description: t(m?.description || ''), icon: pluginIcon(m?.icon) }
}
export const sectionLabel = (s: SettingsSection, bot: string = botName()) => sectionMeta(s, bot).label
/** The right a section needs; the others are for everybody. */
const NEEDS: Partial<Record<BuiltinSettingsSection, Right>> = {
  bot: 'ace.manage', memory: 'ace.manage', agents: 'ace.manage', automations: 'automations.manage', usage: 'usage.view',
  ai: 'ai.manage', code: 'code.manage', apps: 'apps.manage', skills: 'apps.manage', browser: 'browser.use', plugins: 'apps.manage',
  projects: 'projects.manage', data: 'box.data', health: 'box.manage',
  members: 'members.manage', roles: 'members.manage', activity: 'activity.view', signin: 'box.manage',
}
/** The right somebody lacks for a section; without a team nobody lacks one. */
function missingFor(s: SettingsSection, me: Me | null) {
  // Whoever answers questions can be in charge of a connected box.
  if (s === 'boxes') return me && !can(me, 'boxes.connect') && !can(me, 'approvals.answer') ? 'boxes.connect' : undefined
  const right = isPluginSection(s) ? 'plugins.use' : NEEDS[s]
  return me && right && !can(me, right) ? right : undefined
}
type SectionGroup = { title: string; sections: SettingsSection[] }
/**
 * Settings' sections now, in their groups; the overview stands before them. What Ace works with is there on a box
 * only, followed by the sections of running plugins (ADR 0041).
 */
export function useSettingsSections(): SectionGroup[] {
  const plugins = useStore((st) => st.plugins)
  const onBox = useStore((st) => st.onBox)
  const me = useMe()
  const boxes = useStore((st) => st.boxes)
  const bot = useBotName()
  const ext = plugins.filter((p) => p.enabled && p.state !== 'off').flatMap((p) => (p.sections || []).map((x) => `ext:${p.id}:${x.id}` as const))
  const groups: SectionGroup[] = [
    { title: bot, sections: ['bot', 'memory', 'automations', 'agents', 'usage'] },
    { title: t('Womit {name} arbeitet', { name: bot }), sections: [...(onBox ? ['ai', 'code', 'apps', 'skills', 'browser'] as const : []), ...ext] },
    // A hosted box is reached through Agentbox Cloud, there is nothing to set up for signing in.
    { title: t('Team'), sections: [...(me ? ['members', 'roles', 'activity'] as const : []), ...(boxes ? ['boxes'] as const : []), ...(me ? [...(me.team.cloud ? [] : ['signin'] as const), 'profile'] as const : [])] },
    { title: t('Diese App'), sections: ['general', 'accounts', 'board', 'projects', 'notifications', 'devices'] },
    { title: t('Diese Box'), sections: ['connection', 'plugins', ...(onBox ? ['data', 'health'] as const : []), 'about'] },
  ]
  return groups.map((g) => ({ ...g, sections: g.sections.filter((s) => !missingFor(s, me)) })).filter((g) => g.sections.length)
}

type Theme = 'system' | 'light' | 'dark'

function ChatSizeRow() {
  const offset = useChatSizeOffset()
  const chat = useChatText()
  const sizes = CHAT_SIZES.map((size) => size + offset)
  return (
    <SettingRow label={t('Schriftgröße im Chat')} description={t('Standard ist {n}. Gilt nur für dieses Gerät.', { n: DEFAULT_CHAT_SIZE + offset })} stack="always" testID="setting-chat-size">
      <View className="gap-3">
        <View className={D ? 'self-start' : undefined}>
          <Segmented fit value={String(chat.fontSize)} options={sizes.map((size) => ({ id: String(size), label: String(size), testID: `chat-size-${size}` }))} onChange={(value) => setChatSize(Number(value) - offset)} />
        </View>
        <View className="max-w-full self-start rounded-2xl border border-border/60 bg-muted px-3.5 py-2">
          <Text style={chat} testID="chat-size-sample">{t('So groß sind die Nachrichten in deinen Chats.')}</Text>
        </View>
      </View>
    </SettingRow>
  )
}

function GeneralSection() {
  const car = useCarMode()
  const voice = useStore((state) => state.voice)
  const local = useLocalLanguages().split(' ').some((language) => language === 'de' || language === 'en')
  const host = useStore((state) => state.gateway && state.speechAvailable)
  const voices: { id: Voice; label: string; testID?: string }[] = [{ id: 'off', label: t('Aus') }]
  if (local) voices.push({ id: 'auto', label: host ? t('Zuerst lokal') : t('Lokal'), testID: 'local-speech' })
  else if (host) voices.push({ id: 'auto', label: t('Nachfragen') })
  if (host) voices.push({ id: 'host', label: 'Agentbox', testID: 'host-speech' })
  const selected = voice === 'host' && !host ? 'auto' : voice
  const gateway = useStore((state) => state.gateway)
  const transcription = useStore((state) => state.transcription)
  const hostDictation = useStore((state) => state.preferHostDictation)
  useEffect(() => { if (gateway) { checkTranscription(); checkSpeech() } }, [gateway])
  const canTranscribe = gateway && transcription === true
  const unavailable = hostDictation && (!gateway || transcription === false)
  const browser = Platform.OS === 'web' && !isDesktop
  const save = (saved: boolean) => { if (!saved) toast(t('Diese Einstellung gilt nur bis zum Neuladen.'), 'error') }
  const { colorScheme } = useColorScheme()
  const [theme, setTheme] = useState<Theme>('system')
  useEffect(() => { AsyncStorage.getItem('hk_theme').then((v) => v && setTheme(v as Theme)) }, [])
  const detailMode = useDetailMode()
  const { width } = useWindowDimensions()
  return (
    <>
      <SettingsGroup title={t('Darstellung')}>
        <SettingRow label={t('Erscheinungsbild')} description={theme === 'system' ? t('Folgt dem System (gerade {mode})', { mode: colorScheme === 'dark' ? t('Dunkel') : t('Hell') }) : undefined} stack testID="setting-theme">
          <Segmented
            fit
            value={theme}
            options={[{ id: 'system', label: t('System') }, { id: 'light', label: t('Hell') }, { id: 'dark', label: t('Dunkel') }]}
            onChange={(v) => { setTheme(v); applyTheme(v); AsyncStorage.setItem('hk_theme', v) }}
          />
        </SettingRow>
        <ChatSizeRow />
        {browser && (
          <SettingRow label={t('Fahrzeugmodus')} description={t('Größere Schrift und Tasten in diesem Browser. Bitte nur im geparkten Auto bedienen.')}>
            <Switch testID="car-mode" value={car} onValueChange={(next) => save(setCarMode(next))} />
          </SettingRow>
        )}
        {/* How a chat or an item opens next to the board (ADR 0045); the same choice as the detail header's menu. */}
        {layoutFor(width) === 'desktop' && (
          <SettingRow label={t('Details öffnen')} description={t('Chats und Einträge seitlich, als Pop-over oder im Vollbild. Gilt für dieses Gerät.')} stack testID="setting-detail-mode">
            <Segmented fit value={detailMode} options={DETAIL_MODES.map((m) => ({ id: m, label: detailModeLabel(m) }))} onChange={(v) => setDetailMode(v)} />
          </SettingRow>
        )}
        <InstallRow />
      </SettingsGroup>
      {(local || host || canTranscribe || unavailable) && <SettingsGroup title={t('Sprachein- und -ausgabe')}>
        {canTranscribe && <SettingRow label={t('Diktat')} stack description={t('Bei Ausfällen übernimmt die Agentbox. „Immer Agentbox“ nutzt sofort den dort eingerichteten Dienst. Je nach Dienst erhält ein Cloud-Anbieter die Aufnahme.')}>
          <Segmented fit value={hostDictation ? 'host' : 'device'}
            options={[{ id: 'device', label: browser ? t('Zuerst Browser') : t('Zuerst Gerät') }, { id: 'host', label: t('Immer Agentbox') }]}
            onChange={(value) => setHostDictation(value === 'host')} />
        </SettingRow>}
        {unavailable && <SettingRow label={t('Diktat')} stack description={t('Die Agentbox kann gerade nicht transkribieren.')}>
          <Button variant="outline" onPress={() => setHostDictation(false)}><Text>{browser ? t('Browser verwenden') : t('Gerät verwenden')}</Text></Button>
        </SettingRow>}
        {(local || host) && <SettingRow label={t('Vorlesen')} stack testID="setting-read-aloud"
          description={host ? t('Je nach Einstellung der Agentbox erhält ein Cloud-Dienst den Text.') : t('Die Stimme auf diesem Gerät liest Antworten vor.')}>
          <Segmented fit value={selected} options={voices} onChange={setVoice} />
        </SettingRow>}
      </SettingsGroup>}
    </>
  )
}

/** Web: install the app (Chrome, Edge, Android: the browser's prompt; Safari: by hand). */
function InstallRow() {
  const [state, setState] = useState<InstallState>(installState)
  useEffect(() => onInstallChange(() => setState(installState())), [])
  if (state === 'none') return null
  return (
    <SettingRow
      label={t('App installieren')}
      testID="setting-install"
      description={state === 'installed' ? t('Läuft als installierte App.') : state === 'prompt' ? t('Eigenes Fenster, Symbol auf dem Home-Bildschirm oder im Dock, Push bei geschlossenem Browser.') : t('In Safari: Teilen → Zum Home-Bildschirm (iPhone, iPad) oder Ablage → Zum Dock hinzufügen (Mac).')}
    >
      {state === 'prompt' && <Button variant="outline" size="sm" onPress={() => promptInstall()}><Text>{t('Installieren')}</Text></Button>}
    </SettingRow>
  )
}

const DAYS = [0, 1, 3, 7, 30]
function BoardSection() {
  const days = useStore((s) => s.days)
  const system = useStore((s) => s.system)
  return (
    <SettingsGroup title={t('Board')}>
      <SettingRow label={t('Zeitraum')} description={t('Chats, die länger nicht aktiv waren, blendet das Board aus.')} stack testID="setting-days">
        <Segmented fit value={String(days)} options={DAYS.map((d) => ({ id: String(d), label: d === 0 ? t('Alle') : d === 1 ? t('1 Tag') : t('{n} Tage', { n: d }) }))} onChange={(v) => setPrefs({ days: Number(v) })} />
      </SettingRow>
      <SettingRow label={t('Cron- und System-Chats zeigen')} description={t('Geplante Läufe und interne Chats')}>
        <Switch value={system} onValueChange={(v) => setPrefs({ system: v })} accessibilityLabel={t('Cron- und System-Chats zeigen')} testID="setting-system" />
      </SettingRow>
    </SettingsGroup>
  )
}

// Which automation entries become a notification on this device (and, with FCM, a push of the backend).
const AUTOMATION_SWITCHES: { key: keyof AutomationPush; label: string; hint: string }[] = [
  { key: 'automations', label: 'Automationen: Meldungen', hint: 'Cron- und Webhook-Läufe, die etwas melden' },
  { key: 'automationErrors', label: 'Automationen: Fehler', hint: 'Fehlgeschlagene oder blockierte Läufe und Fehler aus Skripten' },
  { key: 'notify', label: 'Nachrichten von Skripten', hint: 'Was deine eigenen Skripte dir melden' },
  { key: 'plugins', label: 'Plugins', hint: 'Meldungen eingeschalteter Plugins (ohne Inhalt)' },
  { key: 'systemBot', label: '{name} im Chat-Tab', hint: 'Wenn der System-Bot etwas meldet oder fragt (nicht in seinen Ruhezeiten)' },
]

function NotificationsSection() {
  const several = useSeveralPeople()
  const notify = useNotify()
  const [keep, setKeep] = useState<KeepAliveMode>(keepAliveMode())
  const [blocked, setBlocked] = useState(false)
  const [push, setPush] = useState('')
  const [auto, setAuto] = useState<AutomationPush>(automationPush())
  const pluginsOn = useStore((s) => s.plugins.some((p) => p.enabled))
  // The agent sources plugins registered (GET /api/inbox, SSE agents): only with one is there an agent switch.
  const agentSources = useStore((s) => s.inbox.agentSources)
  const agentLabels = agentSources.map((x) => x.label).join(', ')
  useEffect(() => { loadAutomationPush().then(setAuto) }, [])
  // Web: a subscription this browser already has shows as on.
  useEffect(() => { if (Platform.OS === 'web') webPushEndpoint().then((e) => { if (e) setPush('on') }) }, [])
  return (
    <>
      <SettingsGroup
        title={t('Inbox')}
        description={Platform.OS === 'web'
          ? t('Solange die App läuft (auch nur im Tray), kommen neue Inbox-Einträge als Systembenachrichtigung; ein Klick öffnet den Chat.')
          : t('Solange die App läuft, kommen neue Inbox-Einträge als Systembenachrichtigung. Push bei geschlossener App braucht FCM (siehe README).')}
      >
        {several && (
          <SettingRow label={t('Wovon du hörst')} description={t('Gilt für alle deine Geräte. Karten, die niemandem gehören, melden sich immer.')} stack testID="setting-notify">
            <Segmented fit value={notify} options={[{ id: 'mine', label: t('Meine Karten'), testID: 'notify-mine' }, { id: 'all', label: t('Alle Karten'), testID: 'notify-all' }]} onChange={(v) => { tryBox(setNotify(v)) }} />
          </SettingRow>
        )}
        <SettingRow label={t('Test-Benachrichtigung')} description={t('Prüft, ob dieses Gerät Benachrichtigungen zeigen darf')}>
          <Button variant="outline" size="sm" testID="setting-test-notification" onPress={async () => { const ok = await setupNotifications(true); setBlocked(!ok); if (ok) await testNotification() }}>
            <Text>{t('Senden')}</Text>
          </Button>
        </SettingRow>
        {Platform.OS !== 'web' && (
          <SettingRow label={t('Im Hintergrund verbunden bleiben')} description={t('Android friert Apps im Hintergrund nach Sekunden ein. Eine dezente Daueranzeige hält die Verbindung offen, damit Antworten ankommen. „Immer“ kostet mehr Akku.')} stack>
            <Segmented fit value={keep} options={[{ id: 'auto', label: t('Während Ace arbeitet') }, { id: 'always', label: t('Immer') }, { id: 'off', label: t('Aus') }]} onChange={(v) => { setKeep(v); setKeepAliveMode(v) }} />
          </SettingRow>
        )}
        {(Platform.OS !== 'web' || !isDesktop) && (
          <SettingRow
            label={Platform.OS === 'web' ? t('Push (Web Push)') : t('Push (FCM)')}
            description={!push ? t('Benachrichtigungen auch bei geschlossener App') : push === 'on' ? t('Push ist aktiv.') : push === 'denied' ? t('Benachrichtigungen sind nicht erlaubt.')
              : push === 'needs-install' ? t('Auf dem iPhone und iPad kommt Push nur in der installierten App an: Teilen → Zum Home-Bildschirm, dann dort aktivieren.')
              : push === 'unavailable' ? (Platform.OS === 'web' ? t('Dieser Browser kann keinen Web Push (oder die Seite läuft ohne HTTPS).') : t('Diese App-Version wurde ohne Firebase gebaut (google-services.json fehlt) – nur lokale Benachrichtigungen.'))
              : t('Das Backend kennt noch keinen nativen Push (Backend aktualisieren).')}
          >
            <Button variant="outline" size="sm" testID="setting-push" onPress={async () => setPush(await registerRemotePush())}><Text>{t('Aktivieren')}</Text></Button>
          </SettingRow>
        )}
      </SettingsGroup>
      {blocked && <PermissionNotice kind="notifications" />}
      <SettingsGroup title={t('Automationen und Plugins')} description={agentSources.length ? t('Welche Einträge ohne Chat und welche Agent-Ereignisse eine Benachrichtigung auslösen') : t('Welche Einträge ohne Chat eine Benachrichtigung auslösen')}>
        {AUTOMATION_SWITCHES.filter((sw) => sw.key !== 'plugins' || pluginsOn).map((sw) => (
          <SettingRow key={sw.key} label={t(sw.label, { name: botName() })} description={t(sw.hint)}>
            <Switch value={auto[sw.key] !== false} onValueChange={(v) => { setAuto((a) => ({ ...a, [sw.key]: v })); saveAutomationPush({ [sw.key]: v }) }} accessibilityLabel={t(sw.label, { name: botName() })} />
          </SettingRow>
        ))}
        {agentSources.length > 0 && (
          <SettingRow label={t('Agent-Ereignisse einbeziehen ({sources})', { sources: agentLabels })} description={t('Agent fertig, mit Fehler, an einem Limit oder wartet auf eine Freigabe')} testID="setting-push-agents">
            <Switch value={auto.agents !== false} onValueChange={(v) => { setAuto((a) => ({ ...a, agents: v })); saveAutomationPush({ agents: v }) }} accessibilityLabel={t('Agent-Ereignisse einbeziehen ({sources})', { sources: agentLabels })} />
          </SettingRow>
        )}
      </SettingsGroup>
    </>
  )
}

function useConnectionPath() {
  const [path, setPath] = useState<ConnectionPath | null>(null)
  useEffect(() => {
    const read = () => setPath(getBackend()?.connectionInfo() ?? null)
    read()
    const timer = setInterval(read, 2000)
    return () => clearInterval(timer)
  }, [])
  return path
}

function ConnectionSection() {
  const me = useMe()
  const demo = useStore((s) => s.demo)
  const path = useConnectionPath()
  const b = getBackend()
  const selected = path?.paths.find((p) => p.selected)
  const how = path ? `${path.kind === 'direct' ? t('direkt (UDP, Hole-Punching)') : path.kind === 'relay' ? t('über Relay') : '–'}${selected ? ` · ${selected.rttMs.toFixed(0)} ms` : ''}` : t('keine Verbindung')
  return (
    <>
      <SettingsGroup title={t('Backend')}>
        <InfoRow label={t('Pfad')} value={how} />
        {!!selected && <InfoRow label={t('Adresse')} value={selected.addr} mono />}
        <InfoRow label={t('Backend (Gateway)')} value={b?.gateway.endpointId || '–'} mono />
        {!!b?.gateway.relayUrl && <InfoRow label="Relay" value={b.gateway.relayUrl} mono />}
        <InfoRow label={t('Dieses Gerät')} value={b?.endpointId || '–'} mono />
        {!!b?.relayProblem() && <InfoRow label={t('Relay-Problem')} value={b.relayProblem()!} />}
      </SettingsGroup>
      {/* With a team of its own it is part of signing in from anywhere. */}
      {(!me || me.team.cloud) && <RelayGroup />}
      <SettingsGroup title={t('Geräte')}>
        <SettingRow label={t('Gekoppelte Geräte')} description={t('Neues Gerät koppeln, Geräte umbenennen oder entfernen')}>
          <Button variant="outline" size="sm" onPress={() => showSettings('devices')} testID="connection-open-devices"><Text>{t('Öffnen')}</Text></Button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title={t('Kopplung')}>
        {demo ? (
          <SettingRow label={t('Demo-Modus')} description={t('Beispieldaten, kein Backend')}>
            <Button variant="outline" size="sm" onPress={async () => { await exitDemo(); router.replace('/signin') }}><Text>{t('Demo beenden und anmelden')}</Text></Button>
          </SettingRow>
        ) : (
          <SettingRow label={t('Verbindung vergessen')} description={t('Die App vergisst das Backend. Die Geräte-Identität bleibt, neu koppeln geht jederzeit.')}>
            <Button variant="destructive" size="sm" onPress={async () => {
              if (!(await confirm(t('Verbindung vergessen'), t('Die App vergisst das Backend. Die Geräte-Identität bleibt, neu koppeln geht jederzeit.'), t('Vergessen')))) return
              await unpair()
              router.replace('/')
            }}>
              <Text>{t('Vergessen')}</Text>
            </Button>
          </SettingRow>
        )}
      </SettingsGroup>
    </>
  )
}

const KEYS: [string, string][] = [
  ['⌘K', 'Suchen oder Befehl'], ['⌘N', 'Neuer Chat'], ['⌘B · ⌘I · ⌘L', 'Board · Inbox · Skills & MCPs'],
  ['⌘1–4', 'Spalte des Boards'], ['⌘,', 'Einstellungen'], ['Esc', 'Schließen, eine Ebene zurück'],
]

/** Desktop app: its own updates (lib/desktop-update.ts); a found one shows in the notice at the bottom right. */
function AppUpdateRow() {
  const update = useAppUpdate()
  const description = update.off
    ? t('Diese Version sucht nicht nach Updates (noch kein Update-Schlüssel).')
    : update.available
      ? t('Version {version} ist verfügbar.', { version: update.available.version })
      : t('Sucht beim Start und alle 6 Stunden nach einer neuen Version.')
  return (
    <SettingRow label={t('Updates')} description={description} testID="settings-app-update">
      <Button variant="outline" size="sm" disabled={update.phase !== 'idle'} onPress={checkForUpdates} testID="settings-app-update-check">
        <Text>{update.phase === 'checking' ? t('Sucht …') : t('Nach Updates suchen')}</Text>
      </Button>
    </SettingRow>
  )
}

/** Store app: the answer to the usage-data question (components/AnalyticsConsent.tsx); off drops the random id. */
function AnalyticsRow() {
  const consent = useAnalyticsConsent()
  return (
    <SettingRow label={t('Nutzungsdaten teilen')} description={t('Welche Bildschirme und Funktionen du nutzt, unter einer Zufallsnummer. Nie Chats, Dateien oder dein Backend.')}>
      <Switch value={consent === true} onValueChange={(v) => { void setAnalyticsConsent(v) }} accessibilityLabel={t('Nutzungsdaten teilen')} testID="setting-analytics" />
    </SettingRow>
  )
}

// Web and desktop app carry the release's version (its changelog entry is a must); only the phone app has its own.
const APP_VERSION = Platform.OS === 'web' ? RELEASES[0].version : String(Constants.expoConfig?.version || '–')

function AboutSection() {
  return (
    <>
      <SettingsGroup title="Agentbox">
        <InfoRow label={t('Version')} value={APP_VERSION} />
        <InfoRow label={t('Lizenz')} value="MIT" />
        {isDesktop && <AppUpdateRow />}
        <SettingRow label={t('Einführung')}>
          <Button variant="outline" size="sm" testID="settings-onboarding" onPress={() => router.push('/onboarding')}><Text>{t('Noch einmal ansehen')}</Text></Button>
        </SettingRow>
        {supportEnabled && (
          <SettingRow label={t('Support')} description={t('Fragen, Fehler und Wünsche direkt an den Entwickler')}>
            <Button variant="outline" size="sm" testID="settings-support" onPress={() => router.push('/support')}><Text>{t('Schreib uns')}</Text></Button>
          </SettingRow>
        )}
        {analyticsAvailable && <AnalyticsRow />}
      </SettingsGroup>
      <BoxUpdateGroup />
      <SignInGroup />
      <ChangelogGroup />
      {D && (
        <SettingsGroup title={t('Tastenkürzel')}>
          {KEYS.map(([k, what]) => (
            <SettingRow key={k} label={t(what)}><Kbd>{k}</Kbd></SettingRow>
          ))}
        </SettingsGroup>
      )}
    </>
  )
}

/** Settings can be the first page that opens, before the backend answers. A lost connection later changes nothing. */
function useConnectedOnce() {
  const auth = useStore((s) => s.auth)
  const [connected, setConnected] = useState(auth === 'ok')
  if (auth === 'ok' && !connected) setConnected(true)
  return { connected, waiting: !connected && (auth === 'unknown' || auth === 'connecting') }
}

const TEAM_SECTIONS: SettingsSection[] = ['members', 'roles', 'activity', 'signin', 'profile']
/** One section's content, under its head. `item`: one person or role of it, with a head of its own. */
export function SectionContent({ section, item }: { section: SettingsSection; item?: string }) {
  const me = useMe()
  const bot = useBotName()
  const meta = sectionMeta(section, bot)
  const boxes = useStore((s) => s.boxes)
  const { connected, waiting } = useConnectedOnce()
  if (waiting && section !== 'connection' && section !== 'accounts') return <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>
  const missing = missingFor(section, me)
  if (missing || (!me && TEAM_SECTIONS.includes(section)) || (!boxes && section === 'boxes')) {
    return (
      <View className={SECTION_GAP} testID={`settings-section-${section}`}>
        {D && <SectionHead title={meta.label} description={meta.description} />}
        {missing ? <NoAccess right={missing} /> : <Text className="text-sm text-muted-foreground">{t('Dafür braucht deine Agentbox zuerst ein Update.')}</Text>}
      </View>
    )
  }
  // The key: sections load their data once, so they start again when the backend is there.
  return (
    <View key={String(connected)} className={SECTION_GAP} testID={`settings-section-${section}`}>
      {D && !item && <SectionHead title={meta.label} description={meta.description} />}
      {section === 'members' && (item ? <PersonPage id={item} /> : <MembersSection />)}
      {section === 'roles' && (item ? <RolePage id={item} /> : <RolesSection />)}
      {section === 'activity' && <ActivitySection />}
      {section === 'boxes' && (item ? <BoxPage id={item} /> : <BoxesSection />)}
      {section === 'signin' && <SignInSection />}
      {section === 'profile' && <ProfileSection />}
      {section === 'overview' && <Overview />}
      {section === 'ai' && <AiSection />}
      {section === 'code' && <CodeSection />}
      {section === 'apps' && <AppsSection />}
      {section === 'skills' && <SkillsSection />}
      {section === 'browser' && <BrowserSection />}
      {section === 'general' && <GeneralSection />}
      {section === 'accounts' && <AccountsSection />}
      {section === 'board' && <BoardSection />}
      {section === 'projects' && <ProjectsSection />}
      {section === 'bot' && <Settled><AboutWork /><SystemBotSection /></Settled>}
      {section === 'automations' && <AutomationsSection />}
      {section === 'memory' && <MemorySection />}
      {section === 'agents' && <AgentsSection />}
      {section === 'usage' && <UsageSection />}
      {section === 'notifications' && <NotificationsSection />}
      {section === 'devices' && <DevicesSection />}
      {section === 'connection' && <ConnectionSection />}
      {section === 'data' && <DataSection />}
      {section === 'health' && <HealthSection />}
      {section === 'plugins' && <PluginsSection />}
      {section === 'about' && <AboutSection />}
      {isPluginSection(section) && <PluginSection key={section} {...pluginSectionOf(section)} />}
      <AccountHint section={section} />
    </View>
  )
}

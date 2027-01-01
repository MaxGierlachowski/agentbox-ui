// Settings → the system bot (ADR 0032), titled with its name (default "Ace"): the switch, its name, model
// and autonomy, which events it hears and its limits; its Hermes profile, the rules it learned (editable),
// its memory (read only), what it did (each action with undo) and its log. Since 0.11.1 (ADR 0035): the data
// sources it may read (BotDataSources), its model read from and written into its profile, and a note after the
// migration that gave it a memory and skills of its own. All of it is the backend's
// (GET/PUT /api/settings, /api/system-bot/*), so every device shows the same.
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, Eye, Lock, PauseCircle, Plus, Trash2, Undo2, X } from 'lucide-react-native'
import type { AgentProfile, BotBuiltinRule, BotEventKind, BotLogEntry, BotRule, BotSkill, HermesSettings, ModelOptions, SystemBotStatus } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { ModelPicker, useModelOptions } from '@/components/ModelPicker'
import { actionText } from '@/components/chat/BotPost'
import { dismissBotMigrationNote, dropPendingBotPost, loadAgentProfiles, loadBotSettings, readBotSkill, removeBotMemory, removeBotRule, removeBotSkill, saveBotRules, sendHeldPush, setAgentModel, showPendingBotPost, toggleBotSkill, undoBotAction, useStore } from '@/lib/store'
import { ApiError } from '@/lib/connection'
import { QUIET } from '@/lib/ace-rules'
import { saveBot, setBotStatus, useBotSettings } from '@/lib/bot-settings'
import { AceSuggestionsGroup } from './AceSuggestionsGroup'
import { BotDataSources } from './BotDataSources'
import { BotProjectPicker, ConsultRow } from './BotConsults'
import { confirm } from '@/lib/confirm'
import { Markdown } from '@/components/Markdown'
import { DEFAULT_MODEL, decodeChoice, encodeChoice, modelName } from '@/lib/models'
import { lang, relTime, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { showSettings } from '@/lib/nav'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'
import { useSettled } from './Settled'

// The name the section list shows; the last one loaded (the backend keeps it, default "Ace").
let shownName = 'Ace'
const nameListeners = new Set<(n: string) => void>()
const setShownName = (n: string) => { shownName = n || 'Ace'; nameListeners.forEach((f) => f(shownName)) }
export const botName = () => shownName
/** The bot's name for the section list, updated once Settings loaded it. */
let nameLoaded = false
export function useBotName() {
  const [name, setName] = useState(shownName)
  useEffect(() => {
    nameListeners.add(setName)
    if (!nameLoaded) { nameLoaded = true; loadBotSettings().then((v) => setShownName(v.settings.systemBot.name)).catch(() => { nameLoaded = false }) }
    return () => { nameListeners.delete(setName) }
  }, [])
  return name
}

type Bot = HermesSettings['systemBot']
const EVENTS: { key: BotEventKind; label: string; hint: string }[] = [
  { key: 'column', label: 'Board', hint: 'Karten, die die Spalte wechseln' },
  { key: 'turn', label: 'Chats', hint: 'Turns, die fertig sind oder hängen' },
  { key: 'agent', label: 'Agents', hint: 'Fertig, Fehler, Limit, Freigabe' },
  { key: 'inbox', label: 'Inbox', hint: 'Cron, Webhooks, notify, Plugins, abgelaufener Snooze' },
  { key: 'idle', label: 'Liegengeblieben', hint: 'Karten, die lange in „Wartet“ liegen' },
]
const OUTCOME: Record<string, string> = {
  posted: 'Gepostet', silent: 'Still', unchanged: 'Unverändert', budget: 'Tagesbudget', pause: 'Pause', duplicate: 'Doppelt',
  'bad-answer': 'Unklare Antwort', error: 'Fehler', stale: 'Veraltet', refused: 'Abgelehnt', declined: 'Nicht erlaubt',
  paused: 'Pausiert', resumed: 'Fortgesetzt', acted: 'Selbst erledigt', muted: 'Stumm (Regel)', resolved: 'Erledigt sich', withdrawn: 'Zurückgezogen',
  restored: 'Wiederhergestellt', learned: 'Gelernt', migrated: 'Migriert', conversation: 'Gespräch', review: 'Rückblick',
  held: 'Zurückgehalten', expired: 'Verfallen', dropped: 'Verworfen', 'rule-rejected': 'Regel abgelehnt', 'rule-removed': 'Regel gelöscht',
}
/** A built-in rule in the UI language (0.12.1): German and English are kept in server/src/ace-policy.mjs. */
export const builtinText = (r: BotBuiltinRule) => (lang === 'de' ? { title: r.title, text: r.textDe || r.text } : { title: r.titleEn || t(r.title), text: r.text })
const builtinTitle = (list: BotBuiltinRule[] | undefined, id: string) => { const r = list?.find((x) => x.id === id); return r ? builtinText(r).title : id }
/** Where a rule came from: by the user, or learned by Ace (from which event, by feedback or a run). */
export function ruleOrigin(r: BotRule, name: string) {
  if (r.by === 'user') return t('von dir')
  const o = r.origin
  if (!o) return t('von {name} gelernt', { name })
  return o.title ? t('von {name} gelernt, aus „{title}“', { name, title: o.title }) : t('von {name} gelernt', { name })
}
/** Why the post policy did not post (server/src/ace-policy.mjs judge), in German. */
const DOWNGRADED: Record<string, string> = {
  'FYI/status ("no action needed") is never a post': 'FYI/Status ist nie ein Post',
  'acted within autonomy: logged, not posted': 'selbst erledigt, nur im Log',
  'a proposal without concrete actions is not a post': 'Vorschlag ohne konkrete Aktion',
  'feedback runs never post': 'Feedback wird nie gepostet',
}
/** What a refusal of Hermes' gateway means (its reason code; the backend's log line says the same in English). */
const REFUSAL: Record<string, string> = {
  permission_denied: 'die Verbindung zum Gateway darf in seiner Session nicht handeln',
  profile_mismatch: 'sein Profil wird von diesem Gateway nicht bedient (Neustart: hermes gateway restart)',
  not_found: 'die Session gibt es im Gateway nicht mehr',
  runtime_draining: 'Gateway oder Profil starten gerade neu',
}
/** A log line's text: a refusal readable, with Hermes' code; everything else as the backend wrote it. */
export function logText(e: Pick<BotLogEntry, 'outcome' | 'reason' | 'message' | 'refusal' | 'downgraded'>, name: string) {
  const r = e.refusal
  if (!r) return [e.downgraded ? t(DOWNGRADED[e.downgraded] || e.downgraded) : '', e.reason || e.message || ''].filter(Boolean).join(' – ')
  const why = [r.detail, REFUSAL[r.code] ? t(REFUSAL[r.code]) : ''].filter(Boolean).join(' – ')
  if (e.outcome === 'paused') return t('Läufe von {name} pausiert: Agentbox hat sie mehrmals nacheinander abgelehnt ({code})', { name, code: r.code })
  return why ? t('Agentbox hat den Lauf abgelehnt ({code}): {why}', { code: r.code, why }) : t('Agentbox hat den Lauf abgelehnt ({code})', { code: r.code })
}
const PROFILE: Record<SystemBotStatus['profile']['mode'], string> = { profile: 'Eigenes Profil', fallback: 'Ausweichmodus', off: 'Aus', pending: 'Wird angelegt' }

/** A number field that saves on blur (out-of-range values: the backend clamps). */
function NumberField({ value, onSave, testID, suffix }: { value: number; onSave: (n: number) => void; testID: string; suffix?: string }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => { const n = Number(text); if (Number.isFinite(n) && n !== value) onSave(n); else setText(String(value)) }
  return (
    <View className="flex-row items-center gap-2">
      <Input value={text} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} keyboardType="number-pad" className={cn('text-right', D ? 'w-20' : 'w-24')} testID={testID} />
      {!!suffix && <Text className="text-xs text-muted-foreground">{suffix}</Text>}
    </View>
  )
}

function TextField({ value, onSave, testID, className, placeholder, label }: { label?: string; value: string; onSave: (s: string) => void; testID: string; className?: string; placeholder?: string }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = () => { if (text.trim() && text.trim() !== value) onSave(text.trim()); else setText(value) }
  return <Input value={text} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} placeholder={placeholder} className={className} testID={testID} {...(label ? { accessibilityLabel: label } : {})} />
}

/** One skill of the bot: name, what it is for, made or patched by it; tap shows its SKILL.md. */
function SkillRow({ skill, onToggle, onRemove }: { skill: BotSkill; onToggle: (v: boolean) => void; onRemove: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const open = () => { if (text != null) { setText(null); return } readBotSkill(skill.name).then((r) => setText(r.text)).catch((e) => setText(String(e?.message || e))) }
  return (
    <View testID={`bot-skill-${skill.name}`}>
      <SettingRow
        label={(
          <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={t('Skill „{name}“ lesen', { name: skill.name })} className="flex-row items-center gap-1.5" testID={`bot-skill-open-${skill.name}`}>
            <Icon as={ChevronRight} size={14} tone="muted-foreground" style={{ transform: [{ rotate: text != null ? '90deg' : '0deg' }] }} />
            <Text className={cn('font-mono font-medium', D ? 'text-dense' : 'text-touch', !skill.enabled && 'text-muted-foreground line-through')} numberOfLines={1}>{skill.name}</Text>
            <Badge variant={skill.origin === 'created' ? 'info' : 'muted'} size="sm"><Text>{skill.origin === 'created' ? t('angelegt') : skill.origin === 'bundled' ? t('eingebaut') : t('geerbt, angepasst')}</Text></Badge>
          </Pressable>
        )}
        description={[skill.description, skill.at ? relTime(Date.parse(skill.at) / 1000) : ''].filter(Boolean).join(' · ')}
      >
        {skill.origin === 'bundled'
          ? <Icon as={Lock} size={14} tone="muted-foreground" accessibilityLabel={t('Eingebaut')} testID={`bot-skill-locked-${skill.name}`} />
          : <>
            <Switch value={skill.enabled} onValueChange={onToggle} accessibilityLabel={t('Skill „{name}“ an', { name: skill.name })} testID={`bot-skill-enabled-${skill.name}`} />
            <Button variant="ghost" size="icon" onPress={onRemove} accessibilityLabel={t('Skill entfernen')} testID={`bot-skill-remove-${skill.name}`}><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>
          </>}
      </SettingRow>
      {text != null && <View className="mx-4 mb-3 rounded-md border border-border bg-muted/40 p-3" testID={`bot-skill-text-${skill.name}`}><Markdown text={text.replace(/^---\n[\s\S]*?\n---\n?/, '').trim()} /></View>}
    </View>
  )
}

/**
 * On a box: the model of his chats, the served profile's own (the same value as its row under Agents). It is not
 * his model in the background: each is set on its own.
 */
function ChatsModelRow({ name, options }: { name: string; options: ModelOptions }) {
  const [row, setRow] = useState<AgentProfile | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    loadAgentProfiles().then((v) => setRow(v.profiles.find((p) => p.name === v.served) ?? null), (e) => setError(String(e?.message || e)))
  }, [])
  if (!row && !error) return null
  const pick = (v: string) => {
    const c = decodeChoice(v)
    if (!row || !c || (c.model === row.model?.model && (c.provider || null) === (row.model?.provider || null))) return
    setError('')
    setAgentModel(row.name, { model: c.model, provider: c.provider || null })
      .then((r) => setRow(r.profiles.find((p) => p.name === r.served) ?? null), (e) => setError(String(e?.message || e)))
  }
  return (
    <SettingRow label={t('Modell in Chats')} description={error ? <Text className="text-xs text-destructive" testID="bot-chats-model-error">{error}</Text> : t('Wenn du mit {name} chattest', { name })} stack testID="bot-chats-model">
      {!!row && <ModelPicker wide={D} options={options} value={row.model ? encodeChoice({ provider: row.model.provider || '', model: row.model.model }) : ''} onChange={pick} withDefault={false} fallbackLabel={row.model ? modelName(row.model.model) : t('kein Modell gesetzt')} testID="bot-chats-model-picker" label={t('Modell in Chats')} />}
    </SettingRow>
  )
}

export function PushLimits() {
  const { view, error } = useBotSettings()
  const [sending, setSending] = useState('')
  const [failed, setFailed] = useState('')
  const bot = view?.settings.systemBot
  const queue = view?.systemBot.pushGate
  if (!bot || !queue) return error ? <Text>{t('Einstellungen nicht geladen: {error}', { error })}</Text> : null
  const save = (systemBot: Partial<Bot>) => saveBot({ systemBot })
  const reasons = {
    busy: t('Termin läuft'), away: t('Abwesend'), budget: t('Tageslimit erreicht'),
    quiet: t('Ruhezeiten'), unavailable: t('Noch kein Gerät hat die Nachricht angenommen.'),
  }
  const send = async (id: string) => {
    setSending(id)
    setFailed('')
    try {
      const status = await sendHeldPush(id)
      await setBotStatus(Promise.resolve(status))
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        await setBotStatus(loadBotSettings().then((settings) => settings.systemBot))
      } else setFailed(id)
    } finally { setSending('') }
  }
  return (
    <>
      <SettingsGroup title={t('Push-Limit')} description={t('Fragen und Freigaben zählen nicht zum Tageslimit. Nur als dringend markierte Nachrichten können Ruhezeiten umgehen.')}>
        <SettingRow label={t('Push-Nachrichten begrenzen')} description={t('Skripte und {name} teilen sich ein Tageslimit.', { name: bot.name })}>
          <Switch value={!!bot.limitPush} onValueChange={(limitPush) => save({ limitPush })} testID="push-limit" />
        </SettingRow>
        {bot.limitPush && <SettingRow label={t('Nachrichten pro Tag')}>
          <NumberField value={bot.budgetPerDay} onSave={(budgetPerDay) => save({ budgetPerDay })} testID="push-daily" />
        </SettingRow>}
        {bot.limitPush && <SettingRow label={t('Während Terminen zurückhalten')}>
          <Switch value={!!bot.holdBusy} onValueChange={(holdBusy) => save({ holdBusy })} testID="push-busy" />
        </SettingRow>}
        {bot.limitPush && <SettingRow label={t('Bei Abwesenheit zurückhalten')}>
          <Switch value={!!bot.holdAway} onValueChange={(holdAway) => save({ holdAway })} testID="push-away" />
        </SettingRow>}
      </SettingsGroup>
      {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="text-sm text-destructive">{t('Änderung nicht gespeichert.')}</Text>}
      {queue.held.length > 0 && <SettingsGroup title={t('Zurückgehalten')}>
        {queue.held.map((entry) => (
          <SettingRow key={entry.id} label={entry.title} description={failed === entry.id
            ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="text-sm text-destructive">{t('Nicht gesendet. Prüfe Ruhezeiten und Geräteeinstellungen.')}</Text>
            : reasons[entry.why]} stack>
            <Button variant="outline" disabled={!!sending} onPress={() => send(entry.id)} accessibilityLabel={t('Jetzt senden: {title}', { title: entry.title })} testID={`push-send-${entry.id}`}>
              <Text>{t('Jetzt senden')}</Text>
            </Button>
          </SettingRow>
        ))}
      </SettingsGroup>}
    </>
  )
}

export function SystemBotSection() {
  const { view, error } = useBotSettings()
  const [rule, setRule] = useState('')
  const models = useModelOptions()
  const places = useStore((s) => s.places)
  const onBox = useStore((s) => s.onBox)
  const name = view?.settings.systemBot.name
  useEffect(() => { if (name) setShownName(name) }, [name])
  useSettled(!!view || !!error)
  if (error) return <Text className="text-sm text-muted-foreground">{t('Einstellungen nicht geladen: {error}', { error })}</Text>
  if (!view) return null
  const bot = view.settings.systemBot
  const status = view.systemBot
  const setBot = (p: Partial<Bot>) => saveBot({ systemBot: p })
  // Only what changed (the backend merges): two quick edits must not undo each other.
  const setConsult = (p: Partial<Bot['consult']>) => saveBot({ systemBot: { consult: p } })
  const withStatus = setBotStatus
  const modelValue = (m: HermesSettings['models']['chat']) => (m ? encodeChoice(m) : DEFAULT_MODEL)
  const pick = (k: 'chat' | 'systemBot') => (v: string) => saveBot({ models: { [k]: decodeChoice(v) ?? null } })
  const rules = status.rules
  const addRule = () => { if (!rule.trim()) return; withStatus(saveBotRules([...rules.map((r) => ({ id: r.id, text: r.text })), rule.trim()])); setRule('') }
  const editRule = (id: string, text: string) => withStatus(saveBotRules(rules.map((r) => ({ id: r.id, text: r.id === id ? text : r.text }))))
  const dropRule = (id: string) => withStatus(removeBotRule(id))
  // His questions to helpers stand in the log at their time; the run an answer woke is shown with its question.
  const consults = status.consults || []
  const asked = new Set(consults.filter((c) => c.outcome).map((c) => `consult:${c.id}`))
  const log = [
    ...status.log.filter((e) => e.outcome === 'error' || e.outcome === 'bad-answer' || !asked.has(e.key)).map((e) => ({ at: e.at, e, c: null })),
    ...consults.map((c) => ({ at: c.at, e: null, c })),
  ].sort((a, b) => b.at - a.at).slice(0, 40)
  return (
    <>
      <SettingsGroup
        title={bot.name}
        description={t('{name} ist der System-Bot: er sieht, was auf dem Board, in Chats, bei Agents und in der Inbox passiert, erledigt Kleines selbst und meldet sich im Chat-Tab nur, wenn du etwas wissen oder entscheiden solltest. Alles, was er tut, lässt sich rückgängig machen.', { name: bot.name })}
        testID="bot-settings"
      >
        {!!status.paused && bot.enabled && (
          <View className="mx-4 my-3" testID="bot-paused">
            <Notice tone="warning" icon={PauseCircle} title={t('{name} pausiert bis {time}', { name: bot.name, time: new Date(status.paused.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}>
              <Text className={cn('text-warning-foreground', D ? 'text-xs' : 'text-sm')}>{t('Agentbox hat {n} Läufe nacheinander abgelehnt ({code}){why}. Danach versucht er es wieder; eine Änderung an seinen Einstellungen, seinem Modell oder seinen Datenquellen startet ihn sofort.', { n: status.paused.count, code: status.paused.code, why: REFUSAL[status.paused.code] ? `: ${t(REFUSAL[status.paused.code])}` : '' })}</Text>
            </Notice>
          </View>
        )}
        <SettingRow label={t('{name} einschalten', { name: bot.name })} description={t('Aus: keine Läufe, keine Posts')}>
          <Switch value={bot.enabled} onValueChange={(v) => setBot({ enabled: v })} testID="bot-enabled" />
        </SettingRow>
        <SettingRow label={t('Name')} description={t('So heißt er im Chat-Tab, im Log und hier')}>
          <TextField value={bot.name} onSave={(name) => setBot({ name })} className={D ? 'w-40' : 'w-36'} testID="bot-name" />
        </SettingRow>
        <SettingRow label={t('Selbstständigkeit')} description={t('Vorsichtig: nur fragen. Normal: verschieben, archivieren, snoozen, Entwürfe. Voll: auch Karten starten und in Threads schreiben. Löschen, Externes, Geheimnisse und Zahlungen nie ohne Frage.')} stack>
          <Segmented fit value={bot.autonomy} onChange={(autonomy) => setBot({ autonomy })} options={[{ id: 'cautious', label: t('Vorsichtig'), testID: 'bot-autonomy-cautious' }, { id: 'normal', label: t('Normal'), testID: 'bot-autonomy-normal' }, { id: 'full', label: t('Voll'), testID: 'bot-autonomy-full' }]} />
        </SettingRow>
        {places && <SettingRow label={t('Projekt')} testID="bot-project-row" description={status.projectMissing
          ? <Text className="text-xs text-warning-foreground" testID="bot-project-missing">{t('Das gewählte Projekt gibt es nicht mehr. Bis du ein anderes wählst, legt {name} ohne ausdrückliches Projekt nichts an.', { name: bot.name })}</Text>
          : t('Hier landen Karten, Entwürfe, Chats und Fragen von {name}, wenn er kein anderes Projekt nennt', { name: bot.name })}>
          <BotProjectPicker value={bot.project} missing={!!status.projectMissing} onChange={(project) => setBot({ project })} />
        </SettingRow>}
        {models && onBox && <ChatsModelRow name={bot.name} options={models as ModelOptions} />}
        {models && (
          <SettingRow label={onBox ? t('Modell im Hintergrund') : t('Modell von {name}', { name: bot.name })} description={(
            <View className="gap-0.5">
              <Text className="text-xs text-muted-foreground">{onBox ? t('Wenn er auf Board, Agents und Inbox achtet; unabhängig vom Modell in Chats') : status.profile.mode === 'profile' ? t('Steht in seinem Profil ({profile}); Standard = das Modell deines Profils', { profile: status.profile.name }) : t('Für seine Läufe; Standard = das Modell des Gateways')}</Text>
              {/* Settings → Agents (ADR 0040) edits the same value, next to the other profiles' models. */}
              {status.profile.mode === 'profile' && (
                <Pressable onPress={() => showSettings('agents')} accessibilityRole="link" testID="bot-model-agents-link">
                  <Text className="text-xs text-primary underline">{t('Alle Profile und ihre Modelle: Agents')}</Text>
                </Pressable>
              )}
            </View>
          )} stack>
            <ModelPicker wide={D} options={models as ModelOptions} value={modelValue(view.settings.models.systemBot)} onChange={pick('systemBot')} withDefault={!onBox} fallbackLabel={view.settings.models.systemBot?.model} testID="bot-model-picker" />
          </SettingRow>
        )}
        {/* On a box chats take the served profile's model (the row above); one set here before stays visible, so it can be taken back. */}
        {models && (!onBox || !!view.settings.models.chat) && (
          <SettingRow label={t('Modell für neue Chats')} description={t('Neue Chats ohne eigene Wahl, auf dem Board und im Chat-Tab')} stack>
            <ModelPicker wide={D} options={models as ModelOptions} value={modelValue(view.settings.models.chat)} onChange={pick('chat')} fallbackLabel={view.settings.models.chat?.model} />
          </SettingRow>
        )}
      </SettingsGroup>

      <BotDataSources key={status.profile.mode} name={bot.name} />

      <SettingsGroup title={t('Worauf {name} achtet', { name: bot.name })}>
        {EVENTS.map((e) => (
          <SettingRow key={e.key} label={t(e.label)} description={t(e.hint)}>
            <Switch value={bot.events[e.key]} onValueChange={(v) => setBot({ events: { ...bot.events, [e.key]: v } })} testID={`bot-event-${e.key}`} />
          </SettingRow>
        ))}
        <SettingRow label={t('Liegengeblieben nach')} description={t('Wann eine wartende Karte als liegengeblieben gilt')}>
          <NumberField value={bot.idleHours} onSave={(idleHours) => setBot({ idleHours })} suffix={t('Std.')} testID="bot-idle-hours" />
        </SettingRow>
      </SettingsGroup>

      <AceSuggestionsGroup bot={bot} suggestions={status.suggestions} />

      <SettingsGroup title={t('Grenzen')} description={t('Damit er nicht nervt: Ereignisse werden gebündelt, pro Karte gibt es eine Pause, Gleiches wird nicht wiederholt. Fragen zählen nicht zum Tageslimit.')}>
        <SettingRow label={t('Vorschläge pro Tag')} description={t('Zählt Vorschläge und Releases. Fragen, Freigaben und Fehler zählen nicht dazu. Was darüber liegt, hält er zurück und zeigt es, sobald das Budget es erlaubt.')}>
          <NumberField value={bot.budgetPerDay} onSave={(budgetPerDay) => setBot({ budgetPerDay })} testID="bot-budget" />
        </SettingRow>
        <SettingRow label={t('Bündeln')} description={t('Wartet so lange auf weitere Ereignisse derselben Karte')}>
          <NumberField value={bot.debounceSeconds} onSave={(debounceSeconds) => setBot({ debounceSeconds })} suffix={t('Sek.')} testID="bot-debounce" />
        </SettingRow>
        <SettingRow label={t('Pause je Karte')} description={t('Nach einem Post zur selben Karte')}>
          <NumberField value={bot.pauseMinutes} onSave={(pauseMinutes) => setBot({ pauseMinutes })} suffix={t('Min.')} testID="bot-pause" />
        </SettingRow>
        <SettingRow label={t('Nicht wiederholen')} description={t('Dieselbe Meldung kommt so lange nicht noch einmal')}>
          <NumberField value={bot.dedupeDays} onSave={(dedupeDays) => setBot({ dedupeDays })} suffix={t('Tage')} testID="bot-dedupe" />
        </SettingRow>
        <SettingRow label={t('Mindest-Sicherheit')} description={t('Darunter macht er nichts selbst, sondern fragt')}>
          <NumberField value={bot.minConfidence} onSave={(minConfidence) => setBot({ minConfidence })} suffix="%" testID="bot-confidence" />
        </SettingRow>
        <SettingRow label={t('Ruhezeiten')} description={t('Während der Ruhezeiten erscheinen Beiträge ohne Push-Nachricht. Ausgenommen sind als dringend markierte Skriptfragen.')}>
          <Switch value={!!bot.quietHours} onValueChange={(v) => setBot({ quietHours: v ? QUIET : null })} testID="bot-quiet" />
        </SettingRow>
        {!!bot.quietHours && (
          <SettingRow label={t('Von – bis')}>
            <TextField value={bot.quietHours.from} onSave={(from) => setBot({ quietHours: { ...bot.quietHours!, from } })} className="w-20 text-center" testID="bot-quiet-from" />
            <Text className="text-muted-foreground">–</Text>
            <TextField value={bot.quietHours.to} onSave={(to) => setBot({ quietHours: { ...bot.quietHours!, to } })} className="w-20 text-center" testID="bot-quiet-to" />
          </SettingRow>
        )}
      </SettingsGroup>

      <SettingsGroup title={t('Fragen an andere Agents')} description={t('Fehlt {name} eine Auskunft, fragt er im Hintergrund ein anderes Profil, ohne Karte und ohne Chat. Der Helfer liest nur; will er etwas ändern, landet die Freigabe bei dir in der Inbox. „Voll“: er fragt selbst, „Normal“: nur auf deinen Wunsch, „Vorsichtig“: nie.', { name: bot.name })} testID="bot-consult-limits">
        <SettingRow label={t('Fragen pro Tag')} description={t('0 schaltet sie ab')}>
          <NumberField value={bot.consult.perDay} onSave={(perDay) => setConsult({ perDay })} testID="bot-consult-per-day" />
        </SettingRow>
        <SettingRow label={t('Gleichzeitig offen')}>
          <NumberField value={bot.consult.parallel} onSave={(parallel) => setConsult({ parallel })} testID="bot-consult-parallel" />
        </SettingRow>
        <SettingRow label={t('Höchste Laufzeit')} description={t('Je Frage; das Warten auf deine Freigabe zählt nicht')}>
          <NumberField value={bot.consult.timeoutMinutes} onSave={(timeoutMinutes) => setConsult({ timeoutMinutes })} suffix={t('Min.')} testID="bot-consult-timeout" />
        </SettingRow>
        <SettingRow label={t('Gleiche Frage erst wieder nach')} description={t('An dasselbe Profil')}>
          <NumberField value={bot.consult.cooldownHours} onSave={(cooldownHours) => setConsult({ cooldownHours })} suffix={t('Std.')} testID="bot-consult-cooldown" />
        </SettingRow>
        <SettingRow label={t('Längste Antwort')} description={t('Was darüber liegt, wird gekürzt')}>
          <NumberField value={bot.consult.answerChars} onSave={(answerChars) => setConsult({ answerChars })} suffix={t('Zeichen')} testID="bot-consult-answer" />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t('Profil und Gedächtnis')} description={t('{name} läuft in einem eigenen Profil mit eigener SOUL, eigenem Gedächtnis und eigenen Skills. Dein Gedächtnis und deine Skills sind nicht darin.', { name: bot.name })} testID="bot-profile-group">
        {!!status.migration && (
          <SettingRow testID="bot-migration-note"
            label={<Text className="text-xs text-muted-foreground">{t('Seit {version} hat {name} ein eigenes Gedächtnis und eigene Skills: {m} Einträge und {s} Skills aus deinem Profil liegen in {backup}.', { version: status.migration.version, name: bot.name, m: status.migration.memoryRemoved, s: status.migration.skillsMoved, backup: status.migration.backup || '' })}</Text>}>
            <Button variant="ghost" size="icon" onPress={() => withStatus(dismissBotMigrationNote())} accessibilityLabel={t('Hinweis ausblenden')} testID="bot-migration-dismiss"><Icon as={X} size={14} tone="muted-foreground" /></Button>
          </SettingRow>
        )}
        <SettingRow label={t('Profil')} description={status.profile.error || undefined}>
          <Text className={cn('font-mono text-muted-foreground', D ? 'text-xs' : 'text-sm')} testID="bot-profile">{status.profile.name}</Text>
          <Badge variant={status.profile.mode === 'profile' ? 'success' : status.profile.mode === 'fallback' ? 'warning' : 'muted'} size="sm"><Text>{t(PROFILE[status.profile.mode])}</Text></Badge>
        </SettingRow>
        <SettingRow label={t('Heute')} description={status.running ? t('Läuft gerade') : status.queued ? t('{n} Ereignisse warten', { n: status.queued }) : t('Nichts in der Warteschlange')}>
          <Text className="text-xs text-muted-foreground" testID="bot-today">{[t('{n} von {max} Vorschlägen', { n: status.postsToday, max: bot.budgetPerDay }), status.asksToday ? t('{n} Fragen (zählen nicht)', { n: status.asksToday }) : ''].filter(Boolean).join(' · ')}</Text>
        </SettingRow>
        {(status.pending || []).map((h) => (
          <SettingRow key={h.id} testID={`bot-pending-${h.id}`}
            label={<Text className={cn(D ? 'text-dense' : 'text-touch')} numberOfLines={2}>{h.message}</Text>}
            description={t('Zurückgehalten (Tagesbudget) {when}{title}', { when: relTime(h.at / 1000), title: h.title ? ` · ${h.title}` : '' })}>
            <Button variant="outline" size="sm" onPress={() => withStatus(showPendingBotPost(h.id))} testID={`bot-pending-show-${h.id}`}><Icon as={Eye} size={14} /><Text>{t('Jetzt zeigen')}</Text></Button>
            <Button variant="ghost" size="icon" onPress={() => withStatus(dropPendingBotPost(h.id))} accessibilityLabel={t('Verwerfen')} testID={`bot-pending-drop-${h.id}`}><Icon as={X} size={14} tone="muted-foreground" /></Button>
          </SettingRow>
        ))}
      </SettingsGroup>

      <SettingsGroup
        title={t('Skills von {name}', { name: bot.name })}
        description={t('Agentbox schaut nach Gesprächen mit dir und nach deinem Feedback auf das Gesagte zurück und legt dabei Skills an oder passt sie an. Die nächsten Läufe von {name} laden sie.', { name: bot.name })}
        testID="bot-skills"
        footer={status.inheritedSkills ? <Text className="px-1 text-xs text-muted-foreground">{t('Dazu {n} geerbte Skills (von Agentbox mitgebracht, nicht von {name} angelegt)', { n: status.inheritedSkills, name: bot.name })}</Text> : undefined}
      >
        {!status.skills?.length && <SettingRow label={t('Noch keine eigenen Skills')} />}
        {(status.skills || []).map((sk) => (
          <SkillRow key={sk.name} skill={sk}
            onToggle={(v) => withStatus(toggleBotSkill(sk.name, v))}
            onRemove={async () => { if (await confirm(t('Skill „{name}“ entfernen?', { name: sk.name }), t('Er wird archiviert (skills/.archive im Profil von {bot}) und nicht mehr geladen.', { bot: bot.name }), t('Entfernen'))) withStatus(removeBotSkill(sk.name)) }} />
        ))}
      </SettingsGroup>

      <SettingsGroup title={t('Gedächtnis')} description={t('Was {name} sich in seinem Gedächtnis gemerkt hat. Entferne Einträge, die nicht mehr stimmen.', { name: bot.name })} testID="bot-memory">
        {!(status.memoryEntries || []).length && <SettingRow label={t('Noch leer')} />}
        {(status.memoryEntries || []).map((e) => (
          <SettingRow key={e.id} label={<Text selectable className={cn(D ? 'text-dense' : 'text-touch')} testID={`bot-memory-${e.id}`}>{e.text}</Text>}>
            <Button variant="ghost" size="icon" onPress={() => withStatus(removeBotMemory(e.id))} accessibilityLabel={t('Eintrag entfernen')} testID={`bot-memory-remove-${e.id}`}><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>
          </SettingRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title={t('Grundregeln (eingebaut)')} description={t('Gehören zu Agentbox und gelten in jedem Lauf von {name}. Sie stehen in seiner SOUL und seinem Skill ace-basics und werden bei jedem Start wiederhergestellt; ändern lassen sie sich nicht. Deine eigenen Regeln kommen darunter dazu.', { name: bot.name })} testID="bot-builtin">
        {(status.builtin || []).map((r) => {
          const b = builtinText(r)
          return (
            <SettingRow key={r.id} testID={`bot-builtin-${r.id}`}
              label={<View className="flex-row items-center gap-1.5"><Icon as={Lock} size={13} tone="muted-foreground" /><Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{b.title}</Text></View>}
              description={b.text} stack />
          )
        })}
      </SettingsGroup>

      <SettingsGroup title={t('Regeln für Meldungen')} description={t('Kommen zu den Grundregeln dazu: deine eigenen und die, die {name} aus deinem Feedback ableitet. „Stumm“-Regeln entstehen aus „Nein“ oder „brauchst du mir nicht melden“: ähnliche Ereignisse bleiben dann still. Bearbeite oder lösche, was nicht stimmt.', { name: bot.name })} testID="bot-rules">
        {rules.map((r) => (
          <SettingRow key={r.id} testID={`bot-rule-row-${r.id}`} label={<TextField label={t('Regel')} value={r.text} onSave={(text) => editRule(r.id, text)} className="flex-1" testID={`bot-rule-${r.id}`} />} description={[r.match ? t('stumm') : '', ruleOrigin(r, bot.name), relTime(r.at / 1000)].filter(Boolean).join(' · ')}>
            {r.by === 'bot' && <Badge variant="info" size="sm"><Text>{t('gelernt')}</Text></Badge>}
            <Button variant="ghost" size="icon" onPress={() => dropRule(r.id)} accessibilityLabel={t('Regel löschen')} testID={`bot-rule-delete-${r.id}`}><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>
          </SettingRow>
        ))}
        <SettingRow label={<Input value={rule} onChangeText={setRule} onSubmitEditing={addRule} placeholder={t('Neue Regel, z. B. „Deploy-Karten nie selbst schließen“')} testID="bot-rule-new" />}>
          <Button variant="outline" size="sm" onPress={addRule} disabled={!rule.trim()} testID="bot-rule-add"><Icon as={Plus} size={14} /><Text>{t('Hinzufügen')}</Text></Button>
        </SettingRow>
      </SettingsGroup>

      {!!status.rejected?.length && (
        <SettingsGroup title={t('Abgelehnte Regeln')} description={t('Regeln, die {name} lernen wollte, aber nicht übernommen hat: Sie widersprechen den Grundregeln oder gelten nur für einen einzelnen Fall (eine Karte, ein Flag, ein Ticket).', { name: bot.name })} testID="bot-rejected">
          {status.rejected.slice(0, 10).map((r, i) => (
            <SettingRow key={`${r.at}-${i}`} testID={`bot-rejected-${i}`}
              label={<Text className={cn('text-muted-foreground line-through', D ? 'text-dense' : 'text-touch')}>{r.text}</Text>}
              description={[r.kind === 'specific' ? t('nur ein Einzelfall') : r.rule ? t('widerspricht „{rule}“', { rule: builtinTitle(status.builtin, r.rule) }) : t('widerspricht den Grundregeln'), relTime(r.at / 1000)].filter(Boolean).join(' · ')} stack />
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup title={t('Was {name} getan hat', { name: bot.name })} testID="bot-actions">
        {status.actions.length === 0 && <SettingRow label={t('Noch nichts')} />}
        {status.actions.slice(0, 30).map((a) => (
          <SettingRow key={a.id} label={<Text className={cn('font-medium', D ? 'text-dense' : 'text-touch', a.undone && 'text-muted-foreground line-through')} numberOfLines={1}>{actionText(a)}{a.title ? ` · ${a.title}` : ''}</Text>}
            description={[a.kind === 'hermes' && a.before ? t('vorher {was} → jetzt {now}', { was: JSON.stringify(a.before.was ?? null).slice(0, 120), now: JSON.stringify(a.before.now ?? null).slice(0, 120) }) : '', a.by && a.by !== 'system-bot' ? t('per Knopf von {by}', { by: a.by }) : '', a.undone ? t('Rückgängig gemacht {when}', { when: relTime(a.undone.at / 1000) }) : relTime(a.at / 1000)].filter(Boolean).join(' · ')}>
            {a.undoable && !a.undone && (
              <Button variant="outline" size="sm" onPress={() => withStatus(undoBotAction(a.id))} testID={`bot-action-undo-${a.id}`}><Icon as={Undo2} size={14} /><Text>{t('Rückgängig')}</Text></Button>
            )}
          </SettingRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title={t('Log')} description={t('Die letzten Läufe, auch die stillen: was er gesehen und warum er so entschieden hat. Dazu seine Fragen an andere Agents; ein Tipp zeigt die Antwort.')} testID="bot-log">
        {log.length === 0 && <SettingRow label={t('Noch nichts')} />}
        {log.map(({ e, c }, i) => (c ? <ConsultRow key={c.id} c={c} name={bot.name} outcomeText={(o) => t(OUTCOME[o] || o)} /> : e && (
          <SettingRow key={`${e.at}-${i}`} label={<Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{e.title || e.key}</Text>}
            description={[logText(e, bot.name), e.confidence != null ? `${e.confidence} %` : '', relTime(e.at / 1000)].filter(Boolean).join(' · ')}>
            <Badge variant={e.outcome === 'posted' ? 'info' : e.outcome === 'error' || e.outcome === 'bad-answer' ? 'danger' : e.outcome === 'paused' ? 'warning' : 'muted'} size="sm"><Text>{t(OUTCOME[e.outcome] || e.outcome)}</Text></Badge>
          </SettingRow>
        )))}
      </SettingsGroup>
    </>
  )
}

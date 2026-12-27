// Settings → Ace on a box: the suggestions of the first two weeks (ADR 0050). Says what he looks at, when he last did
// and what he suggested, and switches it off.
import type { BotSuggestions, HermesSettings } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Switch } from '@/components/ui/switch'
import { lang, relTime, t } from '@/lib/i18n'
import { saveBot } from '@/lib/bot-settings'
import { SettingRow, SettingsGroup } from './parts'

const OUTCOME: Record<NonNullable<BotSuggestions['lastLook']>['outcome'], string> = {
  suggested: 'einen Vorschlag gemacht', none: 'nichts Passendes gefunden', few: 'noch zu wenige Aufgaben',
  open: 'wartet auf deine Antwort', enough: 'genug für diese Woche', error: 'hat nicht geklappt, neuer Versuch folgt',
}
const ANSWER = { yes: 'eingerichtet', no: 'nicht gewünscht', later: 'später' } as const

function whenText({ enabled, suggest, name }: HermesSettings['systemBot'], until: number | null) {
  if (!suggest) return t('Aus. Einschalten startet zwei neue Wochen.')
  if (!enabled) return t('Dafür muss {name} eingeschaltet sein', { name })
  if (!until) return t('Beginnt, sobald deine Einrichtung fertig ist')
  return t('Läuft bis {date} und endet dann von selbst', { date: new Date(until).toLocaleDateString(lang, { day: 'numeric', month: 'long' }) })
}

export function AceSuggestionsGroup({ bot, suggestions }: { bot: HermesSettings['systemBot']; suggestions?: BotSuggestions }) {
  if (!suggestions || bot.suggest === undefined) return null
  const { until, lastLook, made } = suggestions
  return (
    <SettingsGroup
      title={t('Vorschläge zum Einrichten')}
      description={t('{name} schaut zwei Wochen lang einmal am Tag auf deine Aufgaben, Projekte, Regeln und Routinen. Fällt ihm eine App oder ein Skill auf, der dir Arbeit spart, schlägt er ihn im Chat vor, höchstens zweimal pro Woche. Er richtet nie selbst etwas ein, und mitlesen kann nur deine eigene KI.', { name: bot.name })}
      testID="ace-suggestions"
    >
      <SettingRow label={t('Passendes vorschlagen')} description={whenText(bot, until)}>
        <Switch value={bot.suggest} onValueChange={(suggest) => saveBot({ systemBot: { suggest } })} testID="ace-suggest" />
      </SettingRow>
      {lastLook && (
        <SettingRow label={t('Zuletzt nachgesehen')} description={t(OUTCOME[lastLook.outcome])}>
          <Text className="text-xs text-muted-foreground">{relTime(lastLook.at / 1000)}</Text>
        </SettingRow>
      )}
      {made.map((m) => (
        <SettingRow key={m.id} label={m.name} description={relTime(m.at / 1000)} testID={`ace-suggested-${m.id}`}>
          <Text className="text-xs text-muted-foreground">{m.state ? t(ANSWER[m.state]) : t('offen')}</Text>
        </SettingRow>
      ))}
    </SettingsGroup>
  )
}

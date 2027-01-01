// Settings → Browser: the box's own Chrome, who has control of it, and where the owner is signed in for Ace.
import { useState } from 'react'
import { View } from 'react-native'
import { BoxBrowser, useBoxBrowser, useControlWhileShown, useHoldingControl } from '@/components/setup/BoxBrowser'
import { partOf } from '@/components/setup/parts'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Text } from '@/components/ui/text'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { useBotName } from '../SystemBotSection'
import { OnBoxPage } from './OnBoxPage'
import { Note, SetupWidget, Waiting } from './SetupWidget'

type Status = { running: boolean; locked: boolean }

export function BrowserSection() {
  const bot = useBotName()
  const usable = useBoxBrowser()
  const { data, error, old, reload, setData } = useBox<Status>('browser/status', undefined, 5000)
  // In a browser tab BoxBrowser takes control while it shows (the switch shows it); the app's screen and the desktop
  // app's window hold control themselves while they are open.
  const switched = useControlWhileShown()
  const holding = useHoldingControl()
  const [on, setOn] = useState(false)
  const mine = switched ? on : holding
  if (old) return <OnBoxPage part="browser" />
  if (!data) return <Waiting error={error} reload={reload} />
  const elsewhere = data.locked && !mine
  const handBack = async () => { const next = await tryBox(boxPost<Status>('browser/setLock', { locked: false })); if (next) setData(next) }
  return (
    <>
      <SettingsGroup title={t('Browser deiner Agentbox')} testID="box-browser-settings">
        <SettingRow label={data.running ? t('Läuft') : t('Läuft gerade nicht')} description={data.running ? t('{name} und deine Agents arbeiten darin.', { name: bot }) : t('Unter Zustand siehst du, was los ist.')} testID="browser-state" />
        {data.running && usable && switched && (
          <SettingRow label={t('Selbst steuern')} description={mine ? t('Du steuerst. {name} wartet, bis du ausschaltest oder diese Seite verlässt.', { name: bot }) : t('{name} wartet, solange du den Browser benutzt.', { name: bot })}>
            <Switch value={mine} onValueChange={setOn} accessibilityLabel={t('Selbst steuern')} testID="browser-control" />
          </SettingRow>
        )}
        {elsewhere && (
          <SettingRow label={t('Gerade steuerst du woanders')} description={t('In einem anderen Fenster oder auf einem anderen Gerät.')}>
            <Button size="sm" variant="outline" onPress={handBack} testID="browser-hand-back"><Text>{t('Zurückgeben')}</Text></Button>
          </SettingRow>
        )}
        {(mine || !usable || !switched) && <View className="p-4"><BoxBrowser /></View>}
      </SettingsGroup>
      {usable && (!mine || !switched) && <SetupWidget id="browser" label={t('Auf Websites anmelden')} onChange={reload} />}
      <Note>{partOf('browser').safe}</Note>
    </>
  )
}

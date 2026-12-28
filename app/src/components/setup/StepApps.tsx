// The owner's services: the same search as in the settings. One app that answered, or one website signed in to, is enough.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Finder } from '@/components/library/Finder'
import { errorText } from '@/lib/box-api'
import { dismissSetup, loadSetup, saveSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { Foot, Problem, type StepProps } from './kit'

export function StepApps({ onDone, onLater, action }: StepProps) {
  const areas = useSetup()?.areas ?? []
  const has = (id: 'accounts' | 'browser') => !!areas.find((a) => a.id === id)?.done
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { loadSetup() }, [])
  const finish = async () => {
    setBusy(true)
    try {
      await saveSetup({ completed: ['accounts'] })
      // Signed in in the browser is all this step can do then: its card would ask for it again.
      if (!has('accounts')) await dismissSetup('accounts')
      onDone()
    } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  const any = has('accounts') || has('browser')
  return (
    <View className="gap-3">
      <Finder kind="mcps" suggest />
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('Weiter@@setup')} disabled={!any} busy={busy} onPress={finish} onLater={onLater} hint={any ? undefined : t('Verbinde mindestens eins, oder mach es später.')} />
    </View>
  )
}

import { useState } from 'react'
import { Finder } from '@/components/library/Finder'
import { partOf } from '@/components/setup/parts'
import { SkillCards } from '@/components/setup/SkillCards'
import { Card } from '@/components/ui/card'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/store'
import { CliTools } from './CliTools'
import { OnBoxPage } from './OnBoxPage'
import { Note } from './SetupWidget'

export function SkillsSection() {
  const [changes, setChanges] = useState(0)
  return (
    <>
      <SkillCards action={t('Speichern')} changes={changes} onSaved={() => toast(t('Gespeichert'), 'success')} />
      <Card className="p-4"><Finder kind="skills" onChanged={() => setChanges((n) => n + 1)} fallback={<OnBoxPage part="toolkit" />} /></Card>
      <Note>{partOf('toolkit').safe}</Note>
      <CliTools />
    </>
  )
}

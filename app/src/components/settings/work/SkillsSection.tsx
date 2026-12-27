import { Finder } from '@/components/library/Finder'
import { partOf } from '@/components/setup/parts'
import { Card } from '@/components/ui/card'
import { CliTools } from './CliTools'
import { Note } from './SetupWidget'

export const SkillsSection = () => (
  <>
    <Card className="p-4"><Finder kind="skills" /></Card>
    <Note>{partOf('toolkit').safe}</Note>
    <CliTools />
  </>
)

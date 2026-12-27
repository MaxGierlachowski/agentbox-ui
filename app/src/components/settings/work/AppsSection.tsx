import { Finder } from '@/components/library/Finder'
import { partOf } from '@/components/setup/parts'
import { Card } from '@/components/ui/card'
import { OnBoxPage } from './OnBoxPage'
import { Note } from './SetupWidget'

export const AppsSection = () => (
  <>
    <Card className="p-4"><Finder kind="mcps" fallback={<OnBoxPage part="accounts" />} /></Card>
    <Note>{partOf('accounts').safe}</Note>
  </>
)

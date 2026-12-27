// The top of a page above the home screen (a setup step, support). Wide layout: the app's one header, and the way back
// at the start of the page's content (BackLink). Phone and tablet: back and the page's title.
import { useWindowDimensions } from 'react-native'
import { ArrowLeft } from 'lucide-react-native'
import { AppHeader } from '@/components/desktop/AppHeader'
import { ScreenHeader } from '@/components/settings/parts'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { layoutFor, usePageAboveHome } from '@/lib/nav'

const useWide = () => layoutFor(useWindowDimensions().width) === 'desktop'

export function PageHeader({ title, onBack }: { title: string; onBack: () => void }) {
  usePageAboveHome()
  return useWide() ? <AppHeader page /> : <ScreenHeader title={title} onBack={onBack} />
}

export function BackLink({ onBack }: { onBack: () => void }) {
  if (!useWide()) return null
  return <Button variant="ghost" size="sm" className="-ml-2 self-start" onPress={onBack} testID="page-back"><Icon as={ArrowLeft} size={15} tone="muted-foreground" /><Text className="text-muted-foreground">{t('Zurück')}</Text></Button>
}

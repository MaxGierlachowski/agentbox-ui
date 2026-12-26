// The box's own Chrome can only be used from a page the box serves (BoxBrowser.web.tsx).
import { View } from 'react-native'
import { Laptop } from 'lucide-react-native'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

/** Whether the owner can sign in there from here. */
export const useBoxBrowser = () => false
export const openBoxBrowser = () => {}
export function BoxBrowser() {
  return <View><Notice icon={Laptop} title={t('Das geht am besten am Computer')}><Text className="text-sm">{t('Öffne deine Agentbox dort im Browser. Du findest diesen Schritt in der Einrichtung wieder.')}</Text></Notice></View>
}

// Under the inbox entry "Neues Gerät: iPhone": was it me? If not, the device goes and a new password is next.
import { useState } from 'react'
import { View } from 'react-native'
import type { InboxItem } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { boxPost, errorText } from '@/lib/box-api'
import { ApiError } from '@/lib/connection'
import { t } from '@/lib/i18n'
import { showSettings } from '@/lib/nav'
import { dismissInbox, toast } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

export function NewDevice({ item }: { item: InboxItem & { device: { id: string; name: string } } }) {
  const [busy, setBusy] = useState(false)
  const { id, name } = item.device
  const notMe = async () => {
    setBusy(true)
    try {
      await boxPost('devices/revoke', { id })
    } catch (e) {
      // 404: somebody removed it already, the password still has to change.
      if (!(e instanceof ApiError && e.status === 404)) { setBusy(false); toast(errorText(e), 'error'); return }
    }
    dismissInbox([item.id])
    toast(t('{name} ist abgemeldet. Leg jetzt ein neues Passwort fest.', { name }), 'success')
    showSettings('profile')
  }
  const size = D ? 'sm' : 'default'
  return (
    <View className={cn('flex-row flex-wrap gap-2 pl-10 pr-3', D ? 'pb-2.5' : 'pb-3')}>
      <Button size={size} variant="outline" disabled={busy} onPress={() => dismissInbox([item.id])} testID="new-device-me"><Text>{t('Das war ich')}</Text></Button>
      <Button size={size} variant="outline" disabled={busy} onPress={notMe} testID="new-device-not-me"><Text className="text-destructive">{t('Das war ich nicht')}</Text></Button>
    </View>
  )
}

// The container of the devices' dialogs (pairing, rename, confirm): the app's dialog on wide screens, the
// shared bottom sheet on phones and tablets. Esc and the backdrop close it.
import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { Text } from '@/components/ui/text'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { DIALOG, DialogHeader, OVERLAY } from '@/components/ui/dialog'
import { layoutFor, useLayer } from '@/lib/nav'
import { useKeydown } from '@/lib/web-input'
import { shadow } from '@/lib/shadow'
import { cn } from '@/lib/utils'

export function DeviceDialog({ open, onClose, title, subtitle, children, footer, testID }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; testID?: string }) {
  const wide = layoutFor(useWindowDimensions().width) === 'desktop'
  useKeydown((e) => { if (open && wide && e.key === 'Escape') { e.preventDefault(); onClose() } })
  if (!wide) {
    return (
      <BottomSheet open={open} onClose={onClose} testID={testID}>
        <View className="gap-1 px-1 pb-3">
          <Text className="text-title font-semibold">{title}</Text>
          {!!subtitle && <Text className="text-sm text-muted-foreground">{subtitle}</Text>}
        </View>
        <ScrollView className="shrink grow-0" contentContainerClassName="gap-4 px-1" keyboardShouldPersistTaps="handled">{children}</ScrollView>
        {!!footer && <View className="gap-2 px-1 pt-4">{footer}</View>}
      </BottomSheet>
    )
  }
  return <WideDialog open={open} onClose={onClose} title={title} subtitle={subtitle} footer={footer} testID={testID}>{children}</WideDialog>
}

function WideDialog({ open, onClose, title, subtitle, children, footer, testID }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; testID?: string }) {
  useLayer(open)
  const insets = useSafeAreaInsets()
  if (!open) return null
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoider className="flex-1 items-center justify-center p-4" style={{ paddingTop: insets.top + 16 }} restInset={insets.bottom + 16}>
        <Pressable className={OVERLAY} onPress={onClose} accessibilityRole="none" testID={testID ? `${testID}-scrim` : undefined} />
        <View className={cn(DIALOG, 'max-h-full w-dialog max-w-full')} style={shadow('lg')} testID={testID}>
          <DialogHeader title={title} subtitle={subtitle} onClose={onClose} closeTestID={testID ? `${testID}-close` : undefined} />
          <ScrollView className="shrink" contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {!!footer && <View className="flex-row flex-wrap justify-end gap-2 border-t border-border px-4 py-3">{footer}</View>}
        </View>
      </KeyboardAvoider>
    </Modal>
  )
}

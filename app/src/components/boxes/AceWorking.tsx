import { View } from 'react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { Text } from '@/components/ui/text'

/** Ace is looking at a question, here or on the other box. */
export function AceWorking({ label }: { label: string }) {
  return (
    <View className="flex-row items-center gap-3" role="status" testID="box-working">
      <AceSphere size={28} waiting />
      <Text className="min-w-0 flex-1 text-sm text-muted-foreground">{label}</Text>
    </View>
  )
}

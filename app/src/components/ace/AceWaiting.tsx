// A place that waits for Ace or the Agentbox: the sphere, and what it waits for. A short wait shows nothing, except where the sphere is what one looks at (`now`).
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { AceSphere, type AceSphereProps } from './AceSphere'

export function AceWaiting({ label, size = 120, tone, now = false }: { label: string; now?: boolean } & Pick<AceSphereProps, 'size' | 'tone'>) {
  const [shown, setShown] = useState(now)
  useEffect(() => { const timer = setTimeout(() => setShown(true), 300); return () => clearTimeout(timer) }, [])
  return (
    <View className="flex-1 items-center justify-center gap-5" role="status" testID="ace-waiting">
      {shown && <AceSphere size={size} tone={tone} waiting />}
      {shown && <Text className="text-muted-foreground" style={tone === 'dark' ? { color: '#9f9fa9' } : undefined}>{label}</Text>}
    </View>
  )
}

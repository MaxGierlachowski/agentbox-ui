// A pairing QR code from the backend's modules (POST /api/pair `qr`), drawn as one SVG path: dark modules on
// a white field with a 4-module quiet zone, in both colour schemes (the qr tokens), so a camera reads it on a
// dark screen too.
import { useMemo } from 'react'
import { View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { qrModules } from '@/lib/devices'
import { THEME } from '@/lib/theme'

const QUIET = 4

export function QrCode({ qr, size, label, testID }: { qr: { size: number; bits: string }; size: number; label: string; testID?: string }) {
  const d = useMemo(() => {
    const m = qrModules(qr)
    let path = ''
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) if (m[y * qr.size + x]) path += `M${x + QUIET} ${y + QUIET}h1v1h-1z`
    }
    return path
  }, [qr.bits, qr.size])
  const box = qr.size + QUIET * 2
  return (
    <View className="overflow-hidden rounded-lg bg-qr" style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel={label} testID={testID}>
      <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
        <Rect x={0} y={0} width={box} height={box} fill={THEME.light.qr} />
        <Path d={d} fill={THEME.light['qr-foreground']} />
      </Svg>
    </View>
  )
}

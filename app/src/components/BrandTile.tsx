// The app's mark: the Agentbox box on its violet tile, the same drawing as the app icon
// (store/graphics/src/icons.mjs). The "H" on chat avatars is not this: it stands for Hermes.
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'

export const BRAND = '#615fff'

export function BrandTile({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 4, backgroundColor: BRAND }} aria-hidden>
      <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinejoin="round">
        <Path d="M16 7.5 24 11.75v8.5L16 24.5l-8-4.25v-8.5L16 7.5Z" />
        <Path d="M8 11.75 16 16l8-4.25M16 16v8.5" />
      </Svg>
    </View>
  )
}

// Browser fallback for lib/menu.ts: a small popover at the pointer / below the button. (The desktop
// app shows a native macOS menu instead and never renders this.)
import { useRef, type ComponentRef } from 'react'
import { usePresentation } from '@/components/ui/presentation'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Check } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { closeMenu, useMenu } from '@/lib/menu'
import { isWebDesktop as D, useKeyboardInside, useKeydown } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { useLayer } from '@/lib/nav'
import { shadow } from '@/lib/shadow'

const W = 240

export function MenuHost() {
  const layout = usePresentation()
  const menu = useMenu()
  const { width, height } = useWindowDimensions()
  const box = useRef<ComponentRef<typeof View>>(null)
  useLayer(!!menu)
  useKeyboardInside(box, !!menu)
  useKeydown((e) => { if (menu && e.key === 'Escape') { e.preventDefault(); closeMenu() } })
  if (!menu) return null
  const w = layout.menuWidth(menu.at.width ?? W, width)
  const x = Math.min(menu.at.align === 'right' ? menu.at.x - w : menu.at.x, width - w - 8)
  const rows = menu.items.reduce((sum, it) => sum + (it !== '-' && it.detail ? layout.menuDetail : layout.menuRow) + 2, 0)
  // Below the button while it fits; a long list (e.g. the models of several providers) scrolls.
  const top = Math.max(8, Math.min(menu.at.y, height - rows - 16))
  return (
    <Pressable className="absolute inset-0 z-50" onPress={closeMenu} accessibilityRole="none">
      {/* The web UI's popover menu: hairline ring, soft shadow, 28 px rows (44 on touch screens). */}
      <View ref={box} {...({ dataSet: { hkAnim: 'menu' } } as object)} accessibilityRole="menu" className="absolute overflow-hidden rounded-lg border border-foreground/10 bg-popover" style={[{ left: Math.max(8, x), top, width: w, maxHeight: height - top - 8 }, shadow('md')]}>
        <ScrollView contentContainerClassName={layout.menuPadding}>
          {menu.items.map((it, i) => it === '-' ? <View key={i} className="my-1 h-px bg-border" /> : it.header ? (
            <Text key={it.id} className="px-1.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground" numberOfLines={1}>{it.text}</Text>
          ) : (
            <Pressable
              key={it.id}
              disabled={it.enabled === false}
              onPress={() => { closeMenu(); menu.onPick(it.id) }}
              accessibilityRole="menuitem"
              accessibilityState={{ disabled: it.enabled === false, checked: it.checked }}
              className={cn(it.detail ? (D ? 'min-h-11 py-1' : 'min-h-14 py-1.5') : D ? 'h-7' : 'h-11', 'flex-row items-center gap-2 rounded-md px-1.5 web:hover:bg-accent', it.enabled === false && 'opacity-50')}
            >
              <View className="w-4">{it.checked && <Icon as={Check} size={14} />}</View>
              <View className="min-w-0 flex-1">
                <Text className={cn('text-sm', it.destructive && 'text-destructive')} numberOfLines={it.detail ? 2 : 1}>{it.text}</Text>
                {!!it.detail && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{it.detail}</Text>}
              </View>
              {!!it.hint && <Text className="max-w-[60%] shrink-0 text-xs text-muted-foreground" numberOfLines={1}>{it.hint}</Text>}
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Pressable>
  )
}

// The "new chat" model picker: pins the model of that one chat (GET /api/models, Hermes' model.options of
// this backend's profile). "Default" sends no model, so the gateway's default applies; the picker is not
// there at all while the backend cannot list models (gateway offline, older backend). No visible label:
// the trigger shows the model. Wide layout: a dropdown under the trigger (a native menu in the desktop
// app); phone: full width, the list in a bottom sheet. Rate-limited models are listed but not pickable.
// Settings → Agents (ADR 0040) uses it without the "Standard" row, with extra entries after the models
// ("Eigene Modell-ID …") and a label for a value the list does not show (a model set by id).
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import type { ModelOptions } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { SectionLabel } from '@/components/ui/section-label'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { openMenu, type MenuItem } from '@/lib/menu'
import { modelOptions, useStore } from '@/lib/store'
import { pickerRows, usableOptions, type PickerRow } from '@/lib/models'
import { hm, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

// The last answer, so a reopened dialog shows the picker at once while a fresh list loads.
let cached: { account: string | null; options: ModelOptions } | null = null

/** The list for the picker, loaded when the new-chat flow opens; null = no picker. */
export function useModelOptions() {
  const account = useStore((s) => s.account)
  const [options, setOptions] = useState(cached?.account === account ? cached.options : null)
  useEffect(() => {
    let active = true
    modelOptions()
      .then((loaded) => { if (!active) return; cached = { account, options: loaded }; setOptions(loaded) })
      .catch(() => { /* gateway offline or older backend: no picker, chats use the gateway default */ })
    return () => { active = false }
  }, [])
  return usableOptions(options)
}

const limitText = (until: string | null) => (until ? t('limitiert bis {time}', { time: hm(Date.parse(until) / 1000) }) : t('limitiert'))
const defaultText = (current: string | null) => (current ? t('Standard ({model})', { model: current }) : t('Standard'))

function label(rows: PickerRow[], value: string, fallback?: string) {
  const row = rows.find((r) => r.kind === 'model' && r.value === value)
  if (row?.kind === 'model') return row.model
  if (fallback) return fallback
  return defaultText(rows[0]?.kind === 'default' ? rows[0].current : null)
}

export type PickerExtra = { value: string; text: string }

export function ModelPicker({ options, value, onChange, wide, withDefault = true, extra = [], fallbackLabel, testID = 'model-picker', label: a11y }: {
  options: ModelOptions; value: string; onChange: (value: string) => void; wide: boolean
  /** false: no "Standard" row (a profile's own default is what is being set). */
  withDefault?: boolean
  /** Entries after the models, e.g. "Eigene Modell-ID …". */
  extra?: PickerExtra[]
  /** The trigger's text when `value` is none of the listed models. */
  fallbackLabel?: string
  testID?: string
  label?: string
}) {
  const rows = pickerRows(options, { withDefault })
  const trigger = useRef<ComponentRef<typeof Pressable>>(null)
  const [sheet, setSheet] = useState(false)
  const { height } = useWindowDimensions()

  const open = () => {
    if (!wide) { setSheet(true); return }
    const items: MenuItem[] = rows.flatMap((r, i): MenuItem[] => {
      if (r.kind === 'default') return [{ id: r.value, text: defaultText(r.current), checked: value === r.value }, '-']
      if (r.kind === 'provider') return [{ id: `provider:${i}`, text: r.name, header: true }]
      return [{ id: r.value, text: r.model, checked: value === r.value, enabled: !r.limited, ...(r.limited ? { hint: limitText(r.until) } : {}) }]
    })
    if (extra.length) items.push(...(items.length ? ['-' as const] : []), ...extra.map((e) => ({ id: e.value, text: e.text })))
    trigger.current?.measureInWindow((x, y, w, h) => openMenu(items, { x, y: y + h + 4, width: Math.max(w, 300) }, onChange))
  }

  return (
    <>
      <Button
        ref={trigger}
        variant="outline"
        size="sm"
        onPress={open}
        accessibilityRole="combobox"
        aria-expanded={sheet}
        accessibilityLabel={a11y || t('Modell')}
        {...(wide ? ({ dataSet: { tip: a11y || t('Modell') } } as object) : {})}
        className={cn('justify-between', wide ? 'max-w-60' : 'w-full')}
        testID={testID}
      >
        <Text className="shrink" numberOfLines={1}>{label(rows, value, fallbackLabel)}</Text>
        <Icon as={ChevronDown} size={14} tone="muted-foreground" />
      </Button>
      {!wide && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)}>
          <SectionLabel className="mb-1 px-1">{t('Modell wählen')}</SectionLabel>
          <ScrollView style={{ maxHeight: height * 0.6 }} accessibilityRole="menu">
            {rows.map((r, i) => r.kind === 'provider' ? (
              <Text key={`p${i}`} className="px-2 pb-1 pt-3 text-xs font-medium text-muted-foreground">{r.name}</Text>
            ) : (
              <Pressable
                key={r.value}
                disabled={r.kind === 'model' && r.limited}
                onPress={() => { setSheet(false); onChange(r.value) }}
                accessibilityRole="menuitem"
                accessibilityState={{ disabled: r.kind === 'model' && r.limited, checked: value === r.value }}
                className={cn('min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent', r.kind === 'model' && r.limited && 'opacity-50')}
              >
                <View className="flex-1">
                  <Text className="text-touch" numberOfLines={1}>{r.kind === 'default' ? defaultText(r.current) : r.model}</Text>
                  {r.kind === 'model' && r.limited && <Text className="text-xs text-muted-foreground">{limitText(r.until)}</Text>}
                </View>
                {value === r.value && <Icon as={Check} size={18} tone="primary" />}
              </Pressable>
            ))}
            {extra.map((e) => (
              <Pressable
                key={e.value}
                onPress={() => { setSheet(false); onChange(e.value) }}
                accessibilityRole="menuitem"
                className="min-h-12 flex-row items-center gap-3 rounded-lg border-t border-border px-2 active:bg-accent"
              >
                <Text className="flex-1 text-touch" numberOfLines={1}>{e.text}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </BottomSheet>
      )}
    </>
  )
}

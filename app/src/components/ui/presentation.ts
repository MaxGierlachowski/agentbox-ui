import { useCarMode } from '@/lib/car-mode'
import { isWebDesktop } from '@/lib/web-input'

// Keep the dimensions used for measurement and the corresponding control styles together.
const standard = {
  compact: isWebDesktop,
  autoFocus: true,
  composerGap: undefined,
  voiceFirst: false,
  readButton: 'icon',
  prose: 'standard' as const,
  placeRow: (_width: number, wide: boolean) => wide ? 'flex-wrap gap-x-4 gap-y-2' : 'gap-3',
  placeLabel: 'text',
  stackPlacesBelow: 0,
  textSize: (_classes: string): string | undefined => undefined,
  button: undefined,
  iconButton: undefined,
  switchBox: undefined,
  switchTrack: undefined,
  switchThumb: 'h-[14px] w-[14px]',
  switchTravel: 'translate-x-[14px]',
  tabGap: 0,
  stackTabsBelow: 0,
  searchField: undefined,
  searchCommands: false,
  menuWidth: (requested: number, _screen: number) => requested,
  menuRow: isWebDesktop ? 28 : 44,
  menuDetail: isWebDesktop ? 44 : 56,
  menuPadding: 'p-1',
  warning: 'rounded-lg border border-warning/40 bg-warning/5 p-3 border-l-[3px] border-l-warning',
}
const large = {
  compact: false,
  autoFocus: false,
  composerGap: 'gap-2',
  voiceFirst: true,
  readButton: 'label',
  prose: 'large' as const,
  placeRow: (width: number, _wide: boolean) => width < 720 ? 'flex-col gap-2' : 'gap-2',
  placeLabel: 'icon',
  stackPlacesBelow: 720,
  textSize: (classes: string) => /\btext-(meta|xs|label|\[1[012])/.test(classes) ? 'text-base leading-6' :
    /\btext-(xl|2xl|3xl|title|\[2)/.test(classes) ? 'leading-tight' : 'text-lg leading-6',
  button: 'h-[60px] gap-2 rounded-xl',
  iconButton: 'w-[60px]',
  switchBox: 'h-[60px] w-[60px] bg-transparent dark:bg-transparent',
  switchTrack: 'absolute inset-x-0 h-8 rounded-full',
  switchThumb: 'h-7 w-7',
  switchTravel: 'translate-x-7',
  tabGap: 8,
  stackTabsBelow: 440,
  searchField: 'min-h-[68px] gap-2',
  searchCommands: true,
  menuWidth: (requested: number, screen: number) => Math.min(screen - 16, Math.max(324, requested)),
  menuRow: 68,
  menuDetail: 68,
  menuPadding: 'gap-2 p-1',
  warning: 'rounded-lg border border-warning/40 bg-warning/5 p-3',
}

export function usePresentation() {
  return useCarMode() ? large : standard
}

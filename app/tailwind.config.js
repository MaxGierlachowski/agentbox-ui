/** @type {import('tailwindcss').Config} */
// Colours are the web UI's tokens (src/global.css), plus the state colours (success, warning, info,
// neutral) for dots, notices and badges; docs/design.md lists them.
const token = (name) => `hsl(var(--${name}) / <alpha-value>)`
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        border: token('border'),
        input: token('input'),
        ring: token('ring'),
        background: token('background'),
        foreground: token('foreground'),
        primary: { DEFAULT: token('primary'), foreground: token('primary-foreground') },
        secondary: { DEFAULT: token('secondary'), foreground: token('secondary-foreground') },
        destructive: { DEFAULT: token('destructive') },
        muted: { DEFAULT: token('muted'), foreground: token('muted-foreground') },
        accent: { DEFAULT: token('accent'), foreground: token('accent-foreground') },
        popover: { DEFAULT: token('popover'), foreground: token('popover-foreground') },
        card: { DEFAULT: token('card'), foreground: token('card-foreground') },
        success: { DEFAULT: token('success'), foreground: token('success-foreground') },
        warning: { DEFAULT: token('warning'), foreground: token('warning-foreground') },
        info: { DEFAULT: token('info'), foreground: token('info-foreground') },
        neutral: token('neutral'),
        // The backdrop behind a bottom sheet (bg-scrim/40).
        scrim: token('scrim'),
        // A QR code's field and modules, the same in both schemes (components/devices/QrCode.tsx).
        qr: { DEFAULT: token('qr'), foreground: token('qr-foreground') },
        // Label colours (ADR 0038, lib/places.ts): bg-label-<name> for dots, /15 for chip tints.
        // The onboarding's dark stage (app/onboarding.tsx), the same in both schemes: Doop tokens --color-onb-*.
        onb: { stage: '#07070c', glow: '#8b89ff' },
        label: Object.fromEntries(['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'].map((c) => [c, token(`label-${c}`)])),
      },
      // As text these two need more contrast than as a surface.
      textColor: { primary: { DEFAULT: token('primary-text') }, destructive: { DEFAULT: token('destructive-text') } },
      // The type scale (docs/design.md "Typography"): CSS variables with the phone's sizes in src/global.css, the
      // desktop's smaller ones set by PlatformShell.web.tsx (lib/type-scale.ts has both). Phone / desktop in px:
      // meta 13 / 12 (meta lines, chips, badges, times), label 15 / 14 (column and section headers), dense 15 / 14
      // (dense text and small buttons), touch 17 / 15 (body text and card titles), title 20 / 18 (a screen's
      // header), and Tailwind's xs 13 / 12, sm 15 / 14, base 17 / 16 with their line heights. The in-between sizes
      // set the size only, like text-[Npx]: line heights stay with the element. tailwind-merge knows them
      // (src/lib/utils.ts). In px, not rem: native inlines rem as 14, which made every Tailwind size 12.5 % smaller
      // on a phone than on the web.
      fontSize: {
        meta: 'var(--text-meta)', label: 'var(--text-label)', dense: 'var(--text-dense)', touch: 'var(--text-touch)', title: 'var(--text-title)',
        xs: ['var(--text-xs)', { lineHeight: 'var(--leading-xs)' }],
        sm: ['var(--text-sm)', { lineHeight: 'var(--leading-sm)' }],
        base: ['var(--text-base)', { lineHeight: 'var(--leading-base)' }],
      },
      // Widths of readable content and dialogs on wide screens: a settings page (720), a dialog (560), a wide
      // dialog with log lines (640).
      maxWidth: { content: '720px', dialog: '560px', 'dialog-lg': '640px' },
      width: { dialog: '560px', 'dialog-lg': '640px' },
      // The web UI's radius scale (shadcn: --radius 8 px × 0.6 / 0.8 / 1 / 1.4 / 1.8), in px so native resolves it too.
      borderRadius: { sm: '5px', md: '6px', lg: '8px', xl: '11px', '2xl': '14px' },
      // Geist on web and desktop (font files from scripts/web-vendor.mjs, @font-face in PlatformShell.web.tsx);
      // used as `web:font-sans`, so phones keep the system font.
      fontFamily: {
        sans: ['"Geist Variable"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', '"SF Mono"', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
}

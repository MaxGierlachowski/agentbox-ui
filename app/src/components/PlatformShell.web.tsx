// Web / desktop wrapper: desktop-grade defaults the RN-web reset does not give (focus rings for the
// keyboard only, selectable message text, thin overlay scrollbars, no rubber-banding of the whole
// window), the dock badge, the window title with the inbox count, and links to other origins opening
// in the default browser (desktop shell). Keyboard shortcuts and native menu actions are handled by
// DesktopHome, where the state they act on lives.
import { useEffect, type ReactNode } from 'react'
import { badgeCount, HOST_DICTATION_KEY, restoreHostDictation, restoreVoice, VOICE_KEY, setTab, useStore } from '@/lib/store'
import { interceptExternalLinks, isDesktop, onShellEvent, setBadge } from '@/lib/desktop'
import { startUpdateChecks } from '@/lib/desktop-update'
import { setupNotifications } from '@/lib/notify'
import { openTarget } from '@/lib/nav'
import { setupTooltips } from '@/lib/tooltip'
import { isWebDesktop } from '@/lib/web-input'
import { TYPE } from '@/lib/type-scale'

// With a mouse: the desktop's type scale (lib/type-scale.ts) on <html>, before anything renders. An inline
// style beats global.css's :root, which carries the phone's.
if (isWebDesktop) for (const [name, px] of Object.entries(TYPE.desktop)) document.documentElement.style.setProperty(`--${name}`, `${px}px`)

// Geist, the web UI's typeface (files copied by scripts/web-vendor.mjs; `web:font-sans` in Text / Input).
// Below the document base: the backend may serve the app below a base path (<base href>).
const FONT = (file: string, range: string) => `@font-face { font-family: 'Geist Variable'; font-style: normal; font-display: swap; font-weight: 100 900;
  src: url(${new URL(`vendor/fonts/${file}`, document.baseURI).href}) format('woff2'); unicode-range: ${range}; }`
const FONTS = [
  FONT('geist-latin-wght-normal.woff2', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'),
  FONT('geist-latin-ext-wght-normal.woff2', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'),
].join('\n')

const CSS = `
${FONTS}
html, body, #root { height: 100%; overscroll-behavior: none; }
body { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-feature-settings: "cv11", "ss01"; }
/* Focus: shadcn's 3 px ring at half strength, for the keyboard only. */
:focus { outline: none; }
:focus-visible { outline: 3px solid hsl(var(--ring) / 0.5); outline-offset: 0; }
/* A part that takes the focus so the keyboard goes on there (app/setup.tsx), not a control: no ring. */
[role="group"][tabindex="-1"]:focus-visible { outline: none; }
/* Board cards sit at the edge of a clipping scroll area: their rings go inside the card. */
[data-hk-card] :focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: -2px; }
[data-hk-card="selected"] > :first-child { outline: 2px solid hsl(var(--ring)); outline-offset: -2px; }
html:not(.dark) [data-hk-card] > :first-child:hover { box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px -1px rgba(0, 0, 0, 0.1); }
[data-hk-card="open"] > :first-child { border-color: hsl(var(--primary) / 0.7) !important; box-shadow: 0 0 0 2px hsl(var(--primary) / 0.15) inset; }
/* A row's or card's action that shows on hover or keyboard focus ("Archive"); always when marked "on". */
/* Hidden, it lets clicks through to the row or card under it. */
[data-hk-row-action] { opacity: 0; pointer-events: none; transition: opacity 120ms; }
[data-hk-row]:hover [data-hk-row-action], [data-hk-row]:focus-within [data-hk-row-action], [data-hk-row-action="on"] { opacity: 1; pointer-events: auto; }
/* Text fields: the ring is the field's own border + shadow, on every focus (like the web UI's inputs). */
textarea:focus-visible, input:focus-visible { outline: none; }
textarea { field-sizing: content; }
[data-hk-field] { transition: border-color 150ms, box-shadow 150ms; }
[data-hk-field]:focus, [data-hk-field]:focus-within { border-color: hsl(var(--ring)) !important; box-shadow: 0 0 0 3px hsl(var(--ring) / 0.2); }
/* The prompt box: no ring (like the web UI's prompt input), only a slightly stronger border while typing. */
[data-hk-box] { transition: border-color 150ms; }
[data-hk-box]:focus-within { border-color: hsl(var(--ring) / 0.45) !important; }
::selection { background: hsl(var(--primary) / 0.25); }
::placeholder { color: hsl(var(--muted-foreground)); opacity: 1; }
.hk-thread, .hk-thread * { -webkit-user-select: text; user-select: text; }
.hk-thread [role="button"], .hk-thread button { -webkit-user-select: none; user-select: none; }
/* Car mode also covers custom rows, plugin controls and inputs outside the shared primitives. */
html[data-car] :is(button,input,textarea,[role=button],[role=menuitem],[role=combobox],[role=checkbox],[role=radio],[role=switch],[role=tab]) {
  min-height: 60px !important; min-width: 60px !important;
}
html[data-car] :is(input,textarea):not([data-hk-box] textarea) { font-size: 20px !important; line-height: 28px !important; }
html[data-car] [role=tablist] { gap: 8px; flex-wrap: wrap; }
html[data-car] [role=button] > svg { min-width: 22px; min-height: 22px; }
html[data-car] [data-hk-anim] { animation: none; }
html[data-car] .hk-thread > [data-row] { width: 100%; max-width: 680px; align-self: center; }
html[data-car] [data-read-long] { position: sticky; top: 0; z-index: 1; background: hsl(var(--background)); }
/* Scrollbars: thin and quiet (macOS draws them as overlays while scrolling). */
* { scrollbar-width: thin; scrollbar-color: hsl(var(--foreground) / 0.22) transparent; }
${isDesktop ? 'html { cursor: default; } a, [role="button"], [role="tab"] { cursor: default; }' : '[role="button"]:not([aria-disabled="true"]), [role="tab"], a { cursor: pointer; }'}
[data-drop="1"] { box-shadow: inset 0 0 0 2px hsl(var(--primary)); border-radius: 12px; }
/* An assistant message's time shows on hover, like the web UI, but without its fade: wheel-scrolling moves
   rows under a resting pointer, and a transition on each of them cost a 33 → 50 ms frame (measure-ui). */
[data-hk-ts] { opacity: 0; }
[data-hk-msg]:hover [data-hk-ts], [data-hk-ts]:focus-within { opacity: 1; }
/* Motion like the web UI's dialogs, popovers and tooltips (tailwindcss-animate: fade + zoom 95 %). */
@keyframes hk-fade-in { from { opacity: 0 } }
@keyframes hk-zoom-in { from { opacity: 0; transform: scale(0.96) } }
@keyframes hk-pop-in { from { opacity: 0; transform: scale(0.97) translateY(-2px) } }
[data-hk-anim="overlay"] { animation: hk-fade-in 150ms ease-out; }
[data-hk-anim="dialog"] { animation: hk-zoom-in 180ms cubic-bezier(0.16, 1, 0.3, 1); }
[data-hk-anim="menu"] { animation: hk-pop-in 120ms ease-out; transform-origin: top left; }
@keyframes hk-slide-in { from { opacity: 0.6; transform: translateX(24px) } }
[data-hk-anim="sheet"] { animation: hk-slide-in 200ms cubic-bezier(0.16, 1, 0.3, 1); }
/* The tour's ring on the desktop (components/Tour.tsx, Doop "Onboarding · Tour" desktop: keyframes rg). */
@keyframes hk-ring { 50% { box-shadow: 0 0 0 4px #615fff, 0 0 36px 8px rgba(97, 95, 255, 0.45); } }
[data-hk-anim="ring"] { animation: hk-ring 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { [data-hk-anim], .hk-tip { animation: none !important; } }
/* Tooltip for icon buttons (tooltip.web.ts): shadcn's dark-on-light pill. */
.hk-tip { position: fixed; z-index: 100; pointer-events: none; max-width: 280px; padding: 6px 12px; border-radius: 6px;
  background: hsl(var(--foreground)); color: hsl(var(--background)); font: 500 12px/16px 'Geist Variable', -apple-system, sans-serif;
  white-space: nowrap; opacity: 0; transform: scale(0.95); transition: opacity 120ms ease-out, transform 120ms ease-out; }
.hk-tip[data-open="1"] { opacity: 1; transform: none; }
`

export function PlatformShell({ children }: { children: ReactNode }) {
  const badge = useStore((s) => badgeCount(s))
  const auth = useStore((s) => s.auth)
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return
      if (event.key === HOST_DICTATION_KEY || event.key === null) restoreHostDictation(event.newValue)
      if (event.key === VOICE_KEY || event.key === null) restoreVoice(event.newValue)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  // Desktop app: ask for notifications once there is something to notify about (first connection);
  // macOS shows its dialog only the first time, later calls just read the decision.
  useEffect(() => { if (isDesktop && auth === 'ok') setupNotifications(true).catch(() => {}) }, [auth === 'ok'])
  // A click on a system notification: its route (`#/inbox/item/<entry>` for an automation without a
  // chat, lib/notify-target.ts) or, from older builds, the chat's id; nothing = the inbox.
  useEffect(() => onShellEvent<string>('notification-click', (target) => { if (!openTarget(target)) setTab('inbox') }), [])
  // Desktop app: its own updates (lib/desktop-update.ts; a no-op in a browser).
  useEffect(() => startUpdateChecks(), [])
  useEffect(() => {
    const el = document.createElement('style')
    el.textContent = CSS
    document.head.appendChild(el)
    const stopTips = setupTooltips()
    const stopLinks = interceptExternalLinks()
    return () => { el.remove(); stopTips(); stopLinks() }
  }, [])
  useEffect(() => { setBadge(badge) }, [badge])
  useEffect(() => { document.title = badge ? `(${badge}) Agentbox` : 'Agentbox' }, [badge])
  return <>{children}</>
}

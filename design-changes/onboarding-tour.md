# Design changes: the tour after the onboarding

## Since 2026-12-27: eight steps that end in the first task
Source: Doop canvas "Agentbox UI" (ALAjzhpB8M), page main (designed on feature/skills-search-tour, merged into main, the
brief deleted): tour `BUZYN7RE01` (desktop) and `fKXHk2u2yI` (phone), new chat `FPoopozlGX` and `cBIDduBOn_`. This part
wins where the older notes below differ.

- **Steps:** Board, projects, setup cards, Chat, Inbox, Skills & MCPs, Settings (with the plugins' text), first task.
  A step whose element is not on screen is left out and the count follows. On a phone the board goes to New first, where the setup cards are.
- **Skip:** "Überspringen" on step 1, an X from step 2, Esc, Android back. All stay on the board.
- **Last button:** "Ideen zeigen" on a box, "Aufgabe starten" elsewhere, "Fertig" while no AI is connected. It opens the new chat.
- **Setup cards** stay in the default project. The line above them counts the open ones, never a percentage.
- **New chat** (`components/chat/ChatPlace.tsx`, `Ideas.tsx`, `lib/first-tasks.ts`): project and assistant on top. An idea sets its
  project. Another assistant than Ace is a label with that bot (ADR 0038), made on sending if the project has none.
- **Different from the frames:** after sending, the chat opens as before instead of an extra "Ace has started" page. The board goes
  along to the project and a toast says where the card is. Ideas for a repo name it, they are not based on its contents.

# The first version (five steps, 0.16.2)

Source: Doop canvas "Agentbox UI · Design System" (ALAjzhpB8M).
- Desktop (page main, 1440 × 900): **Onboarding · Tour 1–5** `XUW0VgNfwJ` Board, `ZZelcFYL75` Chat, `Oyc5jdQYzv` Inbox,
  `wmwcV_rPlg` Skills & MCPs, `J7tznjQZPX` Plugins.
- Phone (page feature/onboarding-tour `DeLKJedqqD`, 390 × 844): **NEU · Onboarding · Tour 1–5** `3E5w80l--n`, `aRrWzsHjYX`,
  `9eoiEsjk__`, `Zz1dI88_Ma`, `2rYmoyiNnY`.
- Component **CoachMark** (`c9xrvixypf`).
- These ten frames (later "Archiv · Tour v1") and the page feature/onboarding-tour are deleted from the canvas; the IDs
  are kept as the record. The CoachMark component is still there.

The tour existed as design in 0.14 (shown there as a panel inside the onboarding) and was dropped with "FINAL 2" in
0.15. The owner asked for it back on 2026-12-20, in the real app after the onboarding. Implemented in
`app/src/components/Tour.tsx` (overlay, coach mark), `app/src/lib/tour.ts` (state, pending flag, tab registry) and
wired in `app/src/app/onboarding.tsx`, `app/src/app/index.tsx` (phone / tablet), `components/desktop/DesktopHome.tsx`
(desktop, web, Mac app), released in 0.16.2.

## Frames → code
| Frame | Code |
|---|---|
| `.spot` / `.tour-spot`: `box-shadow: 0 0 0 9999px` onb-stage 78 % | dim view on the tab's rect, `boxShadow: 0 0 0 9999px rgba(7,7,12,.78)`, fades in from opacity .6 (`sp`, 240 ms) |
| `.ring`: 2 px primary + glow (desktop `0 0 24px 4px` 60 %, pulsing `rg` 1.8 s to 4 px / `36px 8px` 45 %; phone `0 0 26px 5px` 55 %) | ring view on the same rect; the desktop pulse is the CSS keyframe `hk-ring` (PlatformShell.web.tsx), phone static as in its frames |
| Desktop ring: the header tab + 3 px, radius 10 | `place()`: rect outset 3, radius 10 |
| Phone ring: inside the bottom tab, 7 px / 3 px in, radius 14 | `place()`: rect inset 7 / 3, radius 14 |
| Desktop coach mark: 15 px under the ring, 18 px left of the tab, arrow up at 28 px | `place()`: `top = ring bottom + 15`, `left = ring.x - 18`, arrow 28 px in |
| Phone coach mark: 17 px over the ring (`bottom: 104px`), centred on the tab, 16 px from the edges, arrow down on the tab centre (`--ar`) | `place()`: `bottom = height - ring.y + 17`, centred and clamped to 16 px, arrow on the tab centre |
| CoachMark: 300 px, padding 14/16, radius 14, popover, border primary 45 % in border, shadow `0 18px 50px -12px rgb(0 0 0/.6), 0 0 0 4px` primary 14 % | the same values (the colour mix is computed from the theme) |
| `cm-s` 11 px semibold uppercase .08em onb-glow · `cm-t` 16 semibold · `cm-x` 14 muted, line-height 1.5 | `text-meta font-semibold uppercase` + `letterSpacing .88` `text-onb-glow` · `text-base font-semibold` · `text-sm text-muted-foreground` 21 px |
| `cm-in` 240 ms cubic-bezier(.2,.8,.2,1) from translateY 6, scale .98 | entrance with the same curve; between steps ring and coach mark glide with it (240 ms) |
| Dots: phone 5 px, gap 5, active 14 wide; desktop 6 px, gap 6, active 16 | the same per layout |
| Buttons: ghost + primary, 28 px, radius 8, 13 px medium | `TourButton` (h-7, rounded-lg, text-dense font-medium) |
| Step 1: "Tour überspringen" · Weiter; 2–4: Zurück · Weiter; 5: Zurück · Fertig | the same |
| Desktop prototype keys: → next, ← back, Esc skip | the same (`useKeydown`), Android back = skip |

Texts are the frames' copy through `t()` ("Tour · 1 von 5", titles = the tabs' names), English in `shared/i18n-en.ts`.
"Weiter" means "Continuing" elsewhere, so the tour uses the key `Weiter@@tour` ("Next"); `t()` drops the `@@…` part in
German.

## Behaviour
- **Measured, not drawn.** The tabs register themselves (`ref={tourTarget('tab-board')}` …, also `header-settings`);
  the overlay measures the target and itself with `measureInWindow` (getBoundingClientRect on the web) and again on
  every resize or rotation, and when the tab list changes (plugins loaded).
- **Step 5** points at the phone's "Plugins" tab, on the desktop at the first plugin tab; without plugins at the
  Settings button (same text). A target in the upper half gets the coach mark below with the arrow up, in the lower
  half above with the arrow down, so the fallback on a phone (Settings at the top) works too.
- **Taps outside do nothing**: the overlay takes every touch; only the coach mark's buttons react.
- **When:** the onboarding's last CTA ("Aufgabe starten") goes to the board, the tour runs, and after "Fertig" or "Tour
  überspringen" the first task opens (new chat with the draft, as before). "Überspringen" in the onboarding skips the
  tour too. The flag `hk_tour` is set while the tour is pending: an app closed mid-tour shows it again on the next
  start; finishing or skipping removes it. Existing installs never see it unasked.
- **Replay:** Settings → About → "Noch einmal ansehen" plays the onboarding and then the tour. The onboarding now returns
  to the existing board (`dismissTo('/')`) and closes the desktop Settings, so the tour has the tabs in view.
- **Demo:** `/demo?onboarding=1&bot=1` as before (with the tour at the end); `/demo?tour=1` the tour alone.
- **Reduced motion:** no entrance, no glide, no pulse.
- **testIDs:** `tour`, `tour-step-<n>` (1–5, the coach mark), `tour-next`, `tour-back`, `tour-skip`.

## Deviations from the frames
- The desktop frames still show the old "Mails" header tab; today the fifth step rings the first plugin tab (in the
  demo Mails), or Settings without plugins.
- The frames show a fixed board; in the app the real board (and data) is behind the dim, whatever column is open.
- Phone coach mark buttons are 28 px as designed, with an 8 px hit slop for touch.
- The coach mark follows the app's light theme in light mode (popover white, border mixed with the light border);
  the dim stays onb-stage 78 % in both.
- On very narrow windows (< 332 px) the coach mark shrinks to the width minus 2 × 16 px.

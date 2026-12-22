# Performance

How the app stays fast on every platform (Android, iOS, web, the desktop app's WebKit view), and how to
measure it. Rules first; the numbers of the performance pass from 2026-12 at the end.

## Rules

### Tabs
- **Every home tab sits in a `TabPage`** (`app/src/components/ui/page.tsx`). A hidden tab is wrapped in
  React's `<Activity mode="hidden">`: it keeps its state and scroll position, but does no work. Its effects
  (with their store subscriptions) are paused until it is shown again, so a store update or a tab switch only
  renders the tab on screen.
- **Effects in a tab run again when the tab is shown again.** Write them so that this is harmless: guard
  one-time loads (`if (!getLibrary().inv) loadLibrary()`; `usePluginView` loads only for a new path or
  revision), and use `useInsertionEffect` for a cleanup that must happen on unmount only (the composer's
  unsent check). Expo's shared objects (`useAudioRecorder`, players) already survive hiding.
- **A tab's root is a memo'd component** rendered without changing props (`<Inbox />`, `<QuickChat />`), so
  the parent re-rendering on `tab` does not reach into it. With props, pass stable ones (memoized lists).
- Home tabs are mounted from the start (pre-rendered hidden at idle priority, effects not run); plugin tabs
  on their first visit.
- Never define a component inside another component's render (`const Tab = () => …` in a header): it is a
  new type on every render and remounts.

### Store (`app/src/lib/store.ts`)
- `useStore(select)` re-renders when `select` returns a value that is not `Object.is`-equal to the last one.
  Select **primitives or existing slices** (`s.tab`, `s.inbox`, `s.sessions[id]`). A selector that builds
  something (`filter`, `map`, `{…}`) returns a new value every time: memoize it on its input instead
  (see `snoozedCount` in `lib/board.ts`), or select the input and `useMemo` in the component.
- **Refetched data keeps unchanged objects**: run it through `reuse(prev, next)` (`lib/reuse.ts`) before
  `set()`. Otherwise every row of a list renders again after each refresh, even when nothing changed.
- Never mutate state objects in place; `set()` replaces what changed.

### Lists
- FlashList (phones) / FlatList (desktop board): `renderItem`, `keyExtractor` and `contentContainerStyle`
  at module level or memoized; the row a `memo` component that creates its own callbacks
  (`ColumnCard` in `app/src/app/index.tsx`). An inline `onPress={() => …}` per row defeats the row's memo.
- Keep the off-screen window small where many lists are mounted (desktop board: `windowSize={5}`; phone
  board pager: `offscreenPageLimit={1}`).

### React Compiler
- On (`experiments.reactCompiler` in `app/app.config.ts`): components and hooks are memoized
  automatically. Follow the Rules of React: no reads of refs or shared values during render, no mutation of
  props, state or hook results. Reanimated shared values only in worklets, effects and handlers. A component
  the compiler cannot handle is left as it was (no error); `'use no memo'` opts one out on purpose.

### Artifacts (ADR 0044)
- The tab mounts on its first visit and then stays mounted, hidden in `<Activity>` like the other tabs; its data
  reloads only on its own events (`artifacts`, the chats it shows), at most once a second.
- The grid is a virtualized `FlatList` (`numColumns` from the view's own width, `windowSize={7}`); a thumbnail
  is fetched when its card mounts, so only cards near the screen load images. Pages of 60 by the backend's cursor.
- The backend index works in 8 ms slices and answers from a per-version cache: 12–18 ms cold, about 1 ms warm on
  49 000 sessions / 280 000 messages (`node server/scripts/bench-artifacts.mjs`).

### Web and the desktop app
- Hidden tabs cost layout, not only React: keep off-screen DOM small (virtualized lists, small windows).
- Don't use `content-visibility` on cards: its paint containment cuts off shadows and focus rings.

## Measuring

Always measure a **release** build (web export, release APK); dev builds are many times slower and
render twice.

- **`/demo?perf=1`**: a heavy account (200 chats over all columns, 300 inbox entries, 100 Chat-tab
  entries, a 300-message thread) and timing marks on: tap → new tab painted (`app/src/lib/perf.ts`),
  in `globalThis.__hkPerf` and as `[perf] tab:<id> <ms>` lines in the console / logcat. Off otherwise.
- **Web**: `npm run build`, then in `app/`:
  `node scripts/measure-tabs.mjs --engine chromium|webkit --layout phone|desktop [--cpu 4] [--cycles 8]`.
  Board → Chat → Inbox → Skills & MCPs → (phone: More sheet →) a plugin tab → Board; first visit and
  warm median / p90. `--renders` also counts the components rendered per switch (a minimal React DevTools
  hook; its timings are not comparable). `--cpu 4` (Chromium) is roughly a mid-range phone.
- **Android**: a release APK on a device or emulator, then
  `node scripts/measure-tabs-android.mjs --package <applicationId> [--cycles 12]`: the same round with
  `adb shell input tap`, timings from logcat, cold start (process start → board on screen) and frame
  stats (`dumpsys gfxinfo`). To build one next to an installed app: `AGENTBOX_UI_ANDROID_PACKAGE=<other id>
  AGENTBOX_UI_ABIS=arm64-v8a npx expo prebuild -p android` and `./gradlew app:assembleRelease`
  (debug-signed without a keystore). Emulator numbers vary with the host's load: compare builds back to
  back, never against an old run.
- **What renders**: React DevTools' Profiler on a dev build (`npx expo start`, `j`) shows names; the
  `--renders` count above works on the release web export.

## Results of the 2026-12 pass

See the pull request "perf(app): tab switches" for the full tables. Tap → tab painted, warm median:

| | before | after |
|---|---|---|
| Android release (emulator) → Inbox | 195 ms | 50–58 ms |
| Android release (emulator) → Chat | 191 ms | 62–78 ms |
| Web phone, Chromium CPU ×4 → Inbox | 198 ms | 48 ms |
| Web phone, Chromium CPU ×4 → Board | 199 ms | 73 ms |
| Components rendered per switch (web phone) | 4 000–17 000 | 100–220 |

# Ace

What Ace looks like, for the app and for Agentbox Cloud. Drawing only: no network, no state, no prices.

- `sphere.ts`: the sphere. It stands wherever someone waits for Ace or the Agentbox (`app/src/components/ace`).
  Small spinners in buttons and lists stay spinners.
- `scene.ts`: the introduction. `scene-text.ts` has its words through the app's `t()`, `scene-en.ts` in English.

After a change run `npm --prefix app run onboarding:scene`. The agentbox repository holds a copy in `packages/ace`:
once the change is in main, run `bun scripts/sync-ace.ts` there.

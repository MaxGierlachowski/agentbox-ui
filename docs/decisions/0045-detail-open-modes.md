# 0045 – A detail opens at the side, as a pop-over or full screen

- Status: accepted
- Date: 2026-12-23
- Builds on: [0015](0015-plugin-host.md) (plugin items in the pane), [0022](0022-chat-tab-apart-from-the-board.md) (Chat-tab threads in the pane), [0044](0044-artifacts.md) (a chat's artifacts, widened)

## Context

In the wide layout every detail (a board chat, a Chat-tab thread, a plugin item such as a mail, a chat's agents and
artifacts) opened in the resizable pane next to the tab. That keeps the board in view, but a long mail or a chat with
wide code blocks wants more room, and sometimes the board is just noise. Notion solves the same thing with one
"open as" menu on its pages: side peek, centre peek, full page.

## Decision

- Three modes, one preference per device (`hk_detail_mode` in AsyncStorage, `app/src/lib/detail-mode.ts`):
  **Seitlich** (side, the split pane, default), **Pop-over** (a large centred dialog over the dimmed tab) and
  **Vollbild** (the whole area under the app header; logo, project switcher, tabs and search stay).
- The detail header has an *Öffnen als* button (`components/DetailModeButton.tsx`) with the three modes in a menu, the
  current one ticked; Settings → General → *Details öffnen* shows the same choice. It applies at once to the open
  detail and to every detail after it.
- **No remount.** `DesktopHome` renders the same children in the same places in every mode (the backdrop and the split
  handle are `false` where unused) and only changes the style of the pane's container. Scroll position, typed text,
  a running stream and the composer stay. The tabs behind a full-screen detail stay mounted (`display: none`), as
  for Settings.
- A widened agents or artifacts view (their existing *Übersicht* toggle) is full screen whatever the mode; otherwise
  they follow the mode like the chat they belong to. The toggle stays because it also switches those views to their
  two-column overview.
- Esc closes as before (menus, sheets and dialogs above first, `useLayer`); a click on the pop-over's backdrop closes
  it. Composer text is keyed per chat (`lib/unsent.ts`), so it is there again when the chat reopens.
- Phones and windows below the desktop breakpoint (1024 px) are unchanged: a detail is a screen, no button.

## Consequences

- One code path for all details; a new detail type gets the modes by opening in the pane.
- The pop-over is at most 1040 px wide with 24 px above and below; it is not resizable (the side pane still is).

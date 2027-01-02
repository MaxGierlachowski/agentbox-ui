# 0059 – The box's browser in the phone and desktop app: a guarded loopback proxy over the app's own connection

- Status: Proposed. Built and tested against a local box page; the iroh hop, a real phone and a real Mac are still to try.
- Date: 2027-01-01
- Amends: [0044](0044-artifacts.md) (the desktop app opens a second window, with remote content and no IPC)

## Context

To sign in where Ace should work, the owner uses the box's own Chrome: its page `/browser/` (a static page from the
agentbox and the KasmVNC stream under `/browser/stream/`, HTTP plus one WebSocket). The web app the box serves opens
it in a tab. The phone app and the desktop app only said "Das geht am besten am Computer": they reach the box over
iroh, where the device id is the credential, and a webview cannot load a page over iroh.

The page needs a real origin (relative asset paths, a WebSocket to its own host). The desktop app's iroh client is
iroh-fetch (WASM) in its main window; another endpoint with the same secret key would fight it over the relay.

## Decision

1. **A loopback proxy, one crate for both apps** (`app/modules/expo-iroh/rust/box-browser-proxy`). It runs only
   while the browser screen or window is open, on `127.0.0.1` on a random port, and forwards to the box through an
   `Upstream` the app brings. Loopback is open to every app and website on the device, so:
   - every request needs a 256-bit per-session secret: the webview enters once with it in the URL
     (`/.agentbox/enter?key=…`, answered with an HttpOnly SameSite=Strict cookie and a redirect); it never goes to a
     log (`Debug` hides it) and never to the box;
   - Host must be exactly the proxy (no DNS rebinding); Origin must be absent or the proxy's own, and is required on
     the WebSocket upgrade; `Sec-Fetch-Site` from other sites is refused;
   - only GET/HEAD of the page's own paths are forwarded (`/browser`, `/browser/…`, `/_next/static/…`,
     `/favicon.ico`; WebSocket only under `/browser/stream/`), never `/hermes/…` or `/api/…`; encoded slashes, dots
     and backslashes are refused;
   - only a short list of request headers reaches the box; `Set-Cookie` from the box is dropped;
   - stopping closes the port and every open connection and WebSocket.
2. **Phone: the proxy inside the Rust module, on the existing `IrohClient`** (`src/browser.rs`), shown by a
   full-screen route (`/box-browser`) with a "Fertig" button, reload, and its own covers for starting, lost
   connection, browser not running, missing right and offline: never a white page. The WebView is remote content:
   no `onMessage`, nothing injected, no windows, no file access, incognito, and no navigation off the proxy's origin.
3. **Desktop: a window of its own over the main window's client.** `box_browser.rs` runs the same proxy; its
   `Upstream` sends each request and WebSocket over a Tauri channel to the main page, which makes it with the iroh
   client it already has (`lib/box-browser-desktop.web.ts`) and hands the answer back through `box_browser_*`
   commands (raw bodies, in order). No second endpoint. The window loads `http://127.0.0.1:<port>`: Tauri gives
   remote origins no app commands and no capability names the window; the commands also check they come from
   `main`. The navigation guard allows only the proxy's origin there, new windows are denied, and the window is
   incognito. A failed load of the page itself shows a page of ours (no script) with the reason and a retry link.
4. **Control.** While the screen or window is open the owner has control (`browser/setLock`, renewed every five
   minutes); it goes back when it closes, after a minute in the background (phone), and on sign-out or account switch
   (`disconnect()` stops the proxy and closes the window). The web app the box serves keeps its tab.
5. **No wider network rules than loopback.** iOS: `NSAllowsLocalNetworking` (ATS stays on for everything else).
   Android: a network security config with cleartext only for `127.0.0.1` (debug builds keep the dev server). macOS:
   the same `NSAllowsLocalNetworking` in `desktop-app/src-tauri/Info.plist`, because the window opens
   `http://127.0.0.1:<port>` as a page in WebKit, and the app's existing loopback fetches do not prove that ATS lets a
   navigation through. The desktop app's CSP is unchanged: the page runs in its own window, not in a frame of the app.

## Consequences

- The box's page works as it is, also on boxes that are not updated; the app changes nothing on the box.
- The phone's screen is portrait like the rest of the app (the iPad rotates).
- On the desktop every byte of the stream crosses the IPC twice (page → Rust → window). Fine for a remote desktop
  stream of one window; if it is not, the fallback is a native iroh client in the shell with a key of its own,
  which would need its own pairing.
- Tests: `cargo test -p box-browser-proxy` (HTTP, WebSocket both ways with binary, no secret, wrong Host / Origin,
  forbidden paths, closed after stop), `box_browser.rs` unit tests (navigation rule), `app/test/box-browser.test.ts`,
  and `.github/workflows/box-browser-smoke.yml`: the release APK on Android emulators, paired with a throwaway backend
  on the runner, opens and closes the screen every way (Done, back, reload, background, offline). It found the crash of
  0.41.0: `dataDetectorTypes="none"` as a string segfaults the New Architecture's prop parser on Android.

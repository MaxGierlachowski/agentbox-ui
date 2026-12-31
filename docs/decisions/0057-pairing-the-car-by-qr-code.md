# 0057 – The car shows a QR code, the phone pairs it

- Status: proposed
- Date: 2026-12-31

## Context

Signing in the car app (`automotive/`, [automotive.md](../automotive.md)) meant typing on the car's screen: mail and
password, or a long pairing link, or a 64-character box id and an 8-character code. A link cannot be copied from a phone
to a car. Typing a password on a car's touch screen is slow and shows it to everybody in the car.

The phone app is usually signed in already, to one or several boxes (ADR 0049), and can mint pairing codes: agentbox-ui
with `POST /api/pair` (ADR 0048), an agentbox (proxy mode) with its box API `devices/pairStart` (the call Box Setup's
"pair a phone" step uses). What is missing is a way to get a fresh code from the phone into the car without typing.

## Decision

**The car shows a QR code; the phone scans it, the user picks the box and taps "Koppeln"; the phone hands a fresh pairing
link to the car over iroh; the car redeems it like a typed link.**

1. The car's settings activity opens on the QR code when no box is open, and on *Add account* (`QrPairing.kt`). The car
   binds a **throwaway iroh endpoint** (ALPN `agentbox/handover/1`, `app/modules/expo-iroh/rust/src/handover.rs`) and
   draws a QR code of
   `https://maxgierlachowski.github.io/agentbox-ui/car/#car=<endpoint id>&relay=<its home relay>&name=<car>&s=<secret>`
   with a 128-bit one-time secret. Mail and password and the link stay as *Other ways to sign in*.
2. The phone camera opens that page (`site/car/`), a static page with one button to `hermesui://car?<same parameters>`.
   The app's own scanner reads the code directly. The app keeps the code in memory only (`car-hold.ts`); not signed in
   yet, it asks to sign in first and comes back to the car afterwards (`CarLinkHost`).
3. The phone shows the car's name, the boxes it is signed in to (one: just that one) and a warning, and waits for the
   tap on **Koppeln** (`app/src/app/car.tsx`). Only then it mints a pairing link of the chosen box: `devices/pairStart`
   on an agentbox, `POST /api/pair` on agentbox-ui.
4. The phone dials the car's endpoint (`handOver`, a throwaway endpoint of its own) and sends
   `{v: 1, secret, link, box}`. The car checks the secret, redeems the link (`Backend.pair`, `POST /api/pair/redeem` on
   the box with the car's own stable iroh identity), stores the box under the phone's name for it, and answers
   `{ok: true}` or `{ok: false, error: secret|link|pair, detail}`.

**Timing.** The car redeems within a second or two of the minting, often before the box's gateway re-read its access
file (agentbox: systemd path unit, then SIGHUP; agentbox-ui: SIGHUP after 300 ms). Until then the gateway closes the
car's connection ("not allowed", when the box has devices) or answers 403 (only a closed path, when it has none); the
request never reaches the box, so the code stays unused. The car tries those again for about 10 s (`Backend.redeem`,
15 s per attempt), never a 401 (wrong, used or expired code). If a connection broke after the box may have taken the
code, a following 401 is checked against whether the box lets the car in. The iroh client dials anew by itself after a
closed connection. All of it stays well inside the phone's 60 s wait.

**Why this way.** No new service: the relay is iroh's, the hand-over is end-to-end encrypted QUIC between car and phone,
the minting is the box's own pairing. It works for Agentbox Cloud, an own agentbox and a standalone agentbox-ui alike,
and needs no change in the agentbox repo. The car gets its own device (own identity, revocable in Devices), not a copy
of the phone's session.

**Why the QR target is a web page.** The app claims no verified link: Android's `maxgierlachowski.github.io/agentbox-ui`
filter is unverified (Android 12+ opens it in the browser), iOS has no universal links without a domain we control
(`AGENTBOX_UI_VERIFIED_LINK_HOST`). A bare `hermesui://` QR code is not opened by every camera app. The page on the same
GitHub Pages host as the web app works everywhere; the code stays behind `#`, so no server sees it. Without the app the
page says so and links to the landing page.

### Security

- **The link goes only to the car that shows the code.** The phone dials the endpoint id from the code; QUIC
  authenticates it, so neither the relay nor anyone else can take the link.
- **Only the phone that saw the code is heard.** The car acts on the first message with the right secret (compared in
  constant time) and stops; a wrong secret gets `secret`, and five of them replace the code.
- **Short-lived and one-time.** A code lives 3 minutes, then the car shows a new one. It works once: after a hand-over,
  good or bad, the car stops listening. The pairing link itself is the box's one-time code (10 minutes at most).
- **Listening only on screen.** The car's listener runs while the QR screen is in front (`onStart`/`onStop`, the
  composable's coroutine) and is shut down when it is left, paired or not.
- **Nothing before the tap.** Opening or scanning a code mints nothing. The tap names the car and the box, and the
  warning says plainly what the car can do afterwards and to cancel if someone sent the code. A foreign code therefore
  gives nothing away without that confirmation. Leaving the screen drops the held code.
- **Failures take the code back.** If the car does not answer or refuses, agentbox-ui's code is cancelled at once
  (`DELETE /api/pair/:id`); an agentbox pairing window ends by itself.
- **Never logged.** Neither app logs the code, the secret, the link or the pairing code. Errors shown to the user carry
  only an HTTP status.
- **The names are hints.** The car's name comes from the code (control and direction characters removed, 40 characters),
  the box's name from the phone; neither decides anything.
- agentbox-ui announces the new device as for any pairing (inbox entry and `security` push, ADR 0048).

### Errors

Plain words and a way out each: phone offline (try again), box too old (pairStart 404, or agentbox-ui without
`pairing`: update it, or sign in another way in the car), pairing only on the host (`AGENTBOX_UI_PAIRING=host`), too many
open codes (429), car unreachable (try again or scan the current code), code spent or car not let in (scan the new code),
car offline (the car says it needs a connection and retries).

## Alternatives

- **Agentbox Cloud's browser sign-in** (`/api/signin/start` + `finish`, a code the phone confirms): only Cloud accounts,
  not an own agentbox or agentbox-ui.
- **A mailbox service** (the car polls a server for a link the phone posts): a new service to run and secure, and a third
  party that sees the link.
- **The phone's session copied to the car:** the car would not be a device of its own and could not be removed alone.
- **A QR code with `hermesui://`:** not opened by every camera app; no fallback when the app is missing.

## Consequences

- The phone app needs a build with the native `handOver` (expo-iroh) and the car screen; older builds do not know the
  code. The web app cannot dial a car and says to use the phone app. The car app needs a build with `HandoverListener`
  and the QR screen.
- The fallback page `site/car/` is part of the GitHub Pages site; the car's QR code points there.
- A box added to the car shows a name instead of the first 8 characters of its id: the phone's name for it (QR code)
  or the name the sign-in returns (mail and password).

# 0048 – Device management in the app: every paired device may pair, rename and remove devices

- Status: accepted (2026-12-24, by the owner; changes the documented rule "only the host can create pairing codes")
- Date: 2026-12-24
- Changes: the pairing rule in [security.md](../security.md#pairing) (before: `POST /api/pair` only for local requests)

## Context

New devices could only be paired on the backend's machine (`agentbox-ui pair`, or the desktop app talking to its
local backend). `POST /api/pair` refused every non-local request, so that a leaked remote session could not add
devices. The app's Settings showed the paired devices read-only, fetched once, and said "pair new devices on the
backend's computer". Removing a device existed as a route but had no UI, and it only stopped *future* requests:
an open event stream of the removed device kept delivering until it reconnected.

The user asked for full device management in the app, on the phone as well as on the desktop: pair a new device,
rename, remove one or all others. Pairing from the phone means an already paired device must be able to mint codes.

## Decision

**Every paired device may pair, rename and remove devices** (Agentbox is single-user; there are no roles). Allowed
callers: a paired device (iroh identity or device cookie) and the board token (the host's CLI, the desktop app).
Refused: the MCP token and the system bot's token (403: they are tools, not the user), the notify token and anyone
without credentials (401), plugins (they hold none of these), and proxy mode (devices belong to the proxy).

**Limits that keep it tight:**

- At most 3 open codes at a time (each one opens the iroh gateway to everyone while it lives) and at most 10 new codes
  per device or remote token caller per 10 minutes. The host itself is not rate limited.
- Codes have an id. `DELETE /api/pair/:id` invalidates one code at once and closes the gateway's pairing window unless
  another code is still open. The app's pairing view cancels its code when it is closed.
- **A code belongs to the device that minted it.** The code keeps the minting device's id (none for the host or the
  board token). Every removal path cancels that device's open codes before the gateway allow-list is rewritten:
  `DELETE /api/devices/:id`, sign-out (`POST /api/logout`), and *remove all others* (there: every open code minted by
  a device other than the kept one; with the board token as caller every device-minted code; the host's own codes
  stay). When the same iroh identity pairs again and replaces its old record, the old record's codes are cancelled
  the same way. Each cancelled code is announced as SSE `pairing` `{id, status: 'cancelled'}`. Redeem also refuses
  (401) a code whose minting device no longer exists or has expired. So a removed (e.g. stolen) device cannot open a
  code first, get removed, and come back in through that code within its 10 minutes.
- **A new device is announced.** When a code is redeemed, every device gets an inbox entry ("<device> added
  <new device>") and a push in its own category `security`, which the per-device push switches cannot turn off. An
  unexpected pairing is noticed.
- Code and link are never logged; the log has the code's id and who opened it.
- Cookie-authenticated changes with a foreign `Origin` are refused (in addition to `SameSite=Strict`); CORS stays
  limited to the desktop app's origins and `AGENTBOX_UI_CORS_ORIGINS`. iroh requests carry their identity in the
  QUIC handshake and the board token travels in a header, so neither can be forged by another site.
- **`AGENTBOX_UI_PAIRING=host`** restores the old rule for minting codes (only requests on the host itself).
  Renaming and removing stay allowed for paired devices then, since removing a lost device from the phone is the
  point. The app reads the policy from `GET /api/remote` (`pairing.allowed`) and explains it instead of showing a
  failing button.

**Removing a device ends its access at once:** the device record goes, its open pairing codes are cancelled, its push subscriptions go, every open request
of it (event streams included) is closed by destroying its socket, and the iroh allow-list is rewritten. The request
that removes the current device still gets its answer (and a cleared cookie); the app then forgets the backend and
shows the pairing screen.

**Names tell devices apart.** The app names itself by model (Android), iPhone/iPad, or browser and system on the
web ("Safari · macOS"); the backend numbers duplicates ("Pixel 8 · Agentbox app 2"). Names are cleaned (control and
bidi characters out, whitespace collapsed), 1 to 60 characters, validated on the server.

**Routes:** `POST /api/pair` (now `{id, link, svg, expiresAt, qr}`; `qr` = modules for the app to draw),
`GET|DELETE /api/pair/:id`, `GET /api/devices`, `PATCH|DELETE /api/devices/:id`, `POST /api/devices/remove-others`,
SSE `pairing` (`{id, status: paired|cancelled, device}`). `GET /api/remote` gains `pairing: {manage, allowed, policy}`;
an older backend lacks it and the app then only lists devices, with a hint to update.

## Consequences

- A stolen, still-paired phone can add a device of the thief's. The inbox entry and the unswitchable push on every
  other device make that visible, and any device can remove it. Users who want the old guarantee set
  `AGENTBOX_UI_PAIRING=host`.
- **Sliding expiry: a device that is used keeps its access.** Before, `expiresAt` was fixed at pairing and an actively
  used device lost access after 90 days without warning. Now an authenticated request of a still valid device with
  fewer than 30 days left sets `expiresAt = now + 90 days` (persisted; by construction at most every 60 days per
  device). A cookie device also gets its cookie again (same value, `Max-Age` up to the new expiry, so the cookie never
  ends before the record), added when the response head goes out, so JSON answers, the event stream and piped files
  all carry it. It is never written over a `Set-Cookie` of the route itself (logout, self-removal) and never sent for
  a device that is gone by then. iroh devices only need the record. An expired device is never revived, an unused
  one still ends after 90 days, and there is no hard maximum. A renewal broadcasts `devices`, and the list says that
  use extends the access.
- Proxy mode is unchanged: devices are managed on the proxy's page (`AGENTBOX_UI_PAIRING_URL`), which the app links to.

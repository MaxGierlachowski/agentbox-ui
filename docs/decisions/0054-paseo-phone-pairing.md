# 0054 – Settings → Paseo pairs the Paseo phone app: phone access through Paseo's relay, the code on demand

- Status: Proposed
- Date: 2026-12-30
- Amends: [0041](0041-plugin-settings-sections-and-paseo-config.md) (the relay was shown, never changed; sections
  get a QR control and learn who asks)

## Context

Paseo's daemon runs in the background of every box, but an Agentbox user had no way to reach it from the Paseo
mobile app: pairing needs the daemon's relay switched on and its pairing link, which only `paseo daemon pair` on the
machine prints. Settings → Paseo showed the relay read-only.

What Paseo 0.19.1 does (read in its code, tried against a throwaway daemon):

- `relay.enabled` is changed live with `config.patch` (`set_daemon_config_request`); the daemon starts or stops its
  relay transport at once. A daemon started with `PASEO_RELAY_ENABLED` (or `--relay` / `--no-relay`) refuses that
  patch: "Relay is controlled by a daemon launch override …". Boxes are started that way today; a change in the
  agentbox repository removes it.
- `daemon.get_pairing_offer` answers `{ url, qr, relayEnabled }`; `url` is empty while the relay is off. The link
  (`https://app.paseo.sh/#offer=…`) carries the daemon's server id and public key. It does not expire, and Paseo
  has no per-device revoke: whoever has it can control the coding agents whenever the relay is on.
- Switching the relay off closes the relay control socket and every relay data socket (`relay-transport.js stop`).
  Tried: a client connected through relay.paseo.sh with the offer was disconnected at once and could not reach the
  daemon; with the relay on again it was back in without a new code.
- `@getpaseo/client` 0.15.0 (pinned) has `DaemonClient.getDaemonPairingOffer()`, but its facade
  (`createPaseoClient`) does not expose it.

## Decision

1. **A group "Paseo app on your phone"** in Settings → Paseo, on a box and elsewhere: a switch *Phone access*
   (`relay.enabled`), off unless the user switches it on; opening the page never writes. Its text says in plain
   words that the connection goes through Paseo's relay (relay.paseo.sh), end-to-end encrypted, that anyone who has
   the code can control the coding agents, and while it is on, that switching off disconnects every phone at once
   but the code stays the same.
2. **The code only on demand.** While phone access is on, a button *Show code* runs the action `show-code`: the
   backend asks the daemon for its offer and answers with the section's view plus a QR row (the QR code, the link to
   copy or open, the hint to install the Paseo app and scan). *Hide code* answers the plain view. `GET` of the
   section never carries the link, so any reload, another action or leaving the page hides it too. The link is a
   secret: never in a log line, an action message, the undo summary, the event stream or a stored cache (the app
   keeps it in component state only; the service worker never caches `/api`). The core logs "show-code by <who>
   (Pairing code shown)": who looked, not what.
3. **How the offer is fetched:** the client's `DaemonClient`, exported by the package as `internal/daemon-client`,
   on a short-lived connection of its own with a silent logger, `getDaemonPairingOffer()`, closed again. No CLI,
   never `--relay`. The QR modules are made by the backend's `qrcode` package (like `POST /api/pair`) and injected,
   so `config-section.mjs` stays free of Node imports; the demo injects precomputed modules of an obvious fake
   (`https://paseo.example/#offer=demo-only-not-a-real-code`).
4. **A launch override is a plain message:** on a box "This box needs an update before phone access can be switched
   here", elsewhere it names `PASEO_RELAY_ENABLED` / `--relay`. Other daemon errors stay as they are.
5. **Phone access changes are no undo step:** they are backed up and logged like every write, but the last model
   change stays undoable.
6. **Who may (shared boxes).** Switching on and showing the code: the backend's user (`ownsAccess` in
   `src/devices.mjs`): whoever may manage devices by ADR 0048 (a paired device, the board token), and in proxy mode
   the box's owner: the person with the role `owner` on a box that knows its people (ADR 0053), else the proxy's
   user without `X-Agentbox-Member`. Refused: a colleague sharing the box, whatever their rights, the MCP and system-bot tokens, and cookie requests from a foreign page.
   Switching *off* is open to everyone who reaches the section: it only closes access
   (with ADR 0053 that takes `apps.manage`, like the whole section). ADR 0048's rule itself does
   not fit unchanged: in proxy mode it refuses everyone, because devices belong to the proxy, while Paseo's pairing
   has no other home on a box. A colleague with the code would keep access after leaving
   the box (no per-device revoke), which is why it stays with the owner.
7. **Generic, small extensions of the section API (amends 0041):**
   - a control `{ kind: 'qr', value, qr: { size, bits } }`: shown under the row; the core keeps only an http(s)
     link (never cut) and modules of a real QR size, else drops the control. An app that does not know the kind
     shows the row without it.
   - `view(lang, who)` and `action(id, input, actor, { lang, owner })`: `who.owner` is the rule above, false unless
     the caller says so (the system bot's admin route does not; the demo's visitor is the owner).
   - A section action may refuse with 403; the core answers it as 409, as for every plugin, because clients read
     401/403 as "this device is no longer paired".

## Consequences

- An Agentbox user pairs the Paseo app from Settings → Paseo on desktop or phone, after switching phone access on.
- Until a box runs without `PASEO_RELAY_ENABLED`, the switch answers with the update message. When that override
  goes, Paseo's own default for a config without `relay.enabled` is *on*; the box must write `relay.enabled: false`
  so that phone access stays off by default.
- There is no revoke of one phone. Ending access for everyone is switching off; ending it for good needs a new daemon
  key pair, which Paseo does not offer here.
- It is the role `owner`, not a right somebody can be given: the link reaches agents, terminals and files of the
  whole box, past every right and project limit of ADR 0053. The rule is in one place (`ownsAccess`, src/devices.mjs).
- Verified against Paseo 0.19.1 with a throwaway daemon (temporary `PASEO_HOME`, its own loopback port): the real
  backend in proxy mode switched the relay on, showed the code (the same link as the daemon's own offer), hid it,
  refused a colleague, and a colleague switched it off; no log line held the link.

- On a box a coding agent can switch the relay on in Paseo's own config, for anybody who may give it a task. So the
  backend keeps the owner's choice apart from it and looks every 5 seconds: on without that choice, it goes off again
  and an inbox entry says so (`closeForeignAccess`). This is no wall: agents run as the same Linux user, so one that
  means to can write the owner's choice as well, and while phone access is on it can print the code.

## Alternatives considered

- `paseo daemon pair --json`: a subprocess, needs the CLI and the daemon's home, and prints the link to a pipe; the
  RPC is the same data without either.
- Keeping the code visible in the normal view while phone access is on: every reload and every viewer of the page
  would get the secret.
- Leaving the owner rule out on boxes (anyone at the box may pair): a colleague's phone would stay paired after they
  leave.

# 0054 – The app opens with mail and password

- Status: accepted
- Date: 2026-12-30

## Context

The first screen was the pairing screen: a QR code, a link, words like iroh and backend. Most people have a mail address
and a password, and since an agentbox has members (ADR 0053) every device has to belong to a person. agentbox and Agentbox
Cloud answer `POST /api/signin` (agentbox ADR 0026, contract in its `docs/plan/v1-interfaces.md`).

## Decision

- `/signin` is the first screen: login, password, and the server underneath, always with its host, because that host gets
  the password. Store, Pages and desktop builds start with Agentbox Cloud (`EXPO_PUBLIC_SIGNIN_SERVER`); any other build
  starts with an empty field. A new address is taken only after `/.well-known/agentbox` answered there.
- The password goes over HTTPS to that server and nowhere else: no redirects, no cookies, never stored. The server lets
  **this device** in by its iroh id and answers how to reach the box. From then on nothing goes through the server.
- The device id is there without a connection (`deviceId()`), so the box knows it before the first dial. Its gateway needs
  some seconds to reload; `connectBox` tries again for that long.
- Accounts with a second factor or a passkey confirm in the browser: the app shows four digits, sends only the SHA-256 of a
  secret, and fetches the answer with the secret itself. No URL scheme is involved, so it is the same on every platform.
- QR code and link are the side way (`/pair`). A code belongs to who showed it, and the app says who it is signed in as.
- An invitation (`&invite=…&key=…`) opens `/join`. The link is a way in: it is kept in memory only, never in a route, the
  history or storage. The one-time key connects once; the device's own id does everything after.
- A device from before the team is asked once "Bist du …?" (`members/me`, `device.confirmed: false`). Nothing stops until it
  is answered. "Nein" signs in as somebody else over the open connection.
- The page a backend serves itself (`pageConfig`) keeps its own sign-in.

## Consequences

- There is no link to register, buy or see prices in the app (store rules); without a box it says what an invited person can do.
- An app from before this version cannot read an invitation: it tries to pair and fails. It has to be updated first.
- The Android Automotive app signs in with mail and password too, without the browser way: such an account uses a link there.

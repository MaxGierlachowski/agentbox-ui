# 0049 – Several accounts on one device, one open at a time

- Status: accepted
- Date: 2026-12-26
- See also: [0009](0009-offline-cache-swr.md) (cache), [0048](0048-device-management-from-paired-devices.md) (pairing)

## Context

A device knew one backend; pairing with another replaced it. Whoever has an Agentbox at work and one at home had to pair
again for every change. The user asked for several accounts in all apps and an easy switch from Settings.

## Decision

- **An account is a backend this device is signed in to**: the paired iroh endpoint with its path prefix, a local HTTP
  backend, or the backend that serves the page. Its id is a hash of that address; its name is only known to the device.
- **The list sits next to the saved target** (`hermes-ui.accounts` in the keystore, Keychain or localStorage). The saved
  target stays what it was and says which account is open, so an existing pairing becomes the first account by itself and
  an older app version still starts.
- **One account is open.** There is one connection and one event stream, as before. All paired gateways know this device
  by the same iroh identity.
- **Nothing crosses over.** `leave()` in `lib/store.ts` resets everything that belongs to the open account, and answers
  still on their way are dropped (`Superseded` in `lib/connection.ts`). The cache has a space per account, so a known
  account shows at once. Project and label filter are kept with the account; other filters are per device.
- **A failed sign-in changes nothing**: a backend is remembered only after it answered, and the previous account opens again.
- **Push (Android)**: once switched on, every account that is opened registers this device and tells the backend its id.
  The push carries it (`?account=`), and a tap opens that account first.
- **The car app** keeps a list of paired boxes the same way and switches while parked.

## Consequences

- Without push, only the open account reports. A browser has one Web Push subscription, which belongs to one backend.
- An account not opened since the app update sends pushes without its id; they open in the account that is open.
- Removing an account only forgets it here. The device stays in that backend's list until it is removed there or expires.

## Alternatives considered

- **All accounts connected at once** (one inbox across them): several streams and stores, more battery, and every view would
  have to say which account it shows. Can come later on top of the list.

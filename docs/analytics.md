# Product analytics (OpenPanel, opt-in)

The store app (iOS and Android builds of [`app/`](../app)) can send usage data to the shared OpenPanel that all of the
developer's apps use: dashboard https://analytics.hosting.home.mxgi.io, API https://analytics.hosting.home.mxgi.io/api.
OpenPanel runs in Dokploy and is not part of this repository. Agentbox has its own project "Agentbox" there with a write
client "App":

| Client | Id | Used by |
| --- | --- | --- |
| App | `d0885d83-dab4-4865-892e-5fdd25f24efa` | `app/src/lib/analytics.ts`; public, sends events only. Its secret is the GitHub Actions secret `ANALYTICS_CLIENT_SECRET` (OpenPanel's way for apps; the client may only write). |

The web app, the desktop app and the backend send nothing (`app/src/lib/analytics.web.ts` is a no-op).

## How it works

- **Opt-in.** On the first start the app asks once (`app/src/components/AnalyticsConsent.tsx`, a bottom sheet over the
  pairing screen or the board, never over the onboarding's stage or the camera). Before a yes nothing leaves the phone;
  a no (or closing the sheet) drops what was collected. Settings → About → **Nutzungsdaten teilen** / *Share usage data*
  changes the answer. Users who say no are missing in all numbers; downloads are in App Store Connect and the Play Console.
- **Random id.** A yes creates a random UUID (`profileId` and `__deviceId`); a withdrawal deletes it, a new yes makes a
  new one. Never an account id, the iroh endpoint id, a push token or anything from the backend.
- **Queue.** `track(name, props)` ([`@mxgi/app-kit`](https://github.com/MaxGierlachowski/app-kit)) queues an event and posts it to `${API}/track` with
  the headers `openpanel-client-id` and `openpanel-client-secret`. Unsent events wait on the device (at most 300, only with
  consent) and go out with the next event or when the app comes back. `429` and `5xx` are retried, other refusals dropped.
- **Device props** on every event: `release` ("0.21.0 (35)"), `country` (region of the language setting, not a
  location), `__os`, `__osVersion`, `__brand`, `__model` (Android model; on iOS only "iPhone"/"iPad"), and `__ip`
  `127.0.0.1` so OpenPanel does not look up a city.
- **Never send** prompts, message or chat contents, chat titles, project or label names, model or provider names, file
  names, tool names a user typed, server addresses, pairing links, iroh node ids, push tokens or free text. A new kind of
  data needs an update of the privacy page (`site/privacy/index.html`, `site/privacy/de/index.html`, section "Usage
  data") and the store answers below.

## Build configuration

Only builds with both `EXPO_PUBLIC_ANALYTICS_URL` and `EXPO_PUBLIC_ANALYTICS_SECRET` track; development, tests, the web
export, forks and self-built apps do not. `ios.yml` and `android.yml` set them from the repository variable
`ANALYTICS_URL` (default `https://analytics.hosting.home.mxgi.io/api`) and the secret `ANALYTICS_CLIENT_SECRET`. For a
local store build put both into `app/.env` (never commit it).

## Events

| Event | Properties | When |
| --- | --- | --- |
| `app_installed` | | First start of a new user (undecided, never onboarded, not paired) |
| `app_opened` | | Start, or back after 5 minutes |
| `screen_view` | `__path` (route pattern, e.g. `/thread/[id]`, `/settings`) | Every screen |
| `onboarding_step` | `step` (welcome, how, ace, labels, notifications, ready) | Step shown (also when replayed from Settings) |
| `onboarding_ace` | `enabled`, `autonomy` (cautious, normal, full) | Ace switched on or off in the onboarding |
| `notifications_answered` | `granted` | Notification step of the onboarding |
| `onboarding_completed` | `skipped`, `step` | Onboarding left |
| `server_paired` | | A backend paired (no address, no node id) |
| `demo_started` | | Demo mode started |
| `chat_started` | `tab` (board, chat), `draft` (board), `voice`, `images`, `files`, `demo` | New chat sent |
| `message_sent` | `handoff`, `voice`, `images`, `files`, `demo` | Message in an existing chat |
| `push_enabled` | | Remote push registered with the backend (Settings → Notifications) |

## Store privacy answers

Kept with the other store answers; the complete forms are in
[`store/apple/app-privacy.md`](../store/apple/app-privacy.md#usage-data-builds-after-0200) and
[`store/play/data-safety.md`](../store/play/data-safety.md#usage-data-builds-after-0200).

- **App Store Connect → App Privacy:** collects data: yes. Usage Data → Product Interaction (Analytics), Identifiers →
  Device ID (Analytics, the random id), plus User Content → Customer Support (App Functionality, support chat). All not
  linked to the user, not used for tracking. Privacy manifest: `NSPrivacyCollectedDataTypeProductInteraction` and
  `NSPrivacyCollectedDataTypeDeviceID` (analytics, not linked, not tracking) in `app/app.config.ts`.
- **Play Console → Data safety:** collects: yes, shares: no, encrypted in transit: yes, deletion: yes. App activity →
  App interactions and Device or other IDs: collected, not shared, optional, Analytics. Messages → Other in-app messages
  (support chat): collected, optional, App functionality.

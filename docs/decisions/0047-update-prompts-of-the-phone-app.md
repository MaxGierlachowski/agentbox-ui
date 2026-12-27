# 0047 – The phone app asks to update, by where it was installed from

- Status: accepted
- Date: 2026-12-24
- See also: [app-updates.md](../app-updates.md), [0039](0039-updating-a-self-hosted-backend.md) (the backend's updates)

## Context

Testers and users stay on old builds unless they open the store. Google Play has an in-app update API, the App Store a
public lookup, TestFlight nothing. The app also ships as APKs on GitHub and is built by forks under their own ids.

## Decision

- The app finds out who installed it and asks only that source; every other installation stays silent.
- Google Play: the flexible flow with Google's dialog. iOS: a sheet of our own that opens TestFlight or the App Store.
- The newest TestFlight build is a JSON file on the branch `app-updates` of the building repository, written by a
  workflow of its own once App Store Connect says testers can install the build.
- A small native module of our own (`app/modules/app-update`; since the addendum below in `@mxgi/app-kit`).

## Consequences

- TestFlight and App Store installs contact GitHub or Apple; the privacy policy says so.
- The Android app links Google's Play Core library, which is not open source.
- Prompts wait for a quiet moment, so with a forgotten draft they come only after the next start.

## Alternatives considered

- **The file on GitHub Pages:** the site is built from `main`, so each upload would need a commit to `main` or a site
  build that fetches state from elsewhere.
- **A release asset** (like `desktop-latest`): one more pre-release in the list for something that is not a release.
- **A step in `ios.yml`:** the next push to `main` cancels a running `iOS` run, and the wait would occupy a macOS runner.
- **`AppTransaction` to detect TestFlight:** can ask for the Apple Account's password.

## Addendum 2026-12-24: the logic comes from a shared package

The rules, the native module and the script that writes the file moved to
[`@mxgi/app-kit`](https://github.com/MaxGierlachowski/app-kit), which the maintainer's other apps use too, together with the
queue of the usage data and the Chatwoot client. It is public, MIT and installed from its GitHub release, so a fork needs no
account. Texts, sheets, storage keys and what is tracked stay here. The file is now `updates.json`.

## Addendum 2026-12-27: a banner instead of the restart sheet

After a yes to Google's dialog, a banner above the bottom bar shows the download and then *Installieren*, until the update is
installed. The sheet that offered the restart is gone: "Later" there hid a finished download for a day. *Installieren* asks
first while something is unsent, because the banner, unlike the sheet, does not wait for a quiet moment. iOS has no banner:
TestFlight and the App Store tell the app nothing about their downloads.

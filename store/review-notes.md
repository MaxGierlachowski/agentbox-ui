# Review notes

Texts for the reviewers of both stores. The fenced blocks (and the notes file) are meant to be pasted as they are.

- **App Store Connect:** App → version → *App Review Information* → *Notes* (limit 4000 characters).
  *Sign-in required*: **off** (there is no sign-in). Contact: Maximilian Gierlachowski, play-store@alias.mxgi.io.
- **Play Console:** *Policy → App content → App access* → "All or some functionality in my app is
  restricted" → *Add instructions* (see below).

The app's name appears in these texts as "Agentbox"; replace it there if the name changes.

## App Store: App Review notes

The text is in [`metadata/ios/review_notes.txt`](metadata/ios/review_notes.txt) (at most 4000 characters); the workflow
**Store listing** uploads it.

## App Store: request for approval of the demo mode

Guideline 2.1 allows "a built-in demo mode in lieu of a demo account **with prior approval by
Apple**". The last paragraph of those notes asks for it in the review itself. To ask beforehand,
send this through *App Store Connect → Contact Us → App Review* (or the [App Review contact
form](https://developer.apple.com/contact/app-store/?topic=appeal)), choosing a general question
about the review:

```text
Subject: Approval of a built-in demo mode instead of a demo account (Guideline 2.1)

Hello App Review team,

our app Agentbox (bundle ID {{IOS_BUNDLE_ID}}) is an open-source client for a self-hosted AI agent. Every user runs the backend on their own computer and pairs the app with it by QR code; there are no user accounts and no central server, so we cannot provide a demo account or a reachable test backend without exposing a private computer.

The app therefore includes a built-in demo mode, reachable from the first screen via "Try the demo", without login or network access. It shows every screen and feature of the app (board, threads with streamed replies, approvals, questions, inbox, search, settings) on sample data generated on the device.

We would like to ask for approval to use this demo mode in lieu of a demo account, as described in Guideline 2.1. The review notes of each submission explain the steps.

Thank you,
Maximilian Gierlachowski
play-store@alias.mxgi.io
```

## Google Play: App access

Play Console → *App content → App access* → **All or some functionality in my app is restricted** →
*Add instructions*:

| Field | Value |
|---|---|
| Name of the instruction | `Demo mode (no login needed)` |
| Username / Password | leave empty (there is no login) |
| "Any other information required to access your app" | the block below |
| "Allow Android to use the credentials … for performance and app compatibility testing" | not applicable (no credentials) |

<!-- field: play.app-access max=500 -->
```text
No account exists. Users pair the app by QR code with a backend on their own computer. To review without a backend, tap "Try the demo" on the first screen: board, chats with streamed replies, approvals, questions, inbox and settings run on sample data on the device. "Demo · exit" in the header returns to pairing. Self-hosting guide: https://github.com/MaxGierlachowski/agentbox-ui/blob/main/docs/self-hosting.md
```

The Play field's limit is not documented in one place; the text is kept under 500 characters to be safe.

## Google Play: notes on the foreground service

Reviewers who look at the foreground service find it under Settings → "Stay connected in the
background" (Android only). Details, the declaration texts and the video shot list are in
[`play/foreground-service.md`](play/foreground-service.md). In the demo the setting works the same way:
choose "While Hermes works", send a message, go to the home screen – the ongoing notification appears
while the simulated reply plays, and the finished reply arrives as a notification.

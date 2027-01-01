# Android Automotive OS

`automotive/` is Agentbox for cars with Google built-in (Android Automotive OS, e.g. Polestar 4).
It is its own small Android project (Kotlin), next to the Expo app and independent of it. It shares
two things with the phone app: the iroh client (`app/modules/expo-iroh`, Rust and its UniFFI
bindings, referenced, not copied) and the Play listing (same application id, own version codes from
1,000,000 up).

Design: Doop, Agentbox canvas, page `feature/android-automotive`.

## Why a media app

While the car moves, Android Automotive OS only shows apps of a few categories, drawn by the car from
templates. A media app is allowed in production and works while driving, so the car app is one:

- **Media center (driving):** "Play briefing" and the chats, most urgent first. Playing an item reads
  it aloud (the car's text to speech into a file, played by ExoPlayer: pause, skip and the progress
  bar work like any audio). Custom actions: **Reply** and **New chat** by voice (system speech
  recognizer), **Later** (next item). When Hermes finishes a chat you wrote to from the car, the car
  says so.
- **Approvals** run commands on the box, so while driving they are only read out ("waits until you
  are parked").
- **Settings activity (parked only, the car blocks it while driving):** signing in, the chats in full,
  replies by keyboard, approvals, microphone permission. Opened from the media app's settings, or by
  the sign-in prompt while unpaired.

A templated messaging app (Car App Library, conversation template) would fit even better, but it is
still in beta and Android Auto first; revisit when it is stable on Android Automotive OS.

## Signing in

**QR code ([ADR 0057](decisions/0057-pairing-the-car-by-qr-code.md)).** Unpaired, and on *Add account*, the settings
activity shows a QR code (`QrPairing.kt`). Scan it with the phone (camera or the app's scanner): the Agentbox app opens,
shows the car's name and the boxes the phone is signed in to, and pairs the chosen one with one tap on *Koppeln*. The
phone mints a fresh pairing link of that box and hands it to the car over iroh; the car redeems it and opens the box.
Nothing is typed in the car. A code lives 3 minutes and works once; the car listens only while the code is on screen.
The car needs a connection to show a code; without one it says so and tries again.

**Other ways to sign in** (below the QR code): mail or username and password, at Agentbox Cloud or an own server
(`SignIn.kt`, the same routes as the phone app). An account that needs the browser uses a link instead: *Use a link*.
Agentbox Setup, Devices, pair a device: open the link in the car (it opens the settings activity), or type the box id
(64 hex characters) and the 8 character code there.

The car gets its own iroh identity, kept in the app's storage sealed with an Android Keystore key, and is a device of its
own on the box (removable in Devices).

Several boxes can be open to the car: *Add account* in the settings activity adds one, a tap on its name switches. A box
shows the name the phone or the sign-in gave it (boxes paired before show the first 8 characters of their id). The media
app always shows the open one.

## Build

```sh
ABIS="arm64-v8a x86_64" app/modules/expo-iroh/scripts/build-android.sh   # iroh library + bindings
gradle -p automotive :app:assembleDebug     # APK for the Automotive emulator
gradle -p automotive :app:bundleRelease     # AAB, signed with app/.secrets/keystore.properties
```

`AGENTBOX_UI_APP_ID` sets the application id (as for the phone app). The version is
`automotive/version.json`; raise `build` for every upload and `version` whenever testers should see a difference. The
screen with the QR code and the chat list show both, e.g. "Agentbox 0.4.0 (5)".

## Release

CI (`.github/workflows/automotive.yml`) builds on every change. A tag `car-v<version>` (or running the
workflow by hand with upload) sends the AAB to the Play track `automotive:internal`. Once per Play app:
Play Console, Test and release, Advanced settings, Form factors, add Android Automotive OS.
If Play refuses the release because the app is not published yet, run the workflow with status `draft`
and roll the release out in the Play Console.
Running the workflow by hand without upload only prints what each Play track has (job `play-tracks`) and tests the QR
code on an emulator.
Testers join the internal test with the Google account that is signed in to the car.

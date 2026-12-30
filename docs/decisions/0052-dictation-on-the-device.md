# 0052 – Dictation recognizes on the device, and the box only as the last way

- Status: accepted
- Date: 2026-12-30

## Context

The microphone in the composer was slow and made everything lag. On a Mac with Siri and Dictation switched off the
WebView's recognizer ends at once, and dictation went to Hermes' speech to text: every 2.5 s the whole recording so far
was sent and transcribed again. On a box that is local Whisper on the CPU everything else runs on, and the longer
somebody spoke, the more there was to do.

Claude's dictation streams the audio and shows the words as they are recognized. Hermes' speech to text cannot stream.

## Decision

One order everywhere: the best recognizer that streams first, the box last.

| Where | Recognizer |
| --- | --- |
| Mac app, macOS 26 and newer | Apple's `SpeechTranscriber` (good text, one report a second) with `DictationTranscriber` for the words after it (several a second), on the Mac, in a helper process (`desktop-app/dictation/main.swift`, `src-tauri/src/dictation.rs`). Works with Siri and Dictation off. A language macOS does not have yet is downloaded by macOS while this one take goes another way |
| iPhone | Apple's recognizer on the device where the language is there, else Apple's servers |
| Android, Chrome, Edge, Safari, older macOS | the system's or browser's recognizer, as before |
| Firefox, or a recognizer that refuses | the box (`app/src/lib/hermes-dictation.ts`) |

- **A helper process, not a library in the app:** the API is Swift only and needs the macOS 26 SDK. Linking the whole app
  against that SDK would change its look, and a crash of the recognizer would take the app along.
- **The box gets bounded work.** The take is cut into parts of at most 28 s (Whisper's window is 30 s), at a pause where
  possible (`lib/phrases.ts`). A finished part is transcribed once, only the open one again. After each request the
  pause is at least one and a half times as long as the request took. A long take has only its rest left on stop.
- **Words flow.** Recognizers report in bursts; the field shows them word by word, at most every 60 ms (`lib/fluent.ts`).

## Consequences

- Releases build the helper with Xcode 26 (`AGENTBOX_UI_SWIFT_XCODE`), the app itself with the runner's default.
- On the box the text of a dictation longer than 12 s is put together from parts, so a sentence may be split at a pause.

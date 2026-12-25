# store/ – App Store and Google Play material

Everything needed to fill in App Store Connect and the Play Console for the mobile app (`app/`): texts,
graphics and screenshots (`screenshots/<device>/<locale>/`). The manual workflow **Store listing** uploads
them through the store APIs (settings in `store.json`, see
[docs/releasing.md](../docs/releasing.md#store-listing-upload)); the forms the APIs don't cover are filled
in by hand from the files below.

The working name is **Agentbox** (store title pattern `<Name>: AI Agent Board` / `<Name>:
KI-Agenten-Board`). Only `metadata/ios/<locale>/name.txt` and `metadata/android/<locale>/title.txt` contain the
store-visible name; the other texts say "the app" (the assistant is called Ace). The listings do not name Hermes Agent
(see [legacy-identifiers.md](../docs/legacy-identifiers.md#the-word-hermes)); the review notes, the privacy policy and
the support page say what the app works with and that it is not affiliated with Nous Research.

Placeholders used throughout: `{{PROVIDER_NAME}}`, `{{PROVIDER_ADDRESS}}`, `{{CONTACT_EMAIL}}`, and for
the link templates `{{ANDROID_PACKAGE}}`, `{{IOS_BUNDLE_ID}}`, `{{APPLE_TEAM_ID}}`,
`{{SHA256_CERT_FINGERPRINT}}`.

## Contents

| Path | What |
|---|---|
| `metadata/ios/<locale>/*.txt` | App Store texts: name, subtitle, promotional text, description, keywords, release notes |
| `metadata/android/<locale>/*.txt` | Google Play texts: title, short and full description (the same as for the App Store, change both) |
| [`metadata/ios/review_notes.txt`](metadata/ios/review_notes.txt) | App Review notes (Apple) |
| [`store.json`](store.json) | URLs, categories, contact, age rating, which screenshot folder goes where |
| [`review-notes.md`](review-notes.md) | Request to Apple to approve the demo mode instead of a demo account (guideline 2.1), Play "App access" instructions |
| [`play/data-safety.md`](play/data-safety.md) | Play Data safety form, question by question, with the reasoning; how FCM push changes it; other App content items |
| [`play/foreground-service.md`](play/foreground-service.md) | Play foreground service declaration (`remoteMessaging`), texts, shot list for the demo video, fallbacks |
| [`apple/app-privacy.md`](apple/app-privacy.md) | App Privacy label (support chat, opt-in usage data), export compliance, age rating, content rights |
| [`templates/`](templates/README.md) | `assetlinks.json` and `apple-app-site-association` for verified pairing links, and where to host them |
| [`graphics/`](graphics) | `icon-1024.png` (App Store, 1024×1024, RGB without alpha), `icon-512.png` (Play, 512×512), `feature-graphic.png` (Play, 1024×500, RGB without alpha) |

The privacy policy and support page live in [`../site/`](../site/README.md) and are published with the
landing page and the web app on GitHub Pages.

## Where each text goes

### App Store Connect

| Field (App Store Connect) | Location | Source |
|---|---|---|
| Name | App Information (per localisation) | `metadata/ios/*/name.txt` |
| Subtitle | App Information (per localisation) | `metadata/ios/*/subtitle.txt` |
| Privacy Policy URL | App Information (per localisation) | `store.json` |
| Category | App Information | `store.json` |
| Content Rights, Age Rating | App Information | `apple/app-privacy.md` §3–4 |
| App Encryption Documentation | App Information | `apple/app-privacy.md` §2 |
| App Privacy | App Privacy | `apple/app-privacy.md` §1 |
| Promotional Text | Version page (changeable any time) | `metadata/ios/*/promotional_text.txt` |
| Description | Version page | `metadata/ios/*/description.txt` |
| Keywords | Version page | `metadata/ios/*/keywords.txt` |
| Support URL, Marketing URL | Version page | `store.json` |
| What's New in This Version | Version page (not for the very first version; keep it for 0.3.1+) | `metadata/ios/*/release_notes.txt` |
| App Review Information → Notes, Sign-in required: off | Version page | `metadata/ios/review_notes.txt` |
| App icon | from the build (`app/assets/images/icon.png`); `graphics/icon-1024.png` is the same artwork, full bleed, without alpha, for anywhere a 1024 px icon is asked for | `graphics/` |

### Google Play Console

| Field (Play Console) | Location | Source |
|---|---|---|
| App name | Grow users → Store presence → Main store listing | `metadata/android/*/title.txt` |
| Short description | Main store listing | `metadata/android/*/short_description.txt` |
| Full description | Main store listing | `metadata/android/*/full_description.txt` |
| App icon | Main store listing | `graphics/icon-512.png` |
| Feature graphic | Main store listing | `graphics/feature-graphic.png` |
| Category, contact e-mail, website | Store settings | `store.json`; category Productivity, tags Productivity and Tools |
| Privacy policy | Policy → App content | `privacyUrl` in `store.json` |
| App access | Policy → App content | `review-notes.md` |
| Data safety, ads, content rating, target audience | Policy → App content | `play/data-safety.md` |
| Foreground service permissions | Policy → App content | `play/foreground-service.md` |
| Release notes | Test and release → release → Release notes (`<en-US>…</en-US>`, `<de-DE>…</de-DE>`) | `metadata/ios/*/release_notes.txt` |

## Character limits

| Store | Text | Limit |
|---|---|---:|
| Apple | name, subtitle | 30 |
| Apple | promotional text | 170 |
| Apple | keywords (commas without spaces, no words of the name, no trademarks of others) | 100 |
| Apple | description, review notes | 4000 |
| Apple | release notes | 4000 (keep ≤ 500, Google Play shows them too) |
| Play | title | 30 |
| Play | short description | 80 |
| Play | full description | 4000 |

The workflow **Store listing** checks them all before the first upload, also in a dry run. The texts for forms in the
browser (`review-notes.md`, `play/foreground-service.md`) carry their limit in a comment above the text; both stores show
line breaks but no Markdown.

## Graphics

- Every icon comes from one drawing, the Agentbox box in white on `#615fff` (the same as on the product page):
  `node store/graphics/src/icons.mjs`, then `npm --prefix desktop-app run icons`. `icon-1024.png` and `icon-512.png`
  are **full bleed** without rounded corners: both stores apply their own mask. RGB PNG, no alpha channel
  (`sips -g hasAlpha store/graphics/*.png` → `no`).
- `feature-graphic.png`: 1024×500, RGB, the icon, the name, the tagline "Your AI agent, in your
  pocket." and an abstract board in zinc tones, Geist font. It contains the name: re-render it after a
  rename with `node store/graphics/src/render.mjs` (sources in `graphics/src/`; also renders the landing
  page's `site/assets/og.png`).
- Screenshots are not included yet: take them in demo mode (light and dark), so no real chats appear.

## Before submitting

- Fill in the placeholders here and in `../site/`.
- Make sure `docs/self-hosting.md` exists on `main`: the review notes, the support page and the Play
  App access text link to it.
- Publish `../site/` (merge to `main`; the Pages workflow copies it) and open both URLs once.
- Store build without Firebase (`GOOGLE_SERVICES_JSON` / `GOOGLE_SERVICES_PLIST` unset): the privacy
  answers assume it. `AGENTBOX_UI_IOS_NON_EXEMPT_ENCRYPTION` stays `false` (export compliance answered, France excluded; `apple/app-privacy.md` §2).

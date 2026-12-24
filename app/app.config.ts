import type { ExpoConfig } from 'expo/config'
import version from './version.json'

// Everything that identifies a published build comes from the environment (.env, see .env.example),
// so a fork or a store release sets its own ids without editing this file. The defaults build a
// working app for local use.
// AGENTBOX_UI_* names; the older HERMES_UI_* names still work (server/src/env.mjs).
const raw = (name: string) => process.env[name] ?? process.env[name.replace(/^AGENTBOX_UI_/, 'HERMES_UI_')]
const env = (name: string, fallback = '') => raw(name)?.trim() || fallback

const appId = env('AGENTBOX_UI_APP_ID', 'app.hermesui.mobile')
const androidPackage = env('AGENTBOX_UI_ANDROID_PACKAGE', appId)
const iosBundleId = env('AGENTBOX_UI_IOS_BUNDLE_ID', appId)
const name = env('AGENTBOX_UI_APP_NAME', 'Agentbox')
const scheme = env('AGENTBOX_UI_SCHEME', 'hermesui')
// Pairing links are https://<static UI>/#iroh=…; the app offers to open them. Default: the hosted UI
// of this repository. A verified host (App Links / Universal Links) needs a domain you control.
const linkHost = env('AGENTBOX_UI_LINK_HOST', 'maxgierlachowski.github.io')
const linkPath = raw('AGENTBOX_UI_LINK_PATH') ?? '/agentbox-ui'
const verifiedHost = env('AGENTBOX_UI_VERIFIED_LINK_HOST')
const googleServices = env('GOOGLE_SERVICES_JSON') // FCM; without it push stays local-only
const googleServicesPlist = env('GOOGLE_SERVICES_PLIST')
const easProjectId = env('EAS_PROJECT_ID')
// Where the newest TestFlight build is announced (docs/app-updates.md); without it TestFlight installs are not asked to update.
const testflightFeed = env('AGENTBOX_UI_TESTFLIGHT_FEED')

const CAMERA = 'Scan the pairing QR code and take photos for a chat.'
const MICROPHONE = 'Dictate messages and record voice messages for your agent.'
const SPEECH = 'Show your words in the message field while you dictate.'
const PHOTOS = 'Attach images to a chat.'

const config: ExpoConfig = {
  name,
  slug: 'hermes-ui',
  ...(env('EXPO_OWNER') ? { owner: env('EXPO_OWNER') } : {}),
  version: version.version,
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme,
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: iosBundleId,
    buildNumber: String(version.build),
    supportsTablet: true,
    ...(env('AGENTBOX_UI_APPLE_TEAM_ID') ? { appleTeamId: env('AGENTBOX_UI_APPLE_TEAM_ID') } : {}),
    ...(googleServicesPlist ? { googleServicesFile: googleServicesPlist } : {}),
    ...(verifiedHost ? { associatedDomains: [`applinks:${verifiedHost}`] } : {}),
    infoPlist: {
      NSCameraUsageDescription: CAMERA,
      NSMicrophoneUsageDescription: MICROPHONE,
      NSSpeechRecognitionUsageDescription: SPEECH,
      NSPhotoLibraryUsageDescription: PHOTOS,
      // iroh connects directly (UDP) when the backend is on the same network; iOS asks once.
      NSLocalNetworkUsageDescription: 'Connect directly to your own Agentbox backend when it is on the same network.',
      // The iroh client brings its own TLS/QUIC (standard algorithms, not Apple's). See docs/releasing.md.
      // The UI is German and English (src/lib/i18n.ts). Without a German localization in the bundle, iOS
      // resolves the app's locale to en_DE on a German device and the app shows English.
      CFBundleLocalizations: ['en', 'de'],
      CFBundleAllowMixedLocalizations: true,
      ITSAppUsesNonExemptEncryption: env('AGENTBOX_UI_IOS_NON_EXEMPT_ENCRYPTION', 'false') === 'true',
    },
    // Required-reason APIs used by React Native, Expo modules and the Rust library (std: file metadata,
    // monotonic clock). Collected data: what the user writes to the support chat (lib/support.ts) and, only after
    // the user agrees, usage data under a random id (lib/analytics.ts, docs/analytics.md); chats go only to the
    // user's own backend.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [{
        NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeCustomerSupport',
        NSPrivacyCollectedDataTypeLinked: false,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
      }, ...['NSPrivacyCollectedDataTypeProductInteraction', 'NSPrivacyCollectedDataTypeDeviceID'].map((type) => ({
        NSPrivacyCollectedDataType: type,
        NSPrivacyCollectedDataTypeLinked: false,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAnalytics'],
      }))],
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1', '0A2A.1', '3B52.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1', '85F4.1'] },
      ],
    },
  },
  android: {
    package: androidPackage,
    versionCode: version.build,
    adaptiveIcon: {
      backgroundColor: '#615fff',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    permissions: ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.POST_NOTIFICATIONS', 'android.permission.VIBRATE'],
    // Not needed, and each would need a justification in the Play Console: storage (the photo picker
    // needs none), overlays, background media playback, biometrics (the keystore is used without them).
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT',
    ],
    predictiveBackGestureEnabled: false,
    ...(googleServices ? { googleServicesFile: googleServices } : {}),
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: false,
        data: [{ scheme: 'https', host: linkHost, ...(linkPath ? { pathPrefix: linkPath } : {}) }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
      ...(verifiedHost ? [{ action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: verifiedHost }], category: ['BROWSABLE', 'DEFAULT'] }] : []),
    ],
  },
  // German permission texts (InfoPlist.strings); English stays in infoPlist above.
  locales: { de: './locales/de.json' },
  plugins: [
    // Web: one bundle instead of lazy route chunks. Lazy routes suspend the first render, and React
    // holds a revealed Suspense boundary back for up to 300 ms: that was most of the web cold start.
    ['expo-router', { asyncRoutes: { web: false, default: false } }],
    ['expo-splash-screen', { backgroundColor: '#fafafa', image: './assets/images/splash-icon.png', imageWidth: 96, dark: { backgroundColor: '#09090b', image: './assets/images/splash-icon.png' } }],
    ['expo-camera', { cameraPermission: CAMERA, recordAudioAndroid: false }],
    // Voice messages are recorded in the foreground and played in the app: no background audio mode.
    ['expo-audio', { microphonePermission: MICROPHONE, enableBackgroundPlayback: false, enableBackgroundRecording: false }],
    // Live dictation in the composer: the system recognizer (Siri & Dictation on iOS, Google on Android).
    ['expo-speech-recognition', { microphonePermission: MICROPHONE, speechRecognitionPermission: SPEECH, androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.tts'] }],
    ['expo-image-picker', { photosPermission: PHOTOS, cameraPermission: CAMERA }],
    ['expo-notifications', { icon: './assets/images/notification-icon.png', color: '#615fff' }],
    // No Face ID: the keystore entries are not behind biometrics.
    ['expo-secure-store', { faceIDPermission: false }],
    // Snooze: "Pick date & time" uses the platform's own picker on phones (the web has its own, components/snooze).
    '@react-native-community/datetimepicker',
    ['expo-share-intent', { androidIntentFilters: ['text/*', 'image/*'], disableIOS: true }],
    // targetSdk 36 = Google Play's requirement for new apps and updates since 31 Aug 2026.
    ['expo-build-properties', { android: { minSdkVersion: 24, targetSdkVersion: 36 }, ios: { deploymentTarget: '16.4' } }],
    // Release signing from app/.secrets (never committed) and the ABIs the iroh library is built for.
    ['./plugins/with-android-release', { abis: env('AGENTBOX_UI_ABIS', 'arm64-v8a,x86_64').split(',') }],
    // Lets the update prompt see whether TestFlight is installed (docs/app-updates.md).
    '@mxgi/app-kit/app.plugin.js',
    // Foreground service type of "Stay connected in the background" (dataSync unless overridden).
    ['./plugins/with-keepalive-type', { type: env('AGENTBOX_UI_FGS_TYPE', 'dataSync') }],
  ],
  // Web: the router's base path. web:export builds with a placeholder that the backend (and scripts/web-base.mjs
  // for static copies) replaces with the real prefix, so one build works at / and below any base path.
  experiments: { typedRoutes: true, reactCompiler: true, ...(env('AGENTBOX_UI_WEB_BASE') ? { baseUrl: env('AGENTBOX_UI_WEB_BASE') } : {}) },
  extra: {
    ...(testflightFeed ? { testflightFeed } : {}),
    ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
  },
}

export default config

// app-update: how this copy of the app was installed (Google Play, TestFlight, App Store, anything else) and
// Google Play's in-app updates. Facts only; the rules are in src/lib/app-update-core.ts (docs/app-updates.md).
import { requireOptionalNativeModule, type NativeModule } from 'expo'

export type InstallFacts = {
  id: string; version: string; build: string
  /** Android: the package that installed the app ("com.android.vending" = Google Play), "" if none. iOS: "sandboxReceipt" (TestFlight), "receipt" (App Store), "provisioned" (Xcode, ad hoc), "simulator" or "". */
  origin: string
  /** iOS: the App Store's country as ISO 3166-1 alpha-2 ("DE"), "" if unknown. */
  country: string
}
export type PlayUpdate = { state: 'none' | 'available' | 'downloaded'; build: number }

declare class AppUpdateNative extends NativeModule<{ onDownloaded: (e: { build: number }) => void }> {
  installed(): Promise<InstallFacts>
  /** Android only, the rest too. Rejects when Google Play is missing or does not know this installation. */
  checkPlay(): Promise<PlayUpdate>
  /** Google's own dialog for a flexible update; resolves with the user's answer, the download then runs in the background. */
  startPlay(): Promise<'accepted' | 'declined' | 'failed'>
  /** Installs the downloaded update: the app closes and starts again. */
  completePlay(): Promise<void>
}

/** null in a build without the module. */
export default requireOptionalNativeModule<AppUpdateNative>('AppUpdate')

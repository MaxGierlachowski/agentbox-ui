import Foundation
import StoreKit

/// What the bundle and the system say about this installation. Reads only local facts: no receipt refresh and no
/// AppTransaction, which may ask for the Apple Account's password.
enum InstallFacts {
  static func info(_ key: String) -> String { Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "" }

  /// "simulator"; "provisioned" for Xcode, ad hoc and enterprise builds (Apple strips the embedded profile from store
  /// and TestFlight builds); else the receipt's file name: "sandboxReceipt" in TestFlight, "receipt" from the App Store.
  static var origin: String {
    #if targetEnvironment(simulator)
    return "simulator"
    #else
    if Bundle.main.path(forResource: "embedded", ofType: "mobileprovision") != nil { return "provisioned" }
    return Bundle.main.appStoreReceiptURL?.lastPathComponent ?? ""
    #endif
  }

  /// The App Store's country. StoreKit answers with alpha-3 codes ("DEU"), Apple's lookup wants alpha-2 ("DE").
  static func country() async -> String {
    guard let code = await Storefront.current?.countryCode else { return "" }
    let region = Locale(identifier: "und_\(code)").region?.identifier ?? ""
    return region.count == 2 ? region : ""
  }

  static func all() async -> [String: String] {
    [
      "id": Bundle.main.bundleIdentifier ?? "",
      "version": info("CFBundleShortVersionString"),
      "build": info("CFBundleVersion"),
      "origin": origin,
      "country": await country(),
    ]
  }
}

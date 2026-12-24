import ExpoModulesCore

/// How this copy of the app was installed; the rules are in JS (src/lib/app-update-core.ts).
public final class AppUpdateModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppUpdate")
    Events("onDownloaded")

    AsyncFunction("installed") { () async -> [String: String] in
      await InstallFacts.all()
    }
  }
}

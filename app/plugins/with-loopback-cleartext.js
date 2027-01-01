// Config plugin: plain http only to 127.0.0.1, where the box's browser page runs while its screen is open (ADR 0059,
// modules/expo-iroh/rust/box-browser-proxy). Everything else stays https-only in release builds.
//
// Android: a network security config (the WebView honours it) with cleartext off by default and on for 127.0.0.1 only.
// Debug builds get a variant of it that allows cleartext everywhere, for the dev server on the LAN.
// iOS: NSAllowsLocalNetworking in app.config.ts (App Transport Security) does the same.
const fs = require('fs')
const path = require('path')
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins')

const NAME = 'network_security_config'
const config = (base) => `<?xml version="1.0" encoding="utf-8"?>
<!-- with-loopback-cleartext (app/plugins): http only to the app's own loopback proxy. -->
<network-security-config>
  <base-config cleartextTrafficPermitted="${base}" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`

module.exports = function withLoopbackCleartext(c) {
  c = withAndroidManifest(c, (m) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(m.modResults)
    app.$['android:networkSecurityConfig'] = `@xml/${NAME}`
    return m
  })
  return withDangerousMod(c, ['android', (m) => {
    const src = path.join(m.modRequest.platformProjectRoot, 'app', 'src')
    for (const [variant, base] of [['main', 'false'], ['debug', 'true']]) {
      const dir = path.join(src, variant, 'res', 'xml')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${NAME}.xml`), config(base))
    }
    return m
  }])
}

module.exports.networkSecurityConfig = config

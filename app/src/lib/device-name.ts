// The name a device gives itself when it pairs (ADR 0048). It should tell devices apart at a glance in
// Settings → Devices: the model on Android, iPhone or iPad on iOS, browser and system on the web. Two devices
// that still end up with the same name get "2", "3" … from the backend; the user can rename them anyway.

/** Web and desktop: "Safari · macOS", "Chrome · Windows", "Desktop app · macOS". */
export function webDeviceName(ua: string, desktop: boolean): string {
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : ''
  if (desktop) return os ? `Desktop app · ${os}` : 'Desktop app · Agentbox'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /OPR\//.test(ua) ? 'Opera'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return os ? `${browser} · ${os}` : `${browser} · Agentbox`
}

/** iOS / Android app: "iPad · Agentbox app", "Pixel 8 · Agentbox app" (Android's model when it has one). */
export function nativeDeviceName(os: string, { isPad = false, model = '' }: { isPad?: boolean; model?: string } = {}): string {
  if (os === 'ios') return `${isPad ? 'iPad' : 'iPhone'} · Agentbox app`
  const m = String(model || '').trim().slice(0, 30)
  return `${m || 'Android'} · Agentbox app`
}

import { Settings } from 'react-native'

// Store screenshots on iOS simulators: `simctl launch <udid> <bundle> -AgentboxDemo 'paseo=on&tab=inbox'`
// opens /demo?<query> without the "Open in Agentbox UI?" prompt that `simctl openurl` shows. A launch
// argument lands in NSUserDefaults' argument domain for that launch only. The unpaired start screen
// redirects there instead of to /pair (index.tsx): a navigation from the root layout raced that redirect.
let arg: string | null = null
try { const v = Settings.get('AgentboxDemo'); arg = typeof v === 'string' ? v : null } catch {}

/** The demo route a launch argument asks for, until the demo route has taken it. */
export const demoArgHref = (): string | null => (arg === null ? null : `/demo?${arg}`)
export const clearDemoArg = () => { arg = null }

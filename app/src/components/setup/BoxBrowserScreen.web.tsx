// The web and the desktop app open the box's browser in a tab or a window of its own (BoxBrowser.web.tsx): no screen.
import { Redirect } from 'expo-router'

export function BoxBrowserScreen() {
  return <Redirect href="/" />
}

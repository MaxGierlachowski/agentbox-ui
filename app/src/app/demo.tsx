import { useEffect } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { requestRecordingPermissionsAsync } from 'expo-audio'
import { setTab, startDemo, toast, useStore } from '@/lib/store'
import { isSettingsSection, showInboxItem, showNewChat, showPluginItem, showSettings, showThread } from '@/lib/nav'
import { setLibrary } from '@/lib/library'
import { parsePluginTab } from '@shared/plugins'
import { enablePerf } from '@/lib/perf'
import { startTour } from '@/lib/tour'
import { clearDemoArg } from '@/lib/demo-arg'
import { holdDemoCar } from '@/lib/car-hold'

/**
 * <scheme>://demo starts the demo mode without the pairing screen (for reviewers and screenshots).
 * Optional: ?oauth=none|reconnect (Mails' Google connection not made yet, or revoked; else connected to the fake Gmail), ?plane=setup|reconnect (Plane without an API token, or with a revoked one; else connected to the fake Plane), ?paseo=on (the bundled agent-runner plugin switched on from the start: its agents on the cards, their pane and timelines, a permission and events in the inbox, its Skills & MCPs targets; off by default like on a backend; with ?plugins=off the only plugin), ?tab=chat|inbox|library|artifacts|plugin:<id>, ?quick=0 (an empty Chat tab), ?open=<plugin item> (with a plugin tab) or <skill> (with the library), ?dialog=new-chat|add-mcp|new-skill|import-skill, ?plugins=off (no plugins), ?enable=<plugin,…> (switch on plugins the demo leaves off), ?thread=<demo chat id>, ?item=<inbox entry id> (the inbox at that entry, like a notification's tap), ?long=<n> (adds a chat with n messages, id demo-long, and a Chat-tab thread as long, id demo-q-long; paged like the server: 60 per window), ?board=<n> (n chats in Done), ?limits=1 (chats blocked by a usage limit: Hermes itself, and with ?paseo=on an agent waiting and one being continued), ?settings=<section>[/<plugin>] (Settings at a section or a plugin's settings, e.g. plugins/example), ?models=off (the backend cannot list models: no model picker in New chat), ?snooze=1 (snoozed cards, one back from a snooze, an archived card and Chat-tab entry), ?places=1 (projects and labels, ADR 0038: Default, Bunny Zip with two cards and the labels Frontend (bot) and Backend, Carrot Tracker), ?bot=1 (the system bot Ace switched on: a report with undo and a question with a proposal in the Chat tab, its log in Settings → Ace; ?bot=paused: the same, its runs paused after Hermes refused them; ?bot=helper: a hidden helper of Ace waits for an approval, Ace's default project is gone; ?bot=suggest: he looks for two weeks what would help and suggests an app), ?perf=1 (a heavy account: 200 chats, 300 inbox entries, 100 Chat-tab entries, a 300-message thread; tab-switch timings in lib/perf.ts, docs/performance.md),
 * ?devices=old|host|proxy|off|offline (Settings → Devices against an older backend, AGENTBOX_UI_PAIRING=host, proxy mode, remote access off or offline; else full device management with a fake pairing),
 * ?setup=1 (with ?backend=…: open parts of the box's setup as cards on the board; ?setup=chat: a new box, the introduction and the setup with Ace; ?setup=key: the same where Ace needs an API key; ?setup=hiccup: the same, Ace's first answer and the first routine fail once; all with &intro=seen the chat at once, &autonomy=cautious|normal|full like Agentbox Cloud hands it over),
 * ?team=1 (with ?backend=…: a box several people use; ?team=cloud: a box of Agentbox Cloud, its team comes from there; &as=admin|member|viewer: somebody else than the owner),
 * ?boxes=empty|invited|confirm|accepted|connected|offline|waiting|back|suggestion|nothing|decision|answered|declined|expired|ended (with ?backend=…: connected boxes in this state, lib/demo-boxes.ts),
 * ?proton-pass=on|setup (the Proton Pass plugin switched on, ADR 0058: connected to a made-up vault with an activity log, or not set up yet; off by default like on a backend),
 * ?car=1|unreachable|refused (a car's QR code was scanned, ADR 0057: the made-up car "Polestar 4" takes the pairing, never answers, or is not let in by the box; with ?devices=proxy&backend=… the box mints the link),
 * ?onboarding=1 (the first-start onboarding on top of the demo), ?tour=1 (only the tab tour after it, on the board), ?selftest=microphone|camera (asks for the device at once; checks a build's permission setup). Ignored while the app is paired with a backend.
 */
async function selfTest(kind: 'microphone' | 'camera') {
  const granted = kind === 'microphone'
    ? (await requestRecordingPermissionsAsync()).granted
    : await globalThis.navigator?.mediaDevices?.getUserMedia({ video: true }).then((s) => { s.getTracks().forEach((tr) => tr.stop()); return true }, () => false) ?? false
  toast(`${kind}: ${granted ? 'granted' : 'refused'}`, granted ? 'success' : 'error')
}

export default function DemoRoute() {
  const { perf, dialog, tab, thread, item, long, board, limits, selftest, plugins, open, enable, settings, quick, models, oauth, snooze, places, plane, paseo, 'proton-pass': protonPass, bot, onboarding, tour, backend, update, devices, setup, intro, autonomy, team, as, boxes, self, car, programs } = useLocalSearchParams<{ perf?: string; dialog?: string; tab?: string; thread?: string; item?: string; long?: string; board?: string; limits?: string; selftest?: string; plugins?: string; open?: string; enable?: string; settings?: string; quick?: string; models?: string; oauth?: string; snooze?: string; places?: string; plane?: string; paseo?: string; 'proton-pass'?: string; bot?: string; onboarding?: string; tour?: string; backend?: string; update?: string; devices?: string; setup?: string; intro?: string; autonomy?: string; team?: string; as?: string; boxes?: string; self?: string; car?: string; programs?: string }>()
  const auth = useStore((s) => s.auth)
  const demo = useStore((s) => s.demo)
  useEffect(() => {
    if (auth === 'unknown') return
    clearDemoArg()
    ;(async () => {
      if (perf === '1') enablePerf()
      if (!demo && auth !== 'ok') await startDemo({ perf: perf === '1', longThread: Number(long) || (perf === '1' ? 300 : undefined), board: Number(board) || undefined, limits: limits === '1', plugins: plugins !== 'off', enable: enable ? String(enable).split(',') : undefined, quick: quick !== '0', models: models !== 'off', oauth: oauth ? String(oauth) : undefined, snooze: snooze === '1', places: places === '1' || !!team, bot: bot === '1' || bot === 'paused' || bot === 'held' || bot === 'helper' || bot === 'suggest', botSuggest: bot === 'suggest', botPaused: bot === 'paused', botHeld: bot === 'held', botHelper: bot === 'helper', backend: backend ? String(backend) : undefined, ...(plane || paseo || protonPass || devices || setup || update || team || boxes || programs ? { variants: { ...(plane ? { plane: String(plane) } : {}), ...(paseo ? { paseo: String(paseo) } : {}), ...(protonPass ? { 'proton-pass': String(protonPass) } : {}), ...(devices ? { devices: String(devices) } : {}), ...(setup ? { setup: String(setup) } : {}), ...(update ? { update: String(update) } : {}), ...(team ? { team: String(team), as: String(as || 'owner') } : {}), ...(boxes ? { boxes: String(boxes), self: String(self ?? '1') } : {}), ...(programs ? { programs: String(programs) } : {}) } } : {}) })
      const pluginTab = parsePluginTab(tab)
      setTab(tab === 'chat' || tab === 'inbox' || tab === 'library' || tab === 'artifacts' ? tab : pluginTab ? (tab as `plugin:${string}`) : 'board')
      router.replace(onboarding === '1' ? '/onboarding' : setup === 'chat' || setup === 'key' || setup === 'hiccup' ? { pathname: '/setup', params: { ...(intro ? { intro } : {}), ...(autonomy ? { autonomy } : {}) } } : '/')
      if (tour === '1' && onboarding !== '1') startTour()
      if (pluginTab && open) showPluginItem(pluginTab.plugin, open)
      if (tab === 'library' && open) setLibrary({ open: { kind: 'skill', name: open } })
      if (dialog === 'new-chat') showNewChat()
      else if (dialog === 'add-mcp' || dialog === 'new-skill' || dialog === 'import-skill') setLibrary({ dialog: { kind: dialog } })
      if (thread) showThread(thread)
      if (item) showInboxItem(item)
      const [section, plugin] = String(settings || '').split('/')
      if (isSettingsSection(section)) showSettings(section, plugin || undefined)
      // Permission check of a build: ask for the device at once, so the system dialog shows without
      // clicking (desktop-app: AGENTBOX_UI_DESKTOP_ROUTE='/demo?selftest=microphone').
      if (selftest === 'microphone' || selftest === 'camera') selfTest(selftest)
      if (car) holdDemoCar(String(car)) // CarLinkHost opens /car
    })()
  }, [auth === 'unknown'])
  return <View className="flex-1 bg-background" />
}

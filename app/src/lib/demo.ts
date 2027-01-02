// Demo mode: the whole app without a backend. A stand-in for the iroh connection answers the same
// API paths and sends the same live events as agentbox-ui, from made-up sample data (English or German,
// like the app). Sending a message plays a streamed reply. Nothing leaves the device.
//
// It exists so that anyone, app reviewers included, can try the app without running a backend.
import { File } from 'expo-file-system'
import type { AgentChip, AgentInfo, AgentItem, AgentSourceInfo, Automation, AutomationOp, InboxItem, MemoryChange, MemoryView, ModelOptions, OpenItem, PendingPrompt, QuickChat, Session, SessionLimit, SubscriptionsView, ThreadMessage, Upload, UsageView } from '@shared/types'
import type { LibraryTarget } from '@shared/library'
import { threadSummary } from '@shared/quick-chat'
import type { Backend } from './connection'
import { lang } from './i18n'
import { DEMO_IMAGE_URI } from './demo-image'
import { DEMO_FILES_SESSION, demoArtifactCount, demoArtifacts, demoFileBytes, demoFileMessages, demoFileText, demoFileUrl, demoUpload } from './demo-files'
import { DemoLibrary } from './demo-library'
import { createDemoPlugins, type DemoPlugins } from './demo-plugins'
import { DemoBot, demoAskedAgain, demoHelperRequest, demoLapsed } from './demo-bot'
import { DemoAgents } from './demo-agents'
import { DemoPlaces } from './demo-places'
import { DemoDevices } from './demo-devices'
import { DemoBox } from './demo-box'
import { DemoBoxSettings } from './demo-box-settings'
import { DEMO_BOX_CARD, DemoBoxes, demoBoxCardMessages } from './demo-boxes'
import { DemoTeam } from './demo-team'
import { DemoPeople } from './demo-people'
import { demoCommandAnswer, demoCommands } from './demo-commands'
import { pageOf } from './thread-window'
import APP from '../../version.json'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const now = () => Math.floor(Date.now() / 1000)
const DEMO_UPDATE_MS = 12_000
const STAGES = [null, 'install', 'configure', 'restart']
const DEMO_CLOUD = {
  dashboard: 'https://app.example.com/from-box?box=demo&to=boxes',
  billing: 'https://app.example.com/from-box?box=demo&to=billing',
  access: 'https://app.example.com/from-box?box=demo&to=access',
  account: 'https://app.example.com/from-box?box=demo&to=account',
  newBox: 'https://app.example.com/from-box?box=demo&to=new',
}
const DEMO_IDEAS = () => [
  L('Pick three competitors with me and show me a weekly news digest about them.', 'Such mit mir drei Mitbewerber aus und zeig mir, wie ein wöchentlicher Überblick über sie aussieht.'),
  L('Turn the notes I paste next into a plan for this week.', 'Mach aus den Notizen, die ich gleich einfüge, einen Plan für diese Woche.'),
]
// Served by download() below into the media cache, like a real backend image.
const DEMO_IMAGE = '/api/media/demo/build-error.jpg'

// ---------- sample data (built once per demo start, relative to "now") ----------
type Data = {
  sessions: Map<string, Session>
  messages: Map<string, ThreadMessage[]>
  open: OpenItem[]
  items: InboxItem[]
  /** Hermes' own agents (delegate_task subagents); those of plugin agent sources come with the plugin (AgentDemo). */
  agents: AgentInfo[]
  timelines: Map<string, AgentItem[]>
}

/**
 * What a plugin's agent source shows in the demo while the plugin runs (its demo.mjs `agents`):
 * merged into the chats, threads, inbox and library when it starts, taken out again when it stops.
 */
type AgentDemo = {
  source: AgentSourceInfo
  status?: string
  sessions?: Record<string, { agents: AgentChip[]; agentNote?: string; limit?: SessionLimit }>
  messages?: Record<string, ThreadMessage[]>
  agents?: AgentInfo[]
  timelines?: Record<string, AgentItem[]>
  open?: OpenItem[]
  items?: InboxItem[]
  libraryTargets?: LibraryTarget[]
}

function build(): Data {
  const T = now()
  // Hermes' own subagents (delegate_task): on the card without any plugin.
  const sub = (id: string, title: string, state: AgentChip['state']): AgentChip => ({
    id, title, state, status: state, rel: 'created', account: null, kind: 'subagent', archived: false, pendingCount: 0, provider: 'hermes', match: 'id',
    createdAt: new Date((T - 380) * 1000).toISOString(), updatedAt: new Date((T - 40) * 1000).toISOString(),
  })
  const subQdrant = sub('hermes:demo-sub-qdrant', L('Qdrant: setup and memory', 'Qdrant: Setup und Speicher'), 'running')
  const subChroma = sub('hermes:demo-sub-chroma', L('Chroma: licence', 'Chroma: Lizenz'), 'finished')
  const approval: PendingPrompt = {
    promptId: 'demo-approval', kind: 'approval', generation: 1, command: 'rm -rf dist && npm run build',
    description: L('Delete the build folder and build again', 'Build-Ordner löschen und neu bauen'), question: null,
    choices: ['once', 'session', 'always', 'deny'], multiSelect: false, edit: null, timeoutS: null, at: (T - 40) * 1000,
  }
  const clarify: PendingPrompt = {
    promptId: 'demo-clarify', kind: 'clarify', generation: 1, command: null, description: null,
    question: L('Should I rebase the release branch before merging?', 'Soll ich den Release-Branch vor dem Merge noch rebasen?'),
    choices: [L('Yes, rebase (recommended)', 'Ja, rebasen (empfohlen)'), L('No, merge directly', 'Nein, direkt mergen'), L('Run the tests first', 'Erst die Tests laufen lassen')],
    multiSelect: false, edit: null, timeoutS: null, at: (T - 90) * 1000,
  }
  const s = (id: string, p: Partial<Session>): Session => ({
    id, title: '', source: 'kanban', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false,
    activity: '', initialPrompt: '', createdAt: T - 3600, updatedAt: T - 300, messageCount: 4, test: false, pending: [], agents: [], agentNote: '',
    ...(demoArtifactCount(T, id) ? { artifacts: demoArtifactCount(T, id) } : {}), ...p,
  })
  const sessions = [
    s('demo-site', {
      title: L('Fix the landing page build and deploy it', 'Landingpage-Build reparieren und deployen'), pending: [approval], updatedAt: T - 40, messageCount: 9,
      initialPrompt: L('The landing page build fails, please fix it', 'Der Build der Landingpage schlägt fehl, bitte reparieren'),
    }),
    s('demo-release', { title: L('Prepare release 1.4', 'Release 1.4 vorbereiten'), pending: [clarify], source: 'slack', updatedAt: T - 90 }),
    s('demo-research', { title: L('Compare three vector databases', 'Drei Vektordatenbanken vergleichen'), column: 'doing', autoColumn: 'doing', running: true, activity: L('Reading 12 pages …', 'Liest 12 Seiten …'), source: 'desktop', updatedAt: T - 20, agents: [subQdrant, subChroma] }),
    s('demo-logs', { title: L('Check the staging deploy logs', 'Logs vom Staging-Deploy prüfen'), column: 'doing', autoColumn: 'doing', running: true, activity: 'grep -r "ERROR" logs/', source: 'cli', updatedAt: T - 60 }),
    s('demo-weekly', { title: L('Summarise the week for the team', 'Wochenbericht für das Team zusammenfassen'), activity: L('💬 Done: the summary is in the thread', '💬 Fertig: Bericht steht im Thread'), updatedAt: T - 1800 }),
    s('demo-idea', { title: L('Idea: test the onboarding email', 'Idee: Onboarding-Mail testen'), column: 'new', autoColumn: 'new', draft: true, messageCount: 0, updatedAt: T - 7200 }),
    s('demo-invoices', { title: L('Export last month’s invoices', 'Rechnungen vom letzten Monat exportieren'), column: 'done', autoColumn: 'done', override: true, updatedAt: T - 86400, messageCount: 6 }),
    s('demo-daily', { title: L('Daily summary', 'Tägliche Zusammenfassung'), column: 'done', autoColumn: 'done', source: 'cron', updatedAt: T - 40000, messageCount: 3 }),
    s(DEMO_FILES_SESSION, { title: L('Q3 Lighthouse report for the landing page', 'Lighthouse-Bericht Q3 für die Landingpage'), activity: L('💬 Done: the report is attached', '💬 Fertig: Bericht hängt an'), source: 'desktop', updatedAt: T - 900, messageCount: 4 }),
  ]

  const messages = new Map<string, ThreadMessage[]>()
  messages.set('demo-site', [
    { id: 1, role: 'user', ts: T - 3600, text: L('The landing page build fails, please fix it. Screenshot of the error attached.', 'Der Build der Landingpage schlägt fehl, bitte reparieren. Screenshot vom Fehler anbei.'), attachments: [{ kind: 'image', url: DEMO_IMAGE }] },
    { id: 2, role: 'tool', ts: T - 3590, toolName: 'terminal', summary: 'npm run build', text: '$ npm run build\nerror: Cannot find module "@astrojs/cloudflare"', status: 'error' },
    { id: 3, role: 'tool', ts: T - 3580, toolName: 'read_file', summary: 'astro.config.mjs', text: '', status: 'done' },
    { id: 4, role: 'assistant', ts: T - 3500, text: L(
      'Found it: the adapter package is missing from `package.json`.\n\n1. Install `@astrojs/cloudflare`\n2. Run the build again\n3. Check the preview\n\n```bash\nnpm install -D @astrojs/cloudflare\n```',
      'Gefunden: Das Adapter-Paket fehlt in `package.json`.\n\n1. `@astrojs/cloudflare` installieren\n2. Build neu starten\n3. Preview prüfen\n\n```bash\nnpm install -D @astrojs/cloudflare\n```') },
    { id: 5, role: 'event', ts: T - 3000, text: L('## Deploy failed\n\nThe staging site answers with status 500.', '## Deploy fehlgeschlagen\n\nDie Staging-Seite antwortet mit Status 500.'), event: { source: 'webhook', route: 'ci', title: L('Deploy failed', 'Deploy fehlgeschlagen') } },
    // id 6: an agent a plugin's agent source started here (that plugin's demo.mjs), while the plugin is on.
    { id: 7, role: 'assistant', ts: T - 2000, text: L('A coding agent is fixing the build. Once it is done I will deploy to staging.', 'Ein Coding-Agent repariert den Build. Sobald er fertig ist, deploye ich auf Staging.') },
    { id: 8, role: 'user', ts: T - 600, text: L('Please post the Lighthouse scores afterwards.', 'Bitte danach auch die Lighthouse-Werte posten.') },
    { id: 9, role: 'assistant', ts: T - 60, text: L('Will do. To rebuild I need your approval.', 'Mache ich. Für den Neuaufbau brauche ich deine Freigabe.') },
    { id: 10, role: 'tool', ts: T - 50, toolName: 'read_file', summary: 'package.json', text: '', status: 'done' },
    { id: 11, role: 'tool', ts: T - 45, toolName: 'terminal', summary: 'npm install -D @astrojs/cloudflare && npm run build', text: '', status: 'running', callId: 'demo-build' },
  ])
  messages.set('demo-release', [
    { id: 1, role: 'user', ts: T - 900, text: L('Prepare release 1.4: changelog, version bump, release branch.', 'Bereite Release 1.4 vor: Changelog, Version erhöhen, Release-Branch.') },
    { id: 2, role: 'tool', ts: T - 880, toolName: 'terminal', summary: 'git log v1.3.0..HEAD --oneline', text: '24 commits', status: 'done' },
    { id: 3, role: 'assistant', ts: T - 300, text: L('The changelog is ready (24 commits, 3 features, 9 fixes). The branch `release/1.4` is 2 commits behind `main`.', 'Der Changelog steht (24 Commits, 3 Features, 9 Fixes). Der Branch `release/1.4` ist 2 Commits hinter `main`.') },
  ])
  messages.set('demo-research', [
    { id: 1, role: 'user', ts: T - 400, text: L('Compare three vector databases for a small self-hosted project: setup, memory use, licence.', 'Vergleiche drei Vektordatenbanken für ein kleines selbst gehostetes Projekt: Setup, Speicherbedarf, Lizenz.') },
    { id: 2, role: 'tool', ts: T - 380, toolName: 'web_search', summary: 'self-hosted vector database comparison', text: '', status: 'done' },
    // delegate_task started two subagents (one transcript row, two items).
    { id: 3, key: '3:0', role: 'agent', ts: T - 370, text: '', agent: { action: 'create', ref: subQdrant.id, agentId: subQdrant.id, title: subQdrant.title, provider: 'hermes', kind: 'subagent' } },
    { id: 3, key: '3:1', role: 'agent', ts: T - 370, text: '', agent: { action: 'create', ref: subChroma.id, agentId: subChroma.id, title: subChroma.title, provider: 'hermes', kind: 'subagent' } },
  ])
  messages.set(DEMO_FILES_SESSION, demoFileMessages(T, L))
  messages.set('demo-invoices', [
    { id: 1, role: 'user', ts: T - 86900, text: L('Export last month’s invoices as a CSV file.', 'Exportier die Rechnungen vom letzten Monat als CSV-Datei.') },
    { id: 2, role: 'tool', ts: T - 86800, toolName: 'tool_describe', text: '{"name": "mcp__billing__list_invoices"}', status: 'done' },
    { id: 3, role: 'tool', ts: T - 86790, toolName: 'mcp__billing__list_invoices', summary: '2026-11', text: '14 invoices', status: 'done' },
    { id: 4, role: 'tool', ts: T - 86700, toolName: 'write_file', summary: '~/Reports/invoices-2026-11.csv', text: '', status: 'done' },
    { id: 5, role: 'tool', ts: T - 86690, toolName: 'terminal', summary: 'wc -l ~/Reports/invoices-2026-11.csv', text: '15', status: 'done' },
    { id: 6, role: 'assistant', ts: T - 86400, text: L('Done: 14 invoices are in the file.', 'Fertig: 14 Rechnungen stehen in der Datei.') },
  ])
  messages.set('demo-weekly', [
    { id: 1, role: 'user', ts: T - 2400, text: L('Summarise the week for the team.', 'Fass die Woche für das Team zusammen.') },
    { id: 2, role: 'assistant', ts: T - 1800, text: L(
      '**Week 47**\n\n- Release 1.3 shipped on Tuesday ([release notes](https://example.com/releases/1.3))\n- Build time down from 6 to 2 minutes\n- 2 open bugs, both with a fix in review\n\n| Area | Status |\n|---|---|\n| Release 1.3 | shipped |\n| Build time | 2 min (was 6) |\n| Open bugs | 2, fixes in review |\n\nNext week: release 1.4, see `CHANGELOG.md`.',
      '**KW 47**\n\n- Release 1.3 am Dienstag ausgeliefert ([Release Notes](https://example.com/releases/1.3))\n- Build-Zeit von 6 auf 2 Minuten gesenkt\n- 2 offene Bugs, beide mit Fix im Review\n\n| Bereich | Stand |\n|---|---|\n| Release 1.3 | ausgeliefert |\n| Build-Zeit | 2 min (vorher 6) |\n| Offene Bugs | 2, Fixes im Review |\n\nNächste Woche: Release 1.4, siehe `CHANGELOG.md`.') },
  ])

  // The agents list carries `via` like the backend's (transcript = the chat started it).
  const agents: AgentInfo[] = [
    { ...subQdrant, via: 'transcript', known: true, goal: L('Qdrant: setup, memory use, licence', 'Qdrant: Setup, Speicherbedarf, Lizenz'), profile: 'default', sessionId: 'demo-sub-qdrant' },
    { ...subChroma, via: 'transcript', known: true, goal: L('Chroma: licence', 'Chroma: Lizenz'), profile: 'default', sessionId: 'demo-sub-chroma' },
  ]
  const timelines = new Map<string, AgentItem[]>()
  timelines.set(subQdrant.id, [
    { role: 'user', ts: T - 370, text: L('Find out how to set up Qdrant and how much memory it needs.', 'Finde heraus, wie man Qdrant aufsetzt und wie viel Speicher es braucht.') },
    { role: 'tool', ts: T - 300, toolName: 'web_search', summary: 'qdrant docker memory requirements', text: '', status: 'done' },
    { role: 'assistant', ts: T - 60, text: L('One Docker container; about 1 GB of RAM per million small vectors.', 'Ein Docker-Container; etwa 1 GB RAM pro Million kleiner Vektoren.') },
  ])

  const open: OpenItem[] = [
    { key: 'demo-o1', source: 'hermes', kind: 'approval', sessionId: 'demo-site', title: sessions[0].title, at: T - 40, prompt: approval },
    { key: 'demo-o2', source: 'hermes', kind: 'clarify', sessionId: 'demo-release', title: sessions[1].title, at: T - 90, prompt: clarify },
  ]
  const items: InboxItem[] = [
    { id: 'demo-i1', kind: 'done', source: 'hermes', sessionId: 'demo-weekly', title: sessions[4].title, text: L('The summary is in the thread.', 'Bericht steht im Thread.'), at: T - 1800, read: false },
    { id: 'demo-i3', kind: 'error', source: 'hermes', sessionId: 'demo-invoices', title: sessions[6].title, text: L('Mail API: quota exceeded', 'Mail-API: Kontingent erschöpft'), at: T - 5000, read: true },
  ]
  items.push(...automationItems(T))
  items.sort((a, b) => b.at - a.at)
  return { sessions: new Map(sessions.map((x) => [x.id, x])), messages, open, items, agents, timelines }
}

/** Automation entries (backend: server/src/automations.mjs, server/src/notify.mjs), folded into groups by the inbox. */
function automationItems(T: number): InboxItem[] {
  const DAY = 86400
  const auto = (id: string, source: InboxItem['source'], group: string, at: number, p: Partial<InboxItem>): InboxItem =>
    ({ id, kind: 'automation', source, group, status: 'ok', sessionId: null, title: null, text: '', at, read: true, ...p })
  const report = (day: string, issues: number, build: string) => L(
    `## Daily report, ${day}\n\n- **${issues} new issues**, 2 closed\n- Build on \`main\`: ${build}\n- Nightly backup: ok (4.2 GB)\n\n| Service | Uptime | p95 |\n|---|---|---|\n| api | 100 % | 180 ms |\n| web | 99.9 % | 240 ms |\n\nNothing needs you today.`,
    `## Tagesbericht, ${day}\n\n- **${issues} neue Issues**, 2 geschlossen\n- Build auf \`main\`: ${build}\n- Nächtliches Backup: ok (4,2 GB)\n\n| Dienst | Verfügbarkeit | p95 |\n|---|---|---|\n| api | 100 % | 180 ms |\n| web | 99,9 % | 240 ms |\n\nHeute braucht nichts dich.`)
  const green = L('green', 'grün')
  return [
    // cron "daily-report": an agent job, its newest run has a chat (demo-daily).
    auto('cron:job-daily:run-3', 'cron', 'daily-report', T - 1500, {
      sessionId: 'demo-daily', read: false, jobId: 'job-daily',
      title: L('Daily report: 3 new issues, build green', 'Tagesbericht: 3 neue Issues, Build grün'),
      text: L('Daily report – 3 new issues, 2 closed, build on main green, nightly backup ok', 'Tagesbericht – 3 neue Issues, 2 geschlossen, Build auf main grün, Backup ok'),
      body: report(L('today', 'heute'), 3, green),
    }),
    auto('cron:job-daily:run-2', 'cron', 'daily-report', T - 1500 - DAY, {
      jobId: 'job-daily', title: L('Daily report: 1 new issue, build green', 'Tagesbericht: 1 neues Issue, Build grün'),
      text: L('Daily report – 1 new issue, 2 closed, build on main green', 'Tagesbericht – 1 neues Issue, 2 geschlossen, Build auf main grün'),
      body: report(L('yesterday', 'gestern'), 1, green),
    }),
    auto('cron:job-daily:run-1', 'cron', 'daily-report', T - 1500 - 2 * DAY, {
      jobId: 'job-daily', title: L('Daily report: 5 new issues, build red', 'Tagesbericht: 5 neue Issues, Build rot'),
      text: L('Daily report – 5 new issues, build on main red (flaky test)', 'Tagesbericht – 5 neue Issues, Build auf main rot (wackliger Test)'),
      body: report(L('two days ago', 'vorgestern'), 5, L('red, a flaky test', 'rot, ein wackliger Test')),
    }),
    // cron "disk-alert": a script without an agent (no chat); the same failure three times, folded.
    auto('cron:job-disk:run-7', 'cron', 'disk-alert', T - 420, {
      status: 'error', repeat: 3, read: false, jobId: 'job-disk',
      title: L('Run failed: /var is 93 % full', 'Lauf fehlgeschlagen: /var zu 93 % voll'),
      text: L('check-disk.sh exited with code 1: /var is 93 % full (limit 90 %)', 'check-disk.sh endete mit Code 1: /var zu 93 % voll (Grenze 90 %)'),
      body: L(
        '## Error\n\n`check-disk.sh` exited with code 1.\n\n```\nFilesystem  Size  Used  Avail  Use%  Mounted on\n/dev/sda1    40G   37G   2.8G   93%  /var\n```\n\nLargest folders: `/var/log/journal` (11 GB), `/var/lib/docker` (9 GB).',
        '## Fehler\n\n`check-disk.sh` endete mit Code 1.\n\n```\nFilesystem  Size  Used  Avail  Use%  Mounted on\n/dev/sda1    40G   37G   2.8G   93%  /var\n```\n\nGrößte Ordner: `/var/log/journal` (11 GB), `/var/lib/docker` (9 GB).'),
    }),
    // cron "backup-check": Hermes blocked the run before it started.
    auto('cron:job-backup:run-4', 'cron', 'backup-check', T - 3 * 3600, {
      status: 'error', jobId: 'job-backup',
      title: L('BLOCKED (configuration): BACKUP_TARGET is not set', 'BLOCKED (configuration): BACKUP_TARGET ist nicht gesetzt'),
      text: L('The job needs BACKUP_TARGET in its environment; the run was not started.', 'Der Job braucht BACKUP_TARGET in seiner Umgebung; der Lauf wurde nicht gestartet.'),
      body: L(
        'The run was **not started**: the job needs `BACKUP_TARGET` in its environment.\n\nSet it in the job\'s configuration, then run it again:\n\n```bash\nhermes cron run backup-check\n```',
        'Der Lauf wurde **nicht gestartet**: Der Job braucht `BACKUP_TARGET` in seiner Umgebung.\n\nIn der Konfiguration des Jobs setzen und neu starten:\n\n```bash\nhermes cron run backup-check\n```'),
    }),
    // webhook "ci-pipeline": a run in the landing page chat.
    auto('webhook:ci-pipeline:run-482', 'webhook', 'ci-pipeline', T - 2 * 3600, {
      sessionId: 'demo-site',
      title: L('Pipeline #482 passed on main', 'Pipeline #482 auf main erfolgreich'),
      text: L('All 4 stages passed in 3 min 12 s; preview deployed.', 'Alle 4 Stufen in 3 min 12 s bestanden; Preview deployt.'),
      body: L(
        '**Pipeline #482** on `main` passed.\n\n1. Lint – 18 s\n2. Unit tests – 1 min 40 s (212 passed)\n3. Build – 52 s\n4. Preview deploy – 22 s\n\nThe preview is up; nothing failed.',
        '**Pipeline #482** auf `main` erfolgreich.\n\n1. Lint – 18 s\n2. Unit-Tests – 1 min 40 s (212 bestanden)\n3. Build – 52 s\n4. Preview-Deploy – 22 s\n\nDie Preview steht; nichts ist fehlgeschlagen.'),
    }),
    // notify "deploy": messages a deploy script sent (agentbox-ui notify), one of them with level error and a link.
    auto('notify:3f6c1e2a-demo-deploy-2', 'notify', 'deploy', T - 240, {
      status: 'error', level: 'error', read: false, link: 'https://example.com/deploys/1042',
      title: L('Deploy failed: health check timed out', 'Deploy fehlgeschlagen: Health-Check abgelaufen'),
      text: L('web 1.4.0 – /healthz did not answer within 60 s, rolled back to 1.3.2', 'web 1.4.0 – /healthz antwortete nicht in 60 s, zurück auf 1.3.2'),
      body: L(
        'The health check of **web 1.4.0** did not answer within 60 s.\n\n- Rolled back to `1.3.2`\n- Logs: `deploy-1042.log`',
        'Der Health-Check von **web 1.4.0** antwortete nicht in 60 s.\n\n- Zurückgerollt auf `1.3.2`\n- Logs: `deploy-1042.log`'),
    }),
    auto('notify:9a41d7b0-demo-deploy-1', 'notify', 'deploy', T - 5400, {
      level: 'info',
      title: L('Deploy finished: api 2.8.1', 'Deploy fertig: api 2.8.1'),
      text: L('Rolled out to 3 of 3 hosts in 48 s', 'Auf 3 von 3 Hosts ausgerollt in 48 s'),
      body: L('Rolled out **api 2.8.1** to 3 of 3 hosts in 48 s.', '**api 2.8.1** auf 3 von 3 Hosts ausgerollt in 48 s.'),
    }),
  ]
}

/** GET /api/models of the demo: two signed-in providers, one model rate-limited for the next hour. */
function demoModels(): ModelOptions {
  const inAnHour = new Date(Math.ceil((Date.now() + 3600_000) / 60_000) * 60_000).toISOString()
  return {
    current: { model: 'claude-opus-5-5', provider: 'anthropic' },
    providers: [
      { slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] },
      { slug: 'openrouter', name: 'OpenRouter', models: ['google/gemini-2.5-pro', 'openai/gpt-5'], limited: { 'openai/gpt-5': inAnHour } },
    ],
  }
}

let demoLimit: number | null = 25
/** GET /api/usage of the demo: a month of chats, routines and Ace's own runs. */
function demoUsage(days: number): UsageView {
  const sum = (costUsd: number, tokens: number, worthUsd = 0) => ({ costUsd: (costUsd * days) / 30, worthUsd: (worthUsd * days) / 30, tokens: Math.round((tokens * days) / 30), included: worthUsd ? tokens : 0, unpriced: 0 })
  return {
    days,
    ace: 'default-ace',
    prices: { at: Date.now() - 5 * 3600e3, source: 'models.dev' },
    month: { usd: 14.6, since: new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(), limit: demoLimit },
    total: sum(18.42, 9_840_000, 6.2),
    groups: [
      { kind: 'chat', ...sum(11.9, 6_100_000) },
      { kind: 'routine', ...sum(5.12, 3_020_000) },
      { kind: 'agent', name: 'default-ace', ...sum(0, 720_000, 6.2) },
    ],
    top: [
      { id: 'demo-site', title: L('Fix the landing page build and deploy it', 'Landingpage-Build reparieren und deployen'), kind: 'chat', ...sum(4.31, 2_210_000) },
      { id: 'demo-usage-daily', title: L('Daily summary', 'Tageszusammenfassung'), kind: 'routine', ...sum(3.6, 2_140_000) },
      { id: 'demo-usage-db', title: L('Compare three vector databases', 'Drei Vektordatenbanken vergleichen'), kind: 'chat', ...sum(2.75, 1_480_000) },
    ],
  }
}

/** GET /api/usage/limits of the demo: one Claude plan shared by the chats and the coding agents, a second Claude account
 *  near its 5-hour limit, a ChatGPT reading kept from before a failed read, and a coding agent's login that expired. */
function demoLimits(): SubscriptionsView {
  const T = Date.now()
  const hour = 3600e3
  // The 5-hour window resets on a full hour later today (or just after midnight), the week on Friday at 17:00.
  const session = Math.ceil((T + 2 * hour) / hour) * hour
  const friday = new Date(T)
  friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7 || 7))
  friday.setHours(17, 0, 0, 0)
  const week = friday.getTime()
  const hermes = { id: 'hermes', label: null }
  const paseo = { id: 'paseo', label: 'Paseo' }
  return {
    items: [
      { key: 'anthropic:main', provider: 'anthropic', name: 'Claude', plan: 'Max 5x', account: 'Claude', usedBy: [hermes, paseo], at: T, stale: false, reason: null, windows: [
        { kind: 'session', label: 'Session', usedPct: 50, resetsAt: session },
        { kind: 'weekly', label: 'Weekly', usedPct: 10, resetsAt: week },
        { kind: 'model', model: 'Fable', label: 'Weekly · Fable', usedPct: 4, resetsAt: week },
      ] },
      { key: 'anthropic:research', provider: 'anthropic', name: 'Claude', plan: 'Pro', account: 'Claude (Research)', usedBy: [paseo], at: T, stale: false, reason: null, windows: [
        { kind: 'session', label: 'Session', usedPct: 92, resetsAt: session - hour },
        { kind: 'weekly', label: 'Weekly', usedPct: 81, resetsAt: week - 26 * hour },
      ] },
      { key: 'openai-codex:0', provider: 'openai-codex', name: 'ChatGPT', plan: null, account: null, usedBy: [hermes], at: T - 25 * 60e3, stale: true, reason: 'busy', windows: [
        { kind: 'session', label: 'Session', usedPct: 12, resetsAt: session + hour },
        { kind: 'weekly', label: 'Weekly', usedPct: 64, resetsAt: week + 30 * hour },
      ] },
      { key: 'anthropic:night', provider: 'anthropic', name: 'Claude', plan: null, account: 'Claude (Night shift)', usedBy: [paseo], at: T, stale: false, reason: 'login', windows: [] },
    ],
    problems: [],
  }
}

// ---------- the stand-in backend ----------
type Json = Record<string, unknown>
const reply = (status: number, body: unknown) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return { status, ok: status >= 200 && status < 300, text: async () => text, cancel() {} }
}

// ---------- Chat tab (ADR 0022): short questions, each its own session, never on the board ----------
function addQuick(d: Data) {
  const T = now()
  const today = new Date()
  const at = (daysAgo: number, h: number, m: number) => Math.floor(new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, h, m).getTime() / 1000)
  // Fixed clock times (yesterday evening, this morning), but never in the future on an early morning.
  const past = (ts: number, fallback: number) => (ts < T - 120 ? ts : fallback)
  const q = (id: string, title: string, ts: number, msgs: [ThreadMessage['role'], string, number][], p: Partial<Session> = {}) => {
    const last = msgs.at(-1)![2]
    d.sessions.set(id, {
      id, title, source: 'chat', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false, activity: '',
      initialPrompt: msgs[0][1], createdAt: ts, updatedAt: last, messageCount: msgs.length, test: false, pending: [], agents: [], agentNote: '', quick: true, ...p,
    })
    d.messages.set(id, msgs.map(([role, text, t], i) => ({ id: 9000 + i, role, text, ts: t, attachments: [] })))
  }
  const y = past(at(1, 18, 12), T - 86400)
  q('demo-q-tokio', L('Time in Tokyo and Sydney', 'Uhrzeit in Tokio und Sydney'), y, [
    ['user', L('What time is it in Tokyo right now?', 'Wie spät ist es gerade in Tokio?'), y],
    ['assistant', L('It is **02:12** in Tokyo (JST, UTC+9), tomorrow already.', 'In Tokio ist es **02:12** (JST, UTC+9), dort ist schon morgen.'), y + 6],
    ['user', L('And in Sydney?', 'Und in Sydney?'), y + 40],
    ['assistant', L('**04:12** in Sydney (AEDT, UTC+11).', 'In Sydney ist es **04:12** (AEDT, UTC+11).'), y + 44],
  ])
  const a = past(at(0, 8, 47), T - 7200)
  q('demo-q-regex', L('Regex for a German postcode', 'Regex für eine deutsche PLZ'), a, [
    ['user', L('Regex for a German postcode?', 'Regex für eine deutsche Postleitzahl?'), a],
    ['assistant', L('Five digits:\n\n```\n^\\d{5}$\n```\n\nIf you also want to rule out 00xxx: `^(?!00)\\d{5}$`.', 'Fünf Ziffern:\n\n```\n^\\d{5}$\n```\n\nWenn 00xxx ausgeschlossen sein soll: `^(?!00)\\d{5}$`.'), a + 5],
  ])
  const b = past(at(0, 9, 31), T - 2400)
  q('demo-q-branch', L('Rename a Git branch', 'Git-Branch umbenennen'), b, [
    ['user', L('How do I rename a git branch locally and on the remote?', 'Wie benenne ich einen Git-Branch lokal und auf dem Remote um?'), b],
    ['assistant', L('```bash\ngit branch -m old new\ngit push origin -u new\ngit push origin --delete old\n```', '```bash\ngit branch -m alt neu\ngit push origin -u neu\ngit push origin --delete alt\n```'), b + 8],
    ['user', L('Do open pull requests move along?', 'Ziehen offene Pull Requests mit um?'), b + 90],
    ['assistant', L('On GitHub, yes: when you rename the branch there (Settings → Branches), open PRs are retargeted. A push of a new name does not do that.', 'Auf GitHub ja, wenn du den Branch dort umbenennst (Settings → Branches); offene PRs werden umgehängt. Ein Push unter neuem Namen macht das nicht.'), b + 97],
    ['user', L('Thanks!', 'Danke!'), b + 120],
  ])
  const c = T - 25
  q('demo-q-summary', L('Summarise the release notes', 'Release Notes zusammenfassen'), c, [
    ['user', L('Summarise the release notes of Node 24 in three bullet points.', 'Fasse die Release Notes von Node 24 in drei Stichpunkten zusammen.'), c],
  ], { column: 'doing', autoColumn: 'doing', running: true, activity: L('Reading the release notes …', 'Liest die Release Notes …') })
}

/**
 * Snooze and archive (ADR 0026, 0027, 0028, /demo?snooze=1): two cards snoozed (tomorrow 09:00, next Monday 09:00),
 * one back, one archived (with an inbox entry); in the feed one entry archived, one snoozed (tomorrow 09:00) and
 * one from three days ago back.
 */
function addSnoozes(d: Data) {
  const T = now()
  const today = new Date()
  const at = (days: number) => Math.floor(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 9, 0).getTime() / 1000)
  const monday = at(((8 - today.getDay()) % 7) || 7)
  const base = { source: 'kanban', system: false, override: false, running: false, createdAt: T - 86400, messageCount: 6, test: false, pending: [], agents: [], agentNote: '', initialPrompt: '' }
  d.sessions.set('demo-snz-offer', { ...base, id: 'demo-snz-offer', title: L('Follow up on the hosting offer', 'Hosting-Angebot nachfassen'), column: 'waiting', autoColumn: 'waiting', updatedAt: T - 5400, activity: L('💬 Drafted the follow-up mail; send it when they answer.', '💬 Nachfass-Mail ist entworfen; senden, wenn sie antworten.'), snoozedUntil: at(1) })
  d.sessions.set('demo-snz-taxes', { ...base, id: 'demo-snz-taxes', title: L('Collect the receipts for the tax return', 'Belege für die Steuererklärung sammeln'), column: 'new', autoColumn: 'new', draft: true, messageCount: 0, updatedAt: T - 9000, activity: '', snoozedUntil: monday })
  const weekly = d.sessions.get('demo-weekly')
  if (weekly) d.sessions.set('demo-weekly', { ...weekly, returnedAt: T - 30 })
  const tokio = d.sessions.get('demo-q-tokio')
  if (tokio) d.sessions.set('demo-q-tokio', { ...tokio, archivedAt: T - 3600 } as Session)
  // An archived card (ADR 0028), done last week, with an inbox entry that still opens it.
  d.sessions.set('demo-arch-domain', { ...base, id: 'demo-arch-domain', title: L('Renew the domain', 'Domain verlängern'), column: 'done', autoColumn: 'done', updatedAt: T - 6 * 86400, activity: L('💬 Renewed for two years.', '💬 Für zwei Jahre verlängert.'), archivedAt: T - 7200 })
  d.items.push({ id: 'demo-i-arch', kind: 'done', source: 'hermes', sessionId: 'demo-arch-domain', title: L('Renew the domain', 'Domain verlängern'), text: L('Reply ready', 'Antwort ist da'), at: T - 6 * 86400, read: true })
  // Feed entries (ADR 0027): one snoozed until tomorrow 09:00, one from three days ago back from its snooze.
  const feedEntry = (id: string, title: string, ts: number, q: string, a: string, p: Partial<Session>) => {
    d.sessions.set(id, { ...base, id, source: 'chat', title, column: 'waiting', autoColumn: 'waiting', quick: true, activity: '', initialPrompt: q, createdAt: ts, updatedAt: ts + 30, messageCount: 2, ...p })
    d.messages.set(id, [{ id: 9100, role: 'user', ts, attachments: [], text: q }, { id: 9101, role: 'assistant', ts: ts + 30, attachments: [], text: a }])
  }
  const day = (back: number, h: number, m: number) => Math.floor(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, h, m).getTime() / 1000)
  feedEntry('demo-q-trip', L('Packing list for the weekend', 'Packliste fürs Wochenende'), Math.min(day(0, 7, 55), T - 9000),
    L('Make me a packing list for two days of hiking in the Harz.', 'Mach mir eine Packliste für zwei Tage Wandern im Harz.'),
    L('**Clothes:** rain jacket, a warm layer, two shirts. **Gear:** boots, a 20 l pack, headlamp, water bottle. **Other:** map, snacks, plasters.', '**Kleidung:** Regenjacke, warme Schicht, zwei Shirts. **Ausrüstung:** Wanderschuhe, 20-l-Rucksack, Stirnlampe, Trinkflasche. **Sonst:** Karte, Snacks, Pflaster.'),
    { snoozedUntil: at(1) })
  feedEntry('demo-q-gift', L('Birthday present for Anna', 'Geburtstagsgeschenk für Anna'), day(3, 16, 20),
    L('Remind me what Anna wished for her birthday and find two shops that have it.', 'Erinner mich, was sich Anna zum Geburtstag gewünscht hat, und such zwei Läden, die es haben.'),
    L('A **pour-over coffee set**. Both the roastery in the old town and the department store have it in stock.', 'Ein **Pour-over-Kaffeeset**. Die Rösterei in der Altstadt und das Kaufhaus haben es vorrätig.'),
    { returnedAt: T - 90 })
  d.items.unshift({ id: 'demo-i-snooze', kind: 'snooze', source: 'hermes', sessionId: 'demo-weekly', title: weekly?.title ?? null, text: L('Snooze over: the card is back on the board.', 'Snooze vorbei: Die Karte ist wieder auf dem Board.'), at: T - 600, read: false })
  d.items.unshift({ id: 'demo-i-snooze-q', kind: 'snooze', source: 'hermes', sessionId: 'demo-q-gift', title: L('Birthday present for Anna', 'Geburtstagsgeschenk für Anna'), text: L('Snooze over: the message is back in the Chat tab.', 'Snooze vorbei: Die Nachricht ist wieder im Chat-Tab.'), at: T - 90, read: false })
}

const quickItem = (s: Session, messages: ThreadMessage[]): QuickChat => {
  const sum = threadSummary(messages)
  return { ...s, quick: true, message: { text: sum.message?.text ?? s.initialPrompt, ts: sum.message?.ts ?? s.createdAt, attachments: sum.message?.attachments ?? [], by: sum.message?.by }, replies: sum.replies, lastReplyAt: sum.lastReplyAt, participants: sum.participants }
}

const REPLIES = [
  L('Sure. I am on it: first I look at what is there, then I make the change and check it.\n\n- Read the relevant files\n- Make the change\n- Run the tests\n\nThis is the **demo mode**: with your own backend, Ace answers here.',
    'Klar, ich kümmere mich darum: Erst schaue ich mir an, was da ist, dann ändere ich es und prüfe es.\n\n- Relevante Dateien lesen\n- Änderung machen\n- Tests laufen lassen\n\nDas ist der **Demo-Modus**: Mit deinem eigenen Backend antwortet hier Ace.'),
]

/** A long conversation for performance measurements and paging: markdown, code, lists, tool calls; and a long Chat-tab thread. */
function addLongThread(d: Data, n: number) {
  const T = now()
  const id = 'demo-long'
  const blocks = [
    L('Here is the plan for this step:\n\n1. Read the config\n2. Change the **retry policy**\n3. Run the tests\n\n```ts\nexport const retry = { attempts: 5, backoffMs: 250 }\n```', 'Hier der Plan für diesen Schritt:\n\n1. Config lesen\n2. **Retry-Policy** ändern\n3. Tests laufen lassen\n\n```ts\nexport const retry = { attempts: 5, backoffMs: 250 }\n```'),
    L('Done. The tests pass (128 of 128). Next I look at the logging, which still writes every request twice.', 'Erledigt. Die Tests laufen durch (128 von 128). Als Nächstes schaue ich mir das Logging an, das jede Anfrage noch doppelt schreibt.'),
    L('| Check | Result |\n|---|---|\n| Lint | ok |\n| Types | ok |\n| Unit tests | 128 / 128 |', '| Prüfung | Ergebnis |\n|---|---|\n| Lint | ok |\n| Typen | ok |\n| Unit-Tests | 128 / 128 |'),
  ]
  const list: ThreadMessage[] = []
  for (let i = 0; i < n; i++) {
    const ts = T - (n - i) * 60
    const k = i % 5
    if (k === 0) list.push({ id: i + 1, role: 'user', ts, text: L(`Step ${i / 5 + 1}: please continue with the next part.`, `Schritt ${i / 5 + 1}: bitte mit dem nächsten Teil weitermachen.`) })
    else if (k === 1 || k === 3) list.push({ id: i + 1, role: 'tool', ts, toolName: k === 1 ? 'terminal' : 'read_file', summary: k === 1 ? 'npm test' : 'src/retry.ts', text: k === 1 ? '$ npm test\n128 passing' : '', status: 'done' })
    else list.push({ id: i + 1, role: 'assistant', ts, text: blocks[i % blocks.length] })
  }
  d.messages.set(id, list)
  d.sessions.set(id, {
    id, title: L(`Long thread (${n} messages)`, `Langer Thread (${n} Nachrichten)`), source: 'desktop', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false,
    activity: '', initialPrompt: '', createdAt: T - n * 60, updatedAt: T - 5, messageCount: n, test: false, pending: [], agents: [], agentNote: '',
  })
  // The same length in the Chat tab (ADR 0022): one message, n - 1 replies in its thread.
  const q = 'demo-q-long'
  const question = L('Walk me through the release checklist, one point at a time.', 'Geh mit mir die Release-Checkliste durch, Punkt für Punkt.')
  d.messages.set(q, Array.from({ length: n }, (_, i): ThreadMessage => ({
    id: 20000 + i, role: i % 2 ? 'assistant' : 'user', ts: T - (n - i) * 60, attachments: [],
    text: i === 0 ? question : i % 2 ? L(`Point ${(i + 1) / 2}: done, the next one is ready.`, `Punkt ${(i + 1) / 2}: erledigt, der nächste steht bereit.`) : L('Next, please.', 'Weiter, bitte.'),
  })))
  d.sessions.set(q, {
    id: q, title: L('Release checklist', 'Release-Checkliste'), source: 'chat', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false,
    activity: '', initialPrompt: question, createdAt: T - n * 60, updatedAt: T - 60, messageCount: n, test: false, pending: [], agents: [], agentNote: '', quick: true,
  })
}

/**
 * Chats blocked by a usage limit (/demo?limits=1): Hermes itself out of model credentials, and two chats whose
 * agents belong to a plugin's agent source: one waiting for its account's reset, one being continued. Their
 * agents, notes and limits come with that plugin (its demo.mjs, while it is on); without it they are plain chats.
 */
function addLimits(d: Data) {
  const T = now()
  const base = { source: 'kanban', system: false, column: 'doing' as const, autoColumn: 'waiting' as const, override: false, running: true, createdAt: T - 3000, updatedAt: T - 90, messageCount: 6, test: false, pending: [], initialPrompt: '', agents: [], agentNote: '' }
  const agent: Session = { ...base, id: 'demo-limit-agent', title: L('Refactor the billing module', 'Billing-Modul refaktorieren'), updatedAt: T - 300, activity: '' }
  const hermes: Session = {
    ...base, id: 'demo-limit-hermes', title: L('Summarise the open pull requests', 'Offene Pull Requests zusammenfassen'), updatedAt: T - 120,
    activity: '', agentNote: L('Usage limit reached: "Ace" continues once an account is free', 'Limit erreicht: „Ace“ geht weiter, sobald ein Account frei ist'),
    limit: { state: 'limited', source: 'hermes', agentId: null, agentTitle: 'Ace', account: null, since: T - 120, resetAt: T + 40 * 60, text: 'Rate limited: resets in 40m' },
  }
  const resuming: Session = { ...base, id: 'demo-limit-resume', title: L('Migrate the API tests to the new client', 'API-Tests auf den neuen Client umstellen'), activity: '' }
  for (const s of [agent, hermes, resuming]) {
    d.sessions.set(s.id, s)
    const msgs: ThreadMessage[] = [{ id: 1, role: 'user', ts: T - 3000, text: s.title }]
    // id 2: the agent row of the plugin's source (while it is on).
    if (s !== hermes) msgs.push({ id: 3, role: 'assistant', ts: T - 2300, text: L('A coding agent is on it. I will report back when it is done.', 'Ein Coding-Agent ist dran. Ich melde mich, sobald er fertig ist.') })
    else msgs.push({ id: 2, role: 'assistant', ts: T - 120, text: L('Looking at the open pull requests …', 'Ich sehe mir die offenen Pull Requests an …') })
    d.messages.set(s.id, msgs)
  }
}

/** A big board: n finished chats in Done (performance measurements, /demo?board=250). */
function addBoard(d: Data, n: number) {
  const T = now()
  const topics = [L('Update the dependencies', 'Abhängigkeiten aktualisieren'), L('Answer the support ticket', 'Support-Ticket beantworten'), L('Write the release notes', 'Release Notes schreiben'), L('Check the nightly backup', 'Nächtliches Backup prüfen'), L('Tidy up the issue tracker', 'Issue-Tracker aufräumen')]
  for (let i = 0; i < n; i++) {
    const id = `demo-board-${i + 1}`
    d.sessions.set(id, {
      id, title: `${topics[i % topics.length]} #${i + 1}`, source: i % 3 ? 'kanban' : 'cli', system: false, column: 'done', autoColumn: 'done', override: false, running: false,
      activity: L('💬 Done', '💬 Fertig'), initialPrompt: topics[i % topics.length], createdAt: T - 90000 - i * 600, updatedAt: T - 86400 - i * 600, messageCount: 2 + (i % 9), test: false, pending: [], agents: [], agentNote: '',
    })
  }
}

/**
 * A realistic heavy account for performance measurements (/demo?perf=1, docs/performance.md): 200 chats over all
 * four columns, 300 inbox entries over the last weeks, 100 Chat-tab entries.
 */
function addPerf(d: Data) {
  const T = now()
  const COLS = ['new', 'doing', 'waiting', 'done'] as const
  const topics = [L('Update the dependencies', 'Abhängigkeiten aktualisieren'), L('Answer the support ticket', 'Support-Ticket beantworten'), L('Write the release notes', 'Release Notes schreiben'), L('Check the nightly backup', 'Nächtliches Backup prüfen'), L('Tidy up the issue tracker', 'Issue-Tracker aufräumen')]
  for (let i = 0; i < 200; i++) {
    const id = `demo-perf-${i + 1}`
    const column = COLS[i % 4]
    d.sessions.set(id, {
      id, title: `${topics[i % topics.length]} #${i + 1}`, source: i % 3 ? 'kanban' : 'cli', system: false, column, autoColumn: column, override: false, running: column === 'doing',
      activity: column === 'doing' ? L('Reading files …', 'Liest Dateien …') : L('💬 Done', '💬 Fertig'), initialPrompt: topics[i % topics.length], createdAt: T - 9000 - i * 600, updatedAt: T - 600 - i * 600, messageCount: 2 + (i % 9), test: false, pending: [], agents: [], agentNote: '',
    })
  }
  for (let i = 0; i < 300; i++) {
    const kind = (['done', 'automation', 'done', 'error'] as const)[i % 4]
    d.items.push(kind === 'automation'
      ? { id: `demo-perf-i${i}`, kind, source: 'cron', group: `job-${i % 7}`, status: i % 9 ? 'ok' : 'error', jobId: `job-${i % 7}`, sessionId: null, title: L(`Nightly job ${i % 7}: ok`, `Nächtlicher Job ${i % 7}: ok`), text: L('Finished in 42 s', 'Fertig in 42 s'), body: L('**Run finished.**\n\n- 12 files\n- 0 errors', '**Lauf fertig.**\n\n- 12 Dateien\n- 0 Fehler'), at: T - 1800 - i * 3600, read: i > 20 }
      : { id: `demo-perf-i${i}`, kind, source: 'hermes', sessionId: `demo-perf-${(i % 200) + 1}`, title: `${topics[i % topics.length]} #${(i % 200) + 1}`, text: kind === 'error' ? L('The run failed', 'Der Lauf ist fehlgeschlagen') : L('Reply ready', 'Antwort ist da'), at: T - 1800 - i * 3600, read: i > 20 })
  }
  d.items.sort((a, b) => b.at - a.at)
  for (let i = 0; i < 100; i++) {
    const id = `demo-perf-q${i}`
    const ts = T - 3000 - i * 5400
    d.sessions.set(id, {
      id, title: L(`Quick question ${i + 1}`, `Kurze Frage ${i + 1}`), source: 'chat', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false, activity: '',
      initialPrompt: L('How do I do this?', 'Wie mache ich das?'), createdAt: ts, updatedAt: ts + 8, messageCount: 2, test: false, pending: [], agents: [], agentNote: '', quick: true,
    })
    d.messages.set(id, [
      { id: 9000, role: 'user', ts, text: L('How do I do this?', 'Wie mache ich das?'), attachments: [] },
      { id: 9001, role: 'assistant', ts: ts + 8, text: L('Like this:\n\n```bash\nnpm run build\n```', 'So:\n\n```bash\nnpm run build\n```'), attachments: [] },
    ])
  }
}

/**
 * For the UI tests (e2e/), in demo mode only: every request the app made (`GET /api/…`), and `hold`, a
 * promise older thread pages wait for (to look at the view right before a page lands).
 */
type DemoProbe = { requests: string[]; hold: Promise<unknown> | null }
const probe = (): DemoProbe => ((globalThis as { __hkDemo?: DemoProbe }).__hkDemo ??= { requests: [], hold: null })

export class DemoBackend implements Backend {
  readonly gateway = { endpointId: 'demo' }
  readonly endpointId = 'demo'
  private data: Data
  private listeners = new Set<(event: string, data: string) => void>()
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private nextId = 1000
  /** The Skills & MCPs tab's sample data (demo-library.ts). */
  private library = new DemoLibrary((event, data) => this.emit(event, data))
  private devices: DemoDevices

  private plugins: DemoPlugins

  /**
   * `longThread`: adds a chat with that many messages (/demo?long=450); `board`: that many chats in Done (/demo?board=250);
   * `limits`: chats blocked by a usage limit (Hermes itself; agents of a plugin's source while it is on) and one being continued (/demo?limits=1);
   * `plugins: false`: no plugins (/demo?plugins=off), the home screen as without the plugin host; `enable`: plugins to
   * switch on that the demo leaves off (/demo?enable=example).
   */
  /** `models: false`: GET /api/models answers 503 like a backend whose gateway is offline (no model picker). */
  private models: boolean
  private bot: DemoBot
  private agents = new DemoAgents()
  private places: DemoPlaces | null = null

  private box: DemoBox
  /** The people of the box with ?team=…; null: a box from before the team. */
  readonly team: DemoTeam | null = null
  /** Connected boxes with ?boxes=…; null: a box that has them switched off. */
  private boxes: DemoBoxes | null = null
  /** Ace answers other boxes alone; off with ?self=0. */
  private boxesSelf = true
  private people: DemoPeople | null = null
  constructor(opts: { longThread?: number; board?: number; perf?: boolean; limits?: boolean; plugins?: boolean; enable?: string[]; quick?: boolean; models?: boolean; oauth?: string; snooze?: boolean; places?: boolean; bot?: boolean; botPaused?: boolean; botSuggest?: boolean; botHeld?: boolean; botHelper?: boolean; backend?: string; variants?: Record<string, string> } = {}) {
    this.devices = new DemoDevices((event, data) => this.emit(event, data), opts.variants?.devices)
    this.data = build()
    this.backend = opts.backend
    this.boxVariant = opts.variants?.update
    this.box = new DemoBox(opts.variants?.setup, opts.variants?.programs)
    if (opts.variants?.team) this.team = new DemoTeam(opts.variants.as, opts.variants.team === 'cloud')
    this.boxesSelf = opts.variants?.self !== '0'
    if (opts.variants?.boxes) this.boxes = new DemoBoxes(opts.variants.boxes, () => this.team?.actor() ?? null, (event) => { this.emit('boxes', event); this.update(DEMO_BOX_CARD, { asks: this.boxes?.card()?.asks }, false) }, (ms, fn) => this.later(ms, fn))
    const asking = this.boxes?.card()
    if (asking) {
      const [base] = this.data.sessions.values()
      const messages = demoBoxCardMessages(asking.asks?.since ?? now() - 3 * 3600)
      this.data.messages.set(DEMO_BOX_CARD, messages)
      this.data.sessions.set(DEMO_BOX_CARD, {
        ...base, id: DEMO_BOX_CARD, ...asking, column: 'waiting', autoColumn: 'waiting', running: false, draft: false, pending: [], agents: [], override: false, activity: '', initialPrompt: messages[0].text,
        createdAt: messages[0].ts!, updatedAt: messages[1].ts!, messageCount: messages.length, ...(this.team ? { createdBy: 'person_mara', assignee: 'person_mara' } : {}),
      })
    }
    this.models = opts.models !== false
    if (opts.quick !== false) addQuick(this.data)
    if (opts.limits) addLimits(this.data)
    if (opts.snooze) addSnoozes(this.data)
    if (opts.places) this.places = new DemoPlaces({ sessions: this.data.sessions, update: (id, patch) => this.update(id, patch, false), emit: (event, data) => this.emit(event, data) })
    if (this.team) this.people = new DemoPeople(this.team, { ...this.data, labelName: (id) => this.places?.labelName(id) ?? null, update: (id, patch) => this.update(id, patch, false) })
    if (opts.longThread) addLongThread(this.data, opts.longThread)
    if (opts.board) addBoard(this.data, opts.board)
    if (opts.perf) addPerf(this.data)
    // The system bot (Ace, ADR 0032): Settings → Ace always; switched on with posts in the feed with /demo?bot=1.
    this.bot = new DemoBot(!!opts.bot, { update: (id, patch) => { const cur = this.data.sessions.get(id); if (cur) this.update(id, patch, false) }, title: (id) => this.data.sessions.get(id)?.title ?? null, emit: (event, data) => this.emit(event, data), later: (ms, fn) => this.later(ms, fn) }, { paused: !!opts.botPaused, held: !!opts.botHeld, helper: !!opts.botHelper, suggest: !!opts.botSuggest })
    if (opts.botHelper) { this.data.open.unshift(demoHelperRequest(now())); this.data.items.unshift(demoLapsed(now())) }
    this.plugins = createDemoPlugins({
      on: opts.plugins !== false,
      enable: opts.enable,
      oauth: opts.oauth === 'none' || opts.oauth === 'reconnect' ? opts.oauth : undefined,
      variants: opts.variants,
      emit: (event, data) => this.emit(event, data),
      addInbox: (item) => { this.data.items.unshift(item); this.emit('inbox-item', this.withPeople([item])[0]); this.emitInbox() },
      startChat: (title, text) => this.startChat(title, text),
      hasChat: (id) => this.data.sessions.has(id),
      onAgents: (plugin, on, build) => (on ? this.addAgentSource(plugin, build({ L, T: now() }) as AgentDemo) : this.removeAgentSource(plugin)),
      itemChat: { create: (c) => this.createItemChat(c), send: (sid, msg) => this.sendItemChat(sid, msg) },
    })
  }

  // ---------- a plugin item's own chat (ADR 0046): a hidden session, on no list ----------
  private itemChats = new Map<string, Session>()
  private createItemChat(c: { plugin: string; pluginName: string; item: string; title: string }) {
    const id = `demo-item-${this.nextId++}`
    const base = [...this.data.sessions.values()][0]
    this.itemChats.set(id, {
      ...base, id, title: c.title, source: 'tui', column: 'new', autoColumn: 'new', running: false, draft: false, activity: '', initialPrompt: '',
      createdAt: now(), updatedAt: now(), messageCount: 0, pending: [], agents: [], override: false, label: undefined, itemChat: { plugin: c.plugin, item: c.item },
    })
    this.data.messages.set(id, [])
    return id
  }
  private patchItemChat(id: string, patch: Partial<Session>) {
    const s = this.itemChats.get(id)
    if (!s) return null
    const next = { ...s, ...patch, updatedAt: now() }
    this.itemChats.set(id, next)
    this.emit('item-chat', next)
    return next
  }
  /** The user's message (what they wrote, the plugin's context on demand), then Hermes' demo answer with an update block. */
  private sendItemChat(id: string, msg: { display: string; context: string }) {
    const list = this.data.messages.get(id) ?? []
    list.push({ id: this.nextId++, role: 'user', ts: now(), text: msg.display, ...(msg.context ? { context: msg.context } : {}) })
    this.data.messages.set(id, list)
    const first = list.filter((m) => m.role === 'user').length === 1
    const ctx = msg.context || ''
    const go = /^Go\b/.test(msg.display)
    const change = /(^|[^\p{L}])(change|änder|schreib|make)/iu.test(msg.display)
    // Go: the ticked actions (the first message lists them with [x], a later one under "do the ticked actions now").
    const ticked = go ? [...new Set([...ctx.matchAll(/- \[x\] (a\d+):/g), ...ctx.matchAll(/^- (a\d+): /gm)].map((m) => m[1]))] : []
    const updates: Record<string, unknown> = {}
    if (ticked.length) updates.actions = ticked.map((a) => ({ id: a, status: 'done', note: L('Done in the demo', 'In der Demo erledigt') }))
    if (change) updates.draft = { body: L('Hi Alex,\n\nFriday at noon works for me — see you at the Italian place.\n\nBest', 'Hallo Alex,\n\nFreitag um zwölf passt mir, wir sehen uns beim Italiener.\n\nViele Grüße') }
    const text = go
      ? L(`Done: ${ticked.length} of the actions. I left the unticked ones alone.\n\nThis is the **demo mode**: with your own backend, Ace works here.`, `Erledigt: ${ticked.length} der Aktionen. Die nicht angehakten habe ich gelassen.\n\nDas ist der **Demo-Modus**: Mit deinem eigenen Backend arbeitet hier Ace.`)
      : change ? L('I changed the reply draft; check it next to this chat before you send it.', 'Ich habe den Antwortentwurf geändert; prüf ihn neben dem Chat, bevor du ihn sendest.')
        : first ? L('I read the thread. Tell me what to do, or press Go.', 'Ich habe den Verlauf gelesen. Sag mir, was ich tun soll, oder drück Go.')
          : L('Noted.', 'Notiert.')
    this.play(id, { text, updates: Object.keys(updates).length ? [{ ok: true, value: updates }] : [] })
    return { session: this.patchItemChat(id, { running: true, column: 'doing', autoColumn: 'doing', activity: L('Thinking …', 'Denkt nach …'), messageCount: list.length }), ...pageOf(list) }
  }

  // ---------- agent sources of plugins (ADR 0033): merged in while the plugin runs ----------
  private sources = new Map<string, AgentDemo>()
  private agentSources() { return [...this.sources.values()].map((a) => a.source) }
  private sourceAgents() { return [...this.sources.values()].flatMap((a) => a.agents ?? []) }
  /** A source came or went: cards, threads, inbox and library follow, as the backend's live events would. */
  private addAgentSource(id: string, a: AgentDemo) {
    if (this.sources.has(id)) return
    this.sources.set(id, a)
    const d = this.data
    for (const [sid, ov] of Object.entries(a.sessions ?? {})) {
      const s = d.sessions.get(sid)
      if (!s) continue
      this.update(sid, { agents: [...s.agents.filter((c) => c.provider !== id), ...ov.agents], ...(ov.agentNote != null ? { agentNote: ov.agentNote } : {}), ...(ov.limit ? { limit: ov.limit } : {}) }, false)
    }
    for (const [sid, rows] of Object.entries(a.messages ?? {})) {
      const list = d.messages.get(sid)
      if (!list) continue
      const ids = new Set(list.map((m) => m.id))
      d.messages.set(sid, [...list, ...rows.filter((m) => !ids.has(m.id))].sort((x, y) => (x.id ?? 0) - (y.id ?? 0)))
      this.emit('reload', { id: sid })
    }
    const title = (sid: string | null) => (sid ? d.sessions.get(sid)?.title ?? null : null)
    d.open = [...d.open, ...(a.open ?? []).map((o) => ({ ...o, title: o.title ?? title(o.sessionId) }) as OpenItem)]
    d.items = [...d.items, ...(a.items ?? []).map((x) => ({ ...x, title: x.title ?? title(x.sessionId) }))].sort((x, y) => y.at - x.at)
    this.agentSourcesChanged()
  }
  private removeAgentSource(id: string) {
    const a = this.sources.get(id)
    if (!a) return
    this.sources.delete(id)
    const d = this.data
    for (const [sid, ov] of Object.entries(a.sessions ?? {})) {
      const s = d.sessions.get(sid)
      if (!s) continue
      this.update(sid, { agents: s.agents.filter((c) => c.provider !== id), ...(ov.agentNote != null ? { agentNote: '' } : {}), ...(s.limit?.provider === id ? { limit: undefined } : {}) }, false)
    }
    for (const sid of Object.keys(a.messages ?? {})) {
      const list = d.messages.get(sid)
      if (!list) continue
      d.messages.set(sid, list.filter((m) => !(m.role === 'agent' && m.agent?.provider === id)))
      this.emit('reload', { id: sid })
    }
    d.open = d.open.filter((o) => !(o.source === 'agent' && o.provider === id))
    d.items = d.items.filter((x) => !(x.source === 'agent' && x.provider === id))
    this.agentSourcesChanged()
  }
  private agentSourcesChanged() {
    this.library.setExtraTargets([...this.sources.values()].flatMap((a) => a.libraryTargets ?? []))
    this.emit('agents', { sources: this.agentSources() })
    this.emitInbox()
  }

  /** A chat a plugin prefilled ("open as chat"): a draft in New Task, like POST /api/sessions with draft. */
  private startChat(title: string | undefined, text: string) {
    const id = `demo-new-${this.nextId++}`
    const session: Session = {
      ...[...this.data.sessions.values()][0], id, title: title || text.slice(0, 60), source: 'kanban', column: 'new', autoColumn: 'new',
      running: false, draft: true, activity: '', initialPrompt: text, createdAt: now(), updatedAt: now(), messageCount: 1, pending: [], agents: [], override: false,
    }
    this.data.sessions.set(id, session)
    this.data.messages.set(id, [{ id: this.nextId++, role: 'user', ts: now(), text }])
    this.emit('session', session)
    return id
  }

  connectionInfo() { return { kind: 'direct' as const, paths: [{ kind: 'demo', addr: 'demo', selected: true, rttMs: 0 }] } }
  relayProblem() { return null }

  close() { this.timers.forEach(clearTimeout); this.timers.clear(); this.listeners.clear(); this.devices.close() }

  /** /demo?backend=0.12.1 (or =old: a backend that names no version): an older backend's hello. */
  private backend?: string
  private boxUpdatedAt = 0
  private boxAuto = false
  /** &update=busy: something works on the box; =none: no newer release yet; =old: it cannot update itself. */
  private boxVariant?: string
  private boxSettings = new DemoBoxSettings((name, description) => { this.agents.handle('POST', '/api/hermes/profiles', { name, description }, () => {}) })
  private automations: Automation[] = [
    { id: 'r1', name: L('Morning overview', 'Morgenüberblick'), active: true, schedule: '0 8 * * 1-5', prompt: null, lastStatus: 'ok', lastError: null, nextRunAt: '2099-01-05T08:00:00+01:00' },
    { id: 'r2', name: L('Is the website up?', 'Website erreichbar?'), active: true, schedule: '*/15 * * * *', prompt: null, lastStatus: 'error', lastError: 'timeout', nextRunAt: '2099-01-01T12:15:00+01:00' },
    { id: 'r3', name: L('Weekly report', 'Wochenbericht'), active: false, schedule: '0 17 * * FRI', prompt: null, lastStatus: 'ok', lastError: null, nextRunAt: null },
  ]
  private memory = {
    user: [L('Runs a small web agency in Vienna.', 'Führt eine kleine Webagentur in Wien.'), L('Wants short answers, first the result.', 'Will kurze Antworten, zuerst das Ergebnis.')],
    notes: [L('Customer websites are in ~/projects, one folder each.', 'Die Websites der Kunden liegen in ~/projects, je ein Ordner.')],
  }
  private memoryView(): MemoryView {
    const list = (texts: string[], limit: number) => ({ entries: texts.map((text) => ({ id: text, text })), used: texts.join('').length, limit })
    return { user: list(this.memory.user, 1375), notes: list(this.memory.notes, 2200) }
  }
  private changeMemory({ list, id, text }: MemoryChange) {
    const texts = id ? this.memory[list].map((x) => (x === id ? text : x)) : [...this.memory[list], text]
    this.memory[list] = texts.filter(Boolean)
  }
  private boxUpdate() {
    const running = Date.now() < this.boxUpdatedAt
    const done = this.boxUpdatedAt > 0 && !running
    return { current: done ? '0.1.0-rc.7' : '0.1.0-rc.6', latest: '0.1.0-rc.7', available: !done && !running && this.boxVariant !== 'none', running, failed: false, auto: this.boxAuto, busy: this.boxVariant === 'busy', stage: running ? STAGES[4 - Math.ceil((4 * (this.boxUpdatedAt - Date.now())) / DEMO_UPDATE_MS)] : null }
  }
  private hello() {
    const about = this.backend === 'old' ? {} : { version: this.backend, install: 'agentbox' }
    this.emit('hello', { bootId: 'demo', build: null, heartbeatMs: 15000, ...about, ...(this.boxes ? { boxes: true, boxesSelf: this.boxesSelf } : {}) })
  }
  events(_path: string, onEvent: (event: string, data: string) => void, onState?: (open: boolean) => void) {
    this.listeners.add(onEvent)
    setTimeout(() => {
      onState?.(true)
      if (this.backend) this.hello()
      onEvent('gateway', JSON.stringify({ connected: true }))
    }, 0)
    return () => { this.listeners.delete(onEvent) }
  }

  /** Web: the sample image as a data URL (no file system). */
  mediaUrl(path: string) {
    const file = demoFileUrl(path)
    if (file) return file
    if (path !== DEMO_IMAGE) throw new Error('not found')
    return DEMO_IMAGE_URI
  }

  async download(path: string, fileUri: string) {
    let bytes = demoFileBytes(path)
    if (!bytes) {
      if (path !== DEMO_IMAGE) return { status: 404 }
      const bin = atob(DEMO_IMAGE_URI.slice(DEMO_IMAGE_URI.indexOf(',') + 1))
      bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    }
    const file = new File(fileUri)
    if (file.exists) file.delete()
    file.create()
    file.write(bytes)
    return { status: 200 }
  }

  async fetch(path: string, init: { method?: string; json?: unknown } = {}) {
    await new Promise((r) => setTimeout(r, 120)) // a little latency, like a real connection
    await this.plugins.ready // the plugins' agent sources are in before the first answer
    const method = init.method || (init.json !== undefined ? 'POST' : 'GET')
    const body = (init.json || {}) as Json
    const [p, query = ''] = path.split('?')
    const params = new URLSearchParams(query)
    const d = this.data
    probe().requests.push(`${method} ${path}`)
    let m: RegExpMatchArray | null
    const uploads = (id: string) => ((body.files as Upload[] | undefined) || []).map((u) => demoUpload(id, u, now()))

    // Settings → Devices (ADR 0048): sample devices and a harmless pairing.
    const dev = this.devices.handle(method, p, body)
    if (dev) return reply(dev.status, dev.body)
    const lib = this.library.handle(p, method, body, params)
    if (lib) return reply(lib.status, lib.body)
    if (p === '/api/plugins' || p.startsWith('/api/plugins/')) {
      const r = await this.plugins.handle(method, p, init.json ?? null, params)
      return reply(r.status, r.body)
    }
    // An agentbox box (/demo?backend=…): one newer release; "updating" takes a few seconds.
    if (p === '/api/box/update' && this.backend) return this.boxVariant === 'old' ? reply(404, { error: 'not found' }) : reply(200, { json: this.boxUpdate() })
    if (p === '/api/box/cloud' && this.backend) return reply(200, { json: this.team && !this.team.cloud ? null : DEMO_CLOUD })
    const boxesReply = this.boxes?.handle(method, p, body, params)
    if (boxesReply) return reply(boxesReply.status, boxesReply.body)
    const boxReply = this.backend && (this.team?.handle(p, body, params) ?? this.box.handle(p, body, params) ?? this.boxSettings.handle(p, body))
    if (boxReply) return reply(boxReply.status, boxReply.body)
    if (p === '/api/box/ai') return reply(200, { json: { connected: true } })
    if (p === '/api/box/ideas') return reply(200, { json: { ideas: DEMO_IDEAS() } })
    if (p === '/api/box/update/start' && this.backend) {
      this.boxUpdatedAt = Date.now() + DEMO_UPDATE_MS
      // The restarted backend says hello as new as the app.
      setTimeout(() => { this.backend = APP.version; this.hello() }, DEMO_UPDATE_MS)
      return reply(200, { json: { ok: true } })
    }
    if (p === '/api/box/update/auto' && this.backend) { this.boxAuto = (body as { json: { on: boolean } }).json.on; return reply(200, { json: { ok: true } }) }
    const fileText = demoFileText(path)
    if (fileText) return reply(fileText.status, fileText.body)
    const refused = this.people?.handle(method, p, body)
    if (refused) return reply(refused.status, refused.body)
    // Without ?places=1 an older backend: no projects (404), one board.
    if (this.places) {
      const r = this.places.handle(p, method, body, params)
      if (r) return reply(r.status, r.body)
    } else if (p === '/api/projects') return reply(404, { error: 'not found' })
    // Settings → Agents: the Hermes profiles; Ace's row is the same value as his model in the background in
    // Settings → Ace (both ways). The chats' row is its own.
    if (p === '/api/settings' && method === 'PUT' && body && typeof (body as Json).models === 'object' && 'systemBot' in ((body as Json).models as Json)) this.agents.setAce(((body as Json).models as Json).systemBot as { model: string; provider?: string } | null)
    const agentReply = this.agents.handle(method, p, (body || {}) as Json, (systemBot) => { this.bot.handle('PUT', '/api/settings', { models: { systemBot } }) })
    if (agentReply) return reply(agentReply.status, agentReply.body)
    const botReply = this.bot.handle(method, p, body)
    if (botReply) return reply(botReply.status, botReply.body)
    // A post of the system bot: a feed entry of its own (its thread is its message; snooze and archive in memory).
    if ((m = p.match(/^\/api\/(?:sessions|quick)\/(sysbot%3A[^/]+|sysbot:[^/]+)(\/[a-z]+)?$/)) && this.bot.has(decodeURIComponent(m[1]))) {
      const id = decodeURIComponent(m[1])
      if (!m[2] && method === 'GET') return reply(200, { session: this.bot.item(id), messages: this.bot.thread(id), hasMore: false })
      if (m[2] === '/snooze') { const item = this.bot.patch(id, method === 'PUT' ? { snoozedUntil: Math.round(Number(body.until)), archivedAt: undefined } : { snoozedUntil: undefined }); return reply(200, { session: item, item }) }
      if (m[2] === '/archive') { const item = this.bot.patch(id, method === 'PUT' ? { archivedAt: now(), snoozedUntil: undefined } : { archivedAt: undefined }); return reply(200, { session: item, item }) }
      if (m[2] === '/messages' && method === 'POST') { const r = this.bot.reply(id, body as { text?: string; handoff?: boolean }); return reply(r.status, r.body) }
      return reply(200, { messages: [], hasMore: false })
    }
    // Archived cards (ADR 0028) only in the archive's list; the board gets their count.
    if (p === '/api/sessions' && method === 'GET') return reply(200, { sessions: [...d.sessions.values()].filter((s) => !s.quick && !s.archivedAt && this.sees(s)), archivedCount: this.archivedCount(), gateway: true })
    if (p === '/api/board/archive' && method === 'GET') {
      const sessions = [...d.sessions.values()].filter((s) => !s.quick && s.archivedAt && this.sees(s)).sort((a, b) => b.archivedAt! - a.archivedAt!)
      return reply(200, { sessions, nextCursor: null, archivedCount: sessions.length })
    }
    if ((p === '/api/board/archive' || p === '/api/board/restore') && method === 'POST') {
      const archive = p === '/api/board/archive'
      const ids = ((body.ids as string[]) || []).filter((id) => { const s = d.sessions.get(id); return s && !s.quick && !s.draft && !!s.archivedAt !== archive })
      const sessions = ids.map((id) => this.update(id, archive ? { archivedAt: now(), snoozedUntil: undefined, returnedAt: undefined } : { archivedAt: undefined }, false)!)
      this.emitArchive()
      return reply(200, { ids, sessions, archivedCount: this.archivedCount() })
    }
    // The Chat tab's feed: only its own sessions (ADR 0022).
    if (p === '/api/quick' && method === 'GET') {
      const items = [...[...d.sessions.values()].filter((s) => s.quick).map((s) => quickItem(s, d.messages.get(s.id) ?? [])), ...this.bot.items()].sort((a, b) => b.createdAt - a.createdAt)
      return reply(200, { items, nextCursor: null, profile: { id: 'default', label: 'Default' }, gateway: true })
    }
    // Live dictation through Hermes: the demo's speech to text always hears the same sentence.
    if (p === '/api/transcribe' && method === 'GET') return reply(200, { available: true })
    if (p === '/api/transcribe' && method === 'POST') return reply(200, { text: L('Bitte fass den Bericht kurz zusammen', 'Please summarise the report briefly') })
    if (p === '/api/quick' && method === 'POST') {
      const id = `demo-q-${this.nextId++}`
      const text = String(body.text || '') || (Array.isArray(body.files) && body.files.length ? '' : L('(voice message)', '(Sprachnachricht)'))
      const session: Session = {
        id, title: (text || (body.files as Upload[] | undefined)?.[0]?.name || '').slice(0, 60), source: 'chat', system: false, column: 'doing', autoColumn: 'doing', override: false, running: true, activity: '',
        initialPrompt: text, createdAt: now(), updatedAt: now(), messageCount: 1, test: false, pending: [], agents: [], agentNote: '', quick: true, ...this.people?.newCard(id),
      }
      d.sessions.set(id, session)
      d.messages.set(id, [{ id: this.nextId++, role: 'user', ts: now(), text, attachments: uploads(id), by: this.people?.id() }])
      this.play(id)
      return reply(200, { item: quickItem(d.sessions.get(id)!, d.messages.get(id)!) })
    }
    if (p === '/api/automations') return reply(200, { automations: this.automations })
    if ((m = p.match(/^\/api\/automations\/([^/]+)$/))) {
      const id = m[1]
      const op = body.op as AutomationOp
      if (op === 'remove') this.automations = this.automations.filter((a) => a.id !== id)
      if (op === 'pause' || op === 'resume') this.automations = this.automations.map((a) => (a.id === id ? { ...a, active: op === 'resume' } : a))
      return reply(200, { automations: this.automations })
    }
    if (p === '/api/memory') {
      if (method === 'POST') this.changeMemory(body as MemoryChange)
      return reply(200, this.memoryView())
    }
    if (p === '/api/usage/limits' && method === 'GET') return reply(200, demoLimits())
    if (p === '/api/usage' && method === 'GET') return reply(200, demoUsage(Number(params.get('days')) || 30))
    if (p === '/api/usage' && method === 'PUT') {
      demoLimit = typeof body.limit === 'number' ? body.limit : null
      return reply(200, { month: demoUsage(30).month })
    }
    // The "new chat" model picker: two providers, one model rate-limited for the next hour.
    if (p === '/api/models' && method === 'GET') {
      if (!this.models) return reply(503, { error: 'Agentbox gateway not connected' })
      return reply(200, demoModels())
    }
    if (p === '/api/sessions' && method === 'POST') {
      const id = `demo-new-${this.nextId++}`
      const text = String(body.text || '') || (Array.isArray(body.files) && body.files.length ? '' : L('(voice message)', '(Sprachnachricht)'))
      const draft = !!body.draft
      // A draft keeps its model + provider pair (both or neither, like the backend) and its card shows the model.
      const model = draft && typeof body.model === 'string' && body.model && typeof body.provider === 'string' && body.provider ? body.model : undefined
      const session: Session = {
        ...[...d.sessions.values()][0], id, title: String(body.title || '') || (text || (body.files as Upload[] | undefined)?.[0]?.name || '').slice(0, 60), source: 'kanban', column: draft ? 'new' : 'doing', autoColumn: draft ? 'new' : 'doing',
        running: !draft, draft, activity: '', initialPrompt: text, createdAt: now(), updatedAt: now(), messageCount: 1, pending: [], agents: [], override: false,
        ...(model ? { model } : {}), project: undefined, label: undefined, ...this.places?.forNew(body), ...this.people?.newCard(id),
      }
      d.sessions.set(id, session)
      d.messages.set(id, [{ id: this.nextId++, role: 'user', ts: now(), text, attachments: uploads(id), by: this.people?.id() }])
      if (!draft) this.play(id)
      return reply(200, { session })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)$/)) && this.itemChats.has(decodeURIComponent(m[1]))) {
      const id = decodeURIComponent(m[1])
      return reply(200, { session: this.itemChats.get(id), ...pageOf(d.messages.get(id) ?? []) })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1])
      const session = d.sessions.get(id)
      if (!session) return reply(404, { error: 'not found' })
      // Paged like the server: the latest window + hasMore, ?around=<id> back to a search hit.
      const around = params.get('around')
      return reply(200, { session, ...pageOf(d.messages.get(id) ?? this.placeholder(session), { around: around ? Number(around) : undefined }) })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/messages$/)) && method === 'GET') {
      const id = decodeURIComponent(m[1])
      const before = Number(params.get('before'))
      if (!Number.isInteger(before) || before < 1) return reply(400, { error: 'before must be a message id' })
      await probe().hold
      return reply(200, pageOf(d.messages.get(id) ?? [], { before }))
    }
    if (/^\/api\/sessions\/[^/]+\/commands$/.test(p)) return reply(200, { commands: demoCommands() })
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/messages$/))) {
      const id = decodeURIComponent(m[1])
      const command = demoCommandAnswer(String(body.text || ''))
      if (command) return reply(200, { session: d.sessions.get(id), ...pageOf(d.messages.get(id) ?? []), command: { ...command, ...([body.images, body.files].some((sent) => Array.isArray(sent) && sent.length) ? { attachmentsUnused: true } : {}) } })
      const list = d.messages.get(id) ?? []
      // Documents only: no "(voice message)" stand-in, the files are the message.
      const files = uploads(id)
      list.push({ id: this.nextId++, role: 'user', ts: now(), text: String(body.text || '') || (files.length ? '' : L('(voice message)', '(Sprachnachricht)')), attachments: files, by: this.people?.id() })
      d.messages.set(id, list)
      this.play(id)
      return reply(200, { session: d.sessions.get(id), ...pageOf(list) })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/respond$/))) {
      const id = decodeURIComponent(m[1])
      // A hidden helper's request (ADR 0043): no chat behind it.
      if (d.open.some((o) => o.source === 'hermes' && o.helper && o.sessionId === id)) {
        d.open = d.open.filter((o) => !(o.source === 'hermes' && o.sessionId === id))
        if (id === 'demo-helper') this.bot.answerHelper(body.choice === 'deny' ? 'denied' : 'allowed')
        this.emitInbox()
        return reply(200, { ok: true })
      }
      const s = d.sessions.get(id)
      if (!s) return reply(404, { error: 'not found' })
      const prompt = s.pending.find((x) => x.promptId === body.promptId)
      this.update(id, { pending: s.pending.filter((x) => x.promptId !== body.promptId) })
      d.open = d.open.filter((o) => !(o.source === 'hermes' && o.prompt.promptId === body.promptId))
      if (prompt) d.items.unshift({ id: `demo-r-${this.nextId++}`, kind: prompt.kind, source: 'hermes', sessionId: id, title: s.title, text: prompt.command || prompt.question || '', at: now(), read: true, resolution: { at: now(), by: 'ui', person: this.people?.id(), choice: body.choice as string | undefined, answer: (body.answer as string) || (body.answers as string[] | undefined)?.join(', '), device: 'Demo' } })
      this.emitInbox()
      if (body.choice !== 'deny') this.play(id)
      return reply(200, { session: d.sessions.get(id) })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/interrupt$/))) { this.finish(decodeURIComponent(m[1]), true); return reply(200, {}) }
    // Snooze a card or feed entry (ADR 0026, 0027), archive a feed entry or a card (ADR 0028); the demo keeps the
    // marks in memory. Snoozing restores an archived entry or card, archiving ends a snooze (like the backend).
    if ((m = p.match(/^\/api\/(sessions|quick)\/([^/]+)\/snooze$/))) {
      const id = decodeURIComponent(m[2])
      const s = d.sessions.get(id)
      if (!s || (m[1] === 'quick' && !s.quick)) return reply(404, { error: 'not found' })
      const until = Number(body.until)
      if (method === 'PUT' && !(until > now())) return reply(400, { error: 'until lies in the past' })
      const next = this.update(id, method === 'PUT' ? { snoozedUntil: Math.round(until), returnedAt: undefined, archivedAt: undefined } : { snoozedUntil: undefined, returnedAt: undefined }, false)!
      if (method === 'PUT' && s.archivedAt && !s.quick) this.emitArchive()
      return reply(200, { session: next, ...(next.quick && { item: quickItem(next, d.messages.get(id) ?? []) }) })
    }
    if ((m = p.match(/^\/api\/(quick|sessions)\/([^/]+)\/archive$/))) {
      const id = decodeURIComponent(m[2])
      const prev = d.sessions.get(id)
      if (!prev || (m[1] === 'quick' && !prev.quick)) return reply(404, { error: 'not found' })
      if (prev.draft) return reply(400, { error: 'drafts are deleted, not archived' })
      const s = this.update(id, method === 'PUT' ? { archivedAt: now(), snoozedUntil: undefined, returnedAt: undefined } : { archivedAt: undefined }, false)!
      if (!s.quick) this.emitArchive()
      return reply(200, { session: s, ...(s.quick && { item: quickItem(s, d.messages.get(id) ?? []) }) })
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/column$/))) {
      const id = decodeURIComponent(m[1])
      const col = body.column === 'auto' ? d.sessions.get(id)?.autoColumn : body.column
      return reply(200, { session: this.update(id, { column: col as Session['column'], override: body.column !== 'auto' }) })
    }
    // A chat's agents: Hermes' own and those of the running plugins' sources (GET /api/sessions/:id/agents).
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/agents$/)) && method === 'GET') {
      const s = d.sessions.get(decodeURIComponent(m[1]))
      const ids = new Set((s?.agents ?? []).map((c) => c.id))
      return reply(200, { agents: [...d.agents, ...this.sourceAgents()].filter((a) => ids.has(a.id)), sources: this.agentSources() })
    }
    if (p === '/api/agents' && method === 'GET') return reply(200, { agents: this.sourceAgents(), sources: this.agentSources() })
    if ((m = p.match(/^\/api\/agents\/([^/]+)\/timeline$/))) {
      const id = decodeURIComponent(m[1])
      const agent = [...d.agents, ...this.sourceAgents()].find((a) => a.id === id)
      const own = [...this.sources.values()].find((a) => a.timelines?.[id])?.timelines?.[id]
      return reply(200, { agent, items: d.timelines.get(id) ?? own ?? [{ role: 'assistant', ts: now() - 600, text: L('All checks passed.', 'Alle Prüfungen bestanden.') }], hasOlder: false })
    }
    if ((m = p.match(/^\/api\/agents\/[^/]+\/permissions\/(.+)$/))) {
      d.open = d.open.filter((o) => !(o.source === 'agent' && o.permission.id === decodeURIComponent(m![1])))
      this.emitInbox()
      return reply(200, {})
    }
    if (p === '/api/inbox') return reply(200, { open: this.withPeople(d.open), items: this.withPeople(d.items), unread: this.unread(), agentSources: this.agentSources(), ...(this.boxes ? { boxes: this.boxes.inbox() } : {}) })
    // Hermes Kanban counts (Heute view): fixed demo numbers.
    if (p === '/api/kanban/stats') return reply(200, { stats: { running: 3, blocked: 1, todo: 5, triage: 0, done: 42 } })
    // Heute's own running/blocked tasks by title: fixed demo titles.
    if (p === '/api/kanban/active') return reply(200, { active: { running: [{ id: 'k1', title: 'Rechnung an Kunde X' }, { id: 'k2', title: 'Blogpost Entwurf' }, { id: 'k3', title: 'Server-Backup prüfen' }], blocked: [{ id: 'k4', title: 'Wartet auf Freigabe Reise' }] } })
    // Heute "routines" row: fixed demo cron jobs, one with an error to exercise the status badge.
    if (p === '/api/kanban/routines') return reply(200, { routines: [
      { id: 'r1', purpose: 'Wochenbericht', schedule: '0 7 * * MON', lastStatus: 'ok', nextRunAt: '2099-01-05T07:00:00+01:00' },
      { id: 'r2', purpose: 'Mailabgleich', schedule: '*/15 * * * *', lastStatus: 'error', nextRunAt: '2099-01-01T12:15:00+01:00' },
    ] })
    if (p === '/api/push' && method === 'GET') return reply(200, { subscriptions: [], agentSources: this.agentSources() })
    if ((m = p.match(/^\/api\/inbox\/([^/]+)\/ask-again$/))) {
      const id = decodeURIComponent(m[1])
      const it = d.items.find((x) => x.id === id)
      if (!it?.helper?.expired || it.helper.expired.asked) return reply(409, { error: 'asked already' })
      const next = { ...it, read: true, helper: { ...it.helper, expired: { ...it.helper.expired, asked: true } } }
      d.items = d.items.map((x) => (x.id === id ? next : x))
      d.open.unshift(demoAskedAgain(next, now()))
      this.emitInbox()
      return reply(200, { ok: true })
    }
    if (p === '/api/inbox/dismiss') {
      const ids = body.ids as string[]
      d.items = d.items.filter((x) => !ids.includes(x.id))
      this.emitInbox()
      return reply(200, { ok: true, removed: ids, unread: this.unread() })
    }
    if (p === '/api/inbox/read') {
      const ids = body.ids as string[] | 'all'
      d.items = d.items.map((x) => (ids === 'all' || ids.includes(x.id) ? { ...x, read: true } : x))
      return reply(200, { unread: this.unread() })
    }
    // The artifacts of the demo chats (ADR 0044), made up in demo-files.ts.
    if (p === '/api/artifacts') {
      // The demo's clock: the files chat's last reply is 700 s before the moment the demo data was made.
      const base = (d.messages.get(DEMO_FILES_SESSION)?.find((m) => m.id === 6)?.ts ?? now() - 700) + 700
      return reply(200, demoArtifacts(base, params, (id) => d.sessions.get(id)))
    }
    if (p === '/api/search') {
      const q = (params.get('q') || '').toLowerCase()
      const all = [...d.sessions.values()]
      const title = all.filter((s) => s.title.toLowerCase().includes(q)).map((session) => ({ session }))
      const content = all.flatMap((session) => {
        const hit = (d.messages.get(session.id) ?? []).find((x) => x.text.toLowerCase().includes(q))
        if (!q || !hit) return []
        const i = hit.text.toLowerCase().indexOf(q)
        const snippet = `… ${hit.text.slice(Math.max(0, i - 40), i)}\u0002${hit.text.slice(i, i + q.length)}\u0003${hit.text.slice(i + q.length, i + q.length + 60)} …`
        return [{ session, hit: { msgId: hit.id ?? 0, role: hit.role, ts: hit.ts ?? 0, snippet, hits: 1 } }]
      })
      return reply(200, { q, title, content })
    }
    // Everything else (push registration, read markers, …) succeeds without effect.
    return reply(200, {})
  }

  // ---------- simulation ----------
  private emit(event: string, data: unknown) {
    const s = JSON.stringify(data)
    this.listeners.forEach((l) => l(event, s))
  }
  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); fn() }, ms)
    this.timers.add(t)
  }
  private sees = (s: Session) => !this.people || this.people.sees(s)
  private unread() { return this.data.items.filter((x) => !x.read).length }
  private withPeople<T extends OpenItem | InboxItem>(list: T[]): T[] {
    return list.map((o) => { const card = o.sessionId && this.data.sessions.get(o.sessionId); return card ? { ...o, createdBy: card.createdBy, assignee: card.assignee } : o })
  }
  private emitInbox() { this.emit('inbox', { open: this.withPeople(this.data.open), unread: this.unread(), agentSources: this.agentSources() }) }
  private archivedCount() { return [...this.data.sessions.values()].filter((s) => !s.quick && s.archivedAt).length }
  private emitArchive() { this.emit('board-archive', { count: this.archivedCount() }) }
  /** `touch`: counts as activity (updatedAt); a snooze or archive mark does not. */
  private update(id: string, patch: Partial<Session>, touch = true) {
    const s = this.data.sessions.get(id)
    if (!s) return null
    const next = { ...s, ...patch, updatedAt: touch ? now() : s.updatedAt }
    this.data.sessions.set(id, next)
    if (next.quick) this.emit('quick', quickItem(next, this.data.messages.get(id) ?? []))
    else this.emit('session', next)
    return next
  }
  private placeholder(s: Session): ThreadMessage[] {
    const list: ThreadMessage[] = [
      { id: 1, role: 'user', ts: s.createdAt, text: s.initialPrompt || s.title },
      ...(s.draft ? [] : [{ id: 2, role: 'assistant' as const, ts: s.updatedAt, text: L('Done. The details are above; tell me if you want changes.', 'Erledigt. Die Details stehen oben; sag Bescheid, wenn du Änderungen willst.') }]),
    ]
    this.data.messages.set(s.id, list)
    return list
  }

  private playing = new Set<string>()
  /** Plays a reply: Doing, the text streamed word by word, then Waiting and a "done" inbox entry. */
  private play(id: string, as?: { text: string; updates: unknown[] }) {
    if (this.playing.has(id)) return
    this.playing.add(id)
    if (as) this.itemUpdates.set(id, as.updates)
    else this.update(id, { running: true, column: 'doing', autoColumn: 'doing', override: false, draft: false, activity: L('Thinking …', 'Denkt nach …') })
    const words = (as?.text ?? REPLIES[0]).split(/(?<=\s)/)
    let text = ''
    words.forEach((w, i) => this.later(700 + i * 45, () => {
      if (!this.playing.has(id)) return
      text += w
      this.emit('delta', { id, text: w })
    }))
    this.later(800 + words.length * 45, () => {
      if (!this.playing.has(id)) return
      const message: ThreadMessage = { id: this.nextId++, role: 'assistant', ts: now(), text }
      this.data.messages.set(id, [...(this.data.messages.get(id) ?? []), message])
      this.emit('message', { id, message })
      this.finish(id, false)
    })
  }
  private itemUpdates = new Map<string, unknown[]>()
  private finish(id: string, stopped: boolean) {
    if (!this.playing.delete(id)) return
    this.emit('reload', { id, final: true })
    const ic = this.itemChats.get(id)
    if (ic?.itemChat) {
      // An item's chat: its plugin hears the finished turn with the answer's update blocks; the inbox entry opens the item.
      const s = this.patchItemChat(id, { running: false, column: 'waiting', autoColumn: 'waiting', activity: stopped ? L('Stopped', 'Gestoppt') : L('💬 Done', '💬 Fertig') })
      const updates = this.itemUpdates.get(id) ?? []
      this.itemUpdates.delete(id)
      void this.plugins.chatSeen({ sessionId: id, column: 'waiting', running: false, updates: stopped ? [] : updates })
      const item: InboxItem = { id: `demo-done-${this.nextId++}`, kind: 'done', source: 'hermes', sessionId: id, title: s?.title ?? null, text: stopped ? L('Stopped', 'Gestoppt') : L('Reply ready', 'Antwort ist da'), at: now(), read: false, itemChat: true, plugin: ic.itemChat.plugin, pluginItem: ic.itemChat.item }
      this.data.items.unshift(item)
      this.emit('inbox-item', this.withPeople([item])[0])
      this.emitInbox()
      return
    }
    // A new reply brings an archived card or feed entry back (ADR 0026, 0028), once the turn is over.
    const wasArchived = !!this.data.sessions.get(id)?.archivedAt
    const s = this.update(id, { running: false, column: 'waiting', autoColumn: 'waiting', activity: stopped ? L('Stopped', 'Gestoppt') : L('💬 Done', '💬 Fertig'), archivedAt: undefined })
    if (wasArchived && !s?.quick) this.emitArchive()
    const item: InboxItem = { id: `demo-done-${this.nextId++}`, kind: 'done', source: 'hermes', sessionId: id, title: s?.title ?? null, text: stopped ? L('Stopped', 'Gestoppt') : L('Reply ready', 'Antwort ist da'), at: now(), read: false, ...(s?.quick ? { quick: true } : {}) }
    this.data.items.unshift(item)
    this.emit('inbox-item', this.withPeople([item])[0])
    this.emitInbox()
  }
}

// One widget per setup step, the same in the conversation with Ace, on a card's own page and in Settings.
import { createElement, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Check, ChevronRight, Globe, KeyRound, Plus, X } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { anim, FakeQr, FakeWindow, Mark, Working } from './kit'
import { fill, REPOS, ROLE, ROLES, roleOf, type AppInfo } from './steps'
import { boxName, finish, proto, useProto, type Data, type Role, type StepId } from './state'

export type WidgetProps = { onDone: () => void; later?: () => void; done?: string }

function Foot({ action, onPress, later, disabled, hint }: { action: string; onPress: () => void; later?: () => void; disabled?: boolean; hint?: string }) {
  return (
    <View className="flex-row flex-wrap items-center gap-2 pt-1">
      <Button size="sm" onPress={onPress} disabled={disabled}><Text>{action}</Text></Button>
      {later && <Button size="sm" variant="ghost" onPress={later}><Text className="text-muted-foreground">Later</Text></Button>}
      {hint && <Text className="text-xs text-muted-foreground">{hint}</Text>}
    </View>
  )
}

function Pick({ children, on, onPress, role = 'checkbox', testID }: { children: ReactNode; on: boolean; onPress: () => void; role?: 'checkbox' | 'button'; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole={role} accessibilityState={{ checked: on }} aria-checked={role === 'checkbox' ? on : undefined} onPress={onPress}
      className={cn('min-h-14 flex-row items-center gap-3 rounded-xl border px-3 py-2.5 web:transition-colors', on ? 'border-primary/60 bg-primary/10' : 'border-border bg-background')}>
      {children}
    </Pressable>
  )
}
const Tick = ({ on }: { on: boolean }) => (
  <View className={cn('h-5 w-5 items-center justify-center rounded-md border', on ? 'border-primary bg-primary' : 'border-muted-foreground/50')}>
    {on && <View {...anim('check')}><Icon as={Check} size={13} tone="primary-foreground" /></View>}
  </View>
)
const Two = ({ title, note, className }: { title: string; note?: string; className?: string }) => (
  <View className={cn('min-w-0 flex-1 gap-0.5', className)}><Text className="text-touch font-medium">{title}</Text>{!!note && <Text className="text-xs leading-4 text-muted-foreground">{note}</Text>}</View>
)
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

/* ---------- AI account ---------- */
function Ai({ onDone, later }: WidgetProps) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState(false)
  const [busy, setBusy] = useState<'plan' | 'key' | null>(null)
  const done = () => { finish('ai', { via: busy! }); onDone() }
  if (busy) return <Working steps={busy === 'plan' ? ['Signed in with Claude', 'Saved on your Agentbox', 'Ace and your coding agents can think now'] : ['Key checked', 'Saved on your Agentbox', 'Ace and your coding agents can think now']} onDone={done} />
  return (
    <View className="gap-2.5">
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} className="min-h-16 flex-row items-center gap-3 rounded-xl border border-primary/60 bg-primary/10 px-3 py-2.5" testID="ai-plan">
        <Mark brand="claude" /><Two title="Sign in with Claude" note="Uses the plan you already have" /><Icon as={ChevronRight} size={18} tone="primary" />
      </Pressable>
      {key ? (
        <View className="gap-2 rounded-xl border border-border p-3" {...anim('rise')}>
          <Text className="text-sm font-medium">API key</Text>
          <Input value="sk-ant-example-key-of-the-prototype" editable={false} accessibilityLabel="API key (example)" />
          <Text className="text-xs text-muted-foreground">An example key, please do not use a real one here. You pay what Ace uses.</Text>
          <Foot action="Use this key" onPress={() => setBusy('key')} later={() => setKey(false)} />
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onPress={() => setKey(true)}><Icon as={KeyRound} size={15} /><Text>I have an API key</Text></Button>
          {later && <Button size="sm" variant="ghost" onPress={later}><Text className="text-muted-foreground">Later</Text></Button>}
        </View>
      )}
      {open && (
        <FakeWindow host="claude.ai" brand="claude" title={`Let ${boxName()} use your Claude account?`} action="Allow" onClose={() => setOpen(false)} onDone={() => { setOpen(false); setBusy('plan') }}>
          <Text className="text-center text-sm text-muted-foreground">Ace and your coding agents work with your Claude plan. You can take this back any time.</Text>
        </FakeWindow>
      )}
    </View>
  )
}

/* ---------- you ---------- */
export function setRole(role: Role, text?: string) {
  proto!.set((s) => ({ role, data: { ...s.data, you: { text } } }))
}
function You({ onDone, later }: WidgetProps) {
  const role = useProto((s) => s.role)
  const name = useProto((s) => s.user.name)
  const [value, setValue] = useState(name)
  const [own, setOwn] = useState(false)
  const [text, setText] = useState('')
  const save = () => {
    proto!.set((s) => ({ user: { ...s.user, name: value.trim() || s.user.name } }))
    const found = own ? ROLES.find((r) => r.words.test(text))?.id : role
    setRole(found ?? 'personal', own ? text : undefined)
    finish('you', own ? { text } : {})
    onDone()
  }
  return (
    <View className="gap-4">
      <View className="gap-1.5"><Text className="text-sm font-medium">Your first name</Text><Input value={value} onChangeText={setValue} placeholder="How Ace should call you" accessibilityLabel="Your first name" testID="you-name" /></View>
      <View className="gap-2">
        <Text className="text-sm font-medium">What do you use Ace for most?</Text>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {ROLES.map((r) => (
            <Pressable key={r.id} testID={`role-${r.id}`} accessibilityRole="radio" aria-checked={!own && role === r.id} onPress={() => { setOwn(false); proto!.set({ role: r.id }) }}
              className={cn('min-h-11 justify-center rounded-full border px-4 web:transition-colors', !own && role === r.id ? 'border-primary bg-primary/15' : 'border-border bg-background')}>
              <Text className="text-sm font-medium">{r.label}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="radio" aria-checked={own} onPress={() => setOwn(true)} className={cn('min-h-11 justify-center rounded-full border px-4', own ? 'border-primary bg-primary/15' : 'border-dashed border-border')}><Text className="text-sm font-medium text-muted-foreground">Something else</Text></Pressable>
        </View>
        {own && <View {...anim('rise')}><Input value={text} onChangeText={setText} autoFocus placeholder="In your own words" accessibilityLabel="What you do" /></View>}
      </View>
      <Foot action="Continue" onPress={save} later={later} disabled={own ? !text.trim() : !role} />
    </View>
  )
}

/* ---------- code ---------- */
const GIT = [
  { id: 'github', name: 'GitHub', host: 'github.com/login/device' },
  { id: 'gitlab', name: 'GitLab', host: 'gitlab.com/oauth/device' },
  { id: 'bitbucket', name: 'Bitbucket', host: 'bitbucket.org/account/settings/ssh-keys' },
]
function Code({ onDone, later }: WidgetProps) {
  const data = useProto((s) => s.data.code)
  const [open, setOpen] = useState<(typeof GIT)[number] | null>(null)
  const [step, setStep] = useState<'pick' | 'key' | 'manual' | 'repos' | 'clone'>('pick')
  const [providers, setProviders] = useState<string[]>(data?.providers ?? [])
  const [last, setLast] = useState(GIT[0])
  const [repos, setRepos] = useState<string[]>(data?.repos ?? ['webshop', 'customer-portal'])
  if (step === 'key') return <Working steps={[`Signed in at ${last.name}`, 'Made a key that only this Agentbox has', `Added the key to ${last.name}`, 'Found 5 repositories']} onDone={() => setStep('repos')} />
  if (step === 'manual')
    return (
      <View className="gap-3" {...anim('rise')}>
        <Text className="text-sm">Bitbucket wants you to add the key yourself. Copy it, open Bitbucket and paste it there.</Text>
        <View className="rounded-lg border border-border bg-muted px-3 py-2.5"><Text className="font-mono text-xs" numberOfLines={1}>ssh-ed25519 AAAAC3NzaExampleKeyOfThePrototype {boxName()}</Text></View>
        <Foot action="I added the key" onPress={() => setStep('key')} later={() => setStep('pick')} />
      </View>
    )
  if (step === 'clone') return <Working steps={repos.map((r) => `Bringing ${r} to your Agentbox`).concat('Reading the projects')} onDone={() => { finish('code', { providers, repos }); onDone() }} />
  if (step === 'repos')
    return (
      <View className="gap-2.5" {...anim('rise')}>
        <Text className="text-sm font-medium">Which ones do you work on?</Text>
        {REPOS.map((r) => <Pick key={r.id} on={repos.includes(r.id)} onPress={() => setRepos(toggle(repos, r.id))} testID={`repo-${r.id}`}><Tick on={repos.includes(r.id)} /><Two title={r.id} note={r.what} /></Pick>)}
        <Foot action={repos.length ? `Use ${repos.length === 1 ? 'this project' : `these ${repos.length} projects`}` : 'Pick a project'} disabled={!repos.length} onPress={() => setStep('clone')} later={later} />
      </View>
    )
  return (
    <View className="gap-2.5">
      {GIT.map((g) => {
        const on = providers.includes(g.id)
        return (
          <Pressable key={g.id} accessibilityRole="button" testID={`git-${g.id}`} onPress={() => { setLast(g); if (on) setStep('repos'); else setOpen(g) }} className="min-h-14 flex-row items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5 active:bg-accent">
            <Mark brand={g.id} /><Two title={g.name} note={on ? 'Connected, pick projects' : undefined} />
            {on ? <Icon as={Check} size={18} tone="success" /> : <Text className="text-sm font-medium text-primary">Connect</Text>}
          </Pressable>
        )
      })}
      {later && <Button size="sm" variant="ghost" className="self-start" onPress={later}><Text className="text-muted-foreground">Later</Text></Button>}
      {open && (
        <FakeWindow host={open.host} brand={open.id} title={`Let ${boxName()} work with your repositories?`} action="Allow" onClose={() => setOpen(null)}
          onDone={() => { setProviders([...providers, open.id]); setOpen(null); setStep(open.id === 'bitbucket' ? 'manual' : 'key') }}>
          <View className="items-center gap-1"><Text className="text-xs text-muted-foreground">Your code, already filled in</Text><Text className="font-mono text-2xl font-semibold tracking-widest">WDJB-MJHT</Text></View>
        </FakeWindow>
      )}
    </View>
  )
}

/* ---------- apps ---------- */
export const appsFor = (role: Role): AppInfo[] => ROLE[role].apps
function Apps({ onDone, later, done = 'Continue' }: WidgetProps) {
  const role = useProto(roleOf)
  const ids = useProto((s) => s.data.apps?.ids) ?? []
  const [open, setOpen] = useState<AppInfo | null>(null)
  const set = (next: string[]) => proto!.set((s) => ({ data: { ...s.data, apps: { ids: next } } }))
  return (
    <View className="gap-2.5">
      {appsFor(role).map((a) => {
        const on = ids.includes(a.id)
        return (
          <View key={a.id} className={cn('min-h-16 flex-row items-center gap-3 rounded-xl border px-3 py-2.5', on ? 'border-success/40 bg-success/5' : 'border-border bg-background')}>
            <Mark brand={a.brand} icon={a.icon} /><Two title={a.name} note={on ? 'Connected' : a.gives} />
            {on ? <Button size="sm" variant="ghost" accessibilityLabel={`Disconnect ${a.name}`} onPress={() => set(ids.filter((x) => x !== a.id))}><Text className="text-muted-foreground">Disconnect</Text></Button>
              : <Button size="sm" variant="outline" testID={`app-${a.id}`} accessibilityLabel={`Connect ${a.name}`} onPress={() => setOpen(a)}><Text>Connect</Text></Button>}
          </View>
        )
      })}
      <Foot action={done} disabled={!ids.length} onPress={() => { finish('apps', { ids }); onDone() }} later={later} hint={ids.length ? undefined : 'Connect at least one, or do it later.'} />
      {open && (
        <FakeWindow host="The browser of your Agentbox" brand={open.brand} icon={open.icon} title={`Sign in to ${open.name}`} action={`Allow ${open.name}`} onClose={() => setOpen(null)} onDone={() => { set([...ids, open.id]); setOpen(null) }}>
          <Text className="text-center text-sm text-muted-foreground">{open.gives}</Text>
        </FakeWindow>
      )}
    </View>
  )
}

/* ---------- skills ---------- */
function Skills({ onDone, later, done = 'Use these skills' }: WidgetProps) {
  const role = useProto(roleOf)
  const saved = useProto((s) => s.data.skills?.ids)
  const list = ROLE[role].skills
  const [ids, setIds] = useState(saved ?? list.map((x) => x.id))
  return (
    <View className="gap-2.5">
      {list.map((k) => <Pick key={k.id} on={ids.includes(k.id)} onPress={() => setIds(toggle(ids, k.id))} testID={`skill-${k.id}`}><Tick on={ids.includes(k.id)} /><Two title={k.name} note={proto ? fill(k.why, proto.get()) : k.why} /></Pick>)}
      <Foot action={done} onPress={() => { finish('skills', { ids }); onDone() }} later={later} />
    </View>
  )
}

/* ---------- routines ---------- */
function Routines({ onDone, later, done = 'Start these routines' }: WidgetProps) {
  const role = useProto(roleOf)
  const saved = useProto((s) => s.data.routines)
  const list = ROLE[role].routines
  const [ids, setIds] = useState(saved?.ids ?? [list[0].id])
  const [times, setTimes] = useState<Record<string, string>>({ ...Object.fromEntries(list.map((r) => [r.id, r.time])), ...saved?.times })
  return (
    <View className="gap-2.5">
      {list.map((r) => {
        const on = ids.includes(r.id)
        return (
          <View key={r.id} className={cn('gap-2 rounded-xl border px-3 py-3', on ? 'border-primary/60 bg-primary/10' : 'border-border bg-background')}>
            <View className="flex-row items-center gap-3"><Two title={r.name} note={r.what} /><Switch value={on} onValueChange={() => setIds(toggle(ids, r.id))} accessibilityLabel={r.name} testID={`routine-${r.id}`} /></View>
            {on && (
              <View className="flex-row items-center gap-2" {...anim('fade')}>
                <Text className="text-sm text-muted-foreground">{r.when} at</Text>
                {createElement('input', { type: 'time', className: 'pr-time', value: times[r.id], 'aria-label': `Time of ${r.name}`, onChange: (e: { target: { value: string } }) => setTimes({ ...times, [r.id]: e.target.value }) })}
              </View>
            )}
          </View>
        )
      })}
      <Foot action={ids.length ? done : 'None for now'} onPress={() => { finish('routines', { ids, times }); onDone() }} later={later} />
    </View>
  )
}

/* ---------- phone ---------- */
function Phone({ onDone, later }: WidgetProps) {
  const [busy, setBusy] = useState(false)
  if (busy) return <Working steps={['Found your phone', 'Paired with your Agentbox', 'Notifications are on']} onDone={() => { finish('phone', { name: 'iPhone' }); onDone() }} />
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center gap-5">
        <View className="overflow-hidden rounded-xl"><FakeQr /></View>
        <View className="min-w-[200px] flex-1 gap-2">
          {['Open the camera of your phone', 'Point it at the code', 'Tap the link, the app opens'].map((x, i) => (
            <View key={x} className="flex-row items-center gap-2.5"><View className="h-6 w-6 items-center justify-center rounded-full bg-muted"><Text className="text-xs font-semibold">{i + 1}</Text></View><Text className="flex-1 text-sm">{x}</Text></View>
          ))}
        </View>
      </View>
      <Foot action="Pretend I scanned it" onPress={() => setBusy(true)} later={later} hint="The code in the prototype leads nowhere." />
    </View>
  )
}

/* ---------- rules ---------- */
const RULES = [
  { id: 'small', name: 'Do small things without asking', note: 'Sort cards, tidy up, prepare drafts' },
  { id: 'send', name: 'Ask before anything goes out', note: 'Mails, messages, posts' },
  { id: 'money', name: 'Always ask when it costs money', note: 'Bookings, orders, subscriptions' },
  { id: 'night', name: 'No messages between 22:00 and 07:00', note: 'Ace keeps them for the morning' },
]
function Rules({ onDone, later, done = 'Save my rules' }: WidgetProps) {
  const saved = useProto((s) => s.data.rules)
  const [ids, setIds] = useState(saved?.ids ?? ['small', 'send', 'money'])
  const [own, setOwn] = useState(saved?.own ?? [])
  const [text, setText] = useState('')
  const add = () => { if (text.trim()) setOwn([...own, text.trim()]); setText('') }
  return (
    <View className="gap-2.5">
      {RULES.map((r) => <Pick key={r.id} on={ids.includes(r.id)} onPress={() => setIds(toggle(ids, r.id))}><Tick on={ids.includes(r.id)} /><Two title={r.name} note={r.note} /></Pick>)}
      {own.map((r) => <View key={r} className="min-h-12 flex-row items-center gap-3 rounded-xl border border-primary/60 bg-primary/10 px-3 py-1.5"><Text className="flex-1 text-sm">{r}</Text><Button size="icon-sm" variant="ghost" accessibilityLabel="Remove rule" onPress={() => setOwn(own.filter((x) => x !== r))}><Icon as={X} size={15} /></Button></View>)}
      <View className="flex-row gap-2"><Input className="flex-1" value={text} onChangeText={setText} onSubmitEditing={add} placeholder="Your own rule, in your words" accessibilityLabel="Your own rule" /><Button variant="outline" size="icon" onPress={add} accessibilityLabel="Add rule"><Icon as={Plus} size={18} /></Button></View>
      <Foot action={done} onPress={() => { finish('rules', { ids, own: text.trim() ? [...own, text.trim()] : own }); onDone() }} later={later} />
    </View>
  )
}

/* ---------- browser ---------- */
const SITES = ['LinkedIn', 'Amazon', 'Your bank (read only)', 'Another website']
function Browser({ onDone, later, done = 'Continue' }: WidgetProps) {
  const ids = useProto((s) => s.data.browser?.ids) ?? []
  const [open, setOpen] = useState<string | null>(null)
  const set = (next: string[]) => proto!.set((s) => ({ data: { ...s.data, browser: { ids: next } } }))
  return (
    <View className="gap-2.5">
      {SITES.map((x) => {
        const on = ids.includes(x)
        return (
          <View key={x} className={cn('min-h-14 flex-row items-center gap-3 rounded-xl border px-3 py-2', on ? 'border-success/40 bg-success/5' : 'border-border bg-background')}>
            <Mark icon={Globe} /><Two title={x} note={on ? 'Signed in' : undefined} />
            {on ? <Button size="sm" variant="ghost" onPress={() => set(ids.filter((i) => i !== x))}><Text className="text-muted-foreground">Sign out</Text></Button> : <Button size="sm" variant="outline" accessibilityLabel={`Sign in to ${x}`} onPress={() => setOpen(x)}><Text>Sign in</Text></Button>}
          </View>
        )
      })}
      <Foot action={done} disabled={!ids.length} onPress={() => { finish('browser', { ids }); onDone() }} later={later} />
      {open && (
        <FakeWindow host="The browser of your Agentbox" icon={Globe} title={open} action="I am signed in" onClose={() => setOpen(null)} onDone={() => { set([...ids, open]); setOpen(null) }}>
          <Text className="text-center text-sm text-muted-foreground">Here you see the real browser of your Agentbox and sign in as usual.</Text>
        </FakeWindow>
      )}
    </View>
  )
}

export const WIDGET: Record<StepId, (p: WidgetProps) => ReactNode> = { ai: Ai, you: You, code: Code, apps: Apps, skills: Skills, routines: Routines, phone: Phone, rules: Rules, browser: Browser }

/** What was picked, in one line. */
export function result(id: StepId, data: Data, role: Role, name: string): string {
  const names = (ids: string[] | undefined, from: { id: string; name: string }[]) => (ids ?? []).map((i) => from.find((x) => x.id === i)?.name).filter(Boolean).join(', ')
  switch (id) {
    case 'ai': return data.ai?.via === 'key' ? 'Connected with an API key' : 'Signed in with your Claude plan'
    case 'you': return [name, data.you?.text || ROLES.find((r) => r.id === role)?.label].filter(Boolean).join(' · ')
    case 'code': return `${data.code?.providers.map((p) => GIT.find((g) => g.id === p)?.name).join(', ')} · ${data.code?.repos.join(', ')}`
    case 'apps': return names(data.apps?.ids, appsFor(role)) || 'Nothing connected'
    case 'skills': return names(data.skills?.ids, ROLE[role].skills) || 'None'
    case 'routines': return ROLE[role].routines.filter((r) => data.routines?.ids.includes(r.id)).map((r) => `${r.name} at ${data.routines?.times[r.id] ?? r.time}`).join(', ') || 'None for now'
    case 'phone': return `${data.phone?.name ?? 'Phone'} is paired`
    case 'rules': return `${(data.rules?.ids.length ?? 0) + (data.rules?.own.length ?? 0)} rules`
    case 'browser': return (data.browser?.ids ?? []).join(', ')
  }
}

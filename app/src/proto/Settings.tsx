// Settings of the box in the prototype: grouped, with what Ace works with, and the ways out to the Agentbox account.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { AppWindow, ArrowUpRight, ChevronRight, CreditCard, FolderGit2, KeyRound, Server, Sparkles, UserRound, Users, type LucideIcon } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SettingRow, SettingsGroup } from '@/components/settings/parts'
import { router } from 'expo-router'
import { isWide, showSettings, showTab, type BuiltinSettingsSection } from '@/lib/nav'
import { toast } from '@/lib/store'
import { confirm } from '@/lib/confirm'
import { AccountHint, Mark, useNow } from './kit'
import { account, currentBox, patchData, proto, setOpen, showSetup, useProto, type StepId } from './state'
import { openSteps, roleOf, STEP } from './steps'
import { result, WIDGET } from './widgets'

export const GROUPS: { title: string; ids: BuiltinSettingsSection[] }[] = [
  { title: 'Ace', ids: ['bot', 'memory', 'automations', 'agents', 'usage'] },
  { title: 'What Ace works with', ids: ['ai', 'code', 'apps', 'skills', 'browser'] },
  { title: 'This app', ids: ['general', 'board', 'projects', 'notifications', 'devices'] },
  { title: 'This box', ids: ['connection', 'about'] },
]
export const ACCOUNT: { page: 'boxes' | 'access' | 'billing' | 'account'; label: string; note: string; icon: LucideIcon }[] = [
  { page: 'boxes', label: 'Manage Agentboxes', note: 'All your boxes, restart, backups, add another one', icon: Server },
  { page: 'access', label: 'Manage access', note: 'Who may use which box', icon: Users },
  { page: 'billing', label: 'Manage billing', note: 'Plan, invoices and payment method', icon: CreditCard },
  { page: 'account', label: 'Manage account', note: 'Your profile and how you sign in', icon: UserRound },
]

export function OpenSteps() {
  const s = useProto((x) => x)
  const list = openSteps(s)
  if (!list.length) return null
  return (
    <SettingsGroup title={`Still to set up · ${list.length}`} testID="settings-open-steps">
      {list.map((id) => (
        <Pressable key={id} accessibilityRole="button" onPress={() => showSetup(id)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50">
          <View className="h-8 w-8 items-center justify-center rounded-lg bg-primary/15"><Icon as={STEP[id].icon} size={16} tone="primary" /></View>
          <View className="flex-1"><Text className="text-sm font-medium">{STEP[id].title}</Text><Text className="text-xs text-muted-foreground">About {STEP[id].minutes} min</Text></View>
          <Icon as={ChevronRight} size={16} tone="muted-foreground" />
        </Pressable>
      ))}
    </SettingsGroup>
  )
}

/** The links out of the box, as a group of rows (tablet, phone, overview). */
export function AccountLinks() {
  return (
    <SettingsGroup title="Your Agentbox account" description="Everything around your boxes. Opens your Agentbox account." testID="settings-account">
      {ACCOUNT.map((a) => (
        <Pressable key={a.page} accessibilityRole="link" testID={`account-${a.page}`} onPress={() => account(a.page)} className="min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50">
          <View className="h-8 w-8 items-center justify-center rounded-lg bg-muted"><Icon as={a.icon} size={16} /></View>
          <View className="flex-1"><Text className="text-sm font-medium">{a.label}</Text><Text className="text-xs text-muted-foreground">{a.note}</Text></View>
          <Icon as={ArrowUpRight} size={16} tone="muted-foreground" />
        </Pressable>
      ))}
    </SettingsGroup>
  )
}

function ago(from: number, now: number) {
  const m = Math.floor((now - from) / 60_000)
  return m < 1 ? 'less than a minute' : m < 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${Math.floor(m / 60)} hours`
}
export function BoxHead() {
  const box = useProto(currentBox)
  const now = useNow(5000)
  if (!box) return null
  return (
    <Card className="flex-row items-center gap-3 px-4 py-3.5" testID="settings-box">
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary"><Icon as={AppWindow} size={19} tone="primary-foreground" /></View>
      <View className="min-w-0 flex-1"><Text className="text-touch font-semibold" numberOfLines={1}>{box.name}</Text><Text className="text-xs text-muted-foreground">{box.location === 'hel1' ? 'Finland' : 'Germany'} · running for {ago(box.restartAt ?? box.buildAt, now)}</Text></View>
      <Button size="sm" variant="outline" onPress={() => account('boxes')}><Text>Manage</Text><Icon as={ArrowUpRight} size={14} /></Button>
    </Card>
  )
}

/** Wide layout: the first page of Settings. On a tablet the list shows the same. */
export function Overview() {
  return <><BoxHead /><OpenSteps /><AccountLinks /></>
}

const Note = ({ children }: { children: string }) => <Text className="px-1 text-sm text-muted-foreground">{children}</Text>

/** AI account, Code, Apps, Skills, Browser: what is connected, or the way to connect it. */
export function StepSection({ id }: { id: Extract<StepId, 'ai' | 'code' | 'apps' | 'skills' | 'browser'> }) {
  const s = useProto((x) => x)
  const done = s.open[id] === 'done'
  const [edit, setEdit] = useState(false)
  const Widget = WIDGET[id]
  const off = async (what: string) => {
    if (!(await confirm(`Disconnect ${what}?`, 'Ace cannot use it any more. You can connect it again at any time.', 'Disconnect'))) return
    setOpen(id, 'later')
    toast(`${what} is disconnected.`)
  }
  const widget = <Card className="p-4"><Widget done="Save" onDone={() => { setEdit(false); toast('Saved.') }} later={edit ? () => setEdit(false) : undefined} /></Card>
  if (!done || edit) return <><Note>{STEP[id].why}</Note>{widget}<Note>{STEP[id].safe}</Note></>
  if (id === 'ai') {
    const ai = s.data.ai!
    return (
      <>
        <SettingsGroup title="Used for Ace and your coding agents">
          <SettingRow label={ai.via === 'key' ? 'Claude API key' : 'Claude'} description={ai.via === 'key' ? 'You pay what Ace uses' : 'Your own Claude plan · signed in'}>
            <Button size="sm" variant="outline" onPress={() => setEdit(true)}><Text>Change</Text></Button>
            <Button size="sm" variant="ghost" onPress={() => off('Claude')}><Text className="text-destructive">Disconnect</Text></Button>
          </SettingRow>
          <SettingRow label="Second account" description={ai.second ? 'Takes over when the first one reaches its limit' : 'Useful when Ace works a lot. It takes over when the first one reaches its limit.'}>
            <Button size="sm" variant="outline" onPress={() => { patchData('ai', { ...ai, second: !ai.second }); toast(ai.second ? 'The second account is removed.' : 'A second example account is connected.') }}><Text>{ai.second ? 'Remove' : 'Add'}</Text></Button>
          </SettingRow>
        </SettingsGroup>
        <SettingsGroup title="More about it">
          <LinkRow icon={Sparkles} label="Which model Ace uses" onPress={() => showSettings('bot')} />
          <LinkRow icon={KeyRound} label="What Ace used so far" onPress={() => showSettings('usage')} />
        </SettingsGroup>
        <Note>{STEP.ai.safe}</Note>
      </>
    )
  }
  if (id === 'code') {
    const code = s.data.code!
    return (
      <>
        <SettingsGroup title="Connected">
          {code.providers.map((p) => (
            <SettingRow key={p} label={<View className="flex-row items-center gap-3"><Mark brand={p} size={32} /><Text className="text-touch font-medium">{p === 'github' ? 'GitHub' : p === 'gitlab' ? 'GitLab' : 'Bitbucket'}</Text></View>}>
              <Button size="sm" variant="ghost" onPress={() => { if (code.providers.length > 1) patchData('code', { ...code, providers: code.providers.filter((x) => x !== p) }); else void off('your code') }}><Text className="text-destructive">Disconnect</Text></Button>
            </SettingRow>
          ))}
          <SettingRow label="Key of this box" description="Made on this box and added for you. It never leaves it.">
            <Button size="sm" variant="outline" onPress={() => toast('A new key is in place, the old one no longer works.')}><Text>New key</Text></Button>
          </SettingRow>
        </SettingsGroup>
        <SettingsGroup title="Projects">
          {code.repos.map((r) => (
            <SettingRow key={r} label={r} description={`~/projects/${r}`}>
              <Button size="sm" variant="ghost" accessibilityLabel={`Remove ${r}`} onPress={() => patchData('code', { ...code, repos: code.repos.filter((x) => x !== r) })}><Text className="text-muted-foreground">Remove</Text></Button>
            </SettingRow>
          ))}
          <LinkRow icon={FolderGit2} label="Add projects or another service" onPress={() => setEdit(true)} />
        </SettingsGroup>
        <Note>{STEP.code.safe}</Note>
      </>
    )
  }
  return <><Note>{STEP[id].why}</Note>{widget}
    {id === 'skills' && <SettingsGroup><LinkRow icon={AppWindow} label="All skills and tools, and your own" onPress={() => { showTab('library'); if (!isWide() && router.canGoBack()) router.dismissTo('/') }} /></SettingsGroup>}
    {id === 'apps' && <Text className="px-1 text-sm text-muted-foreground">Connected now: {result('apps', s.data, roleOf(s), '')}</Text>}
    <Note>{STEP[id].safe}</Note></>
}

function LinkRow({ icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} className="min-h-12 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50"><Icon as={icon} size={16} tone="muted-foreground" /><Text className="flex-1 text-sm font-medium">{label}</Text><Icon as={ChevronRight} size={16} tone="muted-foreground" /></Pressable>
}

/** Ace's settings: the rules from the setup on top. */
export function RulesGroup() {
  const done = useProto((s) => s.open.rules === 'done')
  const rules = useProto((s) => s.data.rules)
  return (
    <SettingsGroup title="Your rules for Ace">
      <SettingRow label={done ? `${(rules?.ids.length ?? 0) + (rules?.own.length ?? 0)} rules are active` : 'No own rules yet'} description="What Ace may do alone and where he has to ask">
        <Button size="sm" variant="outline" onPress={() => { if (done) proto!.set((s) => ({ open: { ...s.open, rules: 'later' } })); showSetup('rules') }}><Text>{done ? 'Change' : 'Set up'}</Text></Button>
      </SettingRow>
    </SettingsGroup>
  )
}

/** Under some pages: what belongs to the account and not to the box. */
export function Outside({ section }: { section: string }) {
  if (section === 'usage') return <AccountHint text="This is what Ace used. What your Agentbox costs, and your invoices, you find in your Agentbox account." links={[['Billing and invoices', 'billing']]} />
  if (section === 'devices') return <AccountHint text="These are your own devices. Which other people may use this box you decide in your Agentbox account." links={[['Manage access', 'access']]} />
  if (section === 'connection' || section === 'about') return <AccountHint text="Restart, stop, backups and deleting the box are in your Agentbox account." links={[['Manage Agentboxes', 'boxes'], ['Billing', 'billing']]} />
  if (section === 'ai') return <AccountHint text="This is your account with Claude. Your account with Agentbox is somewhere else." links={[['Manage account', 'account']]} />
  return null
}

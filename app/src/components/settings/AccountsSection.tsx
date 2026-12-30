// Settings → Accounts (ADR 0049): the Agentboxes this device is signed in to. A tap switches; adding one opens the
// sign-in page, renaming and removing only concern this device.
import { useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { ACCOUNT_NAME_MAX, accountAddress, type Account } from '@/lib/accounts'
import { exitDemo, removeAccount, renameAccount, useStore } from '@/lib/store'
import { mayLeaveAccount, openAccount } from '@/lib/nav'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from './parts'

export function AccountsSection() {
  const demo = useStore((s) => s.demo)
  const accounts = useStore((s) => s.accounts)
  const active = useStore((s) => s.account)
  const [renaming, setRenaming] = useState<Account | null>(null)

  const remove = async (a: Account) => {
    const text = t('„{name}“ verschwindet nur von diesem Gerät. Auf der Agentbox bleibt alles, wie es ist.', { name: a.name })
    if (!(await confirm(t('Account entfernen?'), text, t('Entfernen')))) return
    await removeAccount(a.id)
    if (a.id === active) router.replace('/')
  }

  return (
    <>
      {accounts.length > 0 && (
        <SettingsGroup title={t('Deine Accounts')} description={t('Tippe auf einen Account, um zu wechseln.')} testID="settings-accounts">
          {accounts.map((a) => (
            <AccountRow key={a.id} account={a} active={a.id === active} onRename={() => setRenaming(a)} onRemove={() => remove(a)} />
          ))}
        </SettingsGroup>
      )}
      <SettingsGroup>
        {demo ? (
          <SettingRow label={t('Demo-Modus')} description={t('Beispieldaten, kein Backend')}>
            <Button variant="outline" size="sm" onPress={async () => { await exitDemo(); router.replace('/signin') }}><Text>{t('Demo beenden und anmelden')}</Text></Button>
          </SettingRow>
        ) : (
          <SettingRow label={t('Account hinzufügen')} description={t('Verbinde eine weitere Agentbox. Die anderen Accounts bleiben angemeldet.')}>
            <Button size="sm" onPress={async () => { if (await mayLeaveAccount()) router.push({ pathname: '/signin', params: { add: '1' } }) }} accessibilityLabel={t('Account hinzufügen')} testID="account-add">
              <Icon as={Plus} size={16} tone="primary-foreground" /><Text>{t('Hinzufügen')}</Text>
            </Button>
          </SettingRow>
        )}
      </SettingsGroup>
      {renaming && <RenameDialog key={renaming.id} account={renaming} onClose={() => setRenaming(null)} />}
    </>
  )
}

function AccountRow({ account: a, active, onRename, onRemove }: { account: Account; active: boolean; onRename: () => void; onRemove: () => void }) {
  const size = D ? 'icon-sm' : 'icon'
  return (
    <View className="flex-row items-center pr-2" testID={`account-${a.id}`}>
      <Pressable
        onPress={() => openAccount(a.id)}
        disabled={active}
        className={cn('min-w-0 flex-1 flex-row items-center gap-3 px-4 py-3 active:bg-accent', D ? 'min-h-12' : 'min-h-14', !active && 'web:hover:bg-muted/50')}
        accessibilityRole="button"
        accessibilityLabel={active ? t('{name}, aktiv', { name: a.name }) : t('Zu {name} wechseln', { name: a.name })}
        testID="account-switch"
      >
        <View className={cn('h-8 w-8 items-center justify-center rounded-lg', active ? 'bg-primary' : 'bg-muted')}>
          <Text className={cn('text-sm font-semibold', active ? 'text-primary-foreground' : 'text-muted-foreground')}>{[...a.name][0].toUpperCase()}</Text>
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')} numberOfLines={1}>{a.name}</Text>
          <Text className="text-xs text-muted-foreground" numberOfLines={1}>{accountAddress(a.target) || t('Diese Seite')}</Text>
        </View>
        {active && <Icon as={Check} size={18} tone="primary" />}
      </Pressable>
      <Button variant="ghost" size={size} onPress={onRename} accessibilityLabel={t('„{name}“ umbenennen', { name: a.name })} testID="account-rename"><Icon as={Pencil} size={16} tone="muted-foreground" /></Button>
      {/* The page's own Agentbox is always there; signing out of it is under Connection. */}
      {a.target.kind !== 'origin' && <Button variant="ghost" size={size} onPress={onRemove} accessibilityLabel={t('„{name}“ entfernen', { name: a.name })} testID="account-remove"><Icon as={Trash2} size={16} tone="destructive" /></Button>}
    </View>
  )
}

function RenameDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const [name, setName] = useState(account.name)
  const save = async () => { await renameAccount(account.id, name); onClose() }
  return (
    <DeviceDialog
      open
      onClose={onClose}
      title={t('Account umbenennen')}
      subtitle={t('Der Name gilt nur auf diesem Gerät.')}
      testID="account-rename-dialog"
      footer={(
        <>
          <Button variant="outline" onPress={onClose}><Text>{t('Abbrechen')}</Text></Button>
          <Button disabled={!name.trim()} onPress={save} testID="account-rename-save"><Text>{t('Speichern')}</Text></Button>
        </>
      )}
    >
      <Input value={name} onChangeText={setName} maxLength={ACCOUNT_NAME_MAX} autoFocus={Platform.OS === 'web'} onSubmitEditing={save} returnKeyType="done" accessibilityLabel={t('Name')} testID="account-rename-input" />
    </DeviceDialog>
  )
}

/** The other accounts as buttons, where the open one cannot be reached or none is open. */
export function OtherAccounts() {
  const accounts = useStore((s) => s.accounts)
  const active = useStore((s) => s.account)
  return accounts.filter((a) => a.id !== active).map((a) => (
    <Button key={a.id} variant="outline" onPress={() => openAccount(a.id)} testID={`open-account-${a.id}`}>
      <Text numberOfLines={1}>{t('Zu {name} wechseln', { name: a.name })}</Text>
    </Button>
  ))
}

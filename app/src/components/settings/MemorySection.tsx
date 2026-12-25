// Settings → Memory: what the assistant remembers about the user and its own notes, to read, correct and delete.
import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react-native'
import type { MemoryChange, MemoryList, MemoryView } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { changeMemory, loadMemory, toast } from '@/lib/store'
import { SettingRow, SettingsGroup } from './parts'

const LISTS = [
  { list: 'user', title: 'Über dich', description: 'Wer du bist und wie du arbeitest.', placeholder: 'z. B. „Antworte mir immer auf Deutsch“' },
  { list: 'notes', title: 'Notizen', description: 'Was bei der Arbeit wichtig wurde.', placeholder: 'z. B. „Rechnungen liegen im Ordner Buchhaltung“' },
] as const

type Save = (change: Omit<MemoryChange, 'list'>) => Promise<boolean>

function Entry({ id, text, save }: { id: string; text: string; save: Save }) {
  const [value, setValue] = useState(text)
  const next = value.trim()
  return (
    <SettingRow label={<Input multiline value={value} onChangeText={setValue} accessibilityLabel={t('Eintrag')} className="py-1.5" />}>
      {next && next !== text
        ? <Button variant="outline" size="sm" onPress={() => save({ id, text: next })}><Text>{t('Speichern')}</Text></Button>
        : <Button variant="ghost" size="icon" onPress={() => save({ id, text: '' })} accessibilityLabel={t('Eintrag entfernen')}><Icon as={Trash2} size={16} tone="muted-foreground" /></Button>}
    </SettingRow>
  )
}

function List({ title, description, placeholder, memory, save, testID }: { title: string; description: string; placeholder: string; memory: MemoryList; save: Save; testID: string }) {
  const [text, setText] = useState('')
  const add = async () => { if (text.trim() && (await save({ text }))) setText('') }
  const percent = Math.round((memory.used / memory.limit) * 100)
  return (
    <SettingsGroup
      title={title}
      description={description}
      testID={testID}
      footer={percent >= 80 ? <Text className="px-1 text-xs text-muted-foreground">{t('Zu {percent} % voll. Lösch, was nicht mehr stimmt, sonst passt bald nichts Neues hinein.', { percent })}</Text> : undefined}
    >
      {memory.entries.map((e) => <Entry key={e.id} id={e.id} text={e.text} save={save} />)}
      <SettingRow label={<Input value={text} onChangeText={setText} onSubmitEditing={add} placeholder={placeholder} accessibilityLabel={t('Neuer Eintrag')} />}>
        <Button variant="outline" size="sm" onPress={add} disabled={!text.trim()}><Icon as={Plus} size={14} /><Text>{t('Hinzufügen')}</Text></Button>
      </SettingRow>
    </SettingsGroup>
  )
}

export function MemorySection() {
  const [memory, setMemory] = useState<MemoryView | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { loadMemory().then(setMemory, (e) => setError(String(e?.message || e))) }, [])
  const change = async (c: MemoryChange) => {
    try {
      setMemory(await changeMemory(c))
      return true
    } catch (e) {
      toast(t('Nicht gespeichert: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error')
      return false
    }
  }
  if (error) return <Text className="text-sm text-muted-foreground">{t('Gedächtnis nicht geladen: {error}', { error })}</Text>
  if (!memory) return <Text className="text-sm text-muted-foreground">{t('Lädt …')}</Text>
  return (
    <>
      {LISTS.map(({ list, title, description, placeholder }) => (
        <List key={list} title={t(title)} description={t(description)} placeholder={t(placeholder)} memory={memory[list]} save={(c) => change({ list, ...c })} testID={`memory-${list}`} />
      ))}
      <Text className="px-1 text-xs text-muted-foreground">{t('Dein Assistent ergänzt das von selbst, wenn du ihm etwas Bleibendes sagst. Änderungen gelten ab dem nächsten Chat.')}</Text>
    </>
  )
}

// Settings → Projects & labels (ADR 0038). Projects are Hermes Projects (name and folder; archived in Hermes),
// labels belong to one project: a name, a colour from the theme's label palette, and optionally a Hermes profile
// (a bot the main assistant hands the card to).
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { AlertTriangle, Archive, Bot, FolderOutput, Plus, Trash2 } from 'lucide-react-native'
import { DEFAULT_PROJECT, LABEL_COLORS, type Label, type LabelColor, type Project } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { ProjectPick } from '@/components/places/ProjectPick'
import { SettingRow, SettingsGroup } from './parts'
import { archiveProject, createLabel, createProject, deleteLabel, joinProject, renameProject, setPrefs, splitProject, toast, updateLabel, useStore } from '@/lib/store'
import { LABEL_COLOR_NAME, LABEL_DOT, shortPath, useProjectLabels } from '@/lib/places'
import { confirm } from '@/lib/confirm'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'

const fail = (err: unknown) => { toast(err instanceof Error ? err.message : String(err), 'error'); return null }

/** A text field that saves on Enter or when it loses focus, and goes back to the saved value on Escape. */
function SaveInput({ value, onSave, placeholder, testID, className }: { value: string; onSave: (v: string) => Promise<unknown>; placeholder?: string; testID?: string; className?: string }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const save = () => { const v = text.trim(); if (v && v !== value) onSave(v).catch((e) => { fail(e); setText(value) }); else setText(value) }
  return (
    <Input
      value={text}
      onChangeText={setText}
      onSubmitEditing={save}
      onBlur={save}
      onKeyPress={(e) => { if ((e.nativeEvent as { key?: string }).key === 'Escape') setText(value) }}
      placeholder={placeholder}
      maxLength={60}
      testID={testID}
      className={cn('min-h-9', className)}
    />
  )
}

function ColorPicker({ value, onChange, testID }: { value: LabelColor; onChange: (c: LabelColor) => void; testID?: string }) {
  return (
    <View className="flex-row flex-wrap items-center gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={t('Farbe')} testID={testID}>
      {LABEL_COLORS.map((c) => (
        <Pressable
          key={c}
          onPress={() => onChange(c)}
          accessibilityRole="radio"
          aria-checked={value === c}
          accessibilityLabel={t(LABEL_COLOR_NAME[c])}
          hitSlop={D ? 2 : 6}
          className={cn('items-center justify-center rounded-full border-2', D ? 'h-6 w-6' : 'h-8 w-8', value === c ? 'border-foreground/60' : 'border-transparent')}
        >
          <View className={cn('rounded-full', D ? 'h-4 w-4' : 'h-5 w-5', LABEL_DOT[c])} />
        </Pressable>
      ))}
    </View>
  )
}

/** Which bot (Hermes profile) takes a card with this label; "none" keeps it with the main assistant. */
function BotPicker({ value, profiles, onChange, testID }: { value: string | null; profiles: string[]; onChange: (p: string | null) => void; testID?: string }) {
  const options = [...profiles, ...(value && !profiles.includes(value) ? [value] : [])]
  const chip = (p: string | null) => {
    const on = value === p
    return (
      <Pressable key={p ?? 'none'} onPress={() => onChange(p)} accessibilityRole="radio" aria-checked={on} accessibilityLabel={p ?? t('Kein Bot')} testID={`${testID}-${p ?? 'none'}`}
        className={cn('flex-row items-center gap-1 rounded-full border px-2.5', D ? 'h-7' : 'h-8', on ? 'border-primary bg-primary/10' : 'border-border')}>
        {p && <Icon as={Bot} size={12} tone={on ? 'primary' : 'muted-foreground'} />}
        <Text className={cn('text-xs', on ? 'font-medium text-primary' : 'text-muted-foreground')}>{p ?? t('Kein Bot')}</Text>
      </Pressable>
    )
  }
  return <View className="flex-row flex-wrap items-center gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={t('Bot')} testID={testID}>{chip(null)}{options.map(chip)}</View>
}

function LabelRow({ label, profiles }: { label: Label; profiles: string[] }) {
  const remove = async () => {
    if (!(await confirm(t('Label löschen?'), t('„{name}“ wird von allen Karten entfernt.', { name: label.name }), t('Löschen')))) return
    deleteLabel(label.id).catch(fail)
  }
  return (
    <View className={cn('gap-2.5 px-4', D ? 'py-3' : 'py-3.5')} testID={`label-row-${label.name}`}>
      <View className="flex-row items-center gap-2">
        <View className={cn('h-2.5 w-2.5 rounded-full', LABEL_DOT[label.color])} />
        <SaveInput value={label.name} onSave={(name) => updateLabel(label.id, { name })} testID={`label-name-${label.name}`} className="flex-1" />
        <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={remove} accessibilityLabel={t('Label löschen')} testID={`label-delete-${label.name}`}><Icon as={Trash2} size={D ? 14 : 18} tone="muted-foreground" /></Button>
      </View>
      <ColorPicker value={label.color} onChange={(color) => updateLabel(label.id, { color }).catch(fail)} testID={`label-color-${label.name}`} />
      <BotPicker value={label.profile} profiles={profiles} onChange={(profile) => updateLabel(label.id, { profile }).catch(fail)} testID={`label-bot-${label.name}`} />
    </View>
  )
}

function NewLabel({ project, profiles }: { project: string; profiles: string[] }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<LabelColor>('blue')
  const [profile, setProfile] = useState<string | null>(null)
  const add = async () => {
    if (!name.trim()) return
    if (await createLabel({ project, name: name.trim(), color, profile }).catch(fail)) { setName(''); setProfile(null) }
  }
  return (
    <View className={cn('gap-2.5 px-4', D ? 'py-3' : 'py-3.5')} testID="label-new">
      <View className="flex-row items-center gap-2">
        <Input value={name} onChangeText={setName} onSubmitEditing={add} placeholder={t('Neues Label, z. B. Frontend')} maxLength={40} className="min-h-9 flex-1" testID="label-new-name" />
        <Button size="sm" onPress={add} disabled={!name.trim()} testID="label-new-add"><Icon as={Plus} size={14} tone="primary-foreground" /><Text>{t('Hinzufügen')}</Text></Button>
      </View>
      <ColorPicker value={color} onChange={setColor} testID="label-new-color" />
      <BotPicker value={profile} profiles={profiles} onChange={setProfile} testID="label-new-bot" />
    </View>
  )
}

function NewProject() {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('')
  const add = async () => {
    if (!name.trim()) return
    const r = await createProject(name.trim(), folder.trim() || undefined).catch(fail)
    if (r?.project) { setName(''); setFolder(''); setPrefs({ project: r.project.id }) }
  }
  return (
    <View className={cn('gap-2 px-4', D ? 'py-3' : 'py-3.5')} testID="project-new">
      <Input value={name} onChangeText={setName} placeholder={t('Neues Projekt, z. B. Bunny Zip')} maxLength={60} className="min-h-9" testID="project-new-name" />
      <View className="flex-row items-center gap-2">
        <Input value={folder} onChangeText={setFolder} onSubmitEditing={add} placeholder={t('Ordner (leer: ~/projects/<name>)')} autoCapitalize="none" autoCorrect={false} className="min-h-9 flex-1 font-mono text-xs" testID="project-new-folder" />
        <Button size="sm" onPress={add} disabled={!name.trim()} testID="project-new-add"><Icon as={Plus} size={14} tone="primary-foreground" /><Text>{t('Anlegen')}</Text></Button>
      </View>
    </View>
  )
}

const archive = async ({ id, name }: Project) => {
  if (!(await confirm(t('Projekt archivieren?'), t('„{name}“ wird archiviert. Seine Chats erscheinen danach unter Standard.', { name }), t('Archivieren')))) return
  archiveProject(id).catch(fail)
}

/** A project with its folders. Several repositories that belong together can share one (ADR 0051). */
function ProjectRow({ project: p, others }: { project: Project; others: Project[] }) {
  const [joining, setJoining] = useState(false)
  const folders = p.folders ?? []
  const join = async (id: string) => {
    const other = others.find((o) => o.id === id)!
    if (!(await confirm(t('Projekte zusammenlegen?'), t('„{other}“ wird Teil von „{name}“. Karten, Labels und Ordner ziehen mit um.', { other: other.name, name: p.name }), t('Zusammenlegen')))) return
    if (await joinProject(p.id, id).catch(fail)) { setJoining(false); setPrefs({ project: p.id }) }
  }
  return (
    <View className={cn('gap-1 px-4', D ? 'py-2.5' : 'py-3')} testID={`project-row-${p.name}`}>
      <View className="flex-row items-center gap-2">
        <SaveInput value={p.name} onSave={(name) => renameProject(p.id, name)} testID={`project-name-${p.name}`} className="flex-1" />
        <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => archive(p)} accessibilityLabel={t('Projekt archivieren')} testID={`project-archive-${p.name}`}><Icon as={Archive} size={D ? 14 : 18} tone="muted-foreground" /></Button>
      </View>
      {folders.length > 1
        ? folders.map((f) => (
            <View key={f} className="flex-row items-center gap-2">
              <Text selectable className="min-w-0 flex-1 font-mono text-meta text-muted-foreground" numberOfLines={1}>{shortPath(f, 60)}</Text>
              <Button variant="ghost" size={D ? 'icon-sm' : 'icon'} onPress={() => splitProject(p.id, f).catch(fail)} accessibilityLabel={t('Eigenes Projekt aus {name} machen', { name: f.split('/').pop()! })} testID={`project-split-${f.split('/').pop()}`} {...({ dataSet: { tip: t('Eigenes Projekt daraus machen') } } as object)}><Icon as={FolderOutput} size={D ? 14 : 18} tone="muted-foreground" /></Button>
            </View>
          ))
        : !!p.folder && <Text selectable className="font-mono text-meta text-muted-foreground" numberOfLines={1}>{p.folder}</Text>}
      {!!p.folders && others.length > 0 && (
        <Button variant="ghost" size="sm" className="-ml-2 self-start" onPress={() => setJoining(!joining)} aria-expanded={joining} testID={`project-join-${p.name}`}>
          <Icon as={Plus} size={14} tone="muted-foreground" /><Text className="text-muted-foreground">{t('Anderes Projekt dazunehmen')}</Text>
        </Button>
      )}
      {joining && <ProjectPick projects={others} onChange={join} testID="join" />}
    </View>
  )
}

export function ProjectsSection() {
  const places = useStore((s) => s.places)
  const project = useStore((s) => s.project)
  const labels = useProjectLabels()
  if (!places) return <Text className="text-sm text-muted-foreground">{t('Dieses Backend kennt noch keine Projekte und Labels. Aktualisiere Agentbox.')}</Text>
  const current = places.projects.find((p) => p.id === project) || places.projects[0]
  const handoff = places.handoff
  return (
    <>
      <SettingsGroup title={t('Projekte')} description={t('Jedes Projekt hat sein eigenes Board und einen Ordner, in dem seine Chats laufen. Repos, die zusammengehören, können ein Projekt sein. Alle Projekte teilen sich deinen Assistenten mit seiner Soul und Memory.')} testID="projects-group">
        {places.projects.map((p) => p.id === DEFAULT_PROJECT
          ? <SettingRow key={p.id} label={t('Standard')} description={t('Alle Chats ohne Projekt')} testID="project-row-default" />
          : <ProjectRow key={p.id} project={p} others={places.projects.filter((o) => o.id !== DEFAULT_PROJECT && o.id !== p.id)} />)}
        <NewProject />
      </SettingsGroup>

      <SettingsGroup title={t('Labels')} description={t('Ein Label pro Karte, um innerhalb eines Projekts zu trennen. Mit einem Bot liest dein Assistent die Karte zuerst und gibt sie dann mit mehr Kontext an diesen Bot (Profil mit eigener Soul und eigenen Skills) ab.')} testID="labels-group">
        {places.projects.length > 1 && (
          <SettingRow label={t('Projekt')} stack="always">
            <ProjectPick projects={places.projects} value={current} onChange={(id) => setPrefs({ project: id })} />
          </SettingRow>
        )}
        {labels.map((l) => <LabelRow key={l.id} label={l} profiles={places.profiles} />)}
        <NewLabel project={current.id} profiles={places.profiles} />
      </SettingsGroup>
      {!places.profiles.length && <Text className="px-1 text-xs text-muted-foreground">{t('Noch keine Bots: lege unter Einstellungen → Agents ein Profil an, dann kannst du es hier einem Label zuordnen.')}</Text>}
      {(handoff.status === 'error' || handoff.status === 'other-backend') && (
        <Notice tone="warning" icon={AlertTriangle} title={t('Bots bekommen noch keine Karten')} testID="handoff-warning">
          <Text className="text-xs text-muted-foreground">
            {handoff.status === 'other-backend'
              ? t('In der Konfiguration ist delegation.backend „{backend}“ gesetzt. Für Labels mit Bot muss es agentbox-labels sein.', { backend: handoff.backend || '' })
              : handoff.error || ''}
          </Text>
        </Notice>
      )}
    </>
  )
}

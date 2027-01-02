import { usePresentation } from '@/components/ui/presentation'
import { stopReading } from '@/lib/read-aloud'
import { suspendReading } from '@/lib/speech-audio'
import { Button } from './ui/button'
import { useEffect, useInsertionEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, TextInput, View } from 'react-native'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { fileUpload } from '@/lib/upload'
import { useVoiceRecorder } from '@/lib/recorder'
import { joinWords, useDictation } from '@/lib/dictation'
import { transcribe, useHermesDictation } from '@/lib/hermes-dictation'
import { ArrowUp, AudioLines, Camera, FileUp, ImagePlus, Mic, Paperclip, RotateCcw, Square, X } from 'lucide-react-native'
import { useColorScheme } from 'nativewind'
import { MAX_FILE_BYTES, MAX_FILES, type OutgoingMessage, type Upload } from '@shared/types'
import { formatBytes } from '@shared/file-refs'
import { pickFiles } from '@/lib/attach'
import { imageUpload } from '@/lib/image-upload'
import type { Attached, PickedFile } from '@/lib/attachments'
import { fileIcon } from './files/FileChip'
import { BottomSheet, useAfterSheet } from './ui/bottom-sheet'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { THEME } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { carOffline, toast, useCarOffline, useStore } from '@/lib/store'
import { isWebDesktop, useComposerKeys, useFollowText } from '@/lib/web-input'
import { useChatText } from '@/lib/chat-size'
import { CameraCapture } from './CameraCapture'
import { withSystemUi } from '@/lib/busy'
import { PermissionNotice } from './PermissionNotice'
import { useSlashMenu } from './SlashMenu'
import type { PermissionKind } from '@/lib/permissions'
import { shadow } from '@/lib/shadow'
import { PHONE_EDGE } from '@/components/ui/page'
import { composerId, draftText, dropComposer, reportComposer, setDraft } from '@/lib/unsent'

/** The composer's own side margin: a phone's edge (PHONE_EDGE, 14), 12 with a mouse (pages line it up with PAGE_PAD by the rest). */
export const COMPOSER_PAD_X = isWebDesktop ? 12 : PHONE_EDGE

export type Picked = { uri: string; upload: Upload }

/** null: the camera is not allowed. The photo library needs no permission, the system's picker hands over only what was chosen. */
export async function pickImage(source: 'library' | 'camera'): Promise<Picked[] | null> {
  const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true }
  if (!perm.granted) return null
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.75, allowsMultipleSelection: source === 'library', selectionLimit: 4 }
  const r = await withSystemUi(() => (source === 'camera' ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts)))
  if (r.canceled) return []
  return r.assets.filter((a) => a.base64).map((a) => ({ uri: a.uri, upload: imageUpload(a.fileName, a.mimeType, a.base64!) }))
}

export { fileUpload }

// Round buttons: 48 dp touch targets on phones, 28 px inside the desktop prompt box (the web UI's icon-sm).
const BTN = isWebDesktop ? 'h-7 w-7' : 'h-12 w-12'

// RN-web gives a multiline field two rows; one row, growing with the text (field-sizing in PlatformShell.web.tsx).
const WEB_ROWS = Platform.OS === 'web' ? ({ rows: 1 } as object) : {}
// Set once the device's recognizer ended without a word (macOS with Dictation off): every composer
// then uses Hermes right away instead of trying it again.
let recognizerFailed = false

/**
 * Text, images (gallery / camera), files (PDF, Office, text …), voice message, send — or stop while
 * Hermes works and the field is empty. Sits above the keyboard (the screen uses KeyboardAvoider);
 * touch targets are 48 dp.
 */
export function Composer({ onSend, running, onStop, initial, placeholder, autoFocus, draftKey, onText, newChat, textOnly, commandsOf }: {
  newChat?: { draft: boolean; setLocked: (locked: boolean) => void }
  onSend: (msg: OutgoingMessage) => Promise<unknown>
  running?: boolean
  onStop?: () => void
  initial?: { text?: string; images?: Picked[] }
  placeholder?: string
  autoFocus?: boolean
  /** Keeps unsent text under this key (the chat id). */
  draftKey?: string
  /** What the field says, for what is offered around it. */
  onText?: (text: string) => void
  /** Without attachments and voice: what another box gets is text. */
  textOnly?: boolean
  /** The chat whose skills and commands "/" lists. */
  commandsOf?: string
}) {
  const chat = useChatText()
  // Unsent text per chat survives closing and reopening it, and a reload for a new UI build (lib/unsent).
  const [text, setTextState] = useState(initial?.text || (draftKey ? draftText(draftKey) : '') || '')
  const setText = (v: string) => { setTextState(v); if (draftKey) setDraft(draftKey, v) }
  const latestText = useRef(text)
  latestText.current = text
  const box = useRef<ComponentRef<typeof View>>(null)
  // A refused microphone / camera: a notice with the way to the settings instead of a silent failure.
  const [blocked, setBlocked] = useState<PermissionKind | null>(null)
  const [camera, setCamera] = useState(false)
  const [images, setImages] = useState<Picked[]>(initial?.images || [])
  const [files, setFiles] = useState<PickedFile[]>([])
  // Phones: "attach" asks photo or file (a sheet); the desktop opens one file dialog for both.
  const [attachSheet, setAttachSheet] = useState(false)
  const layout = usePresentation()
  const offline = useCarOffline()
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const beforeTake = useRef('')
  const retry = useRef<AbortController | null>(null)
  const [failedTake, setFailedTake] = useState<Upload | null>(null)
  const [starting, setStarting] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [overflow, setOverflow] = useState(false)
  useEffect(() => () => retry.current?.abort(), [])
  const { afterSheet, onDismiss } = useAfterSheet()
  const [busy, setBusy] = useState(false)
  // Phones: the picker is open or its photos are still being read (seconds for large ones), shown as a tile.
  const [picking, setPicking] = useState(false)
  const whilePicking = async (run: () => Promise<void>) => {
    setPicking(Platform.OS !== 'web')
    try { await run() } finally { setPicking(false) }
  }
  const rec = useVoiceRecorder()
  // A slow status check or a disconnected gateway must never switch a recording to the device.
  const dictationMode = useStore((state) => !state.preferHostDictation ? 'auto'
    : state.gateway && state.transcription !== false ? 'host' : 'unavailable')
  const dictation = useDictation()
  const [canDictate, setCanDictate] = useState(dictation.available && !recognizerFailed)
  // Otherwise Hermes' own speech to text fills the field (lib/hermes-dictation.ts).
  const live = useHermesDictation(rec, !!newChat)
  const listening = dictation.listening || live.phase === 'listening'
  const processing = finishing || live.phase === 'finishing'
  const capturing = starting || listening || processing
  useEffect(() => {
    if (!capturing) return
    stopReading()
    return suspendReading()
  }, [capturing])
  const locked = !!newChat && (capturing || busy || !!failedTake)
  const lockOptions = newChat?.setLocked
  useEffect(() => lockOptions?.(locked), [lockOptions, locked])
  useEffect(() => {
    if (!newChat || !input.current) return
    const field = input.current as unknown as HTMLTextAreaElement
    setOverflow(field.scrollHeight > field.clientHeight)
    if (document.activeElement !== field) field.scrollTop = field.scrollHeight
  }, [text, listening, processing, !!newChat, chat.fontSize])
  // A voice message on its way: transcribed by Hermes and sent (one request; the backend transcribes
  // before it submits). failed: kept with "send again" instead of being lost.
  const [voice, setVoice] = useState<{ phase: 'sending' | 'failed'; upload: Upload; secs: number; since: number; error?: string } | null>(null)
  const { colorScheme } = useColorScheme()
  const c = THEME[colorScheme === 'dark' ? 'dark' : 'light']
  useEffect(() => { if (initial?.text) setText(initial.text); if (initial?.images?.length) setImages(initial.images) }, [initial])
  useEffect(() => onText?.(text), [text])
  // What a reload would lose: a new UI build does not reload by itself while this holds anything else
  // than keyed text, and asks first (lib/unsent).
  const [unsentId] = useState(composerId)
  useEffect(() => { reportComposer(unsentId, { text, keyed: !!draftKey, other: images.length > 0 || files.length > 0 || !!voice || listening || locked }) }, [unsentId, text, draftKey, images.length, files.length, voice, listening, locked])
  // An insertion effect: its cleanup runs on unmount only, not while the composer's tab is hidden (<Activity>,
  // components/ui/page.tsx), so a hidden Chat tab still counts as unsent.
  useInsertionEffect(() => () => dropComposer(unsentId), [unsentId])

  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
  // onSend resolves to false when the message was not delivered (the caller already said why), to 'attachments' when
  // only its text was used. What was written or attached meanwhile stays: a command can take a while.
  const send = async (audio: Upload | null = null, secs = 0) => {
    if (carOffline()) {
      if (audio && !newChat) setVoice({ phase: 'failed', upload: audio, secs, since: Date.now(), error: t('Offline') })
      return false
    }
    if (busy || picking || (locked && !audio) || (!text.trim() && !images.length && !files.length && !audio)) return
    // Sending mid-sentence: what is in the field goes; the recognizer must not refill it afterwards.
    dictation.cancel()
    live.cancel()
    haptic('success')
    setBusy(true)
    if (audio && !newChat) setVoice({ phase: 'sending', upload: audio, secs, since: Date.now() })
    try {
      const result = await onSend({ text: (newChat && audio ? beforeTake.current : text).trim(), images: images.map((i) => i.upload), audio, ...(files.length ? { files: files.map((f) => f.upload) } : {}) })
      if (result === false) { if (audio && !newChat) setVoice({ phase: 'failed', upload: audio, secs, since: Date.now() }); return }
      if (latestText.current === text) setText('')
      if (result !== 'attachments') {
        setImages((now) => now.filter((image) => !images.includes(image)))
        setFiles((now) => now.filter((file) => !files.includes(file)))
      }
      setVoice(null)
      return true
    } catch (e) {
      toast(`${t('Nachricht nicht zugestellt')}: ${errText(e)}`, 'error')
      if (audio && !newChat) setVoice({ phase: 'failed', upload: audio, secs, since: Date.now(), error: errText(e) })
    } finally { setBusy(false) }
  }

  // Hermes dictation: live text where the recording can be read while it runs (web, desktop), else at the
  // end. A take Hermes cannot transcribe is not lost: it goes as a voice message.
  const toggleLive = async () => {
    if (live.phase === 'finishing') return
    if (live.phase !== 'listening') beforeTake.current = text
    const before = newChat ? beforeTake.current.trimEnd() : text.trimEnd()
    const onText = (spoken: string) => setText(joinWords(before, spoken))
    if (live.phase === 'listening') {
      haptic('select')
      const secs = Math.round(rec.millis / 1000)
      let failed: Awaited<ReturnType<typeof live.stop>>
      try { failed = await live.stop(onText) } catch (e) { toast(`${t('Aufnahme fehlgeschlagen')}: ${errText(e)}`, 'error'); return }
      if (failed && newChat) { setFailedTake(failed.audio); return }
      if (failed) {
        const notice = () => toast(`${t('Transkription nicht verfügbar, als Sprachnachricht gesendet')}: ${errText(failed.error)}`, 'error')
        if (!layout.voiceFirst) notice()
        if (await send(failed.audio, secs) && layout.voiceFirst) notice()
      }
      return
    }
    try {
      if ((await live.start(onText)) === 'denied') { setBlocked('microphone'); return }
    } catch (e) {
      toast(`${t('Mikrofon nicht verfügbar: {err}', { err: errText(e) })}`, 'error')
      return
    }
    setBlocked(null)
    haptic('warning')
  }

  // Dictation continues the text in the field; the field is read-only while it listens.
  const stoppedByUser = useRef(false)
  const toggleDictation = async () => {
    if (dictation.listening) { if (newChat) setFinishing(true); haptic('select'); stoppedByUser.current = true; dictation.stop(); return }
    stoppedByUser.current = false
    const before = text.trimEnd()
    const startedAt = Date.now()
    let heard = false
    const onText = (spoken: string) => { heard ||= !!spoken; setText(joinWords(before, spoken)) }
    const onEnd = (error?: string) => {
      if (newChat) setFinishing(false)
      if (heard) { if (error && error !== 'aborted' && error !== 'no-speech') toast(`${t('Diktat beendet')}: ${error}`, 'error'); return }
      if (stoppedByUser.current) return
      // A long silence: nothing was said.
      if (Date.now() - startedAt > 3000 && (!error || error === 'no-speech')) { toast(t('Nichts gehört – Mikrofon prüfen'), 'error'); return }
      // Ended by itself right away without a word: the recognizer is not usable here (service refused,
      // offline, language missing; on a Mac with Dictation off the WebView ends without any error).
      // WebKit may call that "aborted". From now on Hermes transcribes, starting with this take.
      recognizerFailed = true
      setCanDictate(false)
      setStarting(true)
      toggleLive().finally(() => setStarting(false))
    }
    try {
      if ((await dictation.start(onText, onEnd)) === 'denied') { setBlocked('microphone'); return }
    } catch (e) {
      toast(`${t('Mikrofon nicht verfügbar: {err}', { err: errText(e) })}`, 'error')
      return
    }
    setBlocked(null)
    haptic('warning')
  }

  const toggleMic = async () => {
    if (starting || processing) return
    stopReading()
    if (!listening && dictationMode === 'unavailable') {
      toast(t('Diktat über die Agentbox ist nicht verfügbar. Prüfe die Einstellungen unter Allgemein.'), 'error')
      return
    }
    if (!listening) setStarting(true)
    // A preference change must never redirect Stop to a different recorder.
    const useDevice = dictation.listening || (!listening && (canDictate || dictation.onDevice) && dictationMode === 'auto')
    try { await (useDevice ? toggleDictation() : toggleLive()) }
    finally { setStarting(false) }
  }
  const retryTake = async () => {
    if (!failedTake || processing) return
    const controller = new AbortController()
    retry.current = controller
    setFinishing(true)
    try {
      const result = await transcribe(failedTake, controller.signal)
      if (controller.signal.aborted) return
      setText(joinWords(beforeTake.current.trimEnd(), result))
      setFailedTake(null)
    } catch {
      if (!controller.signal.aborted) toast(t('Transkription fehlgeschlagen'), 'error')
    } finally { setFinishing(false) }
  }

  // Picked, pasted or dropped: images as thumbnails, other files as chips; too large ones are named.
  const addAttached = (a: Attached) => {
    if (locked) return
    if (a.images.length) setImages((x) => [...x, ...a.images].slice(0, 6))
    if (a.files.length) {
      if (files.length + a.files.length > MAX_FILES) toast(t('Höchstens {n} Dateien pro Nachricht', { n: MAX_FILES }), 'error')
      setFiles((x) => [...x, ...a.files].slice(0, MAX_FILES))
    }
    if (a.refused.length) toast(t('{name} ist größer als {max} und wurde nicht angehängt', { name: a.refused.join(', '), max: formatBytes(MAX_FILE_BYTES) }), 'error')
  }
  const attachRead = async (read: Promise<Attached>) => {
    try { addAttached(await read) } catch (e) { toast(`${t('Datei nicht verfügbar')}: ${errText(e)}`, 'error') }
  }
  const attachFiles = () => whilePicking(() => attachRead(pickFiles()))
  const addPhotos = (source: 'library' | 'camera') => whilePicking(async () => {
    try {
      const p = await pickImage(source)
      if (!p) setBlocked('camera')
      else if (p.length) setImages((x) => [...x, ...p].slice(0, 6))
    } catch (e) { toast(`${t('Bild nicht verfügbar')}: ${errText(e)}`, 'error') }
  })

  // Desktop: Enter sends (Shift+Enter: new line), files by paste or drop onto the composer.
  const slash = useSlashMenu(listening ? undefined : commandsOf, text, setText)
  useComposerKeys(box, { onMenuKey: slash.onKey, onSend: newChat ? undefined : () => send(), onAttach: textOnly ? () => {} : attachRead })
  useFollowText(box, listening, text)

  const canSend = !!text.trim() || images.length > 0 || files.length > 0
  const round = cn('items-center justify-center rounded-full', BTN)
  const ghost = 'active:bg-accent web:transition-colors web:hover:bg-muted'
  const iconSize = isWebDesktop ? 16 : 20

  const attach = !textOnly && (
    <Pressable accessibilityRole="button" disabled={listening || locked} onPress={() => (isWebDesktop ? attachFiles() : setAttachSheet(true))} className={cn(round, ghost)} accessibilityLabel={t('Anhängen')} {...(isWebDesktop ? ({ dataSet: { tip: t('Dateien oder Bilder anhängen') } } as object) : {})}>
      <Icon as={Paperclip} size={iconSize} tone="muted-foreground" />
    </Pressable>
  )
  const sheetRow = (icon: typeof Paperclip, label: string, onPress: () => void) => (
    <Pressable onPress={() => { setAttachSheet(false); afterSheet(onPress) }} className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 active:bg-accent" accessibilityRole="button">
      <Icon as={icon} size={20} tone="muted-foreground" />
      <Text className="flex-1 text-touch">{label}</Text>
    </Pressable>
  )
  const attachChoice = !isWebDesktop && (
    <BottomSheet open={attachSheet} onClose={() => setAttachSheet(false)} onDismiss={onDismiss}>
      <Text className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('Anhängen')}</Text>
      {sheetRow(ImagePlus, t('Foto oder Bild'), () => addPhotos('library'))}
      {sheetRow(FileUp, t('Datei (PDF, Dokument …)'), attachFiles)}
    </BottomSheet>
  )
  const camera_ = !textOnly && (
    <Pressable accessibilityRole="button"
      disabled={listening || locked}
      // Desktop / web: the live camera preview; phones: the system camera.
      onPress={() => (Platform.OS === 'web' ? setCamera(true) : addPhotos('camera'))}
      className={cn(round, ghost)}
      accessibilityLabel={t('Foto aufnehmen')}
    >
      <Icon as={Camera} size={iconSize} tone="muted-foreground" />
    </Pressable>
  )
  // A filled round button: the whole 28 px button on the desktop; on phones a 36 px disc inside the 48 dp target.
  const filled = (bg: string, child: ReactNode) => (isWebDesktop ? child : <View className={cn('h-9 w-9 items-center justify-center rounded-full', bg)}>{child}</View>)
  const fill = (bg: string) => (isWebDesktop ? bg : '')
  const actions = (
    <>
      {!textOnly && <Pressable accessibilityRole="button"
        onPress={toggleMic}
        disabled={starting || processing || voice?.phase === 'sending'}
        className={cn(round, listening ? fill('bg-destructive') : ghost, voice?.phase === 'sending' && 'opacity-40')}
        accessibilityLabel={listening ? t('Diktat beenden') : t('Diktieren')}
        {...(isWebDesktop ? ({ dataSet: { tip: listening ? t('Diktat beenden') : t('Diktieren') } } as object) : {})}
      >
        {live.phase === 'finishing'
          ? <ActivityIndicator size="small" color={c['muted-foreground']} />
          : listening
            ? filled('bg-destructive', <Icon as={Square} size={12} color="#fff" fill="#fff" />)
            : <Icon as={Mic} size={iconSize} tone="muted-foreground" />}
      </Pressable>}
      {running && !canSend && !listening ? (
        <Pressable accessibilityRole="button" disabled={offline} onPress={() => { haptic('warning'); onStop?.() }} className={cn(round, fill('bg-foreground'))} accessibilityLabel={t('Stopp')}>
          {filled('bg-foreground', <Icon as={Square} size={12} color={c.background} fill={c.background} />)}
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" disabled={!canSend || busy || picking || offline} onPress={() => send()} className={cn(round, fill('bg-primary'), 'web:transition-opacity', (!canSend || busy || picking || offline) && 'opacity-40')} accessibilityLabel={t('Senden')}>
          {filled('bg-primary', busy ? <ActivityIndicator size="small" color="#fff" /> : <Icon as={ArrowUp} size={iconSize} tone="primary-foreground" />)}
        </Pressable>
      )}
    </>
  )
  const remove = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" disabled={locked} onPress={onPress} accessibilityLabel={label} className={cn('absolute -right-2 -top-2 items-center justify-center rounded-full bg-foreground', isWebDesktop ? 'h-5 w-5' : 'h-7 w-7')}>
      <Icon as={X} size={isWebDesktop ? 12 : 14} color={c.background} />
    </Pressable>
  )
  const thumbs = (images.length > 0 || files.length > 0 || picking) && (
    <ScrollView horizontal contentContainerClassName="gap-2 pt-2 pr-2">
      {images.map((img, i) => (
        <View key={img.uri}>
          <Image source={{ uri: img.uri }} style={{ width: 64, height: 64, borderRadius: 8 }} contentFit="cover" accessibilityLabel={t('Bild')} />
          {remove(t('Bild entfernen'), () => setImages((x) => x.filter((_, j) => j !== i)))}
        </View>
      ))}
      {files.map((f) => (
        // A document: type icon, name, size; as high as an image thumbnail.
        <View key={f.key} {...({ dataSet: { testid: 'composer-file' } } as object)}>
          <View className="h-16 w-56 flex-row items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-md border border-border/60 bg-card"><Icon as={fileIcon(f.upload.name || '')} size={18} tone="muted-foreground" /></View>
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-medium" numberOfLines={1}>{f.upload.name}</Text>
              <Text className="text-xs text-muted-foreground" numberOfLines={1}>{formatBytes(f.size)}</Text>
            </View>
          </View>
          {remove(t('Datei {name} entfernen', { name: f.upload.name || '' }), () => setFiles((x) => x.filter((y) => y.key !== f.key)))}
        </View>
      ))}
      {picking && (
        <View className="items-center justify-center rounded-lg bg-muted" style={{ width: 64, height: 64 }} accessibilityRole="progressbar" accessibilityLabel={t('Lädt …')}>
          <ActivityIndicator size="small" color={c['muted-foreground']} />
        </View>
      )}
    </ScrollView>
  )
  const voiceRow = voice && <VoiceProgress voice={voice} onRetry={() => send(voice.upload, voice.secs)} onDiscard={() => setVoice(null)} />

  if (newChat) {
    const recording = listening && !processing
    const primary = !canSend || recording
    const status = processing ? t('Wird transkribiert …') : recording ? t('Aufnahme läuft') : overflow ? t('Nachricht · zum Lesen scrollen') : t('Nachricht')
    return (
      <View ref={box} className="gap-3">
        {blocked && <PermissionNotice kind={blocked} onClose={() => setBlocked(null)} />}
        <CameraCapture open={camera} onClose={() => setCamera(false)} onPhoto={(photo) => setImages((images) => [...images, photo].slice(0, 6))} onDenied={() => setBlocked('camera')} />
        {attachChoice}
        {thumbs && <View pointerEvents={locked ? 'none' : 'auto'}>{thumbs}</View>}
        <View className="h-48 flex-row items-center gap-2 rounded-xl border border-input bg-card pl-5 pr-2" {...({ dataSet: { hkBox: '' } } as object)}>
          <View className="min-w-0 flex-1 gap-2">
            <Text accessibilityLiveRegion="polite" className="text-xs font-semibold text-muted-foreground">{status}</Text>
            <TextInput ref={input} value={text} onChangeText={setText} editable={!locked} multiline accessibilityLabel={t('Nachricht')}
              style={{ ...chat, height: chat.lineHeight * 4 }} className="bg-transparent p-0 text-foreground web:font-sans" placeholder={placeholder} placeholderTextColor={c['muted-foreground']} />
          </View>
          <View className="gap-2">{attach}{camera_}</View>
        </View>
        {failedTake ? <>
          <Text accessibilityRole="alert">{processing ? status : t('Transkription fehlgeschlagen')}</Text>
          <Button disabled={busy || processing || offline} onPress={retryTake}><Text>{t('Erneut versuchen')}</Text></Button>
          <Button variant="outline" disabled={busy || processing || offline} onPress={() => send(failedTake)}><Text>{newChat.draft ? t('Als Entwurf speichern') : t('Als Sprachnachricht senden')}</Text></Button>
          <Button variant="ghost" disabled={busy || processing} onPress={() => { setText(beforeTake.current); setFailedTake(null) }}><Text>{t('Verwerfen@@aufnahme')}</Text></Button>
        </> : <>
          <Button className="h-24 gap-3" variant={recording ? 'destructive' : primary ? 'default' : 'outline'} disabled={busy || starting || processing} onPress={toggleMic}>
            <Icon as={recording ? Square : Mic} size={26} tone={recording ? 'destructive' : primary ? 'primary-foreground' : 'foreground'} />
            <Text className="text-2xl font-semibold">{processing ? t('Wird transkribiert …') : recording ? t('Diktat beenden') : t('Diktieren')}</Text>
          </Button>
          <Button className="h-24 gap-3" variant={canSend && !locked ? 'default' : 'secondary'} disabled={!canSend || locked || offline} onPress={() => send()}>
            <Icon as={ArrowUp} size={26} tone={canSend && !locked ? 'primary-foreground' : 'muted-foreground'} />
            <Text className="text-2xl font-semibold">{newChat.draft ? t('Entwurf erstellen') : t('Senden')}</Text>
          </Button>
        </>}
      </View>
    )
  }

  // Desktop: the web UI's prompt box (field and actions in one bordered box, ring on focus, hint below).
  if (layout.compact) {
    return (
      <View ref={box} className="gap-1.5 px-3 pb-2 pt-2">
        {slash.menu}
        {blocked && <PermissionNotice kind={blocked} onClose={() => setBlocked(null)} />}
        <CameraCapture open={camera} onClose={() => setCamera(false)} onPhoto={(p) => setImages((x) => [...x, p].slice(0, 6))} onDenied={() => setBlocked('camera')} />
        <View {...({ dataSet: { hkBox: '' } } as object)} className="gap-1 rounded-xl border border-input bg-card p-2" style={shadow('xs', c === THEME.dark)}>
          {thumbs}
          {voiceRow}
          <TextInput
            value={text}
            onChangeText={setText}
            editable={!listening && live.phase !== 'finishing'}
            placeholder={listening ? t('Sprich jetzt …') : placeholder || t('Antworten …')}
            placeholderTextColor={c['muted-foreground']}
            multiline
            {...WEB_ROWS}
            {...slash.field}
            autoFocus={autoFocus}
            className="max-h-60 min-h-10 bg-transparent px-1.5 py-1.5 text-foreground web:font-sans"
            style={chat}
          />
          <View className="flex-row items-center gap-0.5">
            {attach}
            {camera_}
            <View className="flex-1" />
            {actions}
          </View>
        </View>
        <Text className="px-1 text-meta text-muted-foreground">{textOnly ? t('↵ senden · ⇧↵ neue Zeile') : t('↵ senden · ⇧↵ neue Zeile · Dateien und Bilder per Einfügen oder Drag & Drop')}</Text>
      </View>
    )
  }
  // Phones: one pill like the web UI on touch screens (attach · field · camera / microphone / send).
  return (
    <View ref={box} className="gap-2 border-t border-border bg-background py-3" style={PHONE_PAD}>
      {blocked && <PermissionNotice kind={blocked} onClose={() => setBlocked(null)} />}
      <CameraCapture open={camera} onClose={() => setCamera(false)} onPhoto={(p) => setImages((x) => [...x, p].slice(0, 6))} onDenied={() => setBlocked('camera')} />
      {attachChoice}
      {slash.menu}
      {thumbs}
      {voiceRow}
      <View {...({ dataSet: { hkBox: '' } } as object)} className={cn('flex-row items-end rounded-[25px] border border-input bg-card', layout.composerGap)}>
        {attach}
        <TextInput
          value={text}
          onChangeText={setText}
          editable={!listening && live.phase !== 'finishing'}
          placeholder={listening ? t('Sprich jetzt …') : placeholder || t('Antworten …')}
          placeholderTextColor={c['muted-foreground']}
          multiline
          {...WEB_ROWS}
          {...slash.field}
          autoFocus={autoFocus && layout.autoFocus}
          className={cn('max-h-40 min-h-12 flex-1 py-3 text-foreground web:font-sans', textOnly && 'pl-4')}
          style={layout.voiceFirst ? chat : { fontSize: chat.fontSize }}
          textAlignVertical="center"
        />
        {!canSend && camera_}
        {actions}
      </View>
    </View>
  )
}
const PHONE_PAD = { paddingHorizontal: COMPOSER_PAD_X }
const mmss = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`

/**
 * A voice message on its way. Hermes' speech-to-text reports no progress, so the bar is indeterminate
 * and the seconds count up; the recording's length says roughly how long it will take.
 * Failed: the take is kept, with "send again" and "discard".
 */
function VoiceProgress({ voice, onRetry, onDiscard }: { voice: { phase: 'sending' | 'failed'; secs: number; since: number; error?: string }; onRetry: () => void; onDiscard: () => void }) {
  const offline = useCarOffline()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (voice.phase !== 'sending') return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [voice.phase])
  const waited = Math.max(0, Math.floor((now - voice.since) / 1000))
  if (voice.phase === 'failed') {
    return (
      <View className={cn('flex-row items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3', isWebDesktop ? 'min-h-10' : 'min-h-12 rounded-2xl')} accessibilityRole="alert">
        <Icon as={AudioLines} size={16} tone="destructive" />
        <Text className="flex-1 text-sm text-destructive" numberOfLines={2}>{t('Sprachnachricht ({len}) nicht gesendet', { len: mmss(voice.secs) })}{voice.error ? ` – ${voice.error}` : ''}</Text>
        <Pressable accessibilityRole="button" disabled={offline} onPress={onRetry} className="h-10 flex-row items-center gap-1 px-2" accessibilityLabel={t('Erneut senden')}><Icon as={RotateCcw} size={14} /><Text className="text-sm">{t('Erneut senden')}</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={onDiscard} className="h-10 justify-center px-2"><Text className="text-sm text-muted-foreground">{t('Verwerfen')}</Text></Pressable>
      </View>
    )
  }
  return (
    <View className={cn('gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-2', !isWebDesktop && 'rounded-2xl')} accessibilityRole="progressbar" accessibilityLabel={t('Sprachnachricht wird transkribiert …')} {...({ dataSet: { testid: 'voice-progress' } } as object)}>
      <View className="flex-row items-center gap-2">
        <ActivityIndicator size="small" />
        <Text className="flex-1 text-sm" numberOfLines={1}>{t('Sprachnachricht wird transkribiert …')}</Text>
        <Text className="text-xs tabular-nums text-muted-foreground">{t('Aufnahme {len}', { len: mmss(voice.secs) })} · {mmss(waited)}</Text>
      </View>
      <View className="h-1 overflow-hidden rounded-full bg-border">
        <View className="h-1 w-1/3 rounded-full bg-primary web:animate-[voice-progress_1.4s_ease-in-out_infinite]" style={Platform.OS === 'web' ? undefined : { width: `${20 + ((waited * 13) % 60)}%` }} />
      </View>
    </View>
  )
}

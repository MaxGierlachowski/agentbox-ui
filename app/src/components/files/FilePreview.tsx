// Preview of a file from a chat: a modal on the desktop, full screen on phones. Header with name, path
// (copyable), Download, "Open in system" (desktop app with a local backend) and close (Esc). ⌘S / Ctrl+S
// downloads. What it shows depends on the type (shared/file-refs.ts previewKind):
//
//   image → the image · audio → the player · video, PDF → the platform's viewer (viewers.tsx; on the
//   web and the desktop app pdf.js, with the file card as the fallback when a PDF does not render)
//   Markdown → rendered · CSV/TSV → a table (if it parses) · HTML and SVG → rendered in a sandbox
//   (HtmlView, lib/html-sandbox.ts) with a source toggle · text and code → highlighted source · anything
//   else, or too large → a file card with Download.
//
// From a list (the artifacts, ADR 0044) it steps through that list: previous / next in the header and ← →.
//
// Text comes as JSON from /api/sessions/:id/file/text (first MB); everything else through the
// connection's media path (cached), so it works the same locally and over iroh.
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { AlertTriangle, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, MessageSquareText, X } from 'lucide-react-native'
import type { FileInfo } from '@shared/types'
import { codeLanguage, formatBytes, parseCsv, previewKind, extOf, type FilePreviewKind } from '@shared/file-refs'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button, BUTTON_ICON } from '@/components/ui/button'
import { CodeBlock } from '@/components/CodeBlock'
import { Markdown } from '@/components/Markdown'
import { MediaAudio } from '@/components/Media'
import { api } from '@/lib/connection'
import { canOpenInSystem, downloadFile, openInSystem, previewSource } from '@/lib/files'
import { copyText } from '@/lib/clipboard'
import { useLayer } from '@/lib/nav'
import { toast } from '@/lib/store'
import { clock, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { canShowPdf, canShowVideo, PdfView, VideoView } from './viewers'
import { HtmlView, canRenderHtml } from './HtmlView'
import { Segmented } from '@/components/ui/segmented'
import { assetRefs } from '@/lib/html-sandbox'
import { fileIcon } from './FileChip'

type TextReply = { text?: string; truncated?: boolean; size: number; binary?: boolean }
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace' })
// Highlighting tokenises into nested Text per token: fine for source files, too slow for megabytes.
const HIGHLIGHT_MAX = 200_000

const textUrl = (f: FileInfo) => f.url.replace('/file?', '/file/text?')

function useSource(f: FileInfo, kind: FilePreviewKind) {
  const [state, setState] = useState<{ uri: string | null; error: boolean }>({ uri: null, error: false })
  useEffect(() => {
    let alive = true
    setState({ uri: null, error: false })
    previewSource(f, kind).then((uri) => alive && setState({ uri, error: false }), () => alive && setState({ uri: null, error: true }))
    return () => { alive = false }
  }, [f.url, kind])
  return state
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View className="flex-1 items-center justify-center p-6">{children}</View>
}

function Failed({ text }: { text: string }) {
  return (
    <Centered>
      <Icon as={AlertTriangle} size={22} tone="muted-foreground" />
      <Text className="mt-2 text-center text-sm text-muted-foreground">{text}</Text>
    </Centered>
  )
}

/** The fallback: what the file is, and the way to get it. */
function InfoCard({ f, reason, onDownload }: { f: FileInfo; reason: string; onDownload: () => void }) {
  const local = canOpenInSystem()
  const rows: [string, string][] = [
    [t('Größe'), formatBytes(f.size)],
    [t('Typ'), f.mime || extOf(f.name).toUpperCase()],
    [t('Geändert'), clock(f.mtime)],
  ]
  return (
    <ScrollView contentContainerClassName="flex-grow items-center justify-center p-6">
      <View className="w-full max-w-sm items-center gap-3 rounded-2xl border border-border bg-card p-6">
        <View className="h-14 w-14 items-center justify-center rounded-2xl border border-border/60 bg-muted"><Icon as={fileIcon(f.name)} size={26} tone="muted-foreground" /></View>
        <Text className="text-center text-base font-semibold" numberOfLines={2}>{f.name}</Text>
        <View className="w-full gap-1.5">
          {rows.map(([k, v]) => (
            <View key={k} className="flex-row justify-between gap-4">
              <Text className="text-sm text-muted-foreground">{k}</Text>
              <Text selectable className="shrink text-right text-sm" numberOfLines={1}>{v}</Text>
            </View>
          ))}
        </View>
        <Text className="text-center text-xs text-muted-foreground">{reason}</Text>
        <View className="flex-row flex-wrap justify-center gap-2">
          <Button variant="outline" onPress={onDownload} accessibilityLabel={t('Herunterladen')}>
            <Icon as={Download} size={BUTTON_ICON} /><Text>{t('Herunterladen')}</Text>
          </Button>
          {local && (
            <Button variant="outline" onPress={() => openInSystem(f)} accessibilityLabel={t('Im System öffnen')}>
              <Icon as={ExternalLink} size={BUTTON_ICON} /><Text>{t('Im System öffnen')}</Text>
            </Button>
          )}
        </View>
      </View>
    </ScrollView>
  )
}

function CsvTable({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows
  const cell = (v: string, i: number, bold: boolean) => (
    <View key={i} className="w-40 border-r border-border px-2 py-1.5">
      <Text selectable numberOfLines={3} className={cn('text-xs', bold && 'font-semibold')}>{v}</Text>
    </View>
  )
  return (
    <ScrollView horizontal contentContainerClassName="p-4">
      <View className="self-start overflow-hidden rounded-lg border border-border">
        <View className="flex-row border-b border-border bg-muted">{head.map((v, i) => cell(v, i, true))}</View>
        {body.map((r, j) => <View key={j} className={cn('flex-row', j < body.length - 1 && 'border-b border-border')}>{r.map((v, i) => cell(v, i, false))}</View>)}
      </View>
    </ScrollView>
  )
}

function TextBody({ f, kind }: { f: FileInfo; kind: FilePreviewKind }) {
  const [reply, setReply] = useState<TextReply | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let alive = true
    api<TextReply>(textUrl(f)).then((r) => alive && setReply(r), () => alive && setError(true))
    return () => { alive = false }
  }, [f.url])
  const csv = useMemo(() => (kind === 'csv' && reply?.text ? parseCsv(reply.text, { tab: extOf(f.name) === 'tsv' }) : null), [reply, kind])
  if (error) return <Failed text={t('Datei konnte nicht geladen werden')} />
  if (!reply) return <Centered><ActivityIndicator /></Centered>
  if (reply.binary || reply.text === undefined) return <Failed text={t('Keine Textdatei')} />
  const note = reply.truncated && (
    <View className="border-b border-border bg-muted/60 px-4 py-2">
      <Text className="text-xs text-muted-foreground">{t('Vorschau gekürzt auf die ersten {shown} von {size}. Vollständig per Download.', { shown: formatBytes(reply.text.length), size: formatBytes(reply.size) })}</Text>
    </View>
  )
  if (csv && csv.rows.length > 1) {
    return (
      <View className="flex-1">
        {note}
        <ScrollView className="flex-1">
          <CsvTable rows={csv.rows} />
          {csv.more && <Text className="px-4 pb-4 text-xs text-muted-foreground">{t('Die ersten {n} Zeilen.', { n: csv.rows.length })}</Text>}
        </ScrollView>
      </View>
    )
  }
  return (
    <View className="flex-1">
      {note}
      <ScrollView className="flex-1" contentContainerClassName={kind === 'markdown' ? 'px-5 py-3' : 'px-3 py-1'}>
        {kind === 'markdown'
          ? <View className="w-full max-w-3xl self-center"><Markdown text={reply.text} /></View>
          : reply.text.length <= HIGHLIGHT_MAX
            ? <CodeBlock code={reply.text} language={codeLanguage(f.name)} />
            : <Text selectable style={{ fontFamily: MONO, fontSize: 12, lineHeight: 18 }} className="p-3">{reply.text}</Text>}
      </ScrollView>
    </View>
  )
}

const RENDERED = new Set(['html', 'htm', 'xhtml', 'svg'])
/** Rendered in the sandbox (HTML, SVG), not as source. */
export const rendersAsPage = (name: string) => canRenderHtml && RENDERED.has(extOf(name))

/** An HTML page or SVG: rendered in its sandbox, or its source; a line says what the sandbox leaves out. */
function HtmlBody({ f }: { f: FileInfo }) {
  const [reply, setReply] = useState<TextReply | null>(null)
  const [error, setError] = useState(false)
  const [view, setView] = useState<'page' | 'source'>('page')
  useEffect(() => {
    let alive = true
    api<TextReply>(textUrl(f)).then((r) => alive && setReply(r), () => alive && setError(true))
    return () => { alive = false }
  }, [f.url])
  const refs = useMemo(() => (reply?.text ? assetRefs(reply.text) : { relative: 0, remote: 0 }), [reply])
  if (error) return <Failed text={t('Datei konnte nicht geladen werden')} />
  if (!reply) return <Centered><ActivityIndicator /></Centered>
  if (reply.binary || reply.text === undefined) return <Failed text={t('Keine Textdatei')} />
  const svg = extOf(f.name) === 'svg'
  const notes = [
    reply.truncated && t('Gekürzt auf die ersten {shown} von {size}.', { shown: formatBytes(reply.text.length), size: formatBytes(reply.size) }),
    refs.relative > 0 && t('Dateien neben der Seite (Bilder, Stylesheets, Skripte: {n}) werden in der Vorschau nicht geladen.', { n: refs.relative }),
    refs.remote > 0 && t('Inhalte aus dem Netz ({n}) sind in der Vorschau blockiert.', { n: refs.remote }),
  ].filter(Boolean) as string[]
  return (
    <View className="flex-1">
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-1.5" testID="html-preview-bar">
        <Segmented value={view} onChange={setView} options={[{ id: 'page', label: t('Ansicht'), testID: 'html-view-page' }, { id: 'source', label: t('Quelltext'), testID: 'html-view-source' }]} />
        {view === 'page' && <Text className="min-w-0 flex-1 text-meta text-muted-foreground" testID="html-preview-note">{[t('Abgeschottet: ohne Netz, ohne Zugriff auf die App.'), ...notes].join(' ')}</Text>}
      </View>
      {view === 'page'
        ? <View className="min-h-0 flex-1"><HtmlView source={reply.text} title={f.name} svg={svg} /></View>
        : (
          <ScrollView className="flex-1" contentContainerClassName="px-3 py-1">
            {reply.text.length <= HIGHLIGHT_MAX
              ? <CodeBlock code={reply.text} language={codeLanguage(f.name)} />
              : <Text selectable style={{ fontFamily: MONO, fontSize: 12, lineHeight: 18 }} className="p-3">{reply.text}</Text>}
          </ScrollView>
        )}
    </View>
  )
}

function MediaBody({ f, kind, onDownload }: { f: FileInfo; kind: 'image' | 'video' | 'pdf'; onDownload: () => void }) {
  const { uri, error } = useSource(f, kind)
  const [pdfFailed, setPdfFailed] = useState(false)
  if (error) return <Failed text={t('Datei konnte nicht geladen werden')} />
  if (pdfFailed) return <InfoCard f={f} reason={t('Die PDF-Vorschau ist fehlgeschlagen.')} onDownload={onDownload} />
  if (!uri) return <Centered><ActivityIndicator /></Centered>
  if (kind === 'pdf') return <PdfView uri={uri} title={f.name} onError={(e) => { console.warn('[agentbox-ui] pdf preview', e); setPdfFailed(true) }} />
  if (kind === 'video') return <View className="flex-1 bg-black"><VideoView uri={uri} /></View>
  return <View className="flex-1 p-4"><Image source={{ uri }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel={f.name} /></View>
}

function Body({ f, onDownload }: { f: FileInfo; onDownload: () => void }) {
  const kind = previewKind(f.name)
  const none = t('Für diesen Dateityp gibt es keine Vorschau.')
  if (kind === 'other') return <InfoCard f={f} reason={none} onDownload={onDownload} />
  if (!f.preview) return <InfoCard f={f} reason={t('Zu groß für eine Vorschau.')} onDownload={onDownload} />
  if (kind === 'audio') return <Centered><View className="w-full max-w-sm items-center gap-4"><Icon as={fileIcon(f.name)} size={32} tone="muted-foreground" /><MediaAudio url={f.url} /></View></Centered>
  if ((kind === 'pdf' && !canShowPdf) || (kind === 'video' && !canShowVideo)) return <InfoCard f={f} reason={none} onDownload={onDownload} />
  if (kind === 'image' || kind === 'video' || kind === 'pdf') return <MediaBody f={f} kind={kind} onDownload={onDownload} />
  if (rendersAsPage(f.name)) return <HtmlBody f={f} />
  return <TextBody f={f} kind={kind} />
}

/** Stepping through a list (the artifacts): where this file is in it, and how to go on. */
export type PreviewNav = { index: number; total: number; onPrev: () => void; onNext: () => void }

export function FilePreview({ file, onClose, nav, onSource, sourceLabel }: { file: FileInfo | null; onClose: () => void; nav?: PreviewNav; onSource?: () => void; sourceLabel?: string }) {
  useLayer(!!file)
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const [busy, setBusy] = useState(false)
  const modal = D && win.width >= 720
  const local = canOpenInSystem()

  const download = async () => {
    if (!file || busy) return
    setBusy(true)
    try { await downloadFile(file) } catch (e) { toast(t('Download fehlgeschlagen'), 'error', null, e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  // ⌘S / Ctrl+S downloads while the preview is open (web and desktop); ← → step through the list.
  useEffect(() => {
    if (!file || Platform.OS !== 'web') return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); download(); return }
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onClose(); return }
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      if (!nav || typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' && nav.index > 0) { e.preventDefault(); nav.onPrev() }
      if (e.key === 'ArrowRight' && nav.index < nav.total - 1) { e.preventDefault(); nav.onNext() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [file, busy, nav, onClose])

  if (!file) return null
  const iconSize = modal ? 16 : 20
  const header = (
    <View className={cn('flex-row items-center gap-2 border-b border-border', modal ? 'px-3 py-2' : 'px-2 pb-2')} style={modal ? undefined : { paddingTop: insets.top + 6 }}>
      <View className="h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-muted"><Icon as={fileIcon(file.name)} size={16} tone="muted-foreground" /></View>
      <View className="min-w-0 flex-1">
        <Text className={cn('font-semibold', modal ? 'text-sm' : 'text-touch')} numberOfLines={1} selectable>{file.name}</Text>
        <Pressable onPress={() => copyText(file.path)} accessibilityRole="button" accessibilityLabel={t('Pfad kopieren')} {...({ dataSet: { tip: t('Pfad kopieren') } } as object)} className={cn('max-w-full flex-row items-center gap-1 self-start', !D && 'min-h-6')}>
          <Text className="shrink font-mono text-meta text-muted-foreground" numberOfLines={1} ellipsizeMode="middle">{file.path}</Text>
          <Icon as={Copy} size={11} tone="muted-foreground" />
        </Pressable>
      </View>
      {nav && nav.total > 1 && (
        <View className="flex-row items-center" testID="preview-nav">
          <Button variant="ghost" size={modal ? 'icon-sm' : 'icon'} onPress={nav.onPrev} disabled={nav.index <= 0} accessibilityLabel={t('Vorherige')} testID="preview-prev" {...({ dataSet: { tip: `${t('Vorherige')}  ←` } } as object)}><Icon as={ChevronLeft} size={iconSize} /></Button>
          <Text className="text-meta tabular-nums text-muted-foreground">{nav.index + 1}/{nav.total}</Text>
          <Button variant="ghost" size={modal ? 'icon-sm' : 'icon'} onPress={nav.onNext} disabled={nav.index >= nav.total - 1} accessibilityLabel={t('Nächste')} testID="preview-next" {...({ dataSet: { tip: `${t('Nächste')}  →` } } as object)}><Icon as={ChevronRight} size={iconSize} /></Button>
        </View>
      )}
      {onSource && (modal ? (
        <Button variant="outline" size="sm" onPress={onSource} accessibilityLabel={sourceLabel || t('Im Chat öffnen')} testID="preview-source">
          <Icon as={MessageSquareText} size={14} /><Text>{sourceLabel || t('Im Chat öffnen')}</Text>
        </Button>
      ) : (
        <Button variant="ghost" size="icon" onPress={onSource} accessibilityLabel={sourceLabel || t('Im Chat öffnen')} testID="preview-source"><Icon as={MessageSquareText} size={iconSize} /></Button>
      ))}
      {modal ? (
        <Button variant="outline" size="sm" onPress={download} disabled={busy} accessibilityLabel={t('Herunterladen')} {...({ dataSet: { tip: `${t('Herunterladen')}  ⌘S` } } as object)}>
          {busy ? <ActivityIndicator size="small" /> : <Icon as={Download} size={14} />}<Text>{t('Herunterladen')}</Text>
        </Button>
      ) : (
        <Button variant="ghost" size="icon" onPress={download} disabled={busy} accessibilityLabel={t('Herunterladen')}>
          {busy ? <ActivityIndicator size="small" /> : <Icon as={Download} size={iconSize} />}
        </Button>
      )}
      {local && (
        <Button variant="ghost" size={modal ? 'icon-sm' : 'icon'} onPress={() => openInSystem(file)} accessibilityLabel={t('Im System öffnen')}>
          <Icon as={ExternalLink} size={iconSize} />
        </Button>
      )}
      <Button variant="ghost" size={modal ? 'icon-sm' : 'icon'} onPress={onClose} accessibilityLabel={t('Schließen')} {...({ dataSet: { tip: `${t('Schließen')}  Esc` } } as object)}>
        <Icon as={X} size={iconSize} />
      </Button>
    </View>
  )
  const meta = (
    <View className="flex-row flex-wrap gap-x-3 border-b border-border px-4 py-1.5">
      <Text className="text-meta text-muted-foreground">{formatBytes(file.size)}</Text>
      <Text className="text-meta text-muted-foreground">{file.mime}</Text>
      <Text className="text-meta text-muted-foreground">{t('geändert {when}', { when: clock(file.mtime) })}</Text>
    </View>
  )
  const panel = (
    <View className={cn('overflow-hidden bg-background', modal ? 'rounded-xl border border-border' : 'flex-1')}
      style={modal ? { width: Math.min(1040, win.width - 64), height: Math.min(860, win.height - 64) } : { paddingBottom: insets.bottom }}
      {...({ dataSet: { testid: 'file-preview' } } as object)}>
      {header}
      {meta}
      <View className="min-h-0 flex-1"><Body key={file.url} f={file} onDownload={download} /></View>
    </View>
  )
  return (
    <Modal visible transparent={modal} animationType={modal ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {modal ? (
        <View className="flex-1 items-center justify-center">
          <Pressable className="absolute inset-0 bg-black/50" onPress={onClose} accessible={false} />
          {panel}
        </View>
      ) : panel}
    </Modal>
  )
}

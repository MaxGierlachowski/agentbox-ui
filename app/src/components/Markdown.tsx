import { usePresentation } from '@/components/ui/presentation'
import { memo, useMemo, type ReactNode } from 'react'
import { Platform, ScrollView, Text, View, type TextStyle } from 'react-native'
import { useColorScheme } from 'nativewind'
import { Renderer, useMarkdown, type useMarkdownHookOptions } from 'react-native-marked'
import { THEME } from '@/lib/theme'
import { openExternal } from '@/lib/desktop'
import { isWebDesktop } from '@/lib/web-input'
import { MIN_CODE_SIZE, useChatSize } from '@/lib/chat-size'
import type { FileInfo } from '@shared/types'
import { FILE_LINK_SCHEME, linkFileRefs } from '@shared/file-refs'
import { CodeBlock } from './CodeBlock'
import { FileLinkChip, MessageFilesContext } from './files/FileChip'

// Type scale of a document: the web UI's `prose-sm` on the desktop (14 / 24 px), a size up on phones. In a chat
// everything grows and shrinks with the chosen size (lib/chat-size.ts).
const SANS = Platform.OS === 'web' ? { fontFamily: '"Geist Variable", -apple-system, BlinkMacSystemFont, sans-serif' } : {}
const DOC_SIZE = isWebDesktop ? 14 : 15
const bodyOf = (size: number) => ({ fontSize: size, lineHeight: Math.round(size * (isWebDesktop ? 24 / 14 : 22 / 15)), ...SANS })
// (SANS: Geist on web and desktop, like Text's web:font-sans.)
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace' })

/** A table's columns are at least this wide; more than fit scroll sideways. */
const CELL_WIDTH = 128

type Colors = (typeof THEME)['light'] | (typeof THEME)['dark']

// Code blocks with highlighting, inline code as a quiet chip, links that open outside, tables like the web.
// Local files the backend confirmed are links to hermesfile:N (shared/file-refs.ts) and render as file chips.
class HermesRenderer extends Renderer {
  constructor(private c: Colors, private size: number) { super() }
  private k = 0
  private key() { return `hk-md-${this.k++}` }
  code(text: string, language?: string): ReactNode {
    return <CodeBlock key={this.key()} code={text} language={language} size={Math.max(MIN_CODE_SIZE, this.size - (isWebDesktop ? 1 : 2.5))} />
  }
  codespan(text: string, styles?: TextStyle): ReactNode {
    const web = Platform.OS === 'web'
    // A span on the web can have padding and a border; native inline text cannot.
    return (
      <Text key={this.key()} selectable style={[styles, web && { paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4, borderWidth: 1, borderColor: this.c.border }]}>
        {text}
      </Text>
    )
  }
  link(children: string | ReactNode[], href: string, styles?: TextStyle): ReactNode {
    if (href.startsWith(FILE_LINK_SCHEME)) return <FileLinkChip key={this.key()} index={Number(href.slice(FILE_LINK_SCHEME.length))}>{children}</FileLinkChip>
    return (
      // Web: a real <a> (right click → copy link works); the desktop shell routes its clicks to the
      // default browser (desktop.web.ts interceptExternalLinks). Native: the system opens it.
      <Text key={this.key()} accessibilityRole="link" style={styles}
        {...(Platform.OS === 'web' ? ({ href, hrefAttrs: { target: '_blank', rel: 'noreferrer noopener' } } as object) : { onPress: () => { openExternal(href) } })}>
        {children}
      </Text>
    )
  }
  table(header: ReactNode[][], rows: ReactNode[][][]): ReactNode {
    const c = this.c
    const body = bodyOf(this.size)
    // Everything of a cell in one text: code and bold words stay in its lines instead of becoming blocks of their own.
    const cell = (content: ReactNode[], i: number, head: boolean) => (
      <View key={i} style={{ flex: 1, minWidth: CELL_WIDTH, paddingVertical: 6, paddingHorizontal: 8 }}>
        <Text selectable style={{ ...body, ...(head && { fontWeight: '600' }), color: c.foreground }}>{content}</Text>
      </View>
    )
    return (
      <ScrollView key={this.key()} horizontal style={{ marginVertical: 8 }} contentContainerStyle={{ minWidth: '100%' }}>
        <View style={{ flex: 1, minWidth: header.length * CELL_WIDTH }}>
          <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border }}>{header.map((h, i) => cell(h, i, true))}</View>
          {rows.map((r, j) => (
            <View key={j} style={{ flexDirection: 'row', borderBottomWidth: j < rows.length - 1 ? 1 : 0, borderColor: c.border }}>{r.map((x, i) => cell(x, i, false))}</View>
          ))}
        </View>
      </ScrollView>
    )
  }
}

// One options object per colour scheme and size. useMarkdown memoizes styles, parser and tokens on the identity
// of these objects; building them inline re-parsed every message on every render of the thread.
const options = (dark: boolean, size: number): useMarkdownHookOptions => {
  const body = bodyOf(size)
  const heading = (fontSize: number, lineHeight: number) => ({ fontSize: fontSize + size - DOC_SIZE, lineHeight: lineHeight + size - DOC_SIZE })
  const c = THEME[dark ? 'dark' : 'light']
  return {
    colorScheme: dark ? 'dark' : 'light',
    renderer: new HermesRenderer(c, size),
    theme: { colors: { text: c.foreground, link: c['primary-text'], code: c.muted, border: c.border } },
    styles: {
      text: { ...body, color: c.foreground },
      paragraph: { marginVertical: isWebDesktop ? 6 : 3, paddingVertical: 0 },
      strong: { fontWeight: '600', fontSize: undefined, lineHeight: undefined },
      link: { color: c['primary-text'], fontSize: undefined, lineHeight: undefined, fontStyle: 'normal', textDecorationLine: 'underline', textDecorationColor: `${c.primary}66` } as TextStyle,
      codespan: { fontFamily: MONO, fontStyle: 'normal', fontSize: size * 0.88, backgroundColor: c.muted, color: c.foreground },
      h1: { ...(isWebDesktop ? heading(22, 30) : heading(20, 26)), fontWeight: '700', color: c.foreground, marginTop: 10, marginBottom: 6 },
      h2: { ...heading(18, isWebDesktop ? 26 : 24), fontWeight: '700', color: c.foreground, marginTop: 10, marginBottom: 4 },
      h3: { ...heading(isWebDesktop ? 15 : 16, 22), fontWeight: '600', color: c.foreground, marginTop: 8, marginBottom: 4 },
      blockquote: { borderLeftColor: c.border, borderLeftWidth: 3, paddingLeft: 12, marginVertical: 6 },
      li: { ...body, color: c.foreground },
      // The marker box: a hanging indent like the web UI's 22 px list padding.
      list: { marginLeft: 6, marginRight: 8 },
      hr: { borderBottomWidth: 1, borderColor: c.border, marginVertical: 12 },
    },
  }
}
const made = new Map<string, useMarkdownHookOptions>()
function optionsFor(dark: boolean, size: number) {
  const key = `${dark}-${size}`
  const known = made.get(key) ?? options(dark, size)
  made.set(key, known)
  return known
}

const NO_FILES: FileInfo[] = []

/** Hermes' replies (GFM) as native text: selectable, theme colours, highlighted code blocks, file chips for `files`. `chat`: in the size chosen for chats. */
export const Markdown = memo(function Markdown({ text, files = NO_FILES, chat }: { text: string; files?: FileInfo[]; chat?: boolean }) {
  const { colorScheme } = useColorScheme()
  const chatSize = useChatSize()
  const documentSize = usePresentation().documentSize ?? DOC_SIZE
  const source = useMemo(() => (files.length ? linkFileRefs(text, files.map((f) => f.key)) : text), [text, files])
  const elements = useMarkdown(source, optionsFor(colorScheme === 'dark', chat ? chatSize : documentSize))
  const body = <View>{elements.map((el, i) => <View key={i}>{el}</View>)}</View>
  return files.length ? <MessageFilesContext.Provider value={files}>{body}</MessageFilesContext.Provider> : body
})

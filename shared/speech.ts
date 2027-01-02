// Both ends select the same excerpt. No tool output, code, link destinations or media references.
export function speechChunks(markdown: string): string[] {
  const prose = markdown
    .replace(/^( {0,3})(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\2.*$|(?![\s\S]))/gm, ' ')
    .replace(/^[ \t]*(?:[-+*]|\d+\.)[ \t]+/gm, '')
    .replace(/^(?: {4}|\t|[ \t]*(?:[$>] |MEDIA:|(?:sudo|git|npm|npx|curl|docker|chmod|rm|ls|cd|pip|yarn|pnpm|brew|bash|sh) )).*$/gm, ' ')
    .replace(/`([\w-]+(?:\.[\w-]+)+)`/g, '$1')
    .replace(/`+[^`\n]*`+|!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(?:https?:\/\/|www\.)\S+|<[^>]+>|[*_#~|]/gim, ' ')
    .replace(/\s+([.,:!?])/g, '$1')
    .replace(/\s+/g, ' ').trim()
  const chunks: string[] = []
  for (const sentence of prose.split(/(?<=[.!?…])\s+/)) {
    let line = ''
    for (const word of sentence.split(' ')) {
      if (line && line.length + word.length >= 220) { chunks.push(line); line = '' }
      if (word.length <= 220) line = line ? line + ' ' + word : word
    }
    if (line) chunks.push(line)
  }
  return chunks
}

export function speechLanguage(text: string, fallback: 'de' | 'en') {
  const german = text.match(/\b(ich|ist|im|hat|habe|du|wir|der|das|die|dem|den|mit|ein|eine|und|sind|auf|zu|von|für|nicht|wurde|fertig)\b|[äöüß]/gi)?.length ?? 0
  const english = text.match(/\b(the|it|has|have|this|is|i|you|we|was|are|a|an|in|of|to|and|for|with|on|not|done)\b/gi)?.length ?? 0
  return german === english ? fallback : german > english ? 'de' : 'en'
}

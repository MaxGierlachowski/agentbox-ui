/** "Mara Klein" → "MK", "Mara" → "M": at most two letters, for the circle of a person. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return picked.map((word) => [...word][0].toLocaleUpperCase()).join('')
}

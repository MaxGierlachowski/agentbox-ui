// Addresses of websites as people write them.

/** "example.com/login" → "https://example.com/login"; null when it is no address of a website. */
export function siteUrl(text: string): string | null {
  const trimmed = text.trim()
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
    return trimmed.includes(' ') || !/\.[a-z]{2,}$/i.test(url.hostname) ? null : url.href
  } catch { return null }
}

const NAMES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', linkedin: 'LinkedIn' }
/** "https://dashboard.stripe.com/login" is Stripe. */
export function siteName(url: string) {
  const parts = new URL(url).hostname.split('.')
  // "example.co.uk": the name stands before the short middle part.
  const name = parts.at(parts.length > 2 && parts.at(-2)!.length <= 3 && parts.at(-1)!.length === 2 ? -3 : -2)!
  return NAMES[name] ?? name[0].toUpperCase() + name.slice(1)
}

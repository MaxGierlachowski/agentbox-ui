// How a domain leads to the box: what to enter at Caddy, nginx or a Cloudflare Tunnel.
import type { Door } from '@/lib/team'

export type Guide = 'caddy' | 'nginx' | 'cloudflare'
export const GUIDES: { id: Guide; label: string }[] = [{ id: 'caddy', label: 'Caddy' }, { id: 'nginx', label: 'nginx' }, { id: 'cloudflare', label: 'Cloudflare Tunnel' }]

/** What somebody pastes: with https://, a path or capital letters. */
export const cleanDomain = (text: string) => text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '')
export const isDomain = (text: string) => /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(text)

/**
 * The box knows the domain by the Host header, and has a certificate of its own in the local network. nginx gets the
 * name written out: with $host, whoever sends another name would get all of the box.
 */
export function guideConfig(guide: Guide, domain: string, { lan, local }: Door['targets']) {
  if (guide === 'cloudflare') return local
  const target = lan ?? local
  if (guide === 'caddy') {
    return `${domain} {
  reverse_proxy ${target} {
    header_up Host {hostport}${lan ? `
    transport http {
      tls_insecure_skip_verify
    }` : ''}
  }
}`
  }
  return `server {
  listen 443 ssl;
  server_name ${domain};
  ssl_certificate /etc/letsencrypt/live/${domain}/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/${domain}/privkey.pem;

  location / {
    proxy_pass ${target};
    proxy_set_header Host ${domain};
  }
}`
}

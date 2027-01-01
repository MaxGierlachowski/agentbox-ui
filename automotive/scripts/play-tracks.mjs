// Prints what Google Play has on each track of the app: release status and version codes. Reads only (the edit is
// thrown away). PLAY_SERVICE_ACCOUNT_JSON and PACKAGE_NAME come from the workflow.
import { createSign } from 'node:crypto'

const account = JSON.parse(process.env.PLAY_SERVICE_ACCOUNT_JSON)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const claim = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 })}`
const assertion = `${claim}.${createSign('RSA-SHA256').update(claim).sign(account.private_key, 'base64url')}`

async function call(url, init = {}) {
  const res = await fetch(url, init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${new URL(url).pathname}: HTTP ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

const { access_token } = await call('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) })
const headers = { authorization: `Bearer ${access_token}` }
const edits = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${process.env.PACKAGE_NAME}/edits`
const { id } = await call(edits, { method: 'POST', headers })
try {
  const { tracks = [] } = await call(`${edits}/${id}/tracks`, { headers })
  for (const t of tracks) for (const r of t.releases ?? []) console.log(`${t.track}: ${r.status} ${r.name ?? ''} [${(r.versionCodes ?? []).join(', ')}]`)
} finally {
  await call(`${edits}/${id}`, { method: 'DELETE', headers })
}

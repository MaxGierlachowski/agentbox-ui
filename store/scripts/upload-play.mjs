#!/usr/bin/env node
// Uploads the Google Play store listing through the Play Developer API in one edit: texts per language
// (title, short and full description), contact details, icon, feature graphic and phone screenshots.
// It touches no track and no release.
//
//   PLAY_SERVICE_ACCOUNT_JSON   service account key (JSON content)
//   STORE_ONLY                  texts | screenshots | all (default all; screenshots includes icon and feature graphic)
//   STORE_DRY_RUN=1             validate the edit instead of committing it
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, env, listings, screenshots, storeDir, wants } from './lib.mjs'

const dry = process.env.STORE_DRY_RUN === '1'
const sa = JSON.parse(env('PLAY_SERVICE_ACCOUNT_JSON'))
const pkg = config.bundleId

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: sa.token_uri, iat: now, exp: now + 3600 })}`
const assertion = `${unsigned}.${crypto.sign('sha256', Buffer.from(unsigned), sa.private_key).toString('base64url')}`
const auth = await (
  await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${assertion}`,
  })
).json()
if (!auth.access_token) throw new Error(`no access token: ${JSON.stringify(auth)}`)
const H = { Authorization: `Bearer ${auth.access_token}` }

const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}`
async function api(method, url, body, headers = { 'Content-Type': 'application/json' }) {
  const r = await fetch(url.startsWith('https:') ? url : base + url, {
    method,
    headers: { ...H, ...headers },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${text}`)
  return text ? JSON.parse(text) : {}
}

const edit = await api('POST', '/edits')
const e = `/edits/${edit.id}`
console.log(`edit ${edit.id} for ${pkg}`)

try {
  const texts = listings()
  if (wants('texts')) {
    for (const [locale, t] of Object.entries(texts)) {
      console.log(`listing ${locale}`)
      await api('PUT', `${e}/listings/${locale}`, {
        language: locale,
        title: t['play.title'],
        shortDescription: t['play.short'],
        fullDescription: t.description,
      })
    }
    console.log('details: default language, contact')
    await api('PATCH', `${e}/details`, {
      defaultLanguage: config.primaryLocale,
      contactEmail: config.play.contactEmail,
      contactWebsite: config.play.website,
    })
  }

  if (wants('screenshots')) {
    const upload = async (locale, type, file) => {
      const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg'
      await api(
        'POST',
        `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkg}${e}/listings/${locale}/${type}?uploadType=media`,
        fs.readFileSync(file),
        { 'Content-Type': mime },
      )
    }
    for (const locale of Object.keys(texts)) {
      for (const [type, file] of [['icon', config.play.icon], ['featureGraphic', config.play.featureGraphic]]) {
        await api('DELETE', `${e}/listings/${locale}/${type}`)
        await upload(locale, type, path.join(storeDir, file))
      }
      for (const [device, type] of Object.entries(config.play.screenshots)) {
        const files = screenshots(device, locale).slice(0, 8) // Play allows 8 per type and language
        if (!files.length) {
          console.log(`${locale} ${type}: none in the repo, left as they are`)
          continue
        }
        await api('DELETE', `${e}/listings/${locale}/${type}`)
        for (const file of files) await upload(locale, type, file)
        console.log(`${locale}: icon, feature graphic, ${files.length} ${type}`)
      }
    }
  }

  if (dry) {
    await api('POST', `${e}:validate`)
    await api('DELETE', e)
    console.log('dry run: edit validated and discarded')
  } else {
    await api('POST', `${e}:commit`)
    console.log('committed: the store listing is saved (nothing is released)')
  }
} catch (err) {
  await api('DELETE', e).catch(() => {})
  throw err
}

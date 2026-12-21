#!/usr/bin/env node
// Uploads the App Store listing through the App Store Connect API: app info (name, subtitle, privacy URL,
// categories, content rights, age rating), the editable App Store version (version string, copyright,
// description, keywords, promotional text, URLs, screenshots) and the App Review information.
// It never selects a build and never submits anything for review.
//
//   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (content of the .p8)   App Store Connect API key (Admin)
//   STORE_VERSION      version string for the App Store version (default: app/version.json)
//   STORE_ONLY         texts | screenshots | all (default all)
//   STORE_DRY_RUN=1    print what would change, change nothing
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, env, listings, reviewNotes, screenshots, storeDir, wants } from './lib.mjs'

const dry = process.env.STORE_DRY_RUN === '1'
const version =
  process.env.STORE_VERSION ||
  JSON.parse(fs.readFileSync(path.join(storeDir, '..', 'app', 'version.json'), 'utf8')).version

function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64({ alg: 'ES256', kid: env('ASC_KEY_ID'), typ: 'JWT' })}.${b64({ iss: env('ASC_ISSUER_ID'), iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' })}`
  const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: env('ASC_KEY_P8'), dsaEncoding: 'ieee-p1363' })
  return `${unsigned}.${sig.toString('base64url')}`
}

let jwt = token()
let jwtAt = Date.now()
async function api(method, url, body) {
  if (Date.now() - jwtAt > 15 * 60 * 1000) {
    jwt = token()
    jwtAt = Date.now()
  }
  if (dry && method !== 'GET') {
    console.log(`  [dry run] ${method} ${url}`)
    return { data: { id: 'dry-run', attributes: {} } }
  }
  const r = await fetch(`https://api.appstoreconnect.apple.com${url}`, {
    method,
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${text}`)
  return text ? JSON.parse(text) : {}
}
const patch = (type, id, attributes, relationships) =>
  api('PATCH', `/v1/${type}/${id}`, { data: { type, id, attributes, relationships } })
const create = (type, attributes, relationships) => api('POST', `/v1/${type}`, { data: { type, attributes, relationships } })
const rel = (type, id) => ({ data: { type, id } })

const texts = listings()
const app = (await api('GET', `/v1/apps?filter[bundleId]=${config.bundleId}`)).data[0]
if (!app) throw new Error(`no app with bundle id ${config.bundleId} in App Store Connect`)
console.log(`app ${app.attributes.name} (${app.id}), version ${version}`)

// ---- App information (per app, not per version)
const infos = (await api('GET', `/v1/apps/${app.id}/appInfos`)).data
const info = infos.find((i) => !['READY_FOR_DISTRIBUTION', 'READY_FOR_SALE'].includes(i.attributes.state)) || infos[0]

if (wants('texts')) {
  console.log('app info: categories, content rights')
  await patch('appInfos', info.id, undefined, {
    primaryCategory: rel('appCategories', config.apple.primaryCategory),
    secondaryCategory: rel('appCategories', config.apple.secondaryCategory),
  })
  if (app.attributes.contentRightsDeclaration !== config.apple.contentRights)
    await patch('apps', app.id, { contentRightsDeclaration: config.apple.contentRights })

  const infoLocs = (await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data
  for (const [locale, t] of Object.entries(texts)) {
    const attributes = { name: t['apple.name'], subtitle: t['apple.subtitle'], privacyPolicyUrl: t.privacyUrl }
    const existing = infoLocs.find((l) => l.attributes.locale === locale)
    console.log(`app info ${locale}: ${existing ? 'update' : 'create'}`)
    if (existing) await patch('appInfoLocalizations', existing.id, attributes)
    else await create('appInfoLocalizations', { locale, ...attributes }, { appInfo: rel('appInfos', info.id) })
  }

  // Age rating: nothing in the app itself (store/apple/app-privacy.md §3); every question "none"/"no".
  const decl = (await api('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data
  const skip = new Set(['kidsAgeBand', 'koreaAgeRatingOverride', 'developerAgeRatingInfoUrl', 'ageRatingOverride', 'ageRatingOverrideV2'])
  const booleans = new Set(['gambling', 'unrestrictedWebAccess', 'seventeenPlus', 'lootBox', 'advertising', 'ageAssurance', 'parentalControls', 'healthOrWellnessTopics', 'messagingAndChat', 'userGeneratedContent', 'datingAndRelationships', 'sharedLocation', 'socialMedia', 'socialMediaAgeRestricted'])
  const rating = {}
  // Only the content questions: frequency answers NONE, yes/no answers false. Region-specific fields
  // (Korea's GRAC number and override, URLs) stay untouched.
  const levels = new Set(['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'gunsOrOtherWeapons', 'horrorOrFearThemes', 'matureOrSuggestiveThemes', 'medicalOrTreatmentInformation', 'profanityOrCrudeHumor', 'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'violenceCartoonOrFantasy', 'violenceRealistic', 'violenceRealisticProlongedGraphicOrSadistic'])
  for (const key of Object.keys(decl.attributes)) {
    if (skip.has(key)) continue
    if (booleans.has(key) || typeof decl.attributes[key] === 'boolean') rating[key] = false
    else if (levels.has(key)) rating[key] = 'NONE'
  }
  if ('ageRatingOverrideV2' in decl.attributes) rating.ageRatingOverrideV2 = config.apple.ageRatingOverride
  else if ('ageRatingOverride' in decl.attributes) rating.ageRatingOverride = config.apple.ageRatingOverride === 'EIGHTEEN_PLUS' ? 'SEVENTEEN_PLUS' : 'NONE'
  console.log('age rating questionnaire')
  // Apple adds questions over time and the GET leaves unanswered ones null, so their type is unknown here:
  // when Apple names an attribute as BOOLEAN, answer it false and try again.
  for (let attempt = 0; ; attempt++) {
    try {
      await patch('ageRatingDeclarations', decl.id, rating)
      break
    } catch (e) {
      const flip = [...String(e.message).matchAll(/attribute '(\w+)'\. Expected a BOOLEAN/g)].map((m) => m[1])
      if (!flip.length || attempt > 2) throw e
      for (const key of flip) rating[key] = false
      console.log(`  answering ${flip.join(', ')} as false`)
    }
  }
}

// ---- App Store version (the one being prepared)
const editable = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']
const versions = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20`)).data
let ver = versions.find((v) => editable.includes(v.attributes.appVersionState || v.attributes.appStoreState))
if (!ver) {
  console.log(`creating App Store version ${version}`)
  ver = (await create('appStoreVersions', { platform: 'IOS', versionString: version, copyright: config.apple.copyright }, { app: rel('apps', app.id) })).data
} else if (wants('texts')) {
  console.log(`App Store version ${ver.attributes.versionString} → ${version}`)
  await patch('appStoreVersions', ver.id, { versionString: version, copyright: config.apple.copyright })
}
const firstVersion = !versions.some((v) => ['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION', 'REMOVED_FROM_SALE'].includes(v.attributes.appVersionState || v.attributes.appStoreState))

const verLocs = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data
const locIds = {}
for (const [locale, t] of Object.entries(texts)) {
  const existing = verLocs.find((l) => l.attributes.locale === locale)
  if (!wants('texts')) {
    if (existing) locIds[locale] = existing.id
    continue
  }
  const attributes = {
    description: t.description,
    keywords: t['apple.keywords'],
    promotionalText: t['apple.promo'],
    supportUrl: t.supportUrl,
    marketingUrl: t.marketingUrl,
    ...(firstVersion ? {} : { whatsNew: t.whatsnew }),
  }
  console.log(`version ${locale}: ${existing ? 'update' : 'create'}`)
  if (existing) {
    await patch('appStoreVersionLocalizations', existing.id, attributes)
    locIds[locale] = existing.id
  } else {
    locIds[locale] = (await create('appStoreVersionLocalizations', { locale, ...attributes }, { appStoreVersion: rel('appStoreVersions', ver.id) })).data.id
  }
}

// ---- App Review information (contact phone: taken from the TestFlight review details, not kept in the repo)
if (wants('texts')) {
  const beta = (await api('GET', `/v1/apps/${app.id}/betaAppReviewDetail`)).data
  const phone = process.env.STORE_CONTACT_PHONE || beta?.attributes?.contactPhone
  const r = config.apple.review
  const attributes = {
    contactFirstName: r.firstName,
    contactLastName: r.lastName,
    contactEmail: r.email,
    ...(phone ? { contactPhone: phone } : {}),
    demoAccountRequired: r.demoAccountRequired,
    notes: reviewNotes()['apple.review-notes'],
  }
  if (!phone) console.warn('warning: no contact phone (set it in TestFlight → Test Information or STORE_CONTACT_PHONE)')
  const existing = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`)).data
  console.log(`App Review information: ${existing ? 'update' : 'create'}`)
  if (existing) await patch('appStoreReviewDetails', existing.id, attributes)
  else await create('appStoreReviewDetails', attributes, { appStoreVersion: rel('appStoreVersions', ver.id) })
}

// ---- Screenshots: replace each set with the files in screenshots/<device>/<locale>/
if (wants('screenshots')) {
  for (const [locale, locId] of Object.entries(locIds)) {
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${locId}/appScreenshotSets`)).data
    for (const [device, displayType] of Object.entries(config.apple.screenshots)) {
      const files = screenshots(device, locale).slice(0, 10) // App Store allows 10 per set
      if (!files.length) {
        console.log(`screenshots ${locale} ${device}: none in the repo, left as they are`)
        continue
      }
      let set = sets.find((s) => s.attributes.screenshotDisplayType === displayType)
      if (!set) set = (await create('appScreenshotSets', { screenshotDisplayType: displayType }, { appStoreVersionLocalization: rel('appStoreVersionLocalizations', locId) })).data
      else for (const old of (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data) await api('DELETE', `/v1/appScreenshots/${old.id}`)
      console.log(`screenshots ${locale} ${device}: ${files.length} files`)
      for (const file of files) {
        const bytes = fs.readFileSync(file)
        const shot = (await create('appScreenshots', { fileName: path.basename(file), fileSize: bytes.length }, { appScreenshotSet: rel('appScreenshotSets', set.id) })).data
        if (dry) continue
        for (const op of shot.attributes.uploadOperations) {
          const headers = Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value]))
          const r = await fetch(op.url, { method: op.method, headers, body: bytes.subarray(op.offset, op.offset + op.length) })
          if (!r.ok) throw new Error(`upload ${file}: ${r.status} ${await r.text()}`)
        }
        await patch('appScreenshots', shot.id, { uploaded: true, sourceFileChecksum: crypto.createHash('md5').update(bytes).digest('hex') })
      }
    }
  }
}

console.log(`done: App Store version ${version} is prepared; choose the build and submit it in App Store Connect.`)

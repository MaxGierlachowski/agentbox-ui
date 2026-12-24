// Files for the composer beyond photos (PDF, Office, text, archives …). Phones: the system's document
// picker; web / desktop: attach.web.ts. Pictures among them go the image way (thumbnails, Hermes' image
// upload), everything else as a document (OutgoingMessage.files).
import * as DocumentPicker from 'expo-document-picker'
import { withSystemUi } from './busy'
import { fileUpload } from './upload'
import { sortAttachments, type Attachable, type Attached } from './attachments'

export async function pickFiles(): Promise<Attached> {
  const r = await withSystemUi(() => DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true }))
  if (r.canceled) return { images: [], files: [], refused: [] }
  const list: Attachable[] = r.assets.map((a) => ({
    name: a.name, type: a.mimeType || 'application/octet-stream', size: a.size ?? 0, uri: a.uri,
    read: async () => (await fileUpload(a.uri, a.mimeType || 'application/octet-stream', a.name)).data,
  }))
  return sortAttachments(list)
}

// What the composer attaches, from any source (picker, paste, drop): images become thumbnails and go
// through Hermes' image upload; any other file is a document (OutgoingMessage.files), at most
// MAX_FILE_BYTES each. Files over the limit are refused with their names, before they are read.
import { MAX_FILE_BYTES, type Upload } from '@shared/types'

export type PickedImage = { uri: string; upload: Upload }
/** A document in the composer: `key` for the list, `size` in bytes for the chip. */
export type PickedFile = { key: string; upload: Upload; size: number }
export type Attached = { images: PickedImage[]; files: PickedFile[]; refused: string[] }
export type Attachable = { name: string; type: string; size: number; uri: string; read: () => Promise<string> }

// Types Hermes' image upload takes; other images (SVG, HEIC, TIFF …) go as documents.
const IMAGE = /^image\/(png|jpe?g|gif|webp)$/i

let seq = 0
export async function sortAttachments(list: Attachable[]): Promise<Attached> {
  const out: Attached = { images: [], files: [], refused: [] }
  for (const f of list) {
    if (f.size > MAX_FILE_BYTES) { out.refused.push(f.name); continue }
    const data = await f.read()
    if (IMAGE.test(f.type)) out.images.push({ uri: f.uri, upload: { name: f.name || 'image.png', type: f.type, data } })
    else out.files.push({ key: `f${++seq}`, size: f.size, upload: { name: f.name || 'file', type: f.type || 'application/octet-stream', data } })
  }
  return out
}

/** Browser files (dialog, paste, drop). */
export function fromBrowserFiles(files: File[], toBase64: (b: Blob) => Promise<string>): Promise<Attached> {
  return sortAttachments(files.map((f) => ({ name: f.name, type: f.type, size: f.size, uri: IMAGE.test(f.type) ? URL.createObjectURL(f) : '', read: () => toBase64(f) })))
}

import type { Upload } from '@shared/types'

/** A picked photo. iOS hands HEIC and PNG photos over as JPEG data but still names the original type. */
export function imageUpload(name: string | null | undefined, type: string | undefined, data: string): Upload {
  if (!data.startsWith('/9j/')) return { name: name || 'image.jpg', type: type || 'image/jpeg', data }
  return { name: `${(name || 'image').replace(/\.\w+$/, '')}.jpg`, type: 'image/jpeg', data }
}

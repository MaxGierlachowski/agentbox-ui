// Web / desktop: a file dialog for any files (attach.ts on phones).
import { blobToBase64 } from './upload.web'
import { fromBrowserFiles, type Attached } from './attachments'

export function pickFiles(): Promise<Attached> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.onchange = () => resolve(fromBrowserFiles(Array.from(input.files || []), blobToBase64))
    input.addEventListener('cancel', () => resolve({ images: [], files: [], refused: [] }))
    input.click()
  })
}

// Web / desktop: a file dialog for any files (attach.ts on phones).
import { blobToBase64 } from './upload.web'
import { fileDialog } from './file-dialog'
import { fromBrowserFiles, type Attached } from './attachments'

export const pickFiles = async (): Promise<Attached> => fromBrowserFiles(await fileDialog({ multiple: true }), blobToBase64)

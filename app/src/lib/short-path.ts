/** A folder for a line under a name: the home directory as ~, and of a long path only its end. */
export function shortPath(path: string, max = 36) {
  const short = path.replace(/^(\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/, '~')
  return short.length <= max ? short : `…/${short.split('/').slice(-2).join('/')}`
}

const lastPart = (path: string) => path.split('/').pop()!

/** The line under a project's name: its folder, or the names of all when it has several. */
export const foldersText = ({ folder, folders = [] }: { folder: string | null; folders?: string[] }) =>
  folders.length > 1 ? folders.map(lastPart).join(', ') : folder ? shortPath(folder) : undefined

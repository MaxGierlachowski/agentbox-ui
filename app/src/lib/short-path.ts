/** A folder for a line under a name: the home directory as ~, and of a long path only its end. */
export function shortPath(path: string, max = 36) {
  const short = path.replace(/^(\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/, '~')
  return short.length <= max ? short : `…/${short.split('/').slice(-2).join('/')}`
}

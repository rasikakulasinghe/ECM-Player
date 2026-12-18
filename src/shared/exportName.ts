/** Windows folder-name rules for the Export "Folder name" box (guide §14). */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** Why a folder name can't be used, or null when it's fine. Judged as trimmed: the export uses it trimmed. */
export function folderNameProblem(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Type a folder name'
  if (/[\\/:*?"<>|]/.test(trimmed) || [...trimmed].some((ch) => ch.charCodeAt(0) < 32)) return 'Windows does not allow that folder name'
  if (RESERVED.test(trimmed) || /[. ]$/.test(trimmed)) return 'Windows does not allow that folder name'
  if (trimmed.length > 120) return 'That folder name is too long'
  return null
}

/** A suggested export folder name: the playlist names and today's date, made safe for Windows. */
export function suggestedFolderName(playlistNames: readonly string[], date: Date = new Date()): string {
  const base = playlistNames
    .join(' + ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // By code point, so a character outside the BMP (an emoji) is never cut in half (F48).
  const short = [...base]
    .slice(0, 80)
    .join('')
    .replace(/[. ]+$/, '')
  return `${short || 'ECM export'} ${localDate(date)}`
}

/** `name`, or `name (2)`, `name (3)`… -- the first that `exists` says is free (so an export never overwrites another). */
export function uniqueFolderName(name: string, exists: (candidate: string) => boolean): string {
  if (!exists(name)) return name
  for (let n = 2; n < 1000; n++) {
    const candidate = `${name} (${n})`
    if (!exists(candidate)) return candidate
  }
  throw new Error('Could not find a free folder name.')
}

/** YYYY-MM-DD in the computer's own time zone (an export made just after midnight is dated today). */
export function localDate(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

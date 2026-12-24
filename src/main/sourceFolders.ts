import { posix, win32 } from 'node:path'
import { pathKey } from './pathKey'
import { isHiddenFolder } from './hiddenFolders'
import { parsePatientFolder } from './nameParse'
import { APP_FOLDERS, MAX_DEPTH } from './patientFolders'

// Electron-free rules for the library's source folders (guide §1 "Tell the app where your recordings
// are"). Each scanned visit records the source it came from (`assessments.source_folder`); removing a
// source hides those visits when the tree is built and never touches their rows.

export type GetSetting = (key: string) => string | null

/** The `settings` key holding the JSON list of source folders. */
export const SOURCE_FOLDERS_KEY = 'source_folders'

/**
 * The source folders, in order. Before the list existed the app had one data folder (`root_folder`):
 * with no stored list, that folder is the only source (M4); with neither, the list is empty.
 */
export function readSourceFolders(get: GetSetting): string[] {
  const raw = get(SOURCE_FOLDERS_KEY)
  if (raw === null) {
    const root = get('root_folder')
    return root ? [root] : []
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const out: string[] = []
  for (const value of parsed) {
    if (typeof value === 'string' && value.length > 0 && !out.some((p) => samePath(p, value))) out.push(value)
  }
  return out
}

function separatorFor(platform: string): string {
  return platform === 'win32' ? '\\' : '/'
}

/** The compare key of a folder, without a trailing separator (a drive root keeps its own). */
function folderKey(path: string, platform: string): string {
  const key = pathKey(path, platform)
  const sep = separatorFor(platform)
  let end = key.length
  while (end > 1 && key[end - 1] === sep && !(platform === 'win32' && end === 3 && key[1] === ':')) end--
  return key.slice(0, end)
}

/** Whether two paths name the same folder (case and separators ignored on Windows). */
export function samePath(a: string, b: string, platform: string = process.platform): boolean {
  return folderKey(a, platform) === folderKey(b, platform)
}

/** Whether `child` lies strictly inside the folder `parent`. */
export function isInside(parent: string, child: string, platform: string = process.platform): boolean {
  const p = folderKey(parent, platform)
  const c = folderKey(child, platform)
  const sep = separatorFor(platform)
  const prefix = p.endsWith(sep) ? p : p + sep
  return c.length > prefix.length && c.startsWith(prefix)
}

/**
 * Why `folder` can't be added to `list` (M2), or null when it can. Nested sources are refused so
 * every visit belongs to exactly one source.
 */
export function checkNewSource(list: readonly string[], folder: string, platform: string = process.platform): string | null {
  for (const source of list) {
    if (samePath(source, folder, platform)) return 'That folder is already a source.'
    if (isInside(source, folder, platform)) return 'That folder is inside a source you already have. Its patients are found by that source.'
    if (isInside(folder, source, platform)) return 'That folder holds a source you already have. Remove that source first, then add this folder.'
  }
  return null
}

/** Sources › Add folder… (M1, M2): `folder` appended to `list`, or the list unchanged and why it was refused. */
export function addSource(list: readonly string[], folder: string, platform: string = process.platform): { list: string[]; refused: string | null } {
  const refused = checkNewSource(list, folder, platform)
  return refused ? { list: [...list], refused } : { list: [...list, folder], refused: null }
}

/**
 * Adds dropped folders to the sources one by one. A folder that is refused, or can't be saved, is reported and
 * stops none of the others (N68).
 */
export function addSources(
  folders: readonly string[],
  store: { read: () => string[]; save: (list: string[]) => void },
  platform: string = process.platform
): { added: string[]; refusals: string[] } {
  const added: string[] = []
  const refusals: string[] = []
  for (const folder of folders) {
    let problem: string | null
    try {
      const { list, refused } = addSource(store.read(), folder, platform)
      problem = refused
      if (!refused) store.save(list)
    } catch (err) {
      console.error('[sources] could not save the list:', err)
      problem = 'It could not be added.'
    }
    if (problem) refusals.push(`${(platform === 'win32' ? win32 : posix).basename(folder) || folder}: ${problem}`)
    else added.push(folder)
  }
  return { added, refusals }
}

/** The source in `list` that `path` is (or lies inside), else null. */
export function sourceOf(path: string, list: readonly string[], platform: string = process.platform): string | null {
  return list.find((source) => samePath(source, path, platform) || isInside(source, path, platform)) ?? null
}

/**
 * Whether a scan of `source` would find the visit folder `folderPath`: named like a patient folder, no
 * deeper than a scan looks, and not inside a hidden or another patient folder (N17), nor inside one
 * of the app's own folders (`_Imported`, `Converted`, `images`), which a scan never searches -- so an
 * imported visit stored in the data folder stays untagged and always shown (M6).
 */
export function scannableUnder(source: string, folderPath: string, platform: string = process.platform): boolean {
  // A source may itself be a patient folder (N19).
  if (samePath(source, folderPath, platform)) return !!parsePatientFolder(folderPath.split(/[\\/]+/).filter(Boolean).pop() ?? '')
  if (!isInside(source, folderPath, platform)) return false
  const sep = separatorFor(platform)
  const base = folderKey(source, platform)
  const rest = folderKey(folderPath, platform).slice(base.endsWith(sep) ? base.length : base.length + 1)
  const parts = rest.split(platform === 'win32' ? /[\\/]/ : '/')
  if (parts.length > MAX_DEPTH || !parsePatientFolder(parts[parts.length - 1])) return false
  return !parts.slice(0, -1).some((part) => APP_FOLDERS.has(part.toLowerCase()) || isHiddenFolder(part) || parsePatientFolder(part))
}

/**
 * Whether a visit is shown (M3, M6): one with no source (imported, legacy, added from disk) always
 * is; a scanned one only while its source is listed.
 */
export function visibleAssessment(row: { source_folder: string | null }, list: readonly string[], platform: string = process.platform): boolean {
  if (!row.source_folder) return true
  return list.some((source) => samePath(source, row.source_folder as string, platform))
}

/** The first listed source that exists (e.g. on a drive that is plugged in), else null. */
export function firstExistingSource(list: readonly string[], exists: (path: string) => boolean): string | null {
  return list.find((source) => exists(source)) ?? null
}

/** `list` with `folder` put back at `index` (Undo of a removal); unchanged when it is already listed. */
export function insertSource(list: readonly string[], folder: string, index: number, platform: string = process.platform): string[] {
  if (list.some((source) => samePath(source, folder, platform))) return [...list]
  const at = Number.isInteger(index) ? Math.min(Math.max(index, 0), list.length) : list.length
  return [...list.slice(0, at), folder, ...list.slice(at)]
}

/** `list` without `folder`, and the place it had (-1 when it was not listed). */
export function removeSource(list: readonly string[], folder: string, platform: string = process.platform): { list: string[]; index: number } {
  const index = list.findIndex((source) => samePath(source, folder, platform))
  return index < 0 ? { list: [...list], index } : { list: list.filter((_, i) => i !== index), index }
}

/** Undo of a removal: `folder` back at its old place. Throws when a source added meanwhile overlaps it. */
export function restoreSource(list: readonly string[], folder: string, index: number, platform: string = process.platform): string[] {
  const refused = checkNewSource(list, folder, platform)
  if (refused && !list.some((source) => samePath(source, folder, platform))) throw new Error(refused)
  return insertSource(list, folder, index, platform)
}

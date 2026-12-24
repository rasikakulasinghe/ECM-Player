import { basename, dirname, extname, join } from 'node:path'
import { isHiddenFolder } from './hiddenFolders'
import { parseFolderDate, parseName, parsePatientFolder, type ParsedName } from './nameParse'

// Electron-free discovery of patient folders for the library scan. A folder whose name parses is a
// patient folder; anything else is a container (e.g. a day folder) that is searched in turn.

/** How many folder levels below the root a patient folder may sit. */
export const MAX_DEPTH = 3
/** The app's own folders: never searched for patients (the scan still reads a patient's `images`). */
export const APP_FOLDERS: ReadonlySet<string> = new Set(['images', 'converted', '_imported'])

export interface FolderEntry {
  name: string
  isDirectory(): boolean
}

export interface PatientFolder {
  path: string
  folderName: string
  parsed: ParsedName
  /** The date of the nearest `DD-MM-YYYY` folder above this one, up to and including the root, if any. */
  enclosingDate: string | null
}

export interface PatientFolderSearch {
  folders: PatientFolder[]
  /** Folders (relative to the root) with no patient folder in them, and folders that couldn't be read. */
  skipped: string[]
}

/**
 * Finds the patient folders below `root`. With none there, `root` itself counts when its own name is a
 * patient folder's (N19). Throws only when the root itself can't be read.
 */
export async function findPatientFolders(root: string, readdir: (path: string) => Promise<readonly FolderEntry[]>): Promise<PatientFolderSearch> {
  const folders: PatientFolder[] = []
  const unmatched: string[] = []
  const unreadable: string[] = []

  async function search(dir: string, rel: string, entries: readonly FolderEntry[], depth: number, enclosingDate: string | null): Promise<void> {
    for (const entry of entries) {
      const folderName = entry.name
      // Hidden and system folders (`.git`, `$RECYCLE.BIN`) are never searched, as in folderSearch.ts (F17).
      if (!entry.isDirectory() || isHiddenFolder(folderName) || APP_FOLDERS.has(folderName.toLowerCase())) continue
      const path = join(dir, folderName)
      const parsed = parsePatientFolder(folderName)
      if (parsed) {
        folders.push({ path, folderName, parsed, enclosingDate })
        continue
      }
      const childRel = rel ? join(rel, folderName) : folderName
      const foundBefore = folders.length
      const unmatchedBefore = unmatched.length
      if (depth + 1 < MAX_DEPTH) {
        let children: readonly FolderEntry[]
        try {
          children = await readdir(path)
        } catch (err) {
          unreadable.push(`${childRel} (could not read: ${(err as Error).message})`)
          continue
        }
        await search(path, childRel, children, depth + 1, parseFolderDate(folderName) ?? enclosingDate)
      }
      // Nothing below: report this folder alone, not every empty folder inside it.
      if (folders.length === foundBefore) unmatched.splice(unmatchedBefore, Infinity, childRel)
    }
  }

  await search(root, '', await readdir(root), 0, parseFolderDate(basename(root)))
  const ownName = parsePatientFolder(basename(root))
  if (folders.length === 0 && ownName) {
    const itself: PatientFolder = { path: root, folderName: basename(root), parsed: ownName, enclosingDate: parseFolderDate(basename(dirname(root))) }
    return { folders: [itself], skipped: unreadable }
  }
  return { folders, skipped: [...unmatched, ...unreadable] }
}

/** A visit's date: from its folder name, else its enclosing day folder, else its earliest dated file name. */
export function visitDate(folder: Pick<PatientFolder, 'parsed' | 'enclosingDate'>, fileNames: readonly string[]): string | null {
  const known = folder.parsed.date ?? folder.enclosingDate
  if (known) return known
  const fileDates = fileNames.flatMap((fileName) => parseName(fileName.slice(0, fileName.length - extname(fileName).length))?.date ?? [])
  return fileDates.sort()[0] ?? null
}

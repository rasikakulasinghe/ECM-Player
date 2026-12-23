import { stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { pathKey } from './pathKey'

export type PathKind = 'file' | 'directory' | 'other' | 'missing'

/** True for a list (possibly empty) of non-empty absolute path strings (renderer input to `library:addPaths`). */
export function isPathList(paths: unknown): paths is string[] {
  return Array.isArray(paths) && paths.every((p) => typeof p === 'string' && p.length > 0 && isAbsolute(p))
}

/**
 * Guide §7 drop onto the compare chooser: regular files go on to the library import, in drop
 * order; folders are reported (never walked), and anything else or unreadable is skipped.
 */
export async function partitionDroppedPaths(
  paths: readonly string[],
  kindOf: (p: string) => Promise<PathKind>
): Promise<{ files: string[]; skipped: string[] }> {
  const files: string[] = []
  const skipped: string[] = []
  const kinds = await Promise.all(paths.map((p) => kindOf(p)))
  for (const [i, p] of paths.entries()) {
    const kind = kinds[i]
    const name = basename(p) || p
    if (kind === 'file') files.push(p)
    else if (kind === 'directory') skipped.push(`${name}: drop files, not folders`)
    else skipped.push(`${name}: could not read this file`)
  }
  return { files, skipped }
}

/** What a dropped path is on disk. Async so a slow or offline network drive doesn't freeze the main process. */
export async function pathKind(p: string): Promise<PathKind> {
  try {
    const st = await stat(p)
    return st.isFile() ? 'file' : st.isDirectory() ? 'directory' : 'other'
  } catch {
    return 'missing'
  }
}

/** What the main window does with a drop (guide §12, §15). */
export type DropPlan =
  /** An export set: Import opens on it, as before. `others`: how many other dropped items are left alone. */
  | { import: string; others: number }
  | {
      /** Folders that hold patient folders: added to Sources and scanned, never played (D8). */
      sources: string[]
      /** Files to play, in drop order; a folder's media stand in its place, sorted by relative path. */
      files: string[]
      /** One line per item that adds nothing (unreadable, empty folder, cut-short listing). */
      skipped: string[]
      /** The Play-all bar's name: the folder's name when one folder alone gives the files, else "Dropped files". */
      label: string
    }

export interface DropDeps {
  kindOf: (p: string) => Promise<PathKind>
  /** Holds `export.json` (or the legacy `manifest.json`). */
  isExportFolder: (folder: string) => Promise<boolean>
  /** Holds patient folders, as a source scan would find them. */
  holdsPatients: (folder: string) => Promise<boolean>
  /** The folder's video and picture files (full paths, any order); `truncated` when a cap cut the listing short. */
  listMedia: (folder: string) => Promise<{ files: string[]; truncated: boolean }>
  platform?: string
}

export const DROPPED_FILES_LABEL = 'Dropped files'

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Guide §12 / §15 drop on the main window. An export-set folder opens Import (the first one dropped);
 * otherwise source-type folders are set apart and everything else becomes one ordered list of files to play.
 */
export async function planDrop(paths: readonly string[], deps: DropDeps): Promise<DropPlan> {
  const platform = deps.platform ?? process.platform
  const sep = platform === 'win32' ? /[\\/]/ : /\//
  const nameOf = (p: string): string => p.split(sep).filter(Boolean).pop() || p
  const kinds = await Promise.all(paths.map((p) => deps.kindOf(p)))
  const folders = paths.filter((_, i) => kinds[i] === 'directory')
  const exportFlags = await Promise.all(folders.map((f) => deps.isExportFolder(f)))
  const exportFolder = folders.find((_, i) => exportFlags[i])
  if (exportFolder !== undefined) return { import: exportFolder, others: paths.length - 1 }

  const sources: string[] = []
  const files: string[] = []
  const skipped: string[] = []
  const seen = new Set<string>()
  let contributors = 0
  let soleFolder: string | null = null
  const add = (file: string): boolean => {
    const key = pathKey(file, platform)
    if (seen.has(key)) return false
    seen.add(key)
    files.push(file)
    return true
  }

  for (const [i, p] of paths.entries()) {
    const kind = kinds[i]
    const name = nameOf(p)
    if (kind === 'file') {
      if (add(p)) {
        contributors++
        soleFolder = null
      }
    } else if (kind === 'directory') {
      if (await deps.holdsPatients(p)) {
        sources.push(p)
        continue
      }
      const listed = await deps.listMedia(p)
      const rel = (f: string): string => (f.length > p.length ? f.slice(p.length).replace(/^[\\/]+/, '') : f)
      const ordered = [...listed.files].sort((a, b) => naturalOrder.compare(rel(a), rel(b)))
      let added = 0
      for (const f of ordered) if (add(f)) added++
      if (listed.truncated) skipped.push(`${name}: only part of this folder was looked at (it is very large or deep)`)
      if (ordered.length === 0) skipped.push(`${name}: no videos or pictures in this folder`)
      if (added > 0) {
        contributors++
        soleFolder = contributors === 1 ? name : null
      }
    } else {
      skipped.push(`${name}: could not read this file`)
    }
  }
  const label = contributors === 1 && soleFolder !== null ? soleFolder : DROPPED_FILES_LABEL
  return { sources, files, skipped, label }
}

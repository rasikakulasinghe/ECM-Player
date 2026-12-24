import { promises as fsp, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { isHiddenFolder } from './hiddenFolders'

// Electron-free folder walk for media listings (BUG-REVIEW A-39): asynchronous, so a big or slow
// folder never freezes the main process, and bounded in depth and size.

const WALK_MAX_DEPTH = 12
const WALK_MAX_FILES = 50_000
/** Everything looked at, wanted or not: a drive full of other files still ends the walk. */
const WALK_MAX_ENTRIES = 1_000_000

export interface WalkedFile {
  /** Full path of the file. */
  path: string
  /** Its directory. */
  dir: string
  name: string
}

export interface WalkResult {
  /** True when a cap stopped the walk early (the list is then incomplete). */
  truncated: boolean
}

/**
 * Visits every file under `root` (depth-first, in directory order), calling `onFile`. Unreadable and hidden folders
 * are skipped. With `accept`, only the files it accepts by name are visited, and only they count towards `maxFiles` (N23).
 * Stops at `maxFiles` files and as soon as `signal` aborts; folders below `maxDepth` levels are skipped.
 */
export async function walkFiles(
  root: string,
  onFile: (file: WalkedFile) => void,
  options: { maxDepth?: number; maxFiles?: number; accept?: (name: string) => boolean; signal?: AbortSignal } = {}
): Promise<WalkResult> {
  const maxDepth = options.maxDepth ?? WALK_MAX_DEPTH
  const maxFiles = options.maxFiles ?? WALK_MAX_FILES
  let files = 0
  let looked = 0
  let truncated = false
  // A skipped too-deep folder only marks the result; `truncated` also stops the walk (CR-18).
  let tooDeep = false

  async function walk(dir: string, depth: number): Promise<void> {
    if (options.signal?.aborted || truncated) return
    let entries: Dirent[]
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (options.signal?.aborted || truncated) return
      if (++looked > WALK_MAX_ENTRIES) {
        truncated = true
        return
      }
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (isHiddenFolder(entry.name)) continue
        if (depth >= maxDepth) {
          tooDeep = true
          continue
        }
        await walk(full, depth + 1)
      } else if (entry.isFile() && (options.accept?.(entry.name) ?? true)) {
        if (files >= maxFiles) {
          truncated = true
          return
        }
        files++
        onFile({ path: full, dir, name: entry.name })
      }
    }
  }

  await walk(root, 0)
  return { truncated: truncated || tooDeep }
}

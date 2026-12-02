import { promises as fsp, type Dirent } from 'node:fs'
import { join } from 'node:path'

// Electron-free folder walk for media listings (BUG-REVIEW A-39): asynchronous, so a big or slow
// folder never freezes the main process, and bounded in depth and size.

export const WALK_MAX_DEPTH = 12
export const WALK_MAX_FILES = 50_000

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
 * Visits every file under `root` (depth-first, in directory order), calling `onFile`. Unreadable folders are skipped.
 * Stops at `maxFiles` files or `maxDepth` folder levels, and as soon as `signal` aborts.
 */
export async function walkFiles(
  root: string,
  onFile: (file: WalkedFile) => void,
  options: { maxDepth?: number; maxFiles?: number; signal?: AbortSignal } = {}
): Promise<WalkResult> {
  const maxDepth = options.maxDepth ?? WALK_MAX_DEPTH
  const maxFiles = options.maxFiles ?? WALK_MAX_FILES
  let files = 0
  let truncated = false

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
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth >= maxDepth) {
          truncated = true
          return
        }
        await walk(full, depth + 1)
      } else if (entry.isFile()) {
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
  return { truncated }
}

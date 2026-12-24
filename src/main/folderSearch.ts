import { basename, extname, join, relative } from 'node:path'
import { isHiddenFolder } from './hiddenFolders'
import { classify } from './mediaTypes'
import type { FolderHit, FolderSearchResult } from '@shared/types'

// Guide §7 "Choose folders…": the compare chooser's search box also looks in
// the user's own folders. A bounded walk (depth, entries visited, hits) so a
// huge folder can't stall the search; pure apart from the injected `readdir`.

export interface DirEntry {
  name: string
  isDirectory: boolean
  isFile: boolean
}

export interface FolderSearchLimits {
  /** Deepest folder level read below a chosen folder (the chosen folder itself is 0). */
  maxDepth: number
  /** Directory entries looked at, and files offered, in each chosen folder (N24: a big one must not hide the next). */
  maxEntries: number
  maxHits: number
}

const FOLDER_SEARCH_LIMITS: FolderSearchLimits = { maxDepth: 8, maxEntries: 20_000, maxHits: 50 }

export interface FolderSearchOptions {
  roots: readonly string[]
  query: string
  readdir: (dir: string) => Promise<DirEntry[]>
  /** The folder a path really is, links followed: one reached twice is read once, so a loop of links ends. */
  realpath?: (dir: string) => Promise<string>
  /** True for paths that should not be offered (the library lists them itself). */
  isExcluded?: (path: string) => boolean
  limits?: FolderSearchLimits
}

/** Lower-cased words of a query; empty when there's nothing to look for. */
function queryWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/** Every word appears in the lower-cased text. */
function matchesWords(text: string, words: readonly string[]): boolean {
  const hay = text.toLowerCase()
  return words.length > 0 && words.every((w) => hay.includes(w))
}

/**
 * Media files under `roots` whose path relative to its chosen folder matches
 * every query word. Breadth-first so shallow files come first; hidden
 * (`.`/`$`-prefixed) folders are skipped; a folder that can't be read is
 * skipped silently. `truncated` says that a limit left something out.
 */
export async function searchFolders({ roots, query, readdir, realpath = async (dir) => dir, isExcluded, limits = FOLDER_SEARCH_LIMITS }: FolderSearchOptions): Promise<FolderSearchResult> {
  const words = queryWords(query)
  const hits: FolderHit[] = []
  if (words.length === 0) return { hits, truncated: false }
  const seen = new Set<string>()
  let truncated = false
  const searchRoot = async (root: string): Promise<void> => {
    let visited = 0
    let found = 0
    const read = new Set<string>()
    const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
    while (queue.length > 0) {
      const { dir, depth } = queue.shift()!
      let entries: DirEntry[]
      const real = await realpath(dir).catch(() => dir)
      if (read.has(real.toLowerCase())) continue
      read.add(real.toLowerCase())
      try {
        entries = await readdir(dir)
      } catch {
        continue
      }
      for (const entry of entries) {
        if (visited++ >= limits.maxEntries) {
          truncated = true
          return
        }
        const path = join(dir, entry.name)
        if (entry.isDirectory) {
          if (isHiddenFolder(entry.name)) continue
          if (depth < limits.maxDepth) queue.push({ dir: path, depth: depth + 1 })
          else truncated = true
          continue
        }
        if (!entry.isFile) continue
        const kind = classify(extname(entry.name))
        if (kind === 'other') continue
        const relPath = relative(root, path)
        if (!matchesWords(relPath, words)) continue
        const realFile = join(real, entry.name)
        const key = realFile.toLowerCase()
        if (seen.has(key) || isExcluded?.(path) || isExcluded?.(realFile)) continue
        if (found >= limits.maxHits) {
          truncated = true
          return
        }
        seen.add(key)
        found++
        hits.push({ path, fileName: basename(path), relPath, root, kind })
      }
    }
  }
  for (const root of new Set(roots)) await searchRoot(root)
  return { hits, truncated }
}

import { basename, extname, join, relative } from 'node:path'
import { classify } from './mediaTypes'
import type { FolderHit } from '@shared/types'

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
  /** Directory entries looked at, across all chosen folders. */
  maxEntries: number
  maxHits: number
}

export const FOLDER_SEARCH_LIMITS: FolderSearchLimits = { maxDepth: 4, maxEntries: 20_000, maxHits: 50 }

export interface FolderSearchOptions {
  roots: readonly string[]
  query: string
  readdir: (dir: string) => Promise<DirEntry[]>
  /** True for paths that should not be offered (already in the library). */
  isExcluded?: (path: string) => boolean
  limits?: FolderSearchLimits
}

/** Lower-cased words of a query; empty when there's nothing to look for. */
export function queryWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/** Every word appears in the lower-cased text. */
export function matchesWords(text: string, words: readonly string[]): boolean {
  const hay = text.toLowerCase()
  return words.length > 0 && words.every((w) => hay.includes(w))
}

const skipDir = (name: string): boolean => name.startsWith('.') || name.startsWith('$')

/**
 * Media files under `roots` whose path relative to its chosen folder matches
 * every query word. Breadth-first so shallow files come first; hidden
 * (`.`/`$`-prefixed) folders are skipped; a folder that can't be read is
 * skipped silently.
 */
export async function searchFolders({ roots, query, readdir, isExcluded, limits = FOLDER_SEARCH_LIMITS }: FolderSearchOptions): Promise<FolderHit[]> {
  const words = queryWords(query)
  if (words.length === 0) return []
  const hits: FolderHit[] = []
  const seen = new Set<string>()
  let visited = 0
  for (const root of [...new Set(roots)]) {
    const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
    while (queue.length > 0) {
      const { dir, depth } = queue.shift()!
      let entries: DirEntry[]
      try {
        entries = await readdir(dir)
      } catch {
        continue
      }
      for (const entry of entries) {
        if (visited >= limits.maxEntries || hits.length >= limits.maxHits) return hits
        visited++
        const path = join(dir, entry.name)
        if (entry.isDirectory) {
          if (depth < limits.maxDepth && !skipDir(entry.name)) queue.push({ dir: path, depth: depth + 1 })
          continue
        }
        if (!entry.isFile) continue
        const kind = classify(extname(entry.name))
        if (kind === 'other') continue
        const relPath = relative(root, path)
        if (!matchesWords(relPath, words)) continue
        const key = path.toLowerCase()
        if (seen.has(key) || isExcluded?.(path)) continue
        seen.add(key)
        hits.push({ path, fileName: basename(path), relPath, root, kind })
      }
    }
  }
  return hits
}

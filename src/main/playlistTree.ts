import { pathKey } from './pathKey'

// Electron-free playlist-tree rules (BUG-REVIEW A-19/E-23, E-24).

/**
 * True when moving `itemId` under `newParentId` would put a group inside itself or one of its descendants.
 * `parentOf` returns an item's parent group id (null at the top). A broken, looping chain counts as a cycle.
 */
export function wouldCreateCycle(parentOf: (id: number) => number | null, itemId: number, newParentId: number): boolean {
  const seen = new Set<number>()
  let cursor: number | null = newParentId
  while (cursor !== null) {
    if (cursor === itemId) return true
    if (seen.has(cursor)) return true
    seen.add(cursor)
    cursor = parentOf(cursor)
  }
  return false
}

/**
 * `path` with the leading `oldRoot` replaced by `newRoot`, or null when `path` is not `oldRoot` or inside it.
 * Compared case- and separator-insensitively on Windows; the rest of `path` keeps its own spelling.
 */
export function rewritePathPrefix(path: string, oldRoot: string, newRoot: string): string | null {
  const key = pathKey(path)
  const rootKey = pathKey(oldRoot).replace(/[\\/]+$/, '')
  if (key === rootKey) return newRoot
  const sep = key.charAt(rootKey.length)
  if (!key.startsWith(rootKey) || (sep !== '\\' && sep !== '/')) return null
  return newRoot.replace(/[\\/]+$/, '') + path.slice(rootKey.length)
}

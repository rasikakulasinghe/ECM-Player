import type { PlaylistItemNode } from './types'

/**
 * Guide §14 "2 · Contents": drops unticked items -- and everything inside an
 * unticked group or linked folder -- from a playlist tree before export.
 */
export function pruneExcluded(items: readonly PlaylistItemNode[], excluded: ReadonlySet<number>): PlaylistItemNode[] {
  return items.filter((item) => !excluded.has(item.id)).map((item) => ({ ...item, children: pruneExcluded(item.children, excluded) }))
}

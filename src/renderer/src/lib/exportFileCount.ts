import type { PlaylistItemNode } from '@shared/types'
import { exportCopyPlan, pruneExcluded } from '@shared/exportContents'

export interface ExportFileCount {
  /** Files the export copies: each recording once per playlist (as `exportCopyPlan` does). */
  count: number
  /** Some ticked item takes a file out of the export. */
  anyExcluded: boolean
  /** Every ticked playlist's contents is loaded (otherwise its whole `itemCount` is counted). */
  complete: boolean
}

/**
 * The export dialog's file count (F80): the same plan the export copies from, after unticked items are
 * pruned. A file shared by two playlists counts once in each; unticked ids from other playlists don't count;
 * a playlist whose contents isn't loaded counts all of its items.
 */
export function exportFileCount(
  playlists: readonly { id: number; itemCount: number }[],
  trees: Readonly<Record<number, readonly PlaylistItemNode[] | undefined>>,
  excluded: ReadonlySet<number>,
  /** Not found on this computer: the export leaves them out (N116). */
  missing: ReadonlySet<number> = new Set()
): ExportFileCount {
  const exists = (r: { id: number }): boolean => !missing.has(r.id)
  let count = 0
  let anyExcluded = false
  let complete = true
  for (const p of playlists) {
    const tree = trees[p.id]
    if (!tree) {
      complete = false
      count += p.itemCount
      continue
    }
    const [kept] = exportCopyPlan([pruneExcluded(tree, excluded)], exists)
    const [all] = exportCopyPlan([tree], exists)
    count += kept.present.length
    if (kept.present.length < all.present.length) anyExcluded = true
  }
  return { count, anyExcluded, complete }
}

/** Bytes for the dialog: KB, MB, then GB. */
export function formatBytes(bytes: number): string {
  // By the rounded figure: never "1024 KB".
  const kb = Math.max(1, Math.round(bytes / 1024))
  if (kb < 1024) return `${kb} KB`
  const mb = Math.round(bytes / (1024 * 1024))
  if (mb < 1024) return `${mb} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

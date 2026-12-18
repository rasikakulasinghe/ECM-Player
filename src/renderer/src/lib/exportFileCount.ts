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
  excluded: ReadonlySet<number>
): ExportFileCount {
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
    const [kept] = exportCopyPlan([pruneExcluded(tree, excluded)], () => true)
    const [all] = exportCopyPlan([tree], () => true)
    count += kept.present.length
    if (kept.present.length < all.present.length) anyExcluded = true
  }
  return { count, anyExcluded, complete }
}

/** Bytes for the dialog: KB, MB, then GB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

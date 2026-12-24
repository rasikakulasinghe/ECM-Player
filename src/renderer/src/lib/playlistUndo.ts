import type { PlaylistDetail, PlaylistItemNode } from '@shared/types'

type ReadTree = (playlistId: number, options: { includeHidden: boolean }) => Promise<PlaylistDetail>

/** What Undo puts back after deleting a playlist, its hidden (missing) recordings included. Null when it can't be read: no Undo then. */
export function playlistCopy(read: ReadTree, playlistId: number): Promise<PlaylistDetail | null> {
  return read(playlistId, { includeHidden: true }).catch(() => null)
}

/**
 * The same for one removed item: a group or linked folder may hold hidden recordings that the shown `node` lacks.
 * Not `complete` when they could not be read: then only what was shown comes back.
 */
export async function itemCopy(read: ReadTree, playlistId: number, node: PlaylistItemNode): Promise<{ node: PlaylistItemNode; complete: boolean }> {
  if (node.kind === 'recording') return { node, complete: true }
  const detail = await playlistCopy(read, playlistId)
  const full = detail && findNode(detail.items, node.id)
  return full ? { node: full, complete: true } : { node, complete: false }
}

function findNode(items: readonly PlaylistItemNode[], id: number): PlaylistItemNode | null {
  for (const item of items) {
    const found = item.id === id ? item : findNode(item.children, id)
    if (found) return found
  }
  return null
}

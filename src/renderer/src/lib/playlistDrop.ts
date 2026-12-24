import type { PlaylistItemNode } from '@shared/types'

/** Where a dragged item lands on a row: in front of it, inside it (groups only), or behind it. */
export type DropZone = 'before' | 'into' | 'after'

/** `open`: a group showing its contents. Behind it is below those, so its name row offers only in front and inside. */
export function dropZone(isGroup: boolean, y: number, height: number, open = false): DropZone {
  const part = height > 0 ? y / height : 0
  if (isGroup) return part < 0.25 ? 'before' : part > 0.75 && !open ? 'after' : 'into'
  return part < 0.5 ? 'before' : 'after'
}

interface Place {
  node: PlaylistItemNode
  parentId: number | null
  siblings: readonly PlaylistItemNode[]
}

function locate(items: readonly PlaylistItemNode[], id: number, parentId: number | null = null): Place | null {
  for (const node of items) {
    if (node.id === id) return { node, parentId, siblings: items }
    const inside = locate(node.children, id, node.id)
    if (inside) return inside
  }
  return null
}

/**
 * The move a drop asks for (N108, N109): into `parentId`, in front of `beforeId` (null: at the end). Null when it
 * changes nothing: onto itself, where it already is, on its own group, or into something inside itself.
 */
export function dropMove(items: readonly PlaylistItemNode[], draggedId: number, targetId: number, zone: DropZone): { parentId: number | null; beforeId: number | null } | null {
  const dragged = locate(items, draggedId)
  const target = locate(items, targetId)
  if (!dragged || !target || locate([dragged.node], targetId)) return null
  if (zone === 'into') return dragged.parentId === targetId ? null : { parentId: targetId, beforeId: null }
  const others = target.siblings.filter((s) => s.id !== draggedId)
  const beforeId = zone === 'before' ? targetId : (others[others.findIndex((s) => s.id === targetId) + 1]?.id ?? null)
  if (dragged.parentId === target.parentId) {
    const next = dragged.siblings[dragged.siblings.findIndex((s) => s.id === draggedId) + 1]?.id ?? null
    if (next === beforeId) return null
  }
  return { parentId: target.parentId, beforeId }
}

/** The item that takes the focus when `id` is removed: the next one, else the one before, else its group. */
export function focusAfterRemove(items: readonly PlaylistItemNode[], id: number): number | null {
  const place = locate(items, id)
  if (!place) return null
  const at = place.siblings.findIndex((s) => s.id === id)
  return place.siblings[at + 1]?.id ?? place.siblings[at - 1]?.id ?? place.parentId
}

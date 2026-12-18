import type { Recording } from '@shared/types'

type Item = Pick<Recording, 'id'>

/**
 * Where Play all stands after its playlist was re-read: on the same occurrence of the playing recording.
 * When that recording is gone it stays at the same place instead of going back to the start (E-83).
 * `items` must not be empty.
 */
export function queueIndexAfterReload(previous: readonly Item[], index: number, items: readonly Item[]): number {
  const current = previous[index]
  if (!current) return 0
  const occurrence = previous.slice(0, index + 1).filter((r) => r.id === current.id).length
  let seen = 0
  const same = items.findIndex((r) => r.id === current.id && ++seen === occurrence)
  if (same !== -1) return same
  const first = items.findIndex((r) => r.id === current.id)
  return first !== -1 ? first : Math.min(index, items.length - 1)
}

/** The same after the item at `removed` was taken out, leaving `length` items (at least one). */
export function queueIndexAfterRemove(index: number, removed: number, length: number): number {
  return removed < index ? index - 1 : Math.min(index, length - 1)
}

/**
 * Where Play all stands once a step it started has actually opened `stepItems[stepIndex]`
 * (unsaved drawings may have held the switch while the playlist was re-read): on the same occurrence
 * of that recording in `latest`. Null when it is no longer in the queue (leave the index alone) (F51).
 */
export function queueIndexAfterSelect(stepItems: readonly Item[], stepIndex: number, latest: readonly Item[]): number | null {
  const target = stepItems[stepIndex]
  if (!target || !latest.some((r) => r.id === target.id)) return null
  return queueIndexAfterReload(stepItems, stepIndex, latest)
}

/**
 * The queue after every occurrence of `id` was taken out (its file was deleted), and where it then stands:
 * on the same item when that stays, else on the item that took the removed one's place (F51).
 * Null when nothing is left.
 */
export function queueAfterRemoveAll<T extends Item>(items: readonly T[], index: number, id: number): { items: T[]; index: number } | null {
  const kept = items.filter((r) => r.id !== id)
  if (kept.length === 0) return null
  const removedBefore = items.slice(0, index).filter((r) => r.id === id).length
  return { items: kept, index: Math.min(index - removedBefore, kept.length - 1) }
}

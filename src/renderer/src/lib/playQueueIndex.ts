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

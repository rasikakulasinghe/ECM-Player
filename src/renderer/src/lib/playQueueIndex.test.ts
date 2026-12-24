import { describe, expect, it } from 'vitest'
import { capturePlace, queueAfterRemoveAll, queueIndexAfterReload, queueIndexAfterSelect } from './playQueueIndex'

const q = (...ids: number[]) => ids.map((id) => ({ id }))

describe('queueIndexAfterReload (E-83)', () => {
  it('follows the playing recording to its new place', () => {
    expect(queueIndexAfterReload(q(1, 2, 3), 1, q(3, 1, 2))).toBe(2)
  })
  it('stays on the same occurrence of a repeated recording', () => {
    expect(queueIndexAfterReload(q(1, 2, 1), 2, q(1, 9, 2, 1))).toBe(3)
    expect(queueIndexAfterReload(q(1, 2, 1), 2, q(1, 2))).toBe(0)
  })
  it('keeps its place when the playing recording is gone, within the new length', () => {
    expect(queueIndexAfterReload(q(1, 2, 3), 1, q(1, 3))).toBe(1)
    expect(queueIndexAfterReload(q(1, 2, 3), 2, q(1))).toBe(0)
    expect(queueIndexAfterReload([], 0, q(1))).toBe(0)
  })
})

describe('queueIndexAfterSelect (F51, T20)', () => {
  it('lands on the same occurrence of a recording that appears twice', () => {
    expect(queueIndexAfterSelect(q(1, 2, 1), 2, q(1, 2, 1))).toBe(2)
    // Re-read while the step was held: an item was added at the top.
    expect(queueIndexAfterSelect(q(1, 2, 1), 2, q(9, 1, 2, 1))).toBe(3)
    expect(queueIndexAfterSelect(q(1, 2, 1), 0, q(9, 1, 2, 1))).toBe(1)
  })
  it('is null when the opened recording left the queue', () => {
    expect(queueIndexAfterSelect(q(1, 2), 1, q(1, 3))).toBeNull()
    expect(queueIndexAfterSelect(q(1, 2), 5, q(1, 2))).toBeNull()
  })
})

describe('queueAfterRemoveAll (F51)', () => {
  it('takes out every occurrence and keeps the playing item', () => {
    expect(queueAfterRemoveAll(q(5, 1, 5, 2), 3, 5)).toEqual({ items: q(1, 2), index: 1 })
    expect(queueAfterRemoveAll(q(1, 5, 2), 0, 5)).toEqual({ items: q(1, 2), index: 0 })
  })
  it('moves to the next item when the playing one is removed, or the last', () => {
    expect(queueAfterRemoveAll(q(1, 5, 2), 1, 5)).toEqual({ items: q(1, 2), index: 1 })
    expect(queueAfterRemoveAll(q(1, 2, 5), 2, 5)).toEqual({ items: q(1, 2), index: 1 })
  })
  it('is null when nothing is left', () => {
    expect(queueAfterRemoveAll(q(5, 5), 0, 5)).toBeNull()
  })
})

describe('capturePlace (N25)', () => {
  it('names the occurrence that is playing, and nothing outside a playlist', () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 1 }]
    const at = (index: number, id = 1, playlistId: number | null = 7): unknown => capturePlace({ playlistId, items, index }, id)
    expect([0, 1, 2].map((index) => at(index))).toEqual([0, 0, 1].map((occurrence) => ({ playlistId: 7, recordingId: 1, occurrence })))
    expect([at(0, 5), at(0, 1, null), capturePlace(null, 1)]).toEqual([null, null, null])
  })
})

import { describe, expect, it } from 'vitest'
import { queueIndexAfterReload, queueIndexAfterRemove } from './playQueueIndex'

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

describe('queueIndexAfterRemove', () => {
  it('steps back for an earlier item, else stays within the queue', () => {
    expect(queueIndexAfterRemove(2, 0, 3)).toBe(1)
    expect(queueIndexAfterRemove(1, 2, 3)).toBe(1)
    expect(queueIndexAfterRemove(2, 2, 2)).toBe(1)
  })
})

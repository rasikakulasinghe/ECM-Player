import { describe, expect, it } from 'vitest'
import type { Recording } from '@shared/types'
import { dropPlayStart } from './dropPlay'

const rec = (id: number): Recording => ({ id }) as Recording

describe('dropPlayStart (guide §12)', () => {
  it('nothing to play starts nothing (D6)', () => {
    expect(dropPlayStart([], 'Dropped files', 1)).toEqual({ kind: 'none' })
  })
  it('D1: one file loops, with no queue', () => {
    expect(dropPlayStart([rec(7)], 'Dropped files', 1)).toEqual({ kind: 'loop', first: rec(7) })
  })
  it('D2: several files play in drop order in a queue with no playlist, named by the label', () => {
    const start = dropPlayStart([rec(3), rec(1), rec(2)], 'Dropped files', 4)
    expect(start).toEqual({
      kind: 'queue',
      first: rec(3),
      queue: { playlistId: null, dropId: 4, playlistName: 'Dropped files', items: [rec(3), rec(1), rec(2)], index: 0 }
    })
  })
})

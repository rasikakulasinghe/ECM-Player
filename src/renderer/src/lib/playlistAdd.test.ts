import { describe, expect, it } from 'vitest'
import { afterPartialAdd, describeLink, idsToAdd, linkFailed } from './playlistAdd'

describe('linkFailed / describeLink (T37)', () => {
  it('only "nothing added, something skipped" is a failed link', () => {
    expect(linkFailed({ added: 0, skipped: ['x'] })).toBe(true)
    expect(linkFailed({ added: 0, skipped: [] })).toBe(false)
    expect(linkFailed({ added: 2, skipped: ['x'] })).toBe(false)
  })
  it('describes the link', () => {
    expect(describeLink({ added: 1, skipped: [] })).toBe('Linked folder added 1 item.')
    expect(describeLink({ added: 3, skipped: ['a', 'b'] })).toBe('Linked folder added 3 items, 2 skipped.')
  })
})

describe('idsToAdd / afterPartialAdd (F85, T36)', () => {
  it('leaves out what the playlist holds now', () => {
    expect(idsToAdd([1, 2, 3], new Set([2]))).toEqual({ add: [1, 3], already: [2] })
  })
  it('unticks and greys out what got in, keeping the failures ticked', () => {
    const r = afterPartialAdd(new Set([1, 2, 3]), new Set([9]), [1, 2])
    expect([...r.selected]).toEqual([3])
    expect([...r.inPlaylist].sort()).toEqual([1, 2, 9])
  })
})

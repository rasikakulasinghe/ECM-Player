import { describe, expect, it } from 'vitest'
import { restoreSummary } from './restorePlaylist'

describe('restoreSummary', () => {
  it('says only that it was restored when nothing failed', () => {
    expect(restoreSummary('Mine', [])).toBe('Restored "Mine".')
  })
  it('names the failures, and counts those past the first three', () => {
    expect(restoreSummary('Mine', ['a: x'])).toBe('Restored "Mine" with 1 issue — a: x')
    expect(restoreSummary('Mine', ['a', 'b', 'c', 'd', 'e'])).toBe('Restored "Mine" with 5 issues — a; b; c; and 2 more')
  })
})

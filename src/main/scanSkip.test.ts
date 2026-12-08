import { describe, expect, it } from 'vitest'
import { unchangedSinceScanned } from './scanSkip'

const now = (): string => 'cache/abc.thumb.jpg'

describe('unchangedSinceScanned', () => {
  it('skips a known file whose cached thumbnail matches and exists', () => {
    expect(unchangedSinceScanned({ thumbPath: now() }, now, () => true)).toBe(true)
  })
  it('probes a new file, a changed one, one with no thumbnail, and one whose thumbnail is gone', () => {
    expect(unchangedSinceScanned(null, now, () => true)).toBe(false)
    expect(unchangedSinceScanned({ thumbPath: 'cache/old.thumb.jpg' }, now, () => true)).toBe(false)
    expect(unchangedSinceScanned({ thumbPath: null }, now, () => true)).toBe(false)
    expect(unchangedSinceScanned({ thumbPath: now() }, now, () => false)).toBe(false)
  })
})

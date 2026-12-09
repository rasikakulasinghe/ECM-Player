import { describe, expect, it } from 'vitest'
import { projectorHidesNames, visibleProjectorHeader } from './projectorNames'

describe('projectorHidesNames', () => {
  it('prefers the synced setting, including off, over the one read at open', () => {
    expect(projectorHidesNames(false, true)).toBe(false)
    expect(projectorHidesNames(true, false)).toBe(true)
    expect(projectorHidesNames(undefined, true)).toBe(true)
    expect(projectorHidesNames(undefined, null)).toBeNull()
  })
})

describe('visibleProjectorHeader', () => {
  it('never shows a header fetched for the other setting', () => {
    const named = { hideNames: false, text: 'NAME' }
    expect(visibleProjectorHeader(named, false)).toBe('NAME')
    expect(visibleProjectorHeader(named, true)).toBeNull()
    expect(visibleProjectorHeader(named, null)).toBeNull()
    expect(visibleProjectorHeader(null, true)).toBeNull()
  })
})

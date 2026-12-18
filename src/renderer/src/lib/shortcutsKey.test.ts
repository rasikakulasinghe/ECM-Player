import { describe, expect, it } from 'vitest'
import { opensShortcuts } from './shortcutsKey'

const key = (k: string, ctrlKey = false) => ({ key: k, ctrlKey, metaKey: false })

describe('opensShortcuts (CR-12)', () => {
  it("leaves a typed '?' to the text field", () => {
    expect(opensShortcuts(key('?'), true)).toBe(false)
    expect(opensShortcuts(key('?'), false)).toBe(true)
  })

  it('opens on Ctrl+H even while typing, but not on a plain h', () => {
    expect(opensShortcuts(key('h', true), true)).toBe(true)
    expect(opensShortcuts(key('h'), false)).toBe(false)
  })
  it('Ctrl+H works with Caps Lock or Shift (F60)', () => {
    expect(opensShortcuts({ key: 'H', ctrlKey: true, metaKey: false }, true)).toBe(true)
  })
})

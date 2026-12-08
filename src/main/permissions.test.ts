import { describe, expect, it } from 'vitest'
import { allowPermission } from './permissions'

describe('allowPermission (CR-8)', () => {
  it('allows full screen only', () => {
    expect(allowPermission('fullscreen')).toBe(true)
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'openExternal', '']) {
      expect(allowPermission(permission)).toBe(false)
    }
  })
})

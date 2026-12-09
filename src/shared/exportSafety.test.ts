import { describe, expect, it } from 'vitest'
import { exportNeedsSafety } from './exportSafety'

describe('exportNeedsSafety', () => {
  it('asks from three named patients', () => {
    expect(exportNeedsSafety(false, 2, false)).toBe(false)
    expect(exportNeedsSafety(false, 3, false)).toBe(true)
  })
  it('does not ask when names are hidden or the confirmation was given', () => {
    expect(exportNeedsSafety(true, 3, false)).toBe(false)
    expect(exportNeedsSafety(false, 3, true)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { radioTabStop, tabWrapTarget } from './trapTabKey'

describe('tabWrapTarget (T24)', () => {
  it('wraps from the last to the first and back', () => {
    expect(tabWrapTarget(3, 2, false)).toBe('first')
    expect(tabWrapTarget(3, 0, true)).toBe('last')
  })
  it('lets Tab move normally inside the list', () => {
    expect(tabWrapTarget(3, 0, false)).toBeNull()
    expect(tabWrapTarget(3, 2, true)).toBeNull()
  })
  it('brings focus from outside the items back in', () => {
    expect(tabWrapTarget(3, -1, false)).toBe('first')
    expect(tabWrapTarget(3, -1, true)).toBe('last')
  })
})

describe('radioTabStop (T24)', () => {
  it('is the checked radio, else the first', () => {
    const a = { checked: false }
    const b = { checked: true }
    expect(radioTabStop([a, b])).toBe(b)
    expect(radioTabStop([a, { checked: false }])).toBe(a)
    expect(radioTabStop([])).toBeUndefined()
  })
})

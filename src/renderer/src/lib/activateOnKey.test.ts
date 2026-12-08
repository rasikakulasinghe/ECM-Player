import { describe, expect, it, vi } from 'vitest'
import { activateOnKey, createPointerFocus } from './activateOnKey'

const row = {}
const event = (key: string, target: unknown = row) => ({ key, target, currentTarget: row, preventDefault: vi.fn(), stopPropagation: vi.fn() })

describe('a row focused by a pointer press', () => {
  const inside = {}
  const clicked = { contains: (node: unknown) => node === inside }
  const other = { contains: () => false }

  it('is known until Tab moves focus', () => {
    const focus = createPointerFocus()
    expect(focus.fromPointer(clicked)).toBe(false)
    focus.press(inside)
    focus.key(' ')
    expect(focus.fromPointer(clicked)).toBe(true)
    expect(focus.fromPointer(other)).toBe(false)
    focus.key('Tab')
    expect(focus.fromPointer(clicked)).toBe(false)
  })

  it('leaves Space entirely to the window, and still takes Enter', () => {
    const action = vi.fn()
    const space = event(' ')
    activateOnKey(space, action, () => true)
    expect(action).not.toHaveBeenCalled()
    expect(space.preventDefault).not.toHaveBeenCalled()
    expect(space.stopPropagation).not.toHaveBeenCalled()
    activateOnKey(event('Enter'), action, () => true)
    expect(action).toHaveBeenCalledTimes(1)
  })
})

describe('activateOnKey', () => {
  it('runs on Enter and Space and keeps the key from the window shortcuts', () => {
    for (const key of ['Enter', ' ']) {
      const action = vi.fn()
      const e = event(key)
      activateOnKey(e, action)
      expect(action).toHaveBeenCalledWith(e)
      expect(e.preventDefault).toHaveBeenCalled()
      expect(e.stopPropagation).toHaveBeenCalled()
    }
  })

  it('leaves other keys, and keys from a control inside the row, alone', () => {
    for (const e of [event('p'), event('Enter', {})]) {
      const action = vi.fn()
      activateOnKey(e, action)
      expect(action).not.toHaveBeenCalled()
      expect(e.stopPropagation).not.toHaveBeenCalled()
    }
  })
})

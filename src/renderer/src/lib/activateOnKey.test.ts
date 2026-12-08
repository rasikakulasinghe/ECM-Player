import { describe, expect, it, vi } from 'vitest'
import { activateOnKey } from './activateOnKey'

const row = {}
const event = (key: string, target: unknown = row) => ({ key, target, currentTarget: row, preventDefault: vi.fn(), stopPropagation: vi.fn() })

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

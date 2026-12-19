import { describe, expect, it, vi } from 'vitest'
import { undoCaptureThroughGuard, type NavigationGuard } from './captureUndo'

describe('undoCaptureThroughGuard (F62)', () => {
  it('with unsaved drawings on the capture, asks first and removes nothing until Save/Discard', () => {
    let pending: (() => void) | null = null
    const guard: NavigationGuard = (proceed) => {
      pending = proceed
      return true // prompt shown
    }
    const remove = vi.fn()
    undoCaptureThroughGuard(true, guard, remove)
    expect(remove).not.toHaveBeenCalled()
    pending!() // user chose Save or Discard
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('Cancel keeps the capture', () => {
    const remove = vi.fn()
    undoCaptureThroughGuard(true, () => true, remove)
    expect(remove).not.toHaveBeenCalled()
  })

  it('with nothing unsaved, removes at once', () => {
    const remove = vi.fn()
    undoCaptureThroughGuard(true, () => false, remove)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('a capture not on screen is removed without consulting the guard', () => {
    const guard = vi.fn(() => true)
    const remove = vi.fn()
    undoCaptureThroughGuard(false, guard, remove)
    expect(guard).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('removes when no guard is registered', () => {
    const remove = vi.fn()
    undoCaptureThroughGuard(true, null, remove)
    expect(remove).toHaveBeenCalledTimes(1)
  })
})

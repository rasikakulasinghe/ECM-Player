import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCloseGuard, pageFailedToLoad } from './closeGuard'

describe('createCloseGuard (NT18)', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  function setup() {
    const state = { asked: 0, closed: 0, crashed: false }
    const guard = createCloseGuard({ ask: () => state.asked++, close: () => state.closed++, isCrashed: () => state.crashed })
    return { state, guard }
  }

  it('closes without asking before the page listens, after it is gone, and when it crashed', () => {
    const { state, guard } = setup()
    expect(guard.mayClose()).toBe(true)
    guard.pageReady()
    guard.pageGone()
    expect(guard.mayClose()).toBe(true)
    guard.pageReady()
    state.crashed = true
    expect(guard.mayClose()).toBe(true)
    expect(state.asked).toBe(0)
  })
  it('asks, and waits as long as needed once the page has the question', () => {
    const { state, guard } = setup()
    guard.pageReady()
    expect(guard.mayClose()).toBe(false)
    expect(state.asked).toBe(1)
    guard.answered()
    vi.advanceTimersByTime(60_000)
    guard.unresponsive()
    expect(state.closed).toBe(0)
    guard.force()
    expect(state.closed).toBe(1)
    expect(guard.mayClose()).toBe(true)
  })
  it('closes after 5 seconds of silence, or at once when the page hangs', () => {
    const a = setup()
    a.guard.pageReady()
    a.guard.mayClose()
    vi.advanceTimersByTime(4999)
    expect(a.state.closed).toBe(0)
    vi.advanceTimersByTime(1)
    expect(a.state.closed).toBe(1)
    const b = setup()
    b.guard.pageReady()
    b.guard.mayClose()
    b.guard.unresponsive()
    expect(b.state.closed).toBe(1)
  })
  it('asks nothing when Windows is shutting down', () => {
    const { guard } = setup()
    guard.pageReady()
    guard.allow()
    expect(guard.mayClose()).toBe(true)
  })
})

it('pageFailedToLoad ignores parts of the page and a load replaced by another (N61)', () => {
  expect(pageFailedToLoad(-6, true)).toBe(true)
  expect(pageFailedToLoad(-6, false)).toBe(false)
  expect(pageFailedToLoad(-3, true)).toBe(false)
})

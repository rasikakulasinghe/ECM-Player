import { describe, expect, it } from 'vitest'
import { createSettleWaiters, isBusy } from './converterIdle'

const idle = { inFlight: 0, pausedStopping: 0, canceledStopping: 0, statuses: [] as string[] }

describe('isBusy', () => {
  it('is idle with nothing queued, running or stopping', () => {
    expect(isBusy({ ...idle, statuses: ['done', 'error', 'paused', 'canceled'] })).toBe(false)
  })
  it('is busy while a job is queued or running, or a run is still unwinding', () => {
    expect(isBusy({ ...idle, statuses: ['queued'] })).toBe(true)
    expect(isBusy({ ...idle, statuses: ['running'] })).toBe(true)
    expect(isBusy({ ...idle, inFlight: 1 })).toBe(true)
    expect(isBusy({ ...idle, pausedStopping: 1 })).toBe(true)
    expect(isBusy({ ...idle, canceledStopping: 1 })).toBe(true)
  })
})

describe('createSettleWaiters', () => {
  it('resolves at once when nothing is in flight', async () => {
    await createSettleWaiters().wait(0, 1000)
  })
  it('wakes every waiter when the last run settles, not before', async () => {
    const w = createSettleWaiters()
    let woken = 0
    const a = w.wait(2, 5000).then(() => woken++)
    const b = w.wait(2, 5000).then(() => woken++)
    w.notify(1)
    await Promise.resolve()
    expect(woken).toBe(0)
    w.notify(0)
    await Promise.all([a, b])
    expect(woken).toBe(2)
  })
  it('gives up after the timeout (quit must not hang on a stuck run)', async () => {
    const w = createSettleWaiters()
    const start = Date.now()
    await w.wait(1, 30)
    expect(Date.now() - start).toBeGreaterThanOrEqual(25)
  })
})

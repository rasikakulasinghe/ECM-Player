import { describe, expect, it } from 'vitest'
import { createRunningWork } from './runningWork'

describe('createRunningWork (NT17, N59)', () => {
  it('waits for what is running, and refuses new work once stopped', async () => {
    const work = createRunningWork()
    let end = (): void => undefined
    const run = work.track(() => new Promise<string>((resolve) => (end = () => resolve('saved'))))
    expect(work.isActive()).toBe(true)
    work.stop()
    await expect(work.track(async () => 'late')).rejects.toThrow('ECM Player is closing.')
    let settled = false
    const settling = work.settle(5000).then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    end()
    await settling
    expect(await run).toBe('saved')
    expect(work.isActive()).toBe(false)
  })
  it('stops a run at its next step, but lets "done" through', () => {
    const work = createRunningWork()
    expect(() => work.checkpoint('copying')).not.toThrow()
    work.stop()
    expect(work.signal.aborted).toBe(true)
    expect(() => work.checkpoint('copying')).toThrow('Stopped because')
    expect(() => work.checkpoint('done')).not.toThrow()
  })
  it('gives up on work that never ends, and forgets work that failed', async () => {
    const work = createRunningWork()
    await expect(work.track(() => Promise.reject(new Error('x')))).rejects.toThrow('x')
    expect(work.isActive()).toBe(false)
    void work.track(() => new Promise(() => undefined))
    await work.settle(5)
    expect(work.isActive()).toBe(true)
  })
})

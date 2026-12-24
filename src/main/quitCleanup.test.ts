import { describe, expect, it } from 'vitest'
import { createQuitCleanup, type QuitSteps } from './quitCleanup'

function setup(busy: boolean, over: Partial<QuitSteps> = {}) {
  const log: string[] = []
  let settled = (): void => undefined
  const step = (name: string) => (): void => void log.push(name)
  const quit = new Promise<void>((resolve) => {
    over.quit ??= () => {
      log.push('quit')
      resolve()
    }
  })
  const cleanup = createQuitCleanup({
    isBusy: () => busy,
    stop: step('stop'),
    settle: () => {
      log.push('settle')
      return new Promise<void>((resolve) => (settled = resolve))
    },
    save: step('save'),
    sweepPartials: step('sweep'),
    removeDiscCopies: step('discs'),
    relaunch: step('relaunch'),
    quit: step('quit'),
    ...over
  })
  return { log, cleanup, quit, settle: () => settled() }
}

describe('createQuitCleanup (NT19)', () => {
  it('stops, waits, saves, sweeps and removes the disc copies, in that order', async () => {
    const t = setup(true)
    expect(t.cleanup.beforeQuit()).toBe(false)
    expect(t.cleanup.beforeQuit()).toBe(false)
    await Promise.resolve()
    expect(t.log).toEqual(['stop', 'settle'])
    t.settle()
    await t.quit
    expect(t.log).toEqual(['stop', 'settle', 'save', 'sweep', 'discs', 'quit'])
    expect(t.cleanup.beforeQuit()).toBe(true)
  })
  it('quits at once when nothing runs, and a failing step skips none of the others', () => {
    const t = setup(false, {
      save: () => {
        throw new Error('disk full')
      }
    })
    expect(t.cleanup.beforeQuit()).toBe(true)
    expect(t.log).toEqual(['stop', 'sweep', 'discs'])
  })
  it('still quits when waiting fails', async () => {
    const t = setup(true, { settle: () => Promise.reject(new Error('x')) })
    t.cleanup.beforeQuit()
    await t.quit
    expect(t.log).toEqual(['stop', 'save', 'sweep', 'discs', 'quit'])
  })
  it('opens again when it was started while closing, not before (N70)', async () => {
    const t = setup(true)
    expect(t.cleanup.startedAgain()).toBe(false)
    t.cleanup.beforeQuit()
    expect(t.cleanup.startedAgain()).toBe(true)
    await Promise.resolve()
    t.settle()
    await t.quit
    expect(t.log.slice(-2)).toEqual(['relaunch', 'quit'])
  })
  it('saves when Windows ends the session (N60)', () => {
    const t = setup(true)
    t.cleanup.endSession()
    expect(t.log).toEqual(['stop', 'save', 'discs'])
  })
})

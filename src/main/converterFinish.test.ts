import { describe, expect, it } from 'vitest'
import { finishConversion } from './converterFinish'

/** `stopDuringRename`: Pause or Cancel arrives while the rename is waiting. */
function recorder(stop: boolean, failRename = false, stopDuringRename = false): { log: string[]; run: () => Promise<'stopped' | 'done'> } {
  const log: string[] = []
  let stopped = stop
  return {
    log,
    run: () =>
      finishConversion({
        stopRequested: () => stopped,
        rename: async () => {
          log.push('rename')
          await Promise.resolve()
          if (stopDuringRename) stopped = true
          if (failRename) throw new Error('locked')
        },
        discard: () => void log.push('discard'),
        markDone: () => log.push('done'),
        link: async () => {
          log.push('link')
        }
      })
  }
}

describe('finishConversion', () => {
  it('renames, marks done, then links', async () => {
    const r = recorder(false)
    expect(await r.run()).toBe('done')
    expect(r.log).toEqual(['rename', 'done', 'link'])
  })
  it('a cancel that arrived during convert never renames, marks done or links', async () => {
    const r = recorder(true)
    expect(await r.run()).toBe('stopped')
    expect(r.log).toEqual([])
  })
  it('a stop while the rename is pending removes the copy, and marks and links nothing (N29)', async () => {
    const r = recorder(false, false, true)
    expect(await r.run()).toBe('stopped')
    expect(r.log).toEqual(['rename', 'discard'])
  })
  it('never deletes the final name when the rename did not happen (N28)', async () => {
    const before = recorder(true)
    await before.run()
    expect(before.log).not.toContain('discard')
    const failed = recorder(false, true, true)
    await expect(failed.run()).rejects.toThrow('locked')
    expect(failed.log).toEqual(['rename'])
  })
  it('a failed rename marks nothing done and links nothing', async () => {
    const r = recorder(false, true)
    await expect(r.run()).rejects.toThrow('locked')
    expect(r.log).toEqual(['rename'])
  })
})

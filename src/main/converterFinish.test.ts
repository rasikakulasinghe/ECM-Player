import { describe, expect, it } from 'vitest'
import { finishConversion } from './converterFinish'

function recorder(stop: boolean, failRename = false): { log: string[]; run: () => Promise<'stopped' | 'done'> } {
  const log: string[] = []
  return {
    log,
    run: () =>
      finishConversion({
        stopRequested: () => stop,
        rename: () => {
          log.push('rename')
          if (failRename) throw new Error('locked')
        },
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
  it('a failed rename marks nothing done and links nothing', async () => {
    const r = recorder(false, true)
    await expect(r.run()).rejects.toThrow('locked')
    expect(r.log).toEqual(['rename'])
  })
})

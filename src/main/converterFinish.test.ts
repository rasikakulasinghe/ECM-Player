import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finishConversion, takeBackCopy } from './converterFinish'
import { discardPartial, registeredPartials, sweepPartials } from './partials'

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

describe('takeBackCopy (N28)', () => {
  let dir = ''
  let output = ''
  let part = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ecm-finish-'))
    output = join(dir, 'a.mp4')
    part = `${output}.part`
    writeFileSync(output, 'copy')
  })
  afterEach(() => {
    discardPartial(part)
    rmSync(dir, { recursive: true, force: true })
  })

  it('gives the copy its .part name back, registered before the move', async () => {
    let registeredFirst = false
    const moved = await takeBackCopy(output, part, async (from, to) => {
      registeredFirst = registeredPartials().includes(part)
      writeFileSync(to, readFileSync(from))
      rmSync(from)
    })
    expect([moved, registeredFirst, existsSync(output), existsSync(part)]).toEqual([true, true, false, true])
  })
  it('a later sweep never deletes another program’s file of the final name', async () => {
    expect(await takeBackCopy(output, part)).toBe(true)
    writeFileSync(output, 'someone else')
    sweepPartials()
    expect(existsSync(part)).toBe(false)
    expect(readFileSync(output, 'utf8')).toBe('someone else')
  })
  it('deletes a copy that can’t be moved, and registers nothing', async () => {
    const locked = async (): Promise<void> => {
      throw new Error('locked')
    }
    expect(await takeBackCopy(output, part, locked)).toBe(false)
    expect(existsSync(output)).toBe(false)
    expect(registeredPartials()).toEqual([])
  })
})

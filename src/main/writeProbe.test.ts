import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { registeredPartials } from './partials'
import { canWriteIn } from './writeProbe'

let dir = ''
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ecm-probe-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('canWriteIn (N44)', () => {
  it('writes real data and leaves nothing behind', () => {
    let size = 0
    expect(
      canWriteIn(dir, (path, data) => {
        size = data.length
        writeFileSync(path, data)
      })
    ).toBe(true)
    expect(size).toBeGreaterThan(4096)
    expect(readdirSync(dir)).toEqual([])
    expect(registeredPartials()).toEqual([])
  })
  it('says no on a full drive, and removes what was partly written', () => {
    const full = (path: string): void => {
      writeFileSync(path, 'x')
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
    }
    expect(canWriteIn(dir, full)).toBe(false)
    expect(readdirSync(dir)).toEqual([])
    expect(canWriteIn(join(dir, 'gone'))).toBe(false)
  })
  it.runIf(process.platform === 'win32')('says yes when only the delete fails, and removes the file later', () => {
    const cwd = process.cwd()
    try {
      // The working folder of a program can't be deleted on Windows.
      const locked = (path: string): void => {
        mkdirSync(path)
        process.chdir(path)
      }
      expect(canWriteIn(dir, locked)).toBe(true)
      expect(registeredPartials()).toHaveLength(1)
    } finally {
      process.chdir(cwd)
    }
  })
})

import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promises as fsp } from 'node:fs'
import { CannotCleanError, copyVerified, DISK_FULL_MESSAGE, isDiskFull, writeCleanCopy, type CleanDeps } from './exportClean'

const folder = (): string => mkdtempSync(join(tmpdir(), 'ecm-export-clean-'))
const sha1 = (path: string): string => createHash('sha1').update(readFileSync(path)).digest('hex')
const deps = (over: Partial<CleanDeps> = {}): CleanDeps => ({
  copyVideo: async (_input, output) => writeFileSync(output, 'clean'),
  freeBytes: () => 1e12,
  ...over
})

function video(): { source: { path: string; kind: string; extension: string }; output: string } {
  const dir = folder()
  const path = join(dir, 'a.mp4')
  writeFileSync(path, 'tagged video')
  return { source: { path, kind: 'video', extension: '.mp4' }, output: join(dir, 'out.part') }
}

describe('writeCleanCopy (N52)', () => {
  it('returns the checksum of the cleaned file, not of the original', async () => {
    const { source, output } = video()
    expect(await writeCleanCopy(source, output, deps())).toBe(sha1(output))
    expect(sha1(output)).not.toBe(sha1(source.path))
  })

  it('asks for a video it cannot clean to be left out, and leaves no unfinished copy', async () => {
    const { source, output } = video()
    const copyVideo = async (_i: string, out: string): Promise<void> => {
      writeFileSync(out, 'half')
      throw new Error('Invalid data found')
    }
    await expect(writeCleanCopy(source, output, deps({ copyVideo }))).rejects.toBeInstanceOf(CannotCleanError)
    expect(existsSync(output)).toBe(false)
  })

  it('fails the export instead when the drive is full, whether ffmpeg says so or not', async () => {
    const { source, output } = video()
    const says = async (): Promise<void> => {
      throw Object.assign(new Error('Command failed'), { stderr: 'Error writing trailer: No space left on device' })
    }
    const silent = async (): Promise<void> => {
      throw new Error('Conversion failed')
    }
    await expect(writeCleanCopy(source, output, deps({ copyVideo: says }))).rejects.toThrow(DISK_FULL_MESSAGE)
    await expect(writeCleanCopy(source, output, deps({ copyVideo: silent, freeBytes: () => 3 }))).rejects.toThrow(DISK_FULL_MESSAGE)
  })

  it('fails the export for a source it cannot read and for a stopped run (N51)', async () => {
    const { source, output } = video()
    const copyVideo = vi.fn(async () => {
      throw new Error('aborted')
    })
    const missing = await writeCleanCopy({ ...source, path: `${source.path}.gone` }, output, deps({ copyVideo })).catch((e) => e)
    expect(missing).not.toBeInstanceOf(CannotCleanError)
    expect(copyVideo).not.toHaveBeenCalled()
    const stopped = await writeCleanCopy(source, output, deps({ copyVideo }), AbortSignal.abort()).catch((e) => e)
    expect(stopped).not.toBeInstanceOf(CannotCleanError)
  })

  it('writes nothing for a picture it cannot clean', async () => {
    const dir = folder()
    const path = join(dir, 'a.png')
    writeFileSync(path, 'not a picture')
    const output = join(dir, 'out.part')
    await expect(writeCleanCopy({ path, kind: 'image', extension: '.png' }, output, deps())).rejects.toBeInstanceOf(CannotCleanError)
    expect(existsSync(output)).toBe(false)
  })
})

describe('copyVerified (N51)', () => {
  it('gives the checksum of the original', async () => {
    const { source, output } = video()
    expect(await copyVerified(source.path, output)).toBe(sha1(source.path))
    expect(sha1(output)).toBe(sha1(source.path))
  })
  it('rejects a copy that differs from the original, and leaves none', async () => {
    const { source, output } = video()
    const copy = vi.spyOn(fsp, 'copyFile').mockImplementation(async (_from, to) => writeFileSync(String(to), 'damaged on the way'))
    try {
      await expect(copyVerified(source.path, output)).rejects.toThrow('does not match the original')
    } finally {
      copy.mockRestore()
    }
    expect(existsSync(output)).toBe(false)
  })
  it('rejects a source it cannot read', async () => {
    const { source, output } = video()
    await expect(copyVerified(`${source.path}.gone`, output)).rejects.toThrow()
  })
})

describe('isDiskFull', () => {
  it('knows the error code and ffmpeg text', () => {
    expect(isDiskFull(Object.assign(new Error('x'), { code: 'ENOSPC' }))).toBe(true)
    expect(isDiskFull(new Error('Invalid data'))).toBe(false)
  })
})

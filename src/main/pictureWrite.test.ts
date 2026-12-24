import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { NoFreeNameError, uniqueOutputPath, writeInFirstFolder, type PictureWriteIo } from './pictureWrite'

const visit = join('D:', 'visit')
const images = join(visit, 'images')
const fallback = join('D:', 'appdata', 'captures')
const name = { stem: 'loop', suffix: '_f3', ext: '.png' }
const fail = (code: string): Error => Object.assign(new Error(code), { code })
const failing = (code: string) => async (): Promise<never> => {
  throw fail(code)
}

describe('uniqueOutputPath', () => {
  it('numbers past files on disk and paths already reserved', () => {
    const reserved = new Set<string>()
    const onDisk = new Set([join(visit, 'loop_f3.png')])
    const next = (): string => uniqueOutputPath(visit, 'loop', '_f3', '.png', reserved, (p) => onDisk.has(p))
    expect(next()).toBe(join(visit, 'loop_f3 (2).png'))
    expect(next()).toBe(join(visit, 'loop_f3 (3).png'))
  })

  it.runIf(process.platform === 'win32')('treats a reserved path in another letter case as taken (F10)', () => {
    const reserved = new Set([join(visit, 'loop_f3.png').toUpperCase()])
    expect(uniqueOutputPath(visit, 'loop', '_f3', '.png', reserved, () => false)).toBe(join(visit, 'loop_f3 (2).png'))
  })

  it('gives up with a typed error', () => {
    expect(() => uniqueOutputPath(visit, 'loop', '_f3', '.png', new Set(), () => true)).toThrow(NoFreeNameError)
  })
})

describe('writeInFirstFolder', () => {
  const io = (over: Partial<PictureWriteIo> = {}): PictureWriteIo => ({
    exists: (p) => p === visit || p === fallback,
    mkdir: async () => undefined,
    write: async () => undefined,
    ...over
  })

  it('makes a missing folder only when its parent exists', async () => {
    const made: string[] = []
    const gone = join('D:', 'moved', 'images')
    const result = await writeInFirstFolder([gone, images], name, new Set(), io({ mkdir: async (dir) => made.push(dir) }))
    expect(made).toEqual([images])
    expect(result).toEqual({ path: join(images, 'loop_f3.png'), elsewhere: true })
  })

  it('falls back from a folder that cannot take files, releasing the name it reserved', async () => {
    const reserved = new Set<string>()
    const write = async (p: string): Promise<void> => {
      if (p.startsWith(visit)) throw fail('EROFS')
    }
    const result = await writeInFirstFolder([visit, fallback], name, reserved, io({ write }))
    expect(result).toEqual({ path: join(fallback, 'loop_f3.png'), elsewhere: true })
    expect([...reserved]).toEqual([result.path])
  })

  it('also falls back when a folder has no free name left', async () => {
    const exists = (p: string): boolean => p === visit || p === fallback || p.startsWith(join(visit, 'loop'))
    await expect(writeInFirstFolder([visit, fallback], name, new Set(), io({ exists }))).resolves.toMatchObject({ elsewhere: true })
  })

  it('stops on any other error, and reports the last one when no folder works', async () => {
    const write = vi.fn(failing('EINVAL'))
    await expect(writeInFirstFolder([visit, fallback], name, new Set(), io({ write }))).rejects.toThrow('EINVAL')
    expect(write).toHaveBeenCalledTimes(1)
    await expect(writeInFirstFolder([visit], name, new Set(), io({ write: failing('ENOSPC') }))).rejects.toThrow('ENOSPC')
    await expect(writeInFirstFolder([], name, new Set(), io())).rejects.toThrow('No folder')
  })
})

it('uses the next folder on a failing or disconnected drive (N50)', async () => {
  for (const code of ['EIO', 'UNKNOWN', 'ENAMETOOLONG', 'ENOTDIR', 'EMFILE']) {
    const write = async (path: string): Promise<void> => {
      if (path.startsWith(visit)) throw fail(code)
    }
    const result = await writeInFirstFolder([visit, fallback], name, new Set(), { exists: (p) => p === visit || p === fallback, mkdir: async () => undefined, write })
    expect(result, code).toEqual({ path: join(fallback, 'loop_f3.png'), elsewhere: true })
  }
})

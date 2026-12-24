import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createRefResolver } from './dicomRefs'

const root = join('D:', 'disc')
const listing = (files: string[]) => async (dir: string): Promise<string[]> => files.filter((f) => f.startsWith(dir)).map((f) => f.slice(dir.length + 1))

describe('createRefResolver (V-12, N42)', () => {
  it('resolves a backslash-joined reference inside the disc, in either letter case', async () => {
    const file = join(root, 'DICOM', 'im1')
    const resolve = createRefResolver(root, listing([file]))
    expect(await resolve('DICOM\\im1')).toBe(file)
    expect(await resolve('DICOM\\IM1')).toBe(file)
    expect(await resolve('DICOM\\IM2')).toBeNull()
  })

  it('refuses a reference that climbs out or is absolute, without looking', async () => {
    const list = vi.fn(async () => ['outside', 'win.ini', 'passwd', 'x', 'f'])
    const resolve = createRefResolver(root, list)
    for (const raw of ['..\\..\\outside', 'DICOM/../../outside', 'C:\\Windows\\win.ini', '\\Windows\\win.ini', '/etc/passwd', '\\\\server\\share\\f', '.. \\x', '', undefined]) {
      expect(await resolve(raw)).toBeNull()
    }
    expect(list).not.toHaveBeenCalled()
  })

  it('lists each folder once, and finds nothing in one that cannot be listed', async () => {
    const list = vi.fn(async () => ['a', 'b'])
    const resolve = createRefResolver(root, list)
    await Promise.all(['D\\a', 'D\\b', 'D\\c'].map(resolve))
    expect(list).toHaveBeenCalledTimes(1)
    expect(await createRefResolver(root, () => Promise.reject(new Error('EIO')))('D\\a')).toBeNull()
  })
})

import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveReferencedFile, type RefFs } from './dicomRefs'

const root = join('D:', 'disc')
const disc = (files: string[], exists = (path: string) => files.includes(path)): RefFs => ({
  existsSync: exists,
  readdirSync: (dir) => files.filter((f) => f.startsWith(dir)).map((f) => f.slice(dir.length + 1))
})

describe('resolveReferencedFile (V-12)', () => {
  it('resolves a backslash-joined reference inside the disc', () => {
    const file = join(root, 'DICOM', 'IM1')
    expect(resolveReferencedFile(root, 'DICOM\\IM1', disc([file]))).toBe(file)
  })

  it('refuses a reference that climbs out or is absolute, even when the target exists', () => {
    const anything = disc([], () => true)
    for (const raw of ['..\\..\\outside', 'DICOM/../../outside', 'C:\\Windows\\win.ini', '\\Windows\\win.ini', '/etc/passwd', '\\\\server\\share\\f', '.. \\x', '', undefined]) {
      expect(resolveReferencedFile(root, raw, anything)).toBeNull()
    }
  })

  it('falls back to a name that differs only in case', () => {
    const file = join(root, 'DICOM', 'im1')
    expect(resolveReferencedFile(root, 'DICOM\\IM1', disc([file]))).toBe(file)
    expect(resolveReferencedFile(root, 'DICOM\\IM2', disc([file]))).toBeNull()
  })

  it('is null when the folder cannot be listed', () => {
    const broken: RefFs = {
      existsSync: () => false,
      readdirSync: () => {
        throw new Error('ENOENT')
      }
    }
    expect(resolveReferencedFile(root, 'DICOM\\IM1', broken)).toBeNull()
  })
})

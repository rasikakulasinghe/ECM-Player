import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, promises as fsp, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configurePartials, registerPartial, registeredPartials, sweepPartials, unregisterPartial } from './partials'
import { copyPackageFile, copyViaPart, renamePartFolderToFinal, reservePartFolder, writeFileViaTemp } from './partFiles'

const sha1 = (path: string): string => createHash('sha1').update(readFileSync(path)).digest('hex')

function freshRegistry(): string {
  const userData = mkdtempSync(join(tmpdir(), 'ecm-partfiles-reg-'))
  configurePartials(userData)
  sweepPartials()
  return userData
}

const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code })

describe('export .part folder (A-46)', () => {
  it('reserves "<name>.part", skipping names whose final folder or .part already exists', () => {
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    mkdirSync(join(dest, 'Cases'))
    mkdirSync(join(dest, 'Cases (2).part'))
    expect(reservePartFolder(dest, 'Cases')).toBe(join(dest, 'Cases (3).part'))
    expect(existsSync(join(dest, 'Cases (3).part'))).toBe(true)
  })

  it('renames a finished .part to the final name, or the next free "(n)" if it was taken meanwhile', async () => {
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    writeFileSync(join(part, 'export.json'), '{}')
    mkdirSync(join(dest, 'Cases')) // another export finished under this name while ours was written
    const final = await renamePartFolderToFinal(dest, 'Cases', part)
    expect(final).toBe(join(dest, 'Cases (2)'))
    expect(existsSync(join(final, 'export.json'))).toBe(true)
    expect(existsSync(part)).toBe(false)
  })

  it('a crash mid-write leaves only the registered .part, which the next startup removes', () => {
    freshRegistry()
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    registerPartial(part)
    writeFileSync(join(part, 'half.mp4'), 'half')
    sweepPartials() // next startup
    expect(readdirSync(dest)).toEqual([])
  })

  it('a stale registry entry (unregister never persisted) only names the .part, never the finished export', async () => {
    const userData = freshRegistry()
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    registerPartial(part)
    writeFileSync(join(part, 'export.json'), '{}')
    const final = await renamePartFolderToFinal(dest, 'Cases', part)
    // The unregister can't be persisted (a directory where the registry's .tmp goes), so the
    // file on disk still lists the entry -- then the app "restarts" from that file.
    mkdirSync(join(userData, 'partial-outputs.json.tmp'))
    unregisterPartial(part)
    expect(JSON.parse(readFileSync(join(userData, 'partial-outputs.json'), 'utf8'))).toEqual([part])
    configurePartials(userData)
    sweepPartials()
    expect(existsSync(final)).toBe(true)
    expect(readFileSync(join(final, 'export.json'), 'utf8')).toBe('{}')
  })

  it('moves on to the next "(n)" when the target appears between picking the name and the rename', async () => {
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    let calls = 0
    const rename = async (from: string, to: string): Promise<void> => {
      calls++
      if (calls === 1) {
        mkdirSync(to) // another export finished under this name just now
        throw errno('EPERM')
      }
      await fsp.rename(from, to)
    }
    const final = await renamePartFolderToFinal(dest, 'Cases', part, rename, 1)
    expect(final).toBe(join(dest, 'Cases (2)'))
    expect(existsSync(part)).toBe(false)
  })

  it('retries the same name after a transient EPERM with the target absent', async () => {
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    const targets: string[] = []
    const rename = async (from: string, to: string): Promise<void> => {
      targets.push(to)
      if (targets.length === 1) throw errno('EPERM') // a scanner briefly holds the folder
      await fsp.rename(from, to)
    }
    const final = await renamePartFolderToFinal(dest, 'Cases', part, rename, 1)
    expect(final).toBe(join(dest, 'Cases'))
    expect(targets).toEqual([join(dest, 'Cases'), join(dest, 'Cases')])
    expect(existsSync(final)).toBe(true)
  })

  it('rethrows a persistent non-transient error and keeps the .part', async () => {
    const dest = mkdtempSync(join(tmpdir(), 'ecm-export-'))
    const part = reservePartFolder(dest, 'Cases')
    let calls = 0
    const rename = async (): Promise<void> => {
      calls++
      throw errno('EXDEV')
    }
    await expect(renamePartFolderToFinal(dest, 'Cases', part, rename, 1)).rejects.toThrow('EXDEV')
    expect(calls).toBe(1)
    expect(existsSync(part)).toBe(true)
  })
})

describe('import copy via .part (E-43)', () => {
  it('copies when the destination is missing, leaving no .part and nothing registered', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'out', 'clip.mp4')
    mkdirSync(join(dir, 'out'))
    writeFileSync(src, 'full video bytes')
    expect(await copyViaPart(src, dest, sha1(src))).toBe('copied')
    expect(readFileSync(dest, 'utf8')).toBe('full video bytes')
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(registeredPartials()).toEqual([])
  })

  it('reuses an existing copy whose checksum matches', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'clip.mp4')
    writeFileSync(src, 'full video bytes')
    writeFileSync(dest, 'full video bytes')
    expect(await copyViaPart(src, dest, sha1(src))).toBe('reused')
  })

  it('replaces a truncated existing copy whose checksum differs', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'clip.mp4')
    writeFileSync(src, 'full video bytes')
    writeFileSync(dest, 'full vi')
    expect(await copyViaPart(src, dest, sha1(src))).toBe('copied')
    expect(readFileSync(dest, 'utf8')).toBe('full video bytes')
    expect(registeredPartials()).toEqual([])
  })

  it('reuses an existing copy when the checksum is unknown (undefined)', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'clip.mp4')
    writeFileSync(src, 'full video bytes')
    writeFileSync(dest, 'full vi')
    expect(await copyViaPart(src, dest, undefined)).toBe('reused')
    expect(readFileSync(dest, 'utf8')).toBe('full vi')
  })

  it("treats an empty checksum ('' -- export could not hash the file) as unknown, not as a match", async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'clip.mp4')
    writeFileSync(src, 'full video bytes')
    writeFileSync(dest, 'full vi')
    expect(await copyViaPart(src, dest, '')).toBe('reused')
  })

  it('refuses a copy that does not match the package checksum, leaving nothing behind (F7)', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const src = join(dir, 'src.mp4')
    const dest = join(dir, 'clip.mp4')
    writeFileSync(src, 'damaged bytes')
    await expect(copyViaPart(src, dest, 'a'.repeat(40))).rejects.toThrow(/does not match/)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(registeredPartials()).toEqual([])
  })

  describe('copyPackageFile (N13)', () => {
    let dir: string
    let good: string
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'ecm-src-'))
      good = join(dir, 'good.mp4')
      writeFileSync(good, 'data')
    })
    afterEach(() => rmSync(dir, { recursive: true, force: true }))

    it('reports a source it cannot read', async () => {
      // A folder can be neither copied nor read as a file.
      expect(await copyPackageFile(dir, join(dir, 'a.mp4'), undefined)).toBe('unreadable')
    })
    it('reports a damaged source', async () => {
      expect(await copyPackageFile(good, join(dir, 'b.mp4'), 'not-its-checksum')).toBe('damaged')
    })
    it('throws when the destination is at fault', async () => {
      await expect(copyPackageFile(good, join(dir, 'no-such-folder', 'c.mp4'), undefined)).rejects.toThrow()
    })
    it('tries once more when the source was only busy for a moment, but not on a full disk', async () => {
      let calls = 0
      const failing = (code: string, times: number) => async (): Promise<'copied'> => {
        if (calls++ < times) throw Object.assign(new Error(code), { code })
        return 'copied'
      }
      expect(await copyPackageFile(good, 'x', undefined, failing('EIO', 1))).toBeNull()
      calls = 0
      await expect(copyPackageFile(good, 'x', undefined, failing('ENOSPC', 1))).rejects.toThrow('ENOSPC')
      expect(calls).toBe(1)
    })
    it('returns null for a finished copy', async () => {
      expect(await copyPackageFile(good, join(dir, 'd.mp4'), undefined)).toBeNull()
    })
  })

  it('copies a read-only file, as on a CD; the copy is writable and the source is unchanged (N12)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecm-ro-'))
    const from = join(dir, 'cd.mp4')
    const to = join(dir, 'copy.mp4')
    writeFileSync(from, 'data')
    chmodSync(from, 0o444)
    expect(await copyViaPart(from, to, undefined)).toBe('copied')
    expect(readFileSync(to, 'utf8')).toBe('data')
    expect(statSync(to).mode & 0o200).toBe(0o200)
    expect(statSync(from).mode & 0o200).toBe(0)
    chmodSync(from, 0o666)
    rmSync(dir, { recursive: true, force: true })
  })

  it('a failed copy removes its .part, leaves the destination alone and rethrows', async () => {
    freshRegistry()
    const dir = mkdtempSync(join(tmpdir(), 'ecm-import-'))
    const dest = join(dir, 'clip.mp4')
    await expect(copyViaPart(join(dir, 'missing.mp4'), dest, 'abc')).rejects.toThrow()
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(registeredPartials()).toEqual([])
  })
})

describe('writeFileViaTemp (capture and in-place re-save)', () => {
  it('leaves only the final file, with nothing left registered', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecm-write-'))
    const target = join(dir, 'pic.png')
    await writeFileViaTemp(target, `${target}.part`, Buffer.from('png-bytes'))
    expect(readFileSync(target, 'utf8')).toBe('png-bytes')
    expect(readdirSync(dir)).toEqual(['pic.png'])
    expect(registeredPartials()).not.toContain(`${target}.part`)
  })
  it('overwrites an existing file in place through a hidden temp', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecm-write-'))
    const target = join(dir, 'pic.png')
    writeFileSync(target, 'old')
    await writeFileViaTemp(target, join(dir, '.pic.png.tmp'), Buffer.from('new'))
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['pic.png'])
  })
  it('on failure removes the temp, unregisters it, keeps the old file and rethrows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecm-write-'))
    const target = join(dir, 'pic.png')
    mkdirSync(target) // a directory cannot be replaced by a file: the rename fails
    await expect(writeFileViaTemp(target, `${target}.part`, Buffer.from('x'))).rejects.toThrow()
    expect(existsSync(`${target}.part`)).toBe(false)
    expect(registeredPartials()).not.toContain(`${target}.part`)
  })
})

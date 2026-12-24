import { describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  configurePartials,
  discardPartial,
  driveIsAway,
  parsePartials,
  registerPartial,
  registeredPartials,
  sweepList,
  sweepPartials,
  unregisterPartial,
  withRegisteredPartial,
  withPartial,
  withoutPartial
} from './partials'

describe('partial-output list helpers', () => {
  it('adds a path once, case-insensitively', () => {
    let list = withPartial([], 'C:\\P\\a.mp4.part')
    list = withPartial(list, 'c:\\p\\A.MP4.PART')
    expect(list).toEqual(['C:\\P\\a.mp4.part'])
  })

  it('removes a path case-insensitively and leaves others', () => {
    expect(withoutPartial(['C:\\a.part', 'C:\\b.part'], 'c:\\A.PART')).toEqual(['C:\\b.part'])
  })

  it('parses a stored list, tolerating garbage', () => {
    expect(parsePartials(null)).toEqual([])
    expect(parsePartials('not json')).toEqual([])
    expect(parsePartials('{"a":1}')).toEqual([])
    expect(parsePartials('["x", 3, "", "X", "y"]')).toEqual(['x', 'y'])
  })

  it('keeps only the entries whose removal failed', () => {
    const removed: string[] = []
    const kept = sweepList(['a', 'locked', 'b'], (p) => {
      if (p === 'locked') throw new Error('EBUSY')
      removed.push(p)
    })
    expect(removed).toEqual(['a', 'b'])
    expect(kept).toEqual(['locked'])
  })
})

describe('partial-output registry', () => {
  it('persists, survives a restart and sweeps only registered paths', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ecm-partials-'))
    const visit = mkdtempSync(join(tmpdir(), 'ecm-visit-'))
    configurePartials(userData)
    sweepPartials()

    const part = join(visit, 'clip.mp4.part')
    const seqPart = join(visit, 'clip.part')
    const finished = join(visit, 'done.mp4.part')
    const unrelated = join(visit, 'source.avi')
    writeFileSync(part, 'half')
    mkdirSync(seqPart)
    writeFileSync(join(seqPart, 'frame_00001.png'), 'x')
    writeFileSync(finished, 'whole')
    writeFileSync(unrelated, 'src')

    registerPartial(part)
    registerPartial(seqPart)
    registerPartial(finished)
    unregisterPartial(finished)

    const stored = JSON.parse(readFileSync(join(userData, 'partial-outputs.json'), 'utf8'))
    expect(stored).toEqual([part, seqPart])

    // A "restart": reload from disk, then the startup sweep.
    configurePartials(userData)
    sweepPartials()
    expect(existsSync(part)).toBe(false)
    expect(existsSync(seqPart)).toBe(false)
    expect(existsSync(finished)).toBe(true)
    expect(existsSync(unrelated)).toBe(true)
    expect(registeredPartials()).toEqual([])
  })

  it('a failed unregister persist is retried by the next sweep, so a restart removes nothing (A-46)', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ecm-partials-'))
    const out = mkdtempSync(join(tmpdir(), 'ecm-out-'))
    configurePartials(userData)
    sweepPartials()
    const registry = join(userData, 'partial-outputs.json')

    const part = join(out, 'Export.part')
    mkdirSync(part)
    registerPartial(part)
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual([part])

    // The export finishes, but the registry can't be written (a directory where its .tmp goes).
    const blocker = `${registry}.tmp`
    mkdirSync(blocker)
    unregisterPartial(part)
    expect(registeredPartials()).toEqual([])
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual([part])

    // The lock clears; the quit sweep must rewrite the (now empty) list even though nothing is registered.
    rmSync(blocker, { recursive: true })
    sweepPartials()
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual([])

    // A "restart": nothing is listed, so nothing is removed.
    configurePartials(userData)
    sweepPartials()
    expect(registeredPartials()).toEqual([])
    expect(existsSync(part)).toBe(true)
  })

  it('unregistering an unlisted path retries a failed persist, so disk matches memory again', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ecm-partials-'))
    const out = mkdtempSync(join(tmpdir(), 'ecm-out-'))
    configurePartials(userData)
    sweepPartials()
    const registry = join(userData, 'partial-outputs.json')
    const kept = join(out, 'a.mp4.part')
    const done = join(out, 'b.mp4.part')
    registerPartial(kept)
    registerPartial(done)

    const blocker = `${registry}.tmp`
    mkdirSync(blocker)
    unregisterPartial(done)
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual([kept, done])

    rmSync(blocker, { recursive: true })
    unregisterPartial(join(out, 'never-registered.part'))
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual([kept])
    expect(registeredPartials()).toEqual([kept])
    unregisterPartial(kept)
  })

  it('discards one partial and forgets it', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ecm-partials-'))
    const dir = mkdtempSync(join(tmpdir(), 'ecm-out-'))
    configurePartials(userData)
    sweepPartials()
    const part = join(dir, 'x.png.part')
    writeFileSync(part, 'x')
    registerPartial(part)
    discardPartial(part)
    expect(existsSync(part)).toBe(false)
    expect(registeredPartials()).toEqual([])
  })
})

describe('withRegisteredPartial', () => {
  const setup = (): string => {
    configurePartials(mkdtempSync(join(tmpdir(), 'ecm-partials-')))
    sweepPartials()
    return join(mkdtempSync(join(tmpdir(), 'ecm-export-')), 'Export')
  }

  it('registers while working and unregisters on success', async () => {
    const root = setup()
    const result = await withRegisteredPartial(
      root,
      async () => {
        expect(registeredPartials()).toEqual([root])
        return 'ok'
      },
      async () => undefined
    )
    expect(result).toBe('ok')
    expect(registeredPartials()).toEqual([])
  })

  it('on failure runs undo, unregisters and rethrows', async () => {
    const root = setup()
    let undone = false
    await expect(
      withRegisteredPartial(
        root,
        async () => {
          throw new Error('disk full')
        },
        async () => {
          undone = true
        }
      )
    ).rejects.toThrow('disk full')
    expect(undone).toBe(true)
    expect(registeredPartials()).toEqual([])
  })

  it('stays registered when undo fails, so the next startup removes it', async () => {
    const root = setup()
    await expect(
      withRegisteredPartial(
        root,
        async () => {
          throw new Error('disk full')
        },
        async () => {
          throw new Error('EBUSY')
        }
      )
    ).rejects.toThrow(/disk full.*could not be removed/)
    expect(registeredPartials()).toEqual([root])
  })
})

describe('a partial on an unplugged drive (N18)', () => {
  it('knows a missing drive from a missing file', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ecm-away-'))
    expect(driveIsAway(join(folder, 'gone.part'))).toBe(false)
    expect(driveIsAway(join(folder, 'gone.part'), () => false)).toBe(true)
    rmSync(folder, { recursive: true, force: true })
  })

  // A drive letter that is not in use, if there is one (Windows only).
  const letter = process.platform === 'win32' ? [...'QXYZWVUT'].find((l) => !existsSync(`${l}:\\`)) : undefined
  it.skipIf(!letter)('stays registered through a failed write, a discard and a sweep', async () => {
    configurePartials(mkdtempSync(join(tmpdir(), 'ecm-partials-')))
    const part = `${letter}:\\Export.part`
    const work = async (): Promise<never> => {
      throw new Error('ENOENT')
    }
    await expect(withRegisteredPartial(part, work, async () => rmSync(part, { force: true }))).rejects.toThrow()
    expect(registeredPartials()).toContain(part)
    discardPartial(part)
    sweepPartials()
    expect(registeredPartials()).toContain(part)
    unregisterPartial(part)
  })
})

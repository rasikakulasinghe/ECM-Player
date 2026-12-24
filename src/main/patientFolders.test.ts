import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findPatientFolders, visitDate, type FolderEntry } from './patientFolders'

interface Tree {
  [name: string]: Tree | 'file' | 'denied'
}

const ROOT = 'root'

/** An in-memory `readdir` over `tree`; a 'denied' folder throws like a permission error. */
function fakeReaddir(tree: Tree, read: string[] = [], root = ROOT): (path: string) => Promise<FolderEntry[]> {
  const nodes = new Map<string, Tree | 'denied'>()
  function add(path: string, node: Tree | 'denied'): void {
    nodes.set(path, node)
    if (node === 'denied') return
    for (const [name, child] of Object.entries(node)) if (child !== 'file') add(join(path, name), child)
  }
  add(root, tree)
  return async (path) => {
    read.push(path)
    const node = nodes.get(path)
    if (node === undefined || node === 'denied') throw new Error('EPERM: operation not permitted')
    return Object.entries(node).map(([name, child]) => ({ name, isDirectory: () => child !== 'file' }))
  }
}

const find = (tree: Tree) => findPatientFolders(ROOT, fakeReaddir(tree))
const dates = async (tree: Tree) => (await find(tree)).folders.map((f) => [f.parsed.patientId, visitDate(f, [])])

describe('findPatientFolders', () => {
  it('finds a dated patient folder inside a day folder, keeping its own date', async () => {
    const { folders, skipped } = await find({ '02-12-2026': { '1_26_NAME_20261201': {} } })
    expect(folders).toMatchObject([
      { path: join(ROOT, '02-12-2026', '1_26_NAME_20261201'), folderName: '1_26_NAME_20261201', enclosingDate: '2026-12-02' }
    ])
    expect(visitDate(folders[0], [])).toBe('2026-12-01')
    expect(skipped).toEqual([])
  })

  it('dates a dateless patient folder from the enclosing day folder, even through another folder', async () => {
    expect(await dates({ '02-12-2026': { '1_26_NAME': {} } })).toEqual([['1', '2026-12-02']])
    expect(await dates({ '02-12-2026': { morning: { '1_26_NAME': {} } } })).toEqual([['1', '2026-12-02']])
  })

  it('dates a dateless patient folder from the root when the root is a day folder', async () => {
    const root = join('data', '02-12-2026')
    const [folder] = (await findPatientFolders(root, fakeReaddir({ '1_26_NAME': {} }, [], root))).folders
    expect(visitDate(folder, [])).toBe('2026-12-02')
  })

  it('falls back to the earliest dated file name, else leaves the visit undated', async () => {
    const [folder] = (await find({ '02-12-202': { '1_26_NAME': {} } })).folders
    expect(folder.enclosingDate).toBeNull()
    expect(visitDate(folder, ['1_26_NAME_20261105120000000.avi', 'notes.txt', '1_26_NAME_20261103090000000.avi'])).toBe('2026-11-03')
    expect(visitDate(folder, ['clip.avi'])).toBeNull()
  })

  it('still finds a patient folder directly under the root', async () => {
    expect(await dates({ '1_26_NAME_20261201': {} })).toEqual([['1', '2026-12-01']])
  })

  it('reports a container only when nothing below it is a patient, and only its top level', async () => {
    const { folders, skipped } = await find({
      '02-12-2026': { '1_26_NAME': {}, junk: { deeper: {} } },
      empty: { a: { b: {} } },
      'readme.txt': 'file'
    })
    expect(folders).toHaveLength(1)
    expect(skipped).toEqual([join('02-12-2026', 'junk'), 'empty'])
  })

  it('reports an impossible date as skipped', async () => {
    const { folders, skipped } = await find({ '1_26_NAME_20261399': {} })
    expect(folders).toEqual([])
    expect(skipped).toEqual(['1_26_NAME_20261399'])
  })

  it('does not search patient, hidden or app folders', async () => {
    const read: string[] = []
    const inner: Tree = { '2_26_OTHER': {} }
    const result = await findPatientFolders(
      ROOT,
      fakeReaddir({ '1_26_NAME': inner, '.cache': inner, '$RECYCLE.BIN': inner, images: inner, Converted: inner, _Imported: inner }, read)
    )
    expect(result.folders.map((f) => f.folderName)).toEqual(['1_26_NAME'])
    expect(result.skipped).toEqual([])
    expect(read).toEqual([ROOT])
  })

  it('stops three levels below the root', async () => {
    expect((await find({ a: { b: { '1_26_NAME': {} } } })).folders).toHaveLength(1)
    const tooDeep = await find({ a: { b: { c: { '1_26_NAME': {} } } } })
    expect(tooDeep.folders).toEqual([])
    expect(tooDeep.skipped).toEqual(['a'])
  })

  it('carries on past an unreadable folder and reports it', async () => {
    const { folders, skipped } = await find({ locked: 'denied', '1_26_NAME': {} })
    expect(folders).toHaveLength(1)
    expect(skipped).toEqual(['locked (could not read: EPERM: operation not permitted)'])
  })

  it('throws when the root cannot be read', async () => {
    await expect(findPatientFolders('missing', fakeReaddir({}))).rejects.toThrow('EPERM')
  })
})

describe('a source that is itself a patient folder (N19)', () => {
  const root = join('data', '02-12-2026', '1_26_NAME')
  it('is found, dated from its day folder, with nothing reported as skipped', async () => {
    const { folders, skipped } = await findPatientFolders(root, fakeReaddir({ images: {}, extra: {}, 'a.mp4': 'file' }, [], root))
    expect(folders).toMatchObject([{ path: root, folderName: '1_26_NAME', enclosingDate: '2026-12-02' }])
    expect(skipped).toEqual([])
  })
  it('gives way to patient folders inside it', async () => {
    const { folders } = await findPatientFolders(root, fakeReaddir({ '2_26_OTHER': {} }, [], root))
    expect(folders.map((f) => f.folderName)).toEqual(['2_26_OTHER'])
  })
})

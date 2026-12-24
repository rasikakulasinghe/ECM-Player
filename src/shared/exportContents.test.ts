import { describe, expect, it } from 'vitest'
import type { PlaylistItemNode, Recording } from './types'
import { exportCopyPlan, hasFilesToCopy, leftOutLines, maskShapesJson, neededBytes, pruneExcluded, runOrUndo } from './exportContents'

const node = (id: number, kind: PlaylistItemNode['kind'], children: PlaylistItemNode[] = []): PlaylistItemNode =>
  ({ id, kind, position: id, recording: null, name: `n${id}`, folderPath: null, linkedAt: null, missing: false, children }) as PlaylistItemNode

describe('pruneExcluded', () => {
  const tree = [node(1, 'recording'), node(2, 'group', [node(3, 'recording'), node(4, 'recording')]), node(5, 'linked_folder', [node(6, 'recording')])]

  it('keeps everything when nothing is excluded', () => {
    expect(pruneExcluded(tree, new Set())).toEqual(tree)
  })

  it('drops an unticked file, and a whole unticked group or folder', () => {
    const ids = (items: PlaylistItemNode[]): number[] => items.flatMap((i) => [i.id, ...ids(i.children)])
    expect(ids(pruneExcluded(tree, new Set([3])))).toEqual([1, 2, 4, 5, 6])
    expect(ids(pruneExcluded(tree, new Set([2, 5])))).toEqual([1])
  })

  it('prunes at any depth', () => {
    const deep = [node(10, 'group', [node(11, 'group', [node(12, 'recording'), node(13, 'recording')])])]
    const ids = (items: PlaylistItemNode[]): number[] => items.flatMap((i) => [i.id, ...ids(i.children)])
    expect(ids(pruneExcluded(deep, new Set([12])))).toEqual([10, 11, 13])
    expect(ids(pruneExcluded(deep, new Set([11])))).toEqual([10])
  })
})

describe('exportCopyPlan / neededBytes', () => {
  const rec = (id: number): Recording => ({ id, filePath: `C:/m/${id}.mp4`, fileName: `${id}.mp4` }) as Recording
  const file = (itemId: number, recordingId: number): PlaylistItemNode => ({ ...node(itemId, 'recording'), recording: rec(recordingId) })
  const ids = (rs: Recording[]): number[] => rs.map((r) => r.id)

  it('dedupes a recording within a playlist (including inside groups), but not across playlists', () => {
    const a = [file(1, 100), node(2, 'group', [file(3, 100), file(4, 200)])]
    const b = [file(5, 100)]
    const plans = exportCopyPlan([a, b], () => true)
    expect(plans.map((p) => ids(p.present))).toEqual([[100, 200], [100]])
    expect(plans.every((p) => p.missing.length === 0)).toBe(true)
  })

  it('splits files missing from disk out of the copy list', () => {
    const plans = exportCopyPlan([[file(1, 1), file(2, 2), file(3, 3)]], (r) => r.id !== 2)
    expect(ids(plans[0].present)).toEqual([1, 3])
    expect(ids(plans[0].missing)).toEqual([2])
  })

  it('counts a file shared by two playlists twice, and missing files not at all', () => {
    const size = 100 * 1024 * 1024
    const plans = exportCopyPlan([[file(1, 1), file(2, 9)], [file(3, 1)]], (r) => r.id !== 9)
    expect(neededBytes(plans, () => size)).toBe(2 * size)
  })

  it('counts a recording item whose recording is gone instead of dropping it silently (F43)', () => {
    const plans = exportCopyPlan([[file(1, 1), node(2, 'recording'), node(3, 'group', [node(4, 'recording')])]], () => true)
    expect(plans[0].unavailable).toBe(2)
    expect(ids(plans[0].present)).toEqual([1])
  })

  it('has nothing to copy when every ticked file is missing', () => {
    expect(hasFilesToCopy(exportCopyPlan([[file(1, 1)], [file(2, 2)]], () => false))).toBe(false)
    expect(hasFilesToCopy(exportCopyPlan([[file(1, 1)], [file(2, 2)]], (r) => r.id === 2))).toBe(true)
  })
})

describe('runOrUndo', () => {
  it('returns the result and never undoes on success', async () => {
    let undone = false
    await expect(runOrUndo(async () => 7, async () => { undone = true })).resolves.toBe(7)
    expect(undone).toBe(false)
  })

  it('undoes on failure and rethrows the original error unchanged', async () => {
    let undone = false
    const boom = new Error('ENOSPC')
    await expect(runOrUndo(async () => { throw boom }, async () => { undone = true })).rejects.toBe(boom)
    expect(undone).toBe(true)
  })

  it('says the partial folder is still there when the undo fails, keeping the original as cause', async () => {
    const boom = new Error('ENOSPC')
    const err = await runOrUndo(async () => { throw boom }, async () => { throw new Error('rm failed') }).catch((e: unknown) => e as Error)
    expect(err).not.toBe(boom)
    expect(err.message).toBe('ENOSPC The partly written export folder could not be removed; delete it by hand.')
    expect(err.cause).toBe(boom)
  })
})

describe('maskShapesJson (F19)', () => {
  const mask = (t: string): string => t.replace(/ALVAREZ/g, 'Patient 01')

  it('masks the words of text shapes and leaves other shapes alone', () => {
    const shapes = [
      { id: 'a', kind: 'text', color: '#fff', width: 2, at: { x: 1, y: 2 }, text: 'ALVAREZ LAD', fontSize: 20, bg: null },
      { id: 'b', kind: 'arrow', color: '#fff', width: 2, from: { x: 0, y: 0 }, to: { x: 5, y: 5 } }
    ]
    const out = JSON.parse(maskShapesJson(JSON.stringify(shapes), mask))
    expect(out[0].text).toBe('Patient 01 LAD')
    expect(out[0].at).toEqual({ x: 1, y: 2 })
    expect(out[1]).toEqual(shapes[1])
  })

  it('fails closed on unreadable or non-array JSON', () => {
    expect(maskShapesJson('not json', mask)).toBe('[]')
    expect(maskShapesJson('{"text":"ALVAREZ"}', mask)).toBe('[]')
  })
})

describe('leftOutLines (N52)', () => {
  it('counts and names the files left out, and says nothing when there are none', () => {
    expect(leftOutLines('could not be cleaned', ['Patient 01 video 1', 'Patient 02 video 3'])).toEqual([
      'Left out (could not be cleaned): 2',
      '  - Patient 01 video 1',
      '  - Patient 02 video 3',
      ''
    ])
    expect(leftOutLines('could not be cleaned', [])).toEqual([])
  })
})

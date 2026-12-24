import { describe, expect, it } from 'vitest'
import type { FolderHit } from '@shared/types'
import { filterFolderHits, markShown, mergeKeepItems, partitionKeepDecision, planCompareClose, carryOutKeepDecision, keepAnswer, keepQuestion, type KeepDeps } from './compareBorrow'

const asIs = (text: string): string => text

describe('planCompareClose', () => {
  it('asks about borrowed files shown on the right', () => {
    expect(planCompareClose({ borrowed: [1, 2], shown: [1, 2], leftId: 9 })).toEqual({ prompt: [1, 2], release: [], keepSilently: [] })
  })

  it('releases borrowed files never shown', () => {
    expect(planCompareClose({ borrowed: [1, 2], shown: [2], leftId: 9 })).toEqual({ prompt: [2], release: [1], keepSilently: [] })
  })

  it('keeps a borrowed file swapped to the left without asking', () => {
    expect(planCompareClose({ borrowed: [1, 2], shown: [1, 2], leftId: 1 })).toEqual({ prompt: [2], release: [], keepSilently: [1] })
  })

  it('ignores files shown that were not borrowed (already in the library)', () => {
    expect(planCompareClose({ borrowed: [], shown: [5], leftId: null })).toEqual({ prompt: [], release: [], keepSilently: [] })
  })

  it('handles each borrowed id once', () => {
    expect(planCompareClose({ borrowed: [3, 3], shown: [], leftId: null }).release).toEqual([3])
  })
})

describe('filterFolderHits', () => {
  const hit = (relPath: string, kind: 'video' | 'image' = 'video'): FolderHit => ({ path: `/pc/${relPath}`, fileName: relPath, relPath, root: '/pc', kind })
  const hits = [hit('chen echo/apical.mp4'), hit('chen echo/still.png', 'image'), hit('other/lad.avi')]

  it('matches every word on the relative path', () => {
    expect(filterFolderHits(hits, 'ECHO apical', 'all', 'all', asIs).map((h) => h.relPath)).toEqual(['chen echo/apical.mp4'])
  })

  it('applies Images / Videos', () => {
    expect(filterFolderHits(hits, 'chen', 'image', 'all', asIs).map((h) => h.kind)).toEqual(['image'])
    expect(filterFolderHits(hits, 'chen', 'video', 'all', asIs).map((h) => h.kind)).toEqual(['video'])
  })

  it('shows nothing when Echo or Cath is set (study type unknown)', () => {
    expect(filterFolderHits(hits, 'chen', 'all', 'ECHO', asIs)).toEqual([])
  })

  it('masks hidden patient names before matching', () => {
    const mask = (t: string): string => t.replace(/chen/g, 'Patient #1')
    expect(filterFolderHits(hits, 'chen', 'all', 'all', mask)).toEqual([])
    expect(filterFolderHits(hits, 'apical', 'all', 'all', mask)).toHaveLength(1)
  })

  it('shows nothing for an empty query', () => {
    expect(filterFolderHits(hits, '  ', 'all', 'all', asIs)).toEqual([])
  })
})

describe('markShown', () => {
  it('adds a recording once, in first-shown order', () => {
    expect(markShown([], 3)).toEqual([3])
    expect(markShown([3], 4)).toEqual([3, 4])
    expect(markShown([3, 4], 3)).toEqual([3, 4])
  })
})

describe('partitionKeepDecision', () => {
  const items = [
    { recordingId: 1, visitCreated: true },
    { recordingId: 2, visitCreated: false },
    { recordingId: 3, visitCreated: true }
  ]

  it("null (Don't add / Esc / backdrop) declines every file", () => {
    expect(partitionKeepDecision(items, null)).toEqual({ keep: [], declined: [1, 2, 3] })
  })

  it('declines unticked files and keeps ticked ones with their patient', () => {
    expect(partitionKeepDecision(items, { add: [{ recordingId: 1, patientId: 'P' }], playlistId: null })).toEqual({
      keep: [{ recordingId: 1, patientId: 'P' }],
      declined: [2, 3]
    })
  })

  it('never moves a file whose visit pre-existed', () => {
    expect(partitionKeepDecision(items, { add: [{ recordingId: 2, patientId: 'OTHER' }], playlistId: 4 }).keep).toEqual([{ recordingId: 2, patientId: null }])
  })

  it('ignores ids that were not asked about', () => {
    expect(partitionKeepDecision(items, { add: [{ recordingId: 9, patientId: 'P' }], playlistId: null })).toEqual({ keep: [], declined: [1, 2, 3] })
  })
})

describe('mergeKeepItems', () => {
  const item = (id: number, tag = ''): { recording: { id: number }; tag: string } => ({ recording: { id }, tag })
  it('appends new items to an open prompt, each recording once', () => {
    expect(mergeKeepItems([item(1, 'old')], [item(1, 'new'), item(2)])).toEqual([item(1, 'old'), item(2)])
    expect(mergeKeepItems(null, [item(5)])).toEqual([item(5)])
  })
})

it('keepQuestion releases a vanished file only after a successful read (NT26)', () => {
  const find = (id: number): string | null => (id === 1 ? 'one' : null)
  expect(keepQuestion([1, 2], true, find)).toEqual({ items: ['one'], release: [2] })
  expect(keepQuestion([1, 2], false, find)).toEqual({ items: ['one'], release: [] })
})

it('keepAnswer holds only the ticked files, each with its patient (NT46)', () => {
  expect(keepAnswer([1, 2, 3], new Set([1, 3]), new Map([[1, 'P1'], [2, 'P2'], [3, null]]), 9)).toEqual({
    add: [
      { recordingId: 1, patientId: 'P1' },
      { recordingId: 3, patientId: null }
    ],
    playlistId: 9
  })
})

describe('carryOutKeepDecision (N103, NT27)', () => {
  const items = [1, 2, 3].map((recordingId) => ({ recordingId, visitCreated: true }))
  const decision = { add: [1, 2].map((recordingId) => ({ recordingId, patientId: 'P' })), playlistId: 9 }
  const run = async (over: Partial<KeepDeps> = {}): Promise<{ log: string[]; result: { answered: boolean; messages: string[] } }> => {
    const log: string[] = []
    const result = await carryOutKeepDecision(items, decision, {
      keep: async (k) => {
        log.push(`keep ${k.map((i) => i.recordingId).join()}`)
        return { stayed: [] }
      },
      addToPlaylist: async (_, id) => {
        log.push(`list ${id}`)
        if (id === 1) throw new Error('no')
      },
      release: async (ids) => {
        log.push(`release ${ids.join()}`)
        return []
      },
      errorText: (err) => (err as Error).message,
      ...over
    })
    return { log, result }
  }
  it('keeps the ticked files, adds the rest after one playlist failure, and releases only the declined', async () => {
    const { log, result } = await run()
    expect(log).toEqual(['keep 1,2', 'list 1', 'list 2', 'release 3'])
    expect(result.answered).toBe(true)
    expect(result.messages).toContain('One file couldn’t be added to the playlist: no')
  })
  it('leaves the question open, releasing nothing, when keeping fails', async () => {
    const { log, result } = await run({ keep: () => Promise.reject(new Error('locked')) })
    expect(log).toEqual([])
    expect(result).toEqual({ answered: false, messages: ['locked'] })
  })
  it('a failed release does not undo the keep', async () => {
    const { result } = await run({ release: () => Promise.reject(new Error('busy')) })
    expect(result.answered).toBe(true)
    expect(result.messages).toEqual(expect.arrayContaining(['2 files added to the library.', 'busy']))
  })
})

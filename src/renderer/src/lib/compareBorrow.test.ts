import { describe, expect, it } from 'vitest'
import type { FolderHit } from '@shared/types'
import { filterFolderHits, markShown, mergeKeepItems, partitionKeepDecision, planCompareClose } from './compareBorrow'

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

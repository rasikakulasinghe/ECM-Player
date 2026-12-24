import { describe, expect, it } from 'vitest'
import type { PatientTreeNode, Recording } from '@shared/types'
import { maskText, maskedPatientName } from '@shared/patientMask'
import { buildCandidates, differenceWarnings, filterCandidates, isFileDrag, mergePcIds, suggestedCandidates, emptyListText, pickAdded } from './compareChooser'

const rec = (id: number, assessmentId: number, over: Partial<Recording> = {}): Recording => ({
  id,
  assessmentId,
  filePath: `C:\\x\\${id}.mp4`,
  fileName: `clip${id}.mp4`,
  kind: 'video',
  studyType: 'ECHO',
  capturedAt: null,
  fps: 30,
  frameCount: 300,
  duration: 10,
  codec: 'h264',
  thumbPath: null,
  source: null,
  ...over
})

const patients: PatientTreeNode[] = [
  {
    id: 'P1',
    name: 'Ann Lee',
    bookmarked: false,
    assessments: [
      { id: 10, patientId: 'P1', folderPath: 'a', rawFolderName: '2024-01-01 echo', date: '2024-01-01', recordings: [rec(1, 10), rec(2, 10)], otherFiles: [], sourceFolder: null },
      { id: 11, patientId: 'P1', folderPath: 'b', rawFolderName: '2025-03-02 cath', date: '2025-03-02', recordings: [rec(3, 11, { studyType: 'CATH', fps: 15 })], otherFiles: [], sourceFolder: null }
    ]
  },
  {
    id: 'P2',
    name: 'Bo Chan',
    bookmarked: false,
    assessments: [{ id: 20, patientId: 'P2', folderPath: 'c', rawFolderName: '2023-05-05', date: '2023-05-05', recordings: [rec(4, 20, { kind: 'image', fps: null })], otherFiles: [], sourceFolder: null }]
  }
]

const asIs = (text: string): string => text

describe('compare chooser', () => {
  const all = buildCandidates(patients)

  it('suggests the same patient (other dates first), then recent, never the left file or repeats', () => {
    const ids = suggestedCandidates(all, rec(1, 10), 'P1', [4, 3, 1]).map((c) => c.recording.id)
    expect(ids).toEqual([3, 2, 4])
  })

  it('searches names, IDs, dates, folder names and note text, with the filters', () => {
    const ids = (l: ReturnType<typeof filterCandidates>): number[] => l.map((c) => c.recording.id)
    expect(ids(filterCandidates(all, 'bo', 'all', 'all', asIs))).toEqual([4])
    expect(ids(filterCandidates(all, 'p1 2025', 'all', 'all', asIs))).toEqual([3])
    expect(ids(filterCandidates(all, 'cath', 'all', 'all', asIs))).toEqual([3])
    expect(ids(filterCandidates(all, '', 'ECHO', 'video', asIs))).toEqual([1, 2])
    expect(ids(filterCandidates(all, '', 'all', 'image', asIs))).toEqual([4])
    expect(ids(filterCandidates(all, 'leaflet', 'all', 'all', asIs, new Map([[2, 'MV leaflet tip']])))).toEqual([2])
  })

  it('with names hidden, searches only what is shown: not the real name in name, file or folder (E-51)', () => {
    const raw: PatientTreeNode[] = [
      {
        id: '05996',
        name: 'BONAKA',
        bookmarked: false,
        assessments: [
          {
            id: 30,
            patientId: '05996',
            folderPath: 'd',
            rawFolderName: '05996_26_BONAKA_20261031',
            date: '2026-10-31',
            recordings: [rec(9, 30, { fileName: '05996_26_BONAKA_20261031120551887.mp4' })],
            otherFiles: [],
            sourceFolder: null
          }
        ]
      }
    ]
    const mask = (text: string): string => maskText(text, raw)
    const shown = buildCandidates(raw.map((p) => ({ ...p, name: maskedPatientName(p.id) })))
    const ids = (l: ReturnType<typeof filterCandidates>): number[] => l.map((c) => c.recording.id)
    expect(ids(filterCandidates(shown, 'bonaka', 'all', 'all', mask))).toEqual([])
    // Even if the raw name reached the candidate, the mask hides it.
    expect(ids(filterCandidates(buildCandidates(raw), 'bonaka', 'all', 'all', mask))).toEqual([])
    expect(ids(filterCandidates(shown, 'patient #05996', 'all', 'all', mask))).toEqual([9])
    // A real name in a note doesn't find the hidden patient either; other note text still does.
    const notes = new Map([[9, 'Bonaka: MV leaflet tip']])
    expect(ids(filterCandidates(shown, 'bonaka', 'all', 'all', mask, notes))).toEqual([])
    expect(ids(filterCandidates(shown, 'leaflet', 'all', 'all', mask, notes))).toEqual([9])
    // Names shown: unchanged.
    expect(ids(filterCandidates(buildCandidates(raw), 'bonaka', 'all', 'all', asIs))).toEqual([9])
  })

  it('warns about a different frame rate, kind or study type', () => {
    expect(differenceWarnings(rec(1, 10), rec(2, 10))).toEqual([])
    expect(differenceWarnings(rec(1, 10), rec(3, 11, { studyType: 'CATH', fps: 15 }))).toHaveLength(2)
    expect(differenceWarnings(rec(1, 10), rec(4, 20, { kind: 'image', fps: null }))[0]).toMatch(/picture/)
    expect(differenceWarnings(null, rec(1, 10))).toEqual([])
    expect(differenceWarnings(rec(1, 10), rec(2, 10, { fps: 30.4 }))).toEqual([])
    expect(differenceWarnings(rec(1, 10), rec(2, 10, { kind: 'other' }))).toEqual([])
    expect(differenceWarnings(rec(1, 10), rec(2, 10, { studyType: 'IMG' }))).toEqual([])
  })

  it('warns when the right side is another patient', () => {
    expect(differenceWarnings(rec(1, 10), rec(4, 20), { mainPatientId: 'P1', otherPatientId: 'P2' })[0]).toMatch(/different patient/)
    expect(differenceWarnings(rec(1, 10), rec(2, 10), { mainPatientId: 'P1', otherPatientId: 'P1' })).toEqual([])
  })

  it('drops recent ids that are no longer in the library', () => {
    expect(suggestedCandidates(all, null, null, [999, 4]).map((c) => c.recording.id)).toEqual([4])
  })
})

describe('mergePcIds', () => {
  it('puts added ids first, in order, ahead of earlier picks', () => {
    expect(mergePcIds([7, 8], [3, 4])).toEqual([3, 4, 7, 8])
  })
  it('does not repeat an id already listed', () => {
    expect(mergePcIds([7, 3, 8], [3, 4])).toEqual([3, 4, 7, 8])
  })
  it('dedupes within the added list, keeping the first', () => {
    expect(mergePcIds([], [5, 6, 5])).toEqual([5, 6])
  })
  it('keeps the old list when nothing was added', () => {
    expect(mergePcIds([1, 2], [])).toEqual([1, 2])
  })
})

describe('isFileDrag', () => {
  it('accepts drags carrying files', () => {
    expect(isFileDrag(['Files'])).toBe(true)
    expect(isFileDrag(['text/uri-list', 'Files'])).toBe(true)
  })
  it('rejects text and empty drags', () => {
    expect(isFileDrag(['text/plain'])).toBe(false)
    expect(isFileDrag([])).toBe(false)
    expect(isFileDrag(null)).toBe(false)
    expect(isFileDrag(undefined)).toBe(false)
  })
})

describe('added files and empty lists (N105)', () => {
  it('picks the first added file that is not on the left, and says when one is', () => {
    expect(pickAdded([{ id: 1 }, { id: 2 }], 1)).toEqual({ pick: { id: 2 }, note: 'That file is already open on the left side.' })
    expect(pickAdded([{ id: 1 }], 1).pick).toBeNull()
    expect(pickAdded([{ id: 2 }], 1)).toEqual({ pick: { id: 2 }, note: null })
  })
  it('gives the real reason for an empty list', () => {
    const s = { searching: false, foldersBusy: false, section: 'playlists', loading: false, filteredOut: false }
    expect(emptyListText({ ...s, searching: true, foldersBusy: true })).toMatch(/Still looking/)
    expect(emptyListText({ ...s, searching: true })).toBe('Nothing matches.')
    expect(emptyListText({ ...s, loading: true })).toBe('Loading…')
    expect(emptyListText({ ...s, filteredOut: true })).toMatch(/hide/)
    expect(emptyListText({ ...s, section: 'pc' })).toBeNull()
    expect(emptyListText(s)).toBe('Nothing here.')
  })
})

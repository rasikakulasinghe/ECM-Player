import { describe, expect, it } from 'vitest'
import type { PatientTreeNode, Recording } from '@shared/types'
import { buildCandidates, differenceWarnings, filterCandidates, suggestedCandidates } from './compareChooser'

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
      { id: 10, patientId: 'P1', folderPath: 'a', rawFolderName: '2024-01-01 echo', date: '2024-01-01', recordings: [rec(1, 10), rec(2, 10)], otherFiles: [] },
      { id: 11, patientId: 'P1', folderPath: 'b', rawFolderName: '2025-03-02 cath', date: '2025-03-02', recordings: [rec(3, 11, { studyType: 'CATH', fps: 15 })], otherFiles: [] }
    ]
  },
  {
    id: 'P2',
    name: 'Bo Chan',
    bookmarked: false,
    assessments: [{ id: 20, patientId: 'P2', folderPath: 'c', rawFolderName: '2023-05-05', date: '2023-05-05', recordings: [rec(4, 20, { kind: 'image', fps: null })], otherFiles: [] }]
  }
]

describe('compare chooser', () => {
  const all = buildCandidates(patients)

  it('suggests the same patient (other dates first), then recent, never the left file or repeats', () => {
    const ids = suggestedCandidates(all, rec(1, 10), 'P1', [4, 3, 1]).map((c) => c.recording.id)
    expect(ids).toEqual([3, 2, 4])
  })

  it('searches names, IDs, dates, folder names and note text, with the filters', () => {
    const ids = (l: ReturnType<typeof filterCandidates>): number[] => l.map((c) => c.recording.id)
    expect(ids(filterCandidates(all, 'bo', 'all', 'all'))).toEqual([4])
    expect(ids(filterCandidates(all, 'p1 2025', 'all', 'all'))).toEqual([3])
    expect(ids(filterCandidates(all, 'cath', 'all', 'all'))).toEqual([3])
    expect(ids(filterCandidates(all, '', 'ECHO', 'video'))).toEqual([1, 2])
    expect(ids(filterCandidates(all, '', 'all', 'image'))).toEqual([4])
    expect(ids(filterCandidates(all, 'leaflet', 'all', 'all', new Map([[2, 'MV leaflet tip']])))).toEqual([2])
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

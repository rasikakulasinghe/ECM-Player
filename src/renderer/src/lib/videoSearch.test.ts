import { describe, expect, it, vi } from 'vitest'
import type { Recording } from '@shared/types'
import { maskText } from '@shared/patientMask'
import { videoSearch, type PatientVideos } from './videoSearch'

const rec = (id: number, fileName: string): Recording => ({ id, fileName }) as Recording
const names = [{ id: '1042', name: 'Jane Doe' }]
const files = [rec(1, 'Jane Doe echo.mp4'), rec(2, 'apex.mp4')]
const other: PatientVideos = { id: '7', name: 'Patient #7', recordings: [rec(3, 'echo.mp4')] }
const ids = (groups: PatientVideos[]): number[] => groups.flatMap((g) => g.recordings.map((r) => r.id))

describe('videoSearch (N74)', () => {
  const hidden = videoSearch([{ id: '1042', name: 'Patient #1042', recordings: files }, other], (text) => maskText(text, names))

  it("doesn't find a hidden patient by the real name, in the file name or the patient's own", () => {
    expect(hidden('jane')).toEqual([])
    const rawName = videoSearch([{ id: '1042', name: 'Jane Doe', recordings: files }], (text) => maskText(text, names))
    expect(rawName('jane')).toEqual([])
  })
  it('finds what is shown: the label, the ID (all of the patient) and the rest of a file name', () => {
    expect(ids(hidden('Patient #1042'))).toEqual([1, 2])
    expect(ids(hidden('1042'))).toEqual([1, 2])
    expect(ids(hidden(' ECHO '))).toEqual([1, 3])
    expect(ids(hidden(''))).toEqual([1, 2, 3])
  })
  it('finds the name when names are shown', () => {
    const shown = videoSearch([{ id: '1042', name: 'Jane Doe', recordings: files }, other], (text) => text)
    expect(ids(shown('jane'))).toEqual([1, 2])
  })
  it('masks each text once, however much is typed', () => {
    const mask = vi.fn((text: string) => text)
    const search = videoSearch([other], mask)
    search('e')
    search('ec')
    expect(mask).toHaveBeenCalledTimes(2)
  })
})

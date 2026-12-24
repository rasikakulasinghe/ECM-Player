import { describe, expect, it } from 'vitest'
import type { PatientTreeNode } from '@shared/types'
import { displayedPatients, resumeOffer, resumeSeekFor, selectionStopsPlayAll, withStudyType } from './storeRules'

describe('withStudyType (N132)', () => {
  it('changes only the recording that was changed', () => {
    const open = { id: 7, studyType: 'ECHO' as const }
    expect(withStudyType(open, 7, 'CATH')).toEqual({ id: 7, studyType: 'CATH' })
    expect(withStudyType(open, 8, 'CATH')).toBe(open)
    expect(withStudyType(null, 7, 'CATH')).toBeNull()
  })
})

const tree = [{ id: '204817', name: 'ALVAREZ MARIA', assessments: [] }] as unknown as PatientTreeNode[]

describe('displayedPatients (T21)', () => {
  it('masks names only while hiding', () => {
    expect(displayedPatients(tree, false)).toBe(tree)
    const shown = displayedPatients(tree, true)
    expect(shown[0].name).not.toContain('ALVAREZ')
    expect(shown[0].id).toBe('204817')
  })
})

describe('resumeOffer (T22)', () => {
  const on = { rememberPosition: true, lastRecordingId: 4, lastPositionSeconds: 12.5 }
  it('offers the saved recording and position', () => {
    expect(resumeOffer(on)).toEqual({ recordingId: 4, positionSeconds: 12.5 })
  })
  it('offers nothing when turned off, nothing saved, or under 3 s', () => {
    expect(resumeOffer({ ...on, rememberPosition: false })).toBeNull()
    expect(resumeOffer({ ...on, lastRecordingId: null })).toBeNull()
    expect(resumeOffer({ ...on, lastPositionSeconds: null })).toBeNull()
    expect(resumeOffer({ ...on, lastPositionSeconds: 2.9 })).toBeNull()
    expect(resumeOffer({ ...on, lastPositionSeconds: Number.NaN })).toBeNull()
    expect(resumeOffer({ ...on, lastPositionSeconds: 3 })).toEqual({ recordingId: 4, positionSeconds: 3 })
  })
  it('never seeks in a picture', () => {
    expect(resumeSeekFor({ id: 4, kind: 'image' }, 9)).toBeNull()
    expect(resumeSeekFor({ id: 4, kind: 'video' }, 9)).toEqual({ recordingId: 4, seconds: 9 })
  })
})

describe('selectionStopsPlayAll (F50)', () => {
  it('stops for another recording the user opens', () => {
    expect(selectionStopsPlayAll({ playAllStep: false, swapping: false, currentId: 1, nextId: 2 })).toBe(true)
    expect(selectionStopsPlayAll({ playAllStep: false, swapping: false, currentId: null, nextId: 2 })).toBe(true)
  })
  it("keeps going for Play all's own steps, Swap, or the same recording", () => {
    expect(selectionStopsPlayAll({ playAllStep: true, swapping: false, currentId: 1, nextId: 2 })).toBe(false)
    expect(selectionStopsPlayAll({ playAllStep: false, swapping: true, currentId: 1, nextId: 2 })).toBe(false)
    expect(selectionStopsPlayAll({ playAllStep: false, swapping: false, currentId: 2, nextId: 2 })).toBe(false)
  })
})

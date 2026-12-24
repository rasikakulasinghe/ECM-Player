import { describe, expect, it } from 'vitest'
import type { PatientTreeNode } from '@shared/types'
import { displayedPatients, displayedText, missingLabels, missingQuestion, namesWhileLoading, queryAfterHideChange, readLibrary, resumeOffer, resumeSeekFor, selectionStopsPlayAll, withStudyType } from './storeRules'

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

describe('hiding names in everything else on screen', () => {
  const names = [{ id: '1042', name: 'Jane Doe' }]

  it('masks a message or error only while hiding (NT31)', () => {
    const message = "Could not open 'D:\\Jane Doe\\a.mp4'"
    expect(displayedText(message, true, names)).toBe("Could not open 'D:\\Patient #1042\\a.mp4'")
    expect(displayedText(message, false, names)).toBe(message)
  })

  it('masks the loaded tree again when the setting is switched, and back (NT32)', () => {
    expect(displayedPatients(tree, true)[0].name).toBe('Patient #204817')
    expect(displayedPatients(tree, false)[0].name).toBe('ALVAREZ MARIA')
  })

  it('empties the patient search when hiding is switched, not on another settings change (N73)', () => {
    expect(queryAfterHideChange('Jane Doe', false, true)).toBe('')
    expect(queryAfterHideChange('Patient #1042', true, false)).toBe('')
    expect(queryAfterHideChange('2026-12', true, true)).toBe('2026-12')
    expect(queryAfterHideChange('Jane Doe', false, false)).toBe('Jane Doe')
  })
})

describe('namesWhileLoading (N76)', () => {
  const a = { id: '1', name: 'Jane Doe' }
  const b = { id: '2', name: 'Bonaka' }

  it('knows the names before any tree has been read', () => {
    expect(namesWhileLoading([], [a])).toEqual([a])
  })
  it('keeps a deleted patient, and an old name, until the new tree is in', () => {
    expect(namesWhileLoading([a], [b])).toEqual([a, b])
    expect(namesWhileLoading([a], [{ id: '1', name: 'Jane Roe' }])).toEqual([a, { id: '1', name: 'Jane Roe' }])
  })
  it('gives back the same list when nothing is new', () => {
    const known = [a, b]
    expect(namesWhileLoading(known, [{ ...b }])).toBe(known)
  })
})

describe('the missing-files question', () => {
  const ask = { recordings: [{ id: 3, fileName: 'Jane Doe echo.mp4' }], patients: [{ id: '1042', name: 'Jane Doe' }] }
  const none = { recordings: [], patients: [] }

  it('asks nothing new while names could not be read, as it could not hide them (NT30)', () => {
    expect(missingQuestion(ask, true, null)).toBeNull()
    expect(missingQuestion(none, true, ask)).toBe(ask)
    expect(missingQuestion(ask, false, null)).toBe(ask)
    expect(missingQuestion(none, false, ask)).toBeNull()
  })
  it('hides names in what it lists (NT43)', () => {
    const labels = missingLabels(ask, (text) => displayedText(text, true, [{ id: '1042', name: 'Jane Doe' }]))
    expect(labels).toEqual({ recordings: [{ id: 3, label: 'Patient #1042 echo.mp4' }], patients: [{ id: '1042', label: 'Patient #1042' }] })
    expect(missingLabels(null, (text) => text)).toEqual({ recordings: [], patients: [] })
  })
})

describe('readLibrary (N76)', () => {
  const names = [{ id: '1042', name: 'Jane Doe' }]

  it('hands over the names even when the tree then fails, and still fails', async () => {
    let known: typeof names = []
    const api = { getPatientNames: async () => names, getPatientTree: () => Promise.reject(new Error('locked')) }
    await expect(readLibrary(api, (read) => (known = read))).rejects.toThrow('locked')
    expect(displayedText('Jane Doe list', true, known)).toBe('Patient #1042 list')
  })
  it('gives only the new names together with the new tree', async () => {
    const read = await readLibrary({ getPatientNames: async () => names, getPatientTree: async () => tree }, () => undefined)
    expect(read).toEqual({ patientNames: names, rawPatients: tree })
  })
})

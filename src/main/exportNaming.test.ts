import { describe, expect, it } from 'vitest'
import { suggestedFolderName } from '@shared/exportName'
import { createExportNamer, createPatientLabeler, slug, longestExportPath, playlistFolderNames } from './exportNaming'
import { perCopyEntries } from '@shared/exportContents'

const library = [
  { id: '05996', name: 'BONAKA' },
  { id: '1042', name: 'Jane Doe' },
  { id: '05074', name: 'YUHAS SULAKSHANA' }
]
const video = { id: 17, fileName: '05996_26_BONAKA_20261031120551887.mp4', kind: 'video' }

describe('export naming, names hidden', () => {
  const namer = createExportNamer(true, library)

  it('gives media neutral names from the anonymised label', () => {
    expect(namer.mediaFileName(video, 'P01')).toBe('17_P01_video.mp4')
    expect(namer.mediaFileName({ id: 3, fileName: 'Jane Doe still.PNG', kind: 'image' }, 'P02')).toBe('3_P02_image.PNG')
    expect(namer.mediaFileName({ id: 4, fileName: 'report.Jane Doe', kind: 'other' }, 'unlinked')).toBe('4_unlinked_file')
  })

  it('masks playlist, group and linked-folder names, keeping other text', () => {
    expect(namer.text('Bonaka review')).toBe('Patient review')
    expect(namer.text('Jane Doe')).toBe('Patient')
    expect(namer.text('05074_26_YUHAS SULAKSHANA_20260817')).toBe('Patient_20260817')
    expect(namer.text('05996 follow-up')).toBe('Patient follow-up')
    expect(namer.text('Teaching cases')).toBe('Teaching cases')
  })

  it('keeps masked playlist names distinct', () => {
    expect(namer.playlistNames(['Bonaka review', 'Jane review', 'Teaching cases'])).toEqual(['Patient review', 'Patient review (2)', 'Teaching cases'])
    expect(namer.playlistNames(['Bonaka review', 'Jane review', 'Doe review'])).toEqual(['Patient review', 'Patient review (2)', 'Patient review (3)'])
  })

  it('names recording items after their neutral copy, and masks group/folder names in JSON and summary.txt', () => {
    expect(namer.recordingItemName(video.fileName, 'media/Patient review/P01/video/17_P01_video.mp4')).toBe('17_P01_video.mp4')
    expect(namer.itemName('Jane Doe')).toBe('Patient')
    expect(namer.itemName('05074_26_YUHAS SULAKSHANA_20260817')).toBe('Patient_20260817')
    expect(namer.itemName(null)).toBeNull()
    expect(namer.summaryLabel('group', '05996 follow-up')).toBe('Patient follow-up')
    expect(namer.summaryLabel('linked_folder', null)).toBe('Folder')
  })

  it('suggests an export folder name with nothing identifying in it', () => {
    const name = suggestedFolderName(['Bonaka review', 'Teaching cases'].map(namer.text), new Date(2026, 10, 30))
    expect(name).toBe('Patient review + Teaching cases 2026-11-30')
  })

  it('leaves no library name or id in anything it produces', () => {
    const outputs = [
      namer.mediaFileName(video, 'P01'),
      ...['Bonaka review', 'Jane Doe', '05074_26_YUHAS SULAKSHANA_20260817', '05996 follow-up', 'DOE, JANE'].map(namer.text)
    ].join(' ').toLowerCase()
    for (const word of ['bonaka', 'jane', 'doe', 'yuhas', 'sulakshana', '05996', '1042', '05074']) expect(outputs).not.toContain(word)
  })
})

describe('export naming, names shown', () => {
  const namer = createExportNamer(false, library)

  it('is unchanged from before', () => {
    expect(namer.mediaFileName(video, 'P01')).toBe(`17_${slug(video.fileName)}`)
    expect(namer.text('Bonaka review')).toBe('Bonaka review')
    expect(namer.playlistNames(['Cases', 'Cases'])).toEqual(['Cases', 'Cases'])
    expect(namer.recordingItemName(video.fileName, 'media/x/1042/video/17_x.mp4')).toBe(video.fileName)
    expect(namer.itemName('Jane Doe')).toBe('Jane Doe')
    expect(namer.summaryLabel('group', 'Jane Doe')).toBe('Jane Doe')
    expect(namer.summaryLabel('group', null)).toBe('Group')
  })
})

describe('createPatientLabeler (V-14)', () => {
  const jane = { id: '1001', name: 'Jane Doe' }
  const sam = { id: '1002', name: 'Sam Roe' }
  it('with names hidden: P01/Patient 01, then P02, stable on repeat, nothing real in it', () => {
    const l = createPatientLabeler(true)
    expect(l.label(jane)).toEqual({ id: 'P01', name: 'Patient 01', folderName: 'P01' })
    expect(l.label(sam)).toEqual({ id: 'P02', name: 'Patient 02', folderName: 'P02' })
    expect(l.label(jane).id).toBe('P01')
    const folder = `${slug(l.label(jane).folderName)}/${createExportNamer(true, library).mediaFileName({ id: 5, fileName: 'Jane Doe.mp4', kind: 'video' } as never, l.label(jane).id)}`
    expect(folder).not.toMatch(/jane|doe|1001/i)
  })
  it('with names shown: real id and name, same numbering internally', () => {
    const l = createPatientLabeler(false)
    expect(l.label(jane)).toEqual({ id: '1001', name: 'Jane Doe', folderName: 'Jane Doe' })
  })
  it('knows who already went out, and labels unlinked files', () => {
    const l = createPatientLabeler(true)
    expect(l.nameOf('1001')).toBeUndefined()
    l.label(jane)
    expect(l.nameOf('1001')).toBe('Patient 01')
    expect(l.label(null).name).toBe('Unlinked files')
  })
})

describe('longestExportPath (F31)', () => {
  it('adds the destination, the folder with room for " (n)" and ".part", and the deepest media path', () => {
    const n = longestExportPath('D:\\exports\\', 'Teaching', ['Cases'], [
      { patientFolder: 'P01', kind: 'video', fileName: '12_a.mp4' },
      { patientFolder: 'Unlinked files', kind: 'image', fileName: '3_b.png' }
    ])
    // D:\exports + \ + Teaching (99).part + \media\ + Cases (99) + \ + Unlinked files\image\3_b.png
    expect(n).toBe('D:\\exports'.length + 1 + 'Teaching (99).part'.length + '\\media\\'.length + 'Cases (99)'.length + 1 + 'Unlinked files\\image\\3_b.png'.length)
  })
})

describe('playlistFolderNames (T14)', () => {
  it('keeps names that differ only in letter case apart', () => {
    expect(playlistFolderNames(['Cases', 'cases', 'CASES', 'Other'])).toEqual(['Cases', 'cases (2)', 'CASES (3)', 'Other'])
  })
})

describe('perCopyEntries (T13)', () => {
  const notes = [
    { recording_id: 1, note: `Ask ${library[0].name} about it` },
    { recording_id: 2, note: 'plain' },
    { recording_id: 3, note: 'not exported' }
  ]
  const copies = new Map([
    [1, ['media/A/x.mp4', 'media/B/x.mp4']],
    [2, ['media/A/y.mp4']]
  ])
  it('gives every copy of a recording its note, and none to a recording not exported', () => {
    const out = perCopyEntries(notes, (r) => r.recording_id, (r) => r.note, copies, null)
    expect(out.map((e) => [e.mediaPath, e.note])).toEqual([
      ['media/A/x.mp4', notes[0].note],
      ['media/B/x.mp4', notes[0].note],
      ['media/A/y.mp4', 'plain']
    ])
  })
  it('masks patient names in the text when names are hidden', () => {
    const namer = createExportNamer(true, library)
    const out = perCopyEntries(notes, (r) => r.recording_id, (r) => r.note, copies, namer.text)
    expect(out[0].note).not.toContain(library[0].name)
    expect(out[1].note).toBe(out[0].note)
    expect(out[2].note).toBe('plain')
  })
})

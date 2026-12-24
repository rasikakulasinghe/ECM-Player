import { describe, expect, it } from 'vitest'
import {
  findInvalidPackageShape,
  isValidShapesJson,
  listsUnsafeMedia,
  matchImportedPatient,
  mediaKeysToImport,
  mediaStatus,
  noteMediaPath,
  type PackageShapeInput,
  verifyCounts
} from './importShape'
import { exportPatientRecords } from '@shared/exportContents'

function validPackage(): PackageShapeInput {
  return {
    manifest: {
      exportId: '3f2b8c1e-9a4d-4e6f-8b7a-0c1d2e3f4a5b',
      exportedAt: '2026-11-30T10:00:00.000Z',
      hidePatientNames: false,
      playlists: [{ name: 'Teaching', fileName: 'playlist-1.json' }],
      mediaPatients: { 'media/Teaching/Ann/1_a.mp4': 'p1' },
      fileCount: 1,
      totalBytes: 10
    },
    patients: [{ id: 'p1', name: 'Ann' }],
    playlists: [
      {
        name: 'Teaching',
        items: [
          { kind: 'recording', name: 'a.mp4', mediaPath: 'media/Teaching/Ann/1_a.mp4' },
          { kind: 'group', name: 'G', children: [{ kind: 'recording', mediaPath: 'media/Teaching/Ann/1_a.mp4' }] },
          { kind: 'linked_folder', name: null }
        ]
      }
    ],
    notes: [{ mediaPath: 'media/Teaching/Ann/1_a.mp4', frame: 12, note: 'look here' }, { mediaPath: null, frame: 0, note: '' }],
    bookmarks: [{ mediaPath: 'media/Teaching/Ann/1_a.mp4', note: '' }]
  }
}

describe('findInvalidPackageShape', () => {
  it('accepts a well-formed package', () => {
    expect(findInvalidPackageShape(validPackage())).toBeNull()
  })

  it('accepts patient bookmarks ({ patientId, note }) alongside file bookmarks', () => {
    const p = validPackage()
    expect(findInvalidPackageShape({ ...p, bookmarks: [...(p.bookmarks as unknown[]), { patientId: 'p1', note: '' }] })).toBeNull()
  })

  it('accepts absent optional files ([] / null playlist file)', () => {
    expect(findInvalidPackageShape({ ...validPackage(), patients: [], notes: [], bookmarks: [], playlists: [null] })).toBeNull()
  })

  const broken: [string, (p: PackageShapeInput) => PackageShapeInput][] = [
    ['exportedAt missing', (p) => ({ ...p, manifest: { ...(p.manifest as object), exportedAt: undefined } })],
    ['exportedAt not a string', (p) => ({ ...p, manifest: { ...(p.manifest as object), exportedAt: 20261130 } })],
    ['manifest not an object', (p) => ({ ...p, manifest: null })],
    ['a manifest playlist without a name', (p) => ({ ...p, manifest: { ...(p.manifest as object), playlists: [{ fileName: 'playlist-1.json' }] } })],
    ['mediaPatients value not a string', (p) => ({ ...p, manifest: { ...(p.manifest as object), mediaPatients: { 'media/x.mp4': 5 } } })],
    ['patients not a list', (p) => ({ ...p, patients: { id: 'p1', name: 'Ann' } })],
    ['a patient id not a string', (p) => ({ ...p, patients: [{ id: 7, name: 'Ann' }] })],
    ['a patient name not a string', (p) => ({ ...p, patients: [{ id: 'p1', name: null }] })],
    ['a patient entry not an object', (p) => ({ ...p, patients: ['p1'] })],
    ['playlist name not a string', (p) => ({ ...p, playlists: [{ name: 3, items: [] }] })],
    ['playlist items not an array', (p) => ({ ...p, playlists: [{ name: 'Teaching', items: {} }] })],
    ['playlist item without a kind', (p) => ({ ...p, playlists: [{ name: 'Teaching', items: [{ mediaPath: 'x' }] }] })],
    ['group children not an array', (p) => ({ ...p, playlists: [{ name: 'Teaching', items: [{ kind: 'group', children: 'x' }] }] })],
    ['notes not an array', (p) => ({ ...p, notes: { mediaPath: 'x', frame: 1, note: '' } })],
    ['a note frame not a number', (p) => ({ ...p, notes: [{ mediaPath: 'x', frame: '1', note: '' }] })],
    ['a note text not a string', (p) => ({ ...p, notes: [{ mediaPath: 'x', frame: 1 }] })],
    ['bookmarks not an array', (p) => ({ ...p, bookmarks: 'nope' })],
    ['a bookmark note not a string', (p) => ({ ...p, bookmarks: [{ mediaPath: 'x', note: 5 }] })],
    ['a patient bookmark id not a string', (p) => ({ ...p, bookmarks: [{ patientId: 1, note: '' }] })],
    ['a patient bookmark for a patient not in patients.json', (p) => ({ ...p, bookmarks: [{ patientId: 'p9', note: '' }] })],
    // F6
    ['hidePatientNames not a boolean', (p) => ({ ...p, manifest: { ...(p.manifest as object), hidePatientNames: 'false' } })],
    ['a negative note frame', (p) => ({ ...p, notes: [{ mediaPath: 'x', frame: -1, note: '' }] })],
    ['a fractional note frame', (p) => ({ ...p, notes: [{ mediaPath: 'x', frame: 1.5, note: '' }] })],
    ['an unknown item kind', (p) => ({ ...p, playlists: [{ name: 'Teaching', items: [{ kind: 'folder' }] }] })],
    ['the same patient id twice', (p) => ({ ...p, patients: [{ id: 'p1', name: 'Ann' }, { id: 'p1', name: 'Bob' }] })],
    [
      'items nested deeper than any real playlist',
      (p) => {
        let items: unknown[] = [{ kind: 'recording', mediaPath: 'x' }]
        for (let i = 0; i < 100; i++) items = [{ kind: 'group', name: 'g', children: items }]
        return { ...p, playlists: [{ name: 'Teaching', items }] }
      }
    ]
  ]

  it.each(broken)('refuses a package with %s', (_label, mutate) => {
    expect(findInvalidPackageShape(mutate(validPackage()))).toEqual(expect.any(String))
  })
})

describe('exportPatientRecords output passes the import shape check', () => {
  const marks = [
    { refId: 'MRN-1', note: 'Ann Smith follow-up' },
    { refId: 'MRN-2', note: '' },
    { refId: 'MRN-9', note: 'not exported' }
  ]
  const packageWith = (records: ReturnType<typeof exportPatientRecords>): PackageShapeInput => ({
    manifest: { exportedAt: '2026-11-30T10:00:00.000Z', playlists: [] },
    patients: records.patientsOut,
    playlists: [],
    notes: [],
    bookmarks: [{ mediaPath: 'media/a.mp4', note: '' }, ...records.patientBookmarks]
  })

  it('names hidden: patient bookmarks use the P labels in patients.json, notes masked', () => {
    const records = exportPatientRecords(
      [
        { realId: 'MRN-1', id: 'P01', name: 'Patient 01' },
        { realId: 'MRN-2', id: 'P02', name: 'Patient 02' }
      ],
      marks,
      (note) => note.replace('Ann Smith', 'Patient')
    )
    expect(records.patientBookmarks).toEqual([
      { patientId: 'P01', note: 'Patient follow-up' },
      { patientId: 'P02', note: '' }
    ])
    expect(findInvalidPackageShape(packageWith(records))).toBeNull()
  })

  it('names shown: patient bookmarks use the real ids in patients.json', () => {
    const records = exportPatientRecords(
      [
        { realId: 'MRN-1', id: 'MRN-1', name: 'Ann Smith' },
        { realId: 'MRN-2', id: 'MRN-2', name: 'Bo Lee' }
      ],
      marks
    )
    expect(records.patientBookmarks.map((b) => b.patientId)).toEqual(['MRN-1', 'MRN-2'])
    expect(findInvalidPackageShape(packageWith(records))).toBeNull()
  })
})

describe('Import rules on a package (V-9)', () => {
  const patients = [
    { id: 'P01', name: 'Patient 01' },
    { id: '1001', name: 'Jane Doe' }
  ]
  it('never treats annotation bases as media', () => {
    expect(mediaKeysToImport({ 'media/a/x.mp4': 'h', 'annotations/3.png': 'h', 'annotations\\4.png': 'h' }, [])).toEqual(['media/a/x.mp4'])
    expect(mediaKeysToImport(undefined, [])).toEqual([])
  })
  it('a v3 mediaPatients entry wins over the folder segment', () => {
    const manifest = { hidePatientNames: false, mediaPatients: { 'media/Pl/Jane Doe/x.mp4': 'P01' } }
    expect(matchImportedPatient('media/Pl/Jane Doe/x.mp4', manifest, patients)?.id).toBe('P01')
  })
  it('older packages match by folder: the id slug when names were hidden, the name otherwise', () => {
    expect(matchImportedPatient('media/P01/video/x.mp4', { hidePatientNames: true }, patients)?.id).toBe('P01')
    expect(matchImportedPatient('media/Jane Doe/video/x.mp4', { hidePatientNames: false }, patients)?.id).toBe('1001')
    expect(matchImportedPatient('media/Nobody/x.mp4', { hidePatientNames: false }, patients)).toBeNull()
    expect(matchImportedPatient('other/x.mp4', { hidePatientNames: false }, patients)).toBeNull()
  })
  it('rejects malformed shapes', () => {
    expect(isValidShapesJson('[{"id":"a","kind":"line"}]')).toBe(true)
    expect(isValidShapesJson('[]')).toBe(true)
    for (const bad of ['{"id":"a"}', '[{"id":1,"kind":"line"}]', '[null]', 'not json', '[{"id":"a"}]']) expect(isValidShapesJson(bad)).toBe(false)
  })
})

describe('packages without checksums (N2)', () => {
  const playlists = [
    { items: [{ mediaPath: 'media/Ann/video/7_a.mp4' }, { children: [{ mediaPath: 'media/Ann/image/8_b.png' }, { mediaPath: 'media/Ann/video/7_a.mp4' }] }] },
    null
  ]

  it('imports the media the playlists list, each once; with checksums, only what is checksummed', () => {
    expect(mediaKeysToImport(undefined, playlists)).toEqual(['media/Ann/video/7_a.mp4', 'media/Ann/image/8_b.png'])
    expect(mediaKeysToImport({}, playlists)).toHaveLength(2)
    expect(mediaKeysToImport({ 'media/x.mp4': 'h' }, playlists)).toEqual(['media/x.mp4'])
  })

  it('refuses a listed path outside media/ or an unsafe one', () => {
    expect(listsUnsafeMedia(undefined, playlists)).toBe(false)
    for (const bad of ['../secret.mp4', 'media/../../x.mp4', 'C:\\x.mp4', 'annotations/3.png', 'other/x.mp4', '/media/x.mp4', 'media/']) {
      expect(listsUnsafeMedia(undefined, [{ items: [{ children: [{ mediaPath: bad }] }] }]), bad).toBe(true)
    }
  })

  it('a file without a checksum is never "ok", so the package is never "all verified"', () => {
    expect(mediaStatus(undefined, { exists: true, sha1: null })).toBe('unverified')
    expect(mediaStatus('', { exists: true, sha1: null })).toBe('unverified')
    expect(mediaStatus(undefined, { exists: false, sha1: null })).toBe('missing')
    expect(mediaStatus('h', { exists: true, sha1: 'h' })).toBe('ok')
    expect(mediaStatus('h', { exists: true, sha1: '' })).toBe('mismatch')
    expect(verifyCounts([{ status: 'ok' }, { status: 'unverified' }])).toEqual({ ok: false, badFileCount: 0, unverifiedCount: 1 })
    expect(verifyCounts([{ status: 'ok' }, { status: 'missing' }])).toEqual({ ok: false, badFileCount: 1, unverifiedCount: 0 })
    expect(verifyCounts([]).ok).toBe(false)
    expect(verifyCounts([{ status: 'ok' }]).ok).toBe(true)
  })

  it('an old note belongs to the one file that carries its recording number', () => {
    const paths = ['media/Ann/video/7_a.mp4', 'media/Ann/image/77_b.png', 'media/Bo/video/9_a.mp4', 'media/Bo/image/9_b.png']
    expect(noteMediaPath({ recordingId: 7 }, paths)).toBe('media/Ann/video/7_a.mp4')
    expect(noteMediaPath({ recordingId: 9 }, paths)).toBeNull()
    expect(noteMediaPath({ recordingId: 5 }, paths)).toBeNull()
    expect(noteMediaPath({}, paths)).toBeNull()
    expect(noteMediaPath({ mediaPath: 'media/x.mp4', recordingId: 7 }, paths)).toBe('media/x.mp4')
  })
})

import { describe, expect, it } from 'vitest'
import { findInvalidPackageShape, type PackageShapeInput } from './importShape'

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
    ['a bookmark note not a string', (p) => ({ ...p, bookmarks: [{ mediaPath: 'x', note: 5 }] })]
  ]

  it.each(broken)('refuses a package with %s', (_label, mutate) => {
    expect(findInvalidPackageShape(mutate(validPackage()))).toEqual(expect.any(String))
  })
})

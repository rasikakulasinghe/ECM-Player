import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import initSqlJs from 'sql.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExportRequest } from '@shared/types'
import { exportHidesNames } from '@shared/exportSafety'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import { exportPreflight, runExport } from './export'
import { configurePartials } from './partials'

// The real export over a real folder: only a whole package shows that no name is left in it (NT10). The two
// modules that need Electron or ffmpeg are replaced.
const library = vi.hoisted(() => ({ db: null as unknown, settings: {} as Record<string, string> }))
vi.mock('./db', () => ({ getDb: () => library.db, getSetting: (key: string) => library.settings[key] ?? null }))
vi.mock('./ffmpeg', async () => {
  const { writeFile } = await import('node:fs/promises')
  return { copyVideoWithoutTags: (_input: string, output: string) => writeFile(output, 'video without tags') }
})

const NAMES = ['Nimal Perera', 'NIMAL_PERERA', 'H123456']

function png(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const size = Buffer.alloc(4)
    size.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, crc])
  }
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('tEXt', Buffer.from('Title\0Nimal Perera H123456', 'latin1')),
    chunk('IDAT', deflateSync(Buffer.from([0, 0]))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

let dir: string
let out: string
const request = (over: Partial<ExportRequest> = {}): ExportRequest => ({ playlistIds: [1], destinationFolder: out, hidePatientNames: false, confirmedSafe: true, ...over }) as ExportRequest

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-export-'))
  configurePartials(join(dir))
  out = join(dir, 'out')
  const visit = join(dir, 'H123456_26_NIMAL_PERERA_20260102')
  mkdirSync(out)
  mkdirSync(visit)
  const files = ['H123456_NIMAL_PERERA_echo.mp4', 'Nimal Perera apex.png'].map((name) => join(visit, name))
  writeFileSync(files[0], 'video of Nimal Perera')
  writeFileSync(files[1], png())
  writeFileSync(join(dir, 'base.png'), png())

  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  createTables(raw)
  const db: Db = wrap(raw, () => {})
  migrate(raw, db)
  library.db = db
  library.settings = {}
  db.prepare("INSERT INTO patients (id, name) VALUES ('H123456', 'Nimal Perera')").run()
  db.prepare("INSERT INTO assessments (id, patient_id, folder_path, raw_folder_name) VALUES (1, 'H123456', ?, 'H123456_26_NIMAL_PERERA_20260102')").run(visit)
  files.forEach((path, i) => {
    db.prepare('INSERT INTO recordings (id, assessment_id, file_path, file_name, kind) VALUES (?, 1, ?, ?, ?)').run(i + 1, path, path.slice(visit.length + 1), i ? 'image' : 'video')
  })
  db.prepare("INSERT INTO playlists (id, name, created_at) VALUES (1, 'Nimal Perera teaching', 't')").run()
  db.prepare("INSERT INTO playlist_items (id, playlist_id, position, kind, name) VALUES (1, 1, 0, 'group', 'H123456 angio')").run()
  db.prepare("INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id) VALUES (1, 1, 0, 'recording', 1), (1, NULL, 1, 'recording', 2)").run()
  db.prepare("INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (1, 3, 'Nimal Perera: poor apex', 't')").run()
  db.prepare("INSERT INTO marks (kind, ref_id, note, created_at) VALUES ('file', '1', 'show H123456', 't'), ('patient', 'H123456', 'Nimal Perera again', 't')").run()
  db.prepare("INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at) VALUES (2, ?, ?, 't', 't')").run(
    join(dir, 'base.png'),
    JSON.stringify([{ id: 's1', kind: 'text', text: 'Nimal Perera' }])
  )
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Every file of the package: its path inside it, and its content. */
function contents(root: string): { path: string; bytes: string }[] {
  return (readdirSync(root, { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile: () => boolean }[])
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .map((path) => ({ path: relative(root, path), bytes: readFileSync(path, 'latin1') }))
}
const leaks = (root: string): string[] =>
  [{ path: relative(out, root), bytes: '' }, ...contents(root)].flatMap(({ path, bytes }) =>
    NAMES.filter((name) => `${path}\n${bytes}`.toLowerCase().includes(name.toLowerCase())).map((name) => `${path}: ${name}`)
  )

describe('a package with names hidden (NT9, NT10)', () => {
  it('holds no name or id in any file, file name or folder name', async () => {
    const { destinationPath, fileCount } = await runExport(request({ hidePatientNames: true, folderName: 'Set of Nimal Perera' }))
    expect(fileCount).toBe(3)
    expect(leaks(destinationPath)).toEqual([])
    const files = contents(destinationPath).map((f) => f.path)
    for (const name of ['export.json', 'summary.txt', 'notes.json', 'bookmarks.json', 'annotations.json', 'patients.json']) expect(files).toContain(name)
    // The work itself is there.
    expect(readFileSync(join(destinationPath, 'notes.json'), 'utf8')).toContain('poor apex')
    expect(existsSync(`${destinationPath}.part`)).toBe(false)
  })
  it('hides them whenever the setting is on, whatever was asked for', async () => {
    library.settings.hide_patient_names = '1'
    const { destinationPath } = await runExport(request({ hidePatientNames: false }))
    expect(leaks(destinationPath)).toEqual([])
    expect(exportHidesNames(undefined, null)).toBe(false)
    expect(exportHidesNames(undefined, '1')).toBe(true)
  })
  it('keeps them otherwise, so the search above does find names', async () => {
    const { destinationPath } = await runExport(request())
    expect(leaks(destinationPath).length).toBeGreaterThan(5)
  })
})

it("measures the drawings' original pictures too (N53)", () => {
  expect(exportPreflight(null, [1]).drawingBytes).toBe(png().length)
})

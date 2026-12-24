import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTables, migrate } from './dbSchema'
import { wrap, type Db } from './dbWrap'
import {
  checkMissing,
  createDiskCheck,
  deleteMissing,
  hiddenWork,
  keepMissing,
  listFolder,
  markHidden,
  setOpenRecordings,
  shownMarkRows,
  shownNoteRows,
  shownRecordingIds,
  visitStillThere,
  type FolderNames,
  type MissingDeps
} from './missingFiles'
import { treeRecordingRows, writeScannedFolder } from './recordingRows'

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs()
})

const SRC = 'D:\\Data'
const VISIT = `${SRC}\\1_26_JANE_20260101`

let db: Db
let persists: number
let diskFull: boolean
/** Folders on the pretend disk, by lower-case path. A folder not listed here is absent. */
let disk: Map<string, FolderNames>
let open: Set<number>
let sources: string[]
let unlinked: string[]
let deps: MissingDeps

const put = (folder: string, names: FolderNames): void => void disk.set(folder.toLowerCase(), names)

beforeEach(() => {
  const raw = new SQL.Database()
  raw.run('PRAGMA foreign_keys = ON;')
  createTables(raw)
  persists = 0
  diskFull = false
  db = wrap(raw, () => {
    if (diskFull) throw new Error('ENOSPC')
    persists++
  })
  migrate(raw, db)
  disk = new Map()
  open = new Set()
  sources = [SRC]
  unlinked = []
  deps = {
    list: async (folder) => disk.get(folder.toLowerCase()) ?? 'absent',
    sources: () => sources,
    openIds: () => open,
    unlink: async (path) => {
      unlinked.push(path)
      throw new Error('locked')
    },
    platform: 'win32'
  }
  put(SRC, ['1_26_JANE_20260101'])
  put(VISIT, ['a.mp4', 'b.mp4'])
})

function visit(patientId: string, folder: string, source: string | null = SRC): number {
  db.prepare('INSERT INTO patients (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING').run(patientId, `Name ${patientId}`)
  return db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, source_folder) VALUES (?, ?, ?, ?)').run(patientId, folder, folder, source).lastInsertRowid
}
function file(visitId: number, path: string): number {
  return db.prepare("INSERT INTO recordings (assessment_id, file_path, file_name, kind, thumb_path) VALUES (?, ?, ?, 'video', ?)").run(visitId, path, path.split('\\').pop(), `T:\\${path.length}${path}.jpg`)
    .lastInsertRowid
}
const note = (id: number): unknown => db.prepare("INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, 1, 'n', 't')").run(id)
const bookmark = (kind: 'patient' | 'file', ref: string): unknown => db.prepare("INSERT INTO marks (kind, ref_id, created_at) VALUES (?, ?, 't')").run(kind, ref)
const count = (table: string): number => Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n)
const flag = (table: string, id: number): unknown => (db.prepare(`SELECT missing FROM ${table} WHERE id = ?`).get(id) as { missing: unknown } | undefined)?.missing
const check = (): ReturnType<typeof checkMissing> => checkMissing(db, deps)
const NOTHING = { recordings: [], patients: [] }

describe('createDiskCheck', () => {
  const state = (target: string, source = SRC): Promise<string> => createDiskCheck(deps.list, 'win32')(source, target)

  it('needs the source listed, and the nearest listable folder to lack the next name', async () => {
    expect(await state(`${VISIT}\\a.mp4`)).toBe('present')
    expect(await state(`${VISIT}\\x.mp4`)).toBe('gone')
    expect(await state(`${SRC}\\gone\\images\\x.png`)).toBe('gone')
    put(SRC, 'unreadable')
    expect(await state(`${VISIT}\\x.mp4`)).toBe('unknown')
    put(SRC, 'absent')
    expect(await state(`${VISIT}\\x.mp4`)).toBe('unknown')
  })

  it('ignores case and separators on Windows only', async () => {
    expect(await state('d:/DATA/1_26_jane_20260101/A.MP4')).toBe('present')
    const posix = createDiskCheck(async (f) => (f === '/data' ? ['a.mp4'] : 'absent'), 'linux')
    expect(await posix('/data', '/data/a.mp4')).toBe('present')
    expect(await posix('/data', '/data/A.mp4')).toBe('gone')
  })

  it('does not trust a listing that omits a folder which refuses to be read', async () => {
    put(`${SRC}\\secret`, 'unreadable')
    expect(await state(`${SRC}\\secret\\x.mp4`)).toBe('unknown')
  })

  it('never judges a path outside the source, and takes a throwing lister as unreadable', async () => {
    expect(await state('E:\\other\\x.mp4')).toBe('unknown')
    expect(await state(SRC)).toBe('unknown')
    expect(await createDiskCheck(() => Promise.reject(new Error('x')), 'win32')(SRC, `${VISIT}\\a.mp4`)).toBe('unknown')
  })

  it('works for a drive root, and lists each folder once', async () => {
    const asked: string[] = []
    const stateOf = createDiskCheck(async (f) => {
      asked.push(f)
      return f === 'E:\\' ? ['v'] : f === 'E:\\v' ? ['a.mp4'] : 'absent'
    }, 'win32')
    expect(await stateOf('E:\\', 'E:\\v\\a.mp4')).toBe('present')
    expect(await stateOf('E:\\', 'E:\\v\\b.mp4')).toBe('gone')
    expect(asked).toEqual(['E:\\', 'E:\\v'])
  })
})

describe('checkMissing', () => {
  it('M1: removes a missing recording without saved work, thumbnail failure ignored', async () => {
    const v = visit('p1', VISIT)
    const a = file(v, `${VISIT}\\a.mp4`)
    const x = file(v, `${VISIT}\\x.mp4`)
    expect(await check()).toEqual({ changed: true, ask: NOTHING })
    expect(flag('recordings', x)).toBeUndefined()
    expect(flag('recordings', a)).toBeNull()
    expect(unlinked).toHaveLength(1)
  })

  it('writes nothing when nothing is missing', async () => {
    file(visit('p1', VISIT), `${VISIT}\\A.MP4`)
    const before = persists
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    expect(persists).toBe(before)
  })

  it('M2, M3: hides one with a note and asks until answered; Keep is remembered', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    const ask = { recordings: [{ id: x, fileName: 'x.mp4' }], patients: [] }
    expect(await check()).toEqual({ changed: true, ask })
    expect(flag('recordings', x)).toBe('missing')
    expect(await check()).toEqual({ changed: false, ask })
    keepMissing(db, { recordingIds: [x], patientIds: [] })
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    expect(count('video_notes')).toBe(1)

    // M5: it returns with its work, and is asked about again once it goes missing again.
    put(VISIT, ['x.mp4'])
    expect(await check()).toEqual({ changed: true, ask: NOTHING })
    expect(flag('recordings', x)).toBeNull()
    expect(count('video_notes')).toBe(1)
    put(VISIT, [])
    expect((await check()).ask).toEqual(ask)
  })

  it('counts file bookmarks, drawings and playlist rows as saved work', async () => {
    const v = visit('p1', VISIT)
    const ids = ['x', 'y', 'z'].map((n) => file(v, `${VISIT}\\${n}.mp4`))
    bookmark('file', String(ids[0]))
    db.prepare("INSERT INTO annotations (recording_id, base_path, created_at, updated_at) VALUES (?, 'B:\\b.png', 't', 't')").run(ids[1])
    db.prepare("INSERT INTO playlists (name, created_at) VALUES ('pl', 't')").run()
    db.prepare("INSERT INTO playlist_items (playlist_id, position, kind, recording_id) VALUES (1, 0, 'recording', ?)").run(ids[2])
    expect((await check()).ask.recordings.map((r) => r.id)).toEqual(ids)
  })

  it('M6, M7: an unreadable source or visit folder, or a link to an offline one, changes nothing', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    for (const state of ['unreadable', 'absent'] as const) {
      put(VISIT, state)
      expect(await check()).toEqual({ changed: false, ask: NOTHING })
    }
    put(VISIT, [])
    put(SRC, 'absent')
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    expect(flag('recordings', x)).toBeNull()
  })

  it('M8: an emptied visit folder keeps its visit and patient', async () => {
    const v = visit('p1', VISIT)
    file(v, `${VISIT}\\a.mp4`)
    put(VISIT, [])
    await check()
    expect([count('recordings'), count('assessments'), count('patients')]).toEqual([0, 1, 1])
    expect(flag('assessments', v)).toBeNull()
  })

  it('M9: a deleted visit folder takes its visit, and the patient with the last one', async () => {
    file(visit('p1', VISIT), `${VISIT}\\a.mp4`)
    const second = `${SRC}\\1_26_JANE_20260202`
    file(visit('p1', second), `${second}\\a.mp4`)
    put(SRC, ['1_26_JANE_20260202'])
    put(second, ['a.mp4'])
    disk.delete(VISIT.toLowerCase())
    await check()
    expect([count('assessments'), count('patients')]).toEqual([1, 1])
    put(SRC, [])
    disk.delete(second.toLowerCase())
    await check()
    expect([count('recordings'), count('assessments'), count('patients')]).toEqual([0, 0, 0])
  })

  it('M9: a bookmarked patient is hidden and asked about; Keep holds, and the folder brings them back', async () => {
    const v = visit('p1', VISIT)
    file(v, `${VISIT}\\a.mp4`)
    bookmark('patient', 'p1')
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    const ask = { recordings: [], patients: [{ id: 'p1', name: 'Name p1' }] }
    expect(await check()).toEqual({ changed: true, ask })
    expect(flag('assessments', v)).toBe('missing')
    expect(await check()).toEqual({ changed: false, ask })
    keepMissing(db, { recordingIds: [], patientIds: ['p1'] })
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    put(SRC, ['1_26_JANE_20260101'])
    put(VISIT, [])
    expect((await check()).changed).toBe(true)
    expect(flag('assessments', v)).toBeNull()
  })

  it('does not ask about a bookmarked patient whose recording was already kept', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    bookmark('patient', 'p1')
    await check()
    keepMissing(db, { recordingIds: [x], patientIds: [] })
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    expect(await check()).toEqual({ changed: true, ask: NOTHING })
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
  })

  it('keeps listing a gone visit folder while a recording of it is elsewhere', async () => {
    const v = visit('p1', VISIT)
    const saved = file(v, 'C:\\Users\\me\\captures\\a_f1.png')
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    expect(flag('recordings', saved)).toBeNull()
  })

  it('M10: an open recording leaves the list but keeps its row until it is closed, also when opened mid-check', async () => {
    const v = visit('p1', VISIT)
    const x = file(v, `${VISIT}\\x.mp4`)
    const list = deps.list
    deps.list = async (folder) => {
      open = new Set([x])
      return list(folder)
    }
    expect(await check()).toEqual({ changed: true, ask: NOTHING })
    expect(flag('recordings', x)).toBe('missing')
    deps.list = list
    open = new Set()
    expect((await check()).changed).toBe(true)
    expect(count('recordings')).toBe(0)
  })

  it('leaves imported visits and those of a removed source alone', async () => {
    file(visit('p1', `${SRC}\\gone`, null), `${SRC}\\gone\\x.mp4`)
    file(visit('p2', 'E:\\Old\\v', 'E:\\Old'), 'E:\\Old\\v\\x.mp4')
    put('E:\\Old', [])
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
  })

  it('stops short of a source removed while the disk was looked at', async () => {
    file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    const list = deps.list
    deps.list = async (folder) => {
      sources = []
      return list(folder)
    }
    expect((await check()).changed).toBe(false)
    expect(count('recordings')).toBe(1)
  })
})

describe('while the library cannot be saved to disk (N3)', () => {
  it('checkMissing and deleteMissing remove the rows but keep the thumbnails and base pictures', async () => {
    const v = visit('p1', VISIT)
    file(v, `${VISIT}\\x.mp4`)
    const y = file(v, `${VISIT}\\y.mp4`)
    note(y)
    db.prepare("INSERT INTO annotations (recording_id, base_path, created_at, updated_at) VALUES (?, 'B:\\b.png', 't', 't')").run(y)
    diskFull = true
    expect((await check()).changed).toBe(true)
    expect(count('recordings')).toBe(1)
    await deleteMissing(db, { recordingIds: [y], patientIds: [] }, deps)
    expect(count('recordings')).toBe(0)
    expect(unlinked).toEqual([])
  })
})

describe('deleteMissing', () => {
  it('M4: removes the row with its notes, bookmarks, drawing (and base picture) and playlist rows', async () => {
    const v = visit('p1', VISIT)
    const x = file(v, `${VISIT}\\x.mp4`)
    note(x)
    bookmark('file', String(x))
    db.prepare("INSERT INTO annotations (recording_id, base_path, created_at, updated_at) VALUES (?, 'B:\\b.png', 't', 't')").run(x)
    db.prepare("INSERT INTO playlists (name, created_at) VALUES ('pl', 't')").run()
    db.prepare("INSERT INTO playlist_items (playlist_id, position, kind, recording_id) VALUES (1, 0, 'recording', ?)").run(x)
    await check()
    expect(await deleteMissing(db, { recordingIds: [x], patientIds: [] }, deps)).toEqual({ deleted: 1, skipped: 0 })
    expect(['recordings', 'video_notes', 'marks', 'annotations', 'playlist_items'].map(count)).toEqual([0, 0, 0, 0, 0])
    expect([count('assessments'), count('patients'), count('playlists')]).toEqual([1, 1, 1])
    expect(unlinked).toContain('B:\\b.png')
    expect(unlinked).not.toContain(`${VISIT}\\x.mp4`)
  })

  it('M4: skips and shows again a file that is back, and leaves one that cannot be checked or is open', async () => {
    const v = visit('p1', VISIT)
    const [x, y] = ['x', 'y'].map((n) => file(v, `${VISIT}\\${n}.mp4`))
    note(x)
    note(y)
    await check()
    put(VISIT, ['x.mp4'])
    open = new Set([y])
    const ids = { recordingIds: [x, y], patientIds: [] }
    expect(await deleteMissing(db, ids, deps)).toEqual({ deleted: 0, skipped: 2 })
    expect([flag('recordings', x), flag('recordings', y)]).toEqual([null, 'missing'])
    open = new Set()
    put(SRC, 'unreadable')
    expect(await deleteMissing(db, ids, deps)).toEqual({ deleted: 0, skipped: 2 })
    expect(count('video_notes')).toBe(2)
  })

  it('never deletes a row no check has flagged', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    bookmark('patient', 'p1')
    expect(await deleteMissing(db, { recordingIds: [x], patientIds: ['p1'] }, deps)).toEqual({ deleted: 0, skipped: 2 })
    expect([count('recordings'), count('patients'), count('marks')]).toEqual([1, 1, 1])
  })

  it('M9: removes a bookmarked patient with their visits, unless the folder is back', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    bookmark('patient', 'p1')
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    const { ask } = await check()
    expect([ask.recordings.length, ask.patients.length]).toEqual([1, 1])
    const ids = { recordingIds: [x], patientIds: ['p1'] }
    put(SRC, ['1_26_JANE_20260101'])
    put(VISIT, ['x.mp4'])
    expect(await deleteMissing(db, ids, deps)).toEqual({ deleted: 0, skipped: 2 })
    expect([count('patients'), count('marks'), count('recordings')]).toEqual([1, 1, 1])
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    await check()
    expect(await deleteMissing(db, ids, deps)).toEqual({ deleted: 2, skipped: 0 })
    expect([count('patients'), count('marks'), count('assessments')]).toEqual([0, 0, 0])
  })

  it('takes the visit and an unbookmarked patient along with their last recording', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    await check()
    await deleteMissing(db, { recordingIds: [x], patientIds: [] }, deps)
    expect([count('recordings'), count('assessments'), count('patients')]).toEqual([0, 0, 0])
  })
})

describe('a rescan', () => {
  it('M5: clears the marks of a visit and file it finds again', () => {
    const v = visit('p1', VISIT)
    const a = file(v, `${VISIT}\\a.mp4`)
    db.prepare("UPDATE recordings SET missing = 'kept'").run()
    db.prepare("UPDATE assessments SET missing = 'missing'").run()
    writeScannedFolder(db, { id: 'p1', name: 'Jane', alreadyWritten: false }, { folderPath: VISIT, folderName: 'v', date: null, sourceFolder: SRC }, [
      { filePath: `${VISIT}\\a.mp4`, fileName: 'a.mp4', kind: 'video', capturedAt: null, fps: null, frameCount: null, duration: null, codec: null, thumbPath: null }
    ])
    expect([flag('assessments', v), flag('recordings', a)]).toEqual([null, null])
  })
})

it('visitStillThere: a gone visit is listed again as soon as it holds a recording that is there', () => {
  expect(visitStillThere({ id: 1, missing: null }, new Set())).toBe(true)
  expect(visitStillThere({ id: 1, missing: 'kept' }, new Set([2]))).toBe(false)
  expect(visitStillThere({ id: 1, missing: 'missing' }, new Set([1]))).toBe(true)
})

describe('hiddenWork (M11, M13)', () => {
  const NONE: ReadonlySet<number> = new Set()
  const hidden = (openNow: ReadonlySet<number> = NONE): { recordings: number[]; patients: string[] } => {
    const work = hiddenWork(db, openNow)
    return { recordings: [...work.recordingIds], patients: [...work.patientIds] }
  }
  function deleteFolder(): void {
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
  }

  it('hides a missing recording before and after Keep, and shows it once the file is back', async () => {
    const v = visit('p1', VISIT)
    const a = file(v, `${VISIT}\\a.mp4`)
    const x = file(v, `${VISIT}\\x.mp4`)
    note(x)
    expect(hidden()).toEqual({ recordings: [], patients: [] })
    await check()
    expect(hidden()).toEqual({ recordings: [x], patients: [] })
    expect(shownRecordingIds(db, [x, a, 999], hiddenWork(db, NONE))).toEqual([a])
    keepMissing(db, { recordingIds: [x], patientIds: [] })
    expect(hidden()).toEqual({ recordings: [x], patients: [] })
    put(VISIT, ['a.mp4', 'x.mp4'])
    await check()
    expect(hidden()).toEqual({ recordings: [], patients: [] })
  })

  it('hides a bookmarked patient whose visits are all gone, not one with a visit left', async () => {
    file(visit('p1', VISIT), `${VISIT}\\a.mp4`)
    bookmark('patient', 'p1')
    deleteFolder()
    await check()
    expect(hidden().patients).toEqual(['p1'])
    const work = hiddenWork(db, NONE)
    expect(markHidden({ kind: 'patient', ref_id: 'p1' }, work)).toBe(true)
    expect(markHidden({ kind: 'patient', ref_id: 'p2' }, work)).toBe(false)
    visit('p1', 'C:\\Imported\\v', null)
    expect(hidden().patients).toEqual([])
  })

  it('leaves the patients and recordings of a removed source as they were', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    bookmark('patient', 'p1')
    sources = []
    await check()
    expect(hidden()).toEqual({ recordings: [], patients: [] })
  })

  it('M10: an open recording and its patient still show; closing it hides them', async () => {
    const x = file(visit('p1', VISIT), `${VISIT}\\x.mp4`)
    note(x)
    bookmark('patient', 'p1')
    deleteFolder()
    open = new Set([x])
    await check()
    expect(hidden(open)).toEqual({ recordings: [], patients: [] })
    expect(hidden()).toEqual({ recordings: [x], patients: ['p1'] })

    expect(setOpenRecordings(db, [x])).toBe(true)
    expect(setOpenRecordings(db, [x])).toBe(false)
    expect(hiddenWork(db).recordingIds.size).toBe(0)
    expect(setOpenRecordings(db, [])).toBe(true)
    expect(hiddenWork(db).recordingIds.has(x)).toBe(true)
  })

  it('opening and closing a recording that is there changes nothing', () => {
    const a = file(visit('p1', VISIT), `${VISIT}\\a.mp4`)
    expect(setOpenRecordings(db, [a])).toBe(false)
    expect(setOpenRecordings(db, [])).toBe(false)
  })
})

describe('another drive under the same letter (N7)', () => {
  let volume: string | null
  let id: number
  const useVolumes = (of: (folder: string) => string | null): void => {
    deps.volumeOf = async (folder) => {
      if (!disk.has(folder.toLowerCase())) throw new Error('ENOENT')
      return of(folder)
    }
  }
  beforeEach(async () => {
    volume = 'A'
    useVolumes(() => volume)
    id = file(visit('1', VISIT), `${VISIT}\\a.mp4`)
    await check()
  })
  const plugIn = (other: string, folders: Record<string, string[]>): void => {
    volume = other
    disk.clear()
    for (const [folder, names] of Object.entries(folders)) put(folder, names)
  }

  it('changes nothing while another stick is in, also when asked to delete', async () => {
    note(id)
    plugIn('B', { [SRC]: ['holiday'] })
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    db.prepare("UPDATE recordings SET missing = 'missing'").run()
    expect((await deleteMissing(db, { recordingIds: [id], patientIds: [] }, deps)).deleted).toBe(0)
    expect(count('recordings')).toBe(1)
  })
  it('keeps the first stick\'s recordings after a scan of a second one with patients of its own', async () => {
    const theirs = `${SRC}\\2_26_JOHN_20260202`
    plugIn('B', { [SRC]: ['2_26_JOHN_20260202'], [theirs]: ['c.mp4'] })
    const second = file(visit('2', theirs), `${theirs}\\c.mp4`)
    expect(await check()).toEqual({ changed: false, ask: NOTHING })
    // Nor does a visit folder of the same name, with other files in it, prove anything.
    put(SRC, ['1_26_JANE_20260101', '2_26_JOHN_20260202'])
    put(VISIT, ['other.mp4'])
    await check()
    expect(count('recordings')).toBe(2)
    // The second stick's own files are judged on it.
    put(theirs, [])
    await check()
    expect(db.prepare('SELECT id FROM recordings').all()).toEqual([{ id }])
    expect(second).not.toBe(id)
  })
  it('does the same for a folder linked from another drive', async () => {
    const at = { linked: 'L1' }
    useVolumes((folder) => (folder === VISIT ? at.linked : 'A'))
    await check()
    at.linked = 'L2'
    put(VISIT, [])
    await check()
    expect(count('recordings')).toBe(1)
    at.linked = 'L1'
    await check()
    expect(count('recordings')).toBe(0)
  })
  it('still finds deleted files on the drive it knows, without saving again each time', async () => {
    const saved = persists
    await check()
    expect(persists).toBe(saved)
    put(SRC, [])
    disk.delete(VISIT.toLowerCase())
    await check()
    expect([count('recordings'), count('assessments')]).toEqual([0, 0])
  })
  it('follows recordings to a new drive', async () => {
    volume = 'B'
    await check()
    put(VISIT, [])
    await check()
    expect(count('recordings')).toBe(0)
  })
  it('does not judge a file it has never seen, nor a drive swapped during the check', async () => {
    db.prepare('UPDATE recordings SET volume = NULL').run()
    put(VISIT, [])
    await check()
    db.prepare("UPDATE recordings SET volume = 'V9'").run()
    let call = 0
    useVolumes(() => `V${call++}`)
    await check()
    expect(count('recordings')).toBe(1)
  })
  it('works as before when the drive has no id', async () => {
    volume = null
    db.prepare('UPDATE recordings SET volume = NULL').run()
    put(VISIT, [])
    await check()
    expect(count('recordings')).toBe(0)
  })
})

describe('listFolder (NT22)', () => {
  const failing = (code: string) => async (): Promise<string[]> => {
    throw Object.assign(new Error(code), { code })
  }
  it('says absent only when the folder is not there', async () => {
    expect(await listFolder('x', async () => ['a'])).toEqual(['a'])
    for (const code of ['ENOENT', 'ENOTDIR']) expect(await listFolder('x', failing(code)), code).toBe('absent')
    for (const code of ['EPERM', 'EACCES', 'EBUSY', 'UNKNOWN', 'EIO']) expect(await listFolder('x', failing(code)), code).toBe('unreadable')
  })
})

describe('a missing recording in the lists (NT24)', () => {
  it('leaves the tree, the bookmarks and the notes, and comes back', async () => {
    const id = file(visit('1', VISIT), `${VISIT}\\a.mp4`)
    note(id)
    bookmark('file', String(id))
    const listed = (): number[] => [treeRecordingRows(db).length, shownMarkRows(db).length, shownNoteRows(db).length]
    expect(listed()).toEqual([1, 1, 1])
    put(VISIT, [])
    await check()
    expect(listed()).toEqual([0, 0, 0])
    put(VISIT, ['a.mp4'])
    await check()
    expect(listed()).toEqual([1, 1, 1])
  })
})

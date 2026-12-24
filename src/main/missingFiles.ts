import { posix, win32 } from 'node:path'
import type { MissingAsk, MissingCheckResult, MissingDeleteResult, MissingIds } from '@shared/types'
import { hasSavedData, removePatientIfEmpty, removeVisitIfEmpty } from './borrowed'
import type { Db } from './dbWrap'
import { mapLimit } from './mapLimit'
import { isInside, visibleAssessment } from './sourceFolders'

// Guide §1: recordings whose files were deleted from a source folder leave the patient list. A scan only
// adds, so this is the other half. Electron-free, with the folder listing injected, so the rules can be
// tested on an in-memory database. Nothing here changes a file in a source folder.
//
// `recordings.missing` / `assessments.missing`: NULL (there), 'missing' (gone, the user has not answered
// yet) or 'kept' (gone, and the user chose Keep: hidden until the file is back).

/** A folder's entry names; 'absent' when the folder isn't there; 'unreadable' for any other error. */
export type FolderNames = readonly string[] | 'absent' | 'unreadable'
export type ListFolder = (folder: string) => Promise<FolderNames>

/** Lists a folder through `readdir`. Only an error that proves it isn't there makes it 'absent'. */
export async function listFolder(folder: string, readdir: (folder: string) => Promise<string[]>): Promise<FolderNames> {
  try {
    return await readdir(folder)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'unreadable'
  }
}

/** 'gone' only on positive proof; anything that can't be told apart from an offline drive is 'unknown'. */
export type DiskState = 'present' | 'gone' | 'unknown'

const FOLDERS_AT_ONCE = 8

/** Looks paths up inside their source folder, listing each folder at most once. One instance per run. */
export function createDiskCheck(list: ListFolder, platform: string = process.platform): (source: string, target: string) => Promise<DiskState> {
  const windows = platform === 'win32'
  const { join } = windows ? win32 : posix
  const nameKey = (name: string): string => (windows ? name.toLowerCase() : name)
  const segments = (p: string): string[] => p.split(windows ? /[\\/]+/ : /\/+/).filter(Boolean)

  const listed = new Map<string, Promise<ReadonlySet<string> | 'absent' | 'unreadable'>>()
  function namesIn(folder: string): Promise<ReadonlySet<string> | 'absent' | 'unreadable'> {
    const key = nameKey(folder)
    let names = listed.get(key)
    if (!names) {
      names = list(folder).then(
        (found) => (typeof found === 'string' ? found : new Set(found.map(nameKey))),
        () => 'unreadable' as const
      )
      listed.set(key, names)
    }
    return names
  }

  return async (source, target) => {
    if (!isInside(source, target, platform)) return 'unknown'
    const parts = segments(target).slice(segments(source).length)
    if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) return 'unknown'
    // The source itself must list, or its drive may simply be unplugged.
    if (typeof (await namesIn(join(source))) === 'string') return 'unknown'
    let unreadable = false
    // From the nearest folder up: the first one that lists either lacks the next name (proof), or has it.
    for (let depth = parts.length - 1; depth >= 0; depth--) {
      const names = await namesIn(join(source, ...parts.slice(0, depth)))
      if (typeof names === 'string') {
        if (names === 'unreadable') unreadable = true
        continue
      }
      if (names.has(nameKey(parts[depth]))) return depth === parts.length - 1 ? 'present' : 'unknown'
      // A folder that is there but refuses to be read may also be left out of its parent's listing.
      return unreadable ? 'unknown' : 'gone'
    }
    return 'unknown'
  }
}

export interface MissingDeps {
  list: ListFolder
  /** The listed source folders, read again after the disk was looked at. */
  sources: () => readonly string[]
  /**
   * The id of the drive a folder is on, or null when the drive has none. Throws when the folder can't be asked,
   * e.g. isn't there. Another USB stick under the same letter has another id (N7).
   */
  volumeOf?: (folder: string) => Promise<string | null>
  /** Recordings open on either side of the player, read just before anything is removed. */
  openIds: () => ReadonlySet<number>
  /** Removes a thumbnail or an annotation's base picture (the app's own files). A failure is ignored. */
  unlink: (path: string) => Promise<void>
  platform?: string
}

type Flag = 'missing' | 'kept' | null

interface FileRow {
  id: number
  assessment_id: number
  file_path: string
  file_name: string
  thumb_path: string | null
  missing: Flag
  /** The drive it was last seen on; null when no check has seen it, or the drive has no id. */
  volume: string | null
  source_folder: string
}

interface VisitRow {
  id: number
  patient_id: string
  folder_path: string
  missing: Flag
  /** The drive it was last seen on; null when no check has seen it, or the drive has no id. */
  volume: string | null
  source_folder: string
}

/** The visits of the listed sources, and their files that lie inside that source: all this module may touch. */
function checkable(db: Db, deps: MissingDeps): { files: FileRow[]; visits: VisitRow[] } {
  const sources = deps.sources()
  const visits = (
    db.prepare('SELECT id, patient_id, folder_path, missing, volume, source_folder FROM assessments WHERE source_folder IS NOT NULL').all() as VisitRow[]
  ).filter((v) => visibleAssessment(v, sources, deps.platform))
  const visitIds = new Set(visits.map((v) => v.id))
  const files = (
    db
      .prepare(
        `SELECT r.id, r.assessment_id, r.file_path, r.file_name, r.thumb_path, r.missing, r.volume, a.source_folder
           FROM recordings r JOIN assessments a ON a.id = r.assessment_id
          WHERE a.source_folder IS NOT NULL ORDER BY r.id`
      )
      .all() as FileRow[]
  ).filter((f) => visitIds.has(f.assessment_id) && isInside(f.source_folder, f.file_path, deps.platform))
  return { files, visits: visits.filter((v) => isInside(v.source_folder, v.folder_path, deps.platform)) }
}

/** The drive a folder is on, or that of the nearest folder above it that is there; undefined when none can be asked. */
function createVolumeCheck(deps: MissingDeps): (source: string, target: string) => Promise<string | null | undefined> {
  const { dirname } = (deps.platform ?? process.platform) === 'win32' ? win32 : posix
  const asked = new Map<string, Promise<string | null | undefined>>()
  const volumeOf = (folder: string): Promise<string | null | undefined> => {
    let volume = asked.get(folder)
    if (!volume) asked.set(folder, (volume = deps.volumeOf ? deps.volumeOf(folder).catch(() => undefined) : Promise.resolve(null)))
    return volume
  }
  return async (source, target) => {
    for (let folder = dirname(target); ; folder = dirname(folder)) {
      const volume = await volumeOf(folder)
      // The source folder itself is the last one asked.
      if (volume !== undefined || !isInside(source, folder, deps.platform)) return volume
    }
  }
}

type Row = FileRow | VisitRow
const pathOf = (row: Row): string => ('file_path' in row ? row.file_path : row.folder_path)

interface Looked {
  stateOf: (row: Row) => DiskState
  /** The drive a row that is present was found on, when it is not the one stored for it. */
  newVolume: (row: Row) => string | null
}

/**
 * Looks every row's path up on disk. Keyed by path, so a row changed meanwhile reads as 'unknown'. A row is
 * 'gone' only from the drive it was last seen on (N7): another stick under the same letter may hold the same
 * folders, and its own files get rows of their own. One never seen by a check is 'unknown', unless it was
 * flagged before drives were stored.
 */
async function lookUp(rows: { files: readonly FileRow[]; visits: readonly VisitRow[] }, deps: MissingDeps): Promise<Looked> {
  const diskState = createDiskCheck(deps.list, deps.platform)
  const key = (row: Row): string => `${row.source_folder}\u0000${pathOf(row)}`
  const all: Row[] = [...rows.files, ...rows.visits]
  const volumes = async (): Promise<Map<string, string | null | undefined>> => {
    const volumeNear = createVolumeCheck(deps)
    const found = new Map<string, string | null | undefined>()
    await mapLimit(all, FOLDERS_AT_ONCE, async (row) => void found.set(key(row), await volumeNear(row.source_folder, pathOf(row))))
    return found
  }
  const before = await volumes()
  const states = new Map<string, DiskState>()
  await mapLimit(all, FOLDERS_AT_ONCE, async (row) => {
    states.set(key(row), await diskState(row.source_folder, pathOf(row)))
  })
  const after = await volumes()

  const stateOf = (row: Row): DiskState => {
    const state = states.get(key(row)) ?? 'unknown'
    const volume = after.get(key(row))
    // Not there to ask, or swapped while it was looked at.
    if (volume === undefined || before.get(key(row)) !== volume) return 'unknown'
    if (state !== 'gone' || row.volume === volume) return state
    return row.volume === null && (volume === null || row.missing) ? 'gone' : 'unknown'
  }
  return {
    stateOf,
    newVolume: (row) => {
      const volume = stateOf(row) === 'present' ? (after.get(key(row)) ?? null) : null
      return volume === row.volume ? null : volume
    }
  }
}

const isBookmarked = (db: Db, patientId: string): boolean =>
  !!db.prepare("SELECT 1 FROM marks WHERE kind = 'patient' AND ref_id = ? LIMIT 1").get(patientId)

/**
 * Deletes the app's own files of rows that are gone. Not while that change isn't on disk: the saved library
 * still lists them, and would come back without them after a crash. The startup sweeps collect them later.
 */
async function removeOwnFiles(db: Db, paths: readonly (string | null)[], deps: MissingDeps): Promise<void> {
  if (db.isDirty()) return
  for (const file of paths) {
    if (!file || db.prepare('SELECT 1 FROM recordings WHERE thumb_path = ? LIMIT 1').get(file)) continue
    await deps.unlink(file).catch(() => undefined)
  }
}

/**
 * Checks every file and visit folder of the listed sources. What is gone leaves the list: rows without
 * saved work are removed, the others are flagged and returned to ask about (unless already kept). What is
 * back is shown again. Writes nothing when nothing changed, since each write saves the whole library.
 */
export async function checkMissing(db: Db, deps: MissingDeps): Promise<MissingCheckResult> {
  const { stateOf, newVolume } = await lookUp(checkable(db, deps), deps)

  // Nothing below waits, so the rows read here are the rows written.
  const { files, visits } = checkable(db, deps)
  const open = deps.openIds()

  const backFiles = files.filter((f) => f.missing && stateOf(f) === 'present')
  const goneFiles = files.filter((f) => stateOf(f) === 'gone')
  const removeFiles = goneFiles.filter((f) => !open.has(f.id) && !hasSavedData(db, f.id))
  const removed = new Set(removeFiles.map((f) => f.id))
  const flagFiles = goneFiles.filter((f) => !removed.has(f.id) && !f.missing)
  const askFiles = goneFiles.filter((f) => !removed.has(f.id) && !open.has(f.id) && f.missing !== 'kept')

  // A visit whose folder is gone leaves the list too, unless a recording of it is still there (one saved
  // elsewhere, or one whose state is unknown).
  const back = new Set(backFiles.map((f) => f.id))
  const flagged = new Set(flagFiles.map((f) => f.id))
  const left = new Map<number, { id: number; missing: Flag }[]>()
  const leftIn = (visitId: number): { id: number; missing: Flag }[] => {
    let rows = left.get(visitId)
    if (!rows) {
      rows = (db.prepare('SELECT id, missing FROM recordings WHERE assessment_id = ?').all(visitId) as { id: number; missing: Flag }[]).filter((r) => !removed.has(r.id))
      left.set(visitId, rows)
    }
    return rows
  }
  const allHidden = (visitId: number): boolean => leftIn(visitId).every((r) => flagged.has(r.id) || (!!r.missing && !back.has(r.id)))
  const goneVisits = visits.filter((v) => stateOf(v) === 'gone' && allHidden(v.id))
  const goneVisitIds = new Set(goneVisits.map((v) => v.id))
  const backVisits = visits.filter(
    (v) => v.missing && !goneVisitIds.has(v.id) && (stateOf(v) === 'present' || !allHidden(v.id))
  )
  const backVisitIds = new Set(backVisits.map((v) => v.id))

  const flagVisits: VisitRow[] = []
  const removeVisits: VisitRow[] = []
  const askPatients: MissingAsk['patients'] = []
  for (const patientId of new Set(goneVisits.map((v) => v.patient_id))) {
    const gone = goneVisits.filter((v) => v.patient_id === patientId)
    const all = db.prepare('SELECT id, missing FROM assessments WHERE patient_id = ?').all(patientId) as { id: number; missing: Flag }[]
    const leaves = all.every((v) => goneVisitIds.has(v.id) || (!!v.missing && !backVisitIds.has(v.id)))
    // A bookmark is saved work. The visit rows stay while it does: a patient with no visit at all is listed.
    const bookmarked = leaves && isBookmarked(db, patientId)
    for (const visit of gone) {
      if (!bookmarked && leftIn(visit.id).length === 0) removeVisits.push(visit)
      else if (!visit.missing) flagVisits.push(visit)
    }
    // Not while one of their recordings is open, nor once the user kept one: that keeps the patient too.
    const settled = all.flatMap((v) => leftIn(v.id)).some((r) => open.has(r.id) || r.missing === 'kept')
    if (bookmarked && !settled && gone.some((v) => v.missing !== 'kept')) {
      const patient = db.prepare('SELECT id, name FROM patients WHERE id = ?').get(patientId) as { id: string; name: string } | undefined
      if (patient) askPatients.push({ id: patient.id, name: patient.name })
    }
  }

  const changed = [backFiles, removeFiles, flagFiles, backVisits, removeVisits, flagVisits].some((rows) => rows.length > 0)
  const seenFiles = files.filter((f) => newVolume(f) !== null)
  const seenVisits = visits.filter((v) => newVolume(v) !== null)
  if (changed || seenFiles.length > 0 || seenVisits.length > 0) {
    db.transaction(() => {
      const seeFile = db.prepare('UPDATE recordings SET volume = ? WHERE id = ?')
      const seeVisit = db.prepare('UPDATE assessments SET volume = ? WHERE id = ?')
      for (const f of seenFiles) seeFile.run(newVolume(f), f.id)
      for (const v of seenVisits) seeVisit.run(newVolume(v), v.id)
      const setFile = db.prepare('UPDATE recordings SET missing = ? WHERE id = ?')
      const setVisit = db.prepare('UPDATE assessments SET missing = ? WHERE id = ?')
      const deleteFile = db.prepare('DELETE FROM recordings WHERE id = ?')
      for (const f of backFiles) setFile.run(null, f.id)
      for (const f of flagFiles) setFile.run('missing', f.id)
      for (const f of removeFiles) deleteFile.run(f.id)
      for (const v of backVisits) setVisit.run(null, v.id)
      for (const v of flagVisits) setVisit.run('missing', v.id)
      for (const v of removeVisits) removeVisitIfEmpty(db, v.id)
      for (const patientId of new Set(removeVisits.map((v) => v.patient_id))) removePatientIfEmpty(db, patientId)
    })
    await removeOwnFiles(db, removeFiles.map((f) => f.thumb_path), deps)
  }
  return { changed, ask: { recordings: askFiles.map((f) => ({ id: f.id, fileName: f.file_name })), patients: askPatients } }
}

/**
 * "Delete permanently": looks on disk again, then removes the asked-about recordings that are still gone,
 * with their notes, file bookmarks, drawings and playlist rows, and the asked-about patients whose folders
 * are still gone. What is back is shown again; what can't be read now, or is open, is left as it is.
 */
export async function deleteMissing(db: Db, ids: MissingIds, deps: MissingDeps): Promise<MissingDeleteResult> {
  const fileIds = new Set(ids.recordingIds)
  const patientIds = new Set(ids.patientIds)
  // Only rows a check has flagged can be deleted, whatever ids were asked for.
  const wanted = (): { files: FileRow[]; visits: VisitRow[] } => {
    const rows = checkable(db, deps)
    const files = rows.files.filter((f) => f.missing && fileIds.has(f.id))
    const theirVisits = new Set(files.map((f) => f.assessment_id))
    return { files, visits: rows.visits.filter((v) => v.missing && (patientIds.has(v.patient_id) || theirVisits.has(v.id))) }
  }
  const { stateOf } = await lookUp(wanted(), deps)

  // Nothing below waits until the rows are gone.
  const { files, visits } = wanted()
  const open = deps.openIds()
  const removeFiles = files.filter((f) => !open.has(f.id) && stateOf(f) === 'gone')
  const ownFiles: (string | null)[] = []
  let deletedPatients = 0
  db.transaction(() => {
    for (const f of files) {
      if (stateOf(f) === 'present') db.prepare('UPDATE recordings SET missing = NULL WHERE id = ?').run(f.id)
    }
    for (const f of removeFiles) {
      const base = db.prepare('SELECT base_path FROM annotations WHERE recording_id = ?').get(f.id) as { base_path: string } | undefined
      ownFiles.push(f.thumb_path, base?.base_path ?? null)
      db.prepare("DELETE FROM marks WHERE kind = 'file' AND ref_id = ?").run(String(f.id))
      // Cascades to the video notes, the annotation and the playlist rows.
      db.prepare('DELETE FROM recordings WHERE id = ?').run(f.id)
    }
    const touched = new Set<string>()
    for (const v of visits) {
      const state = stateOf(v)
      if (state === 'present') db.prepare('UPDATE assessments SET missing = NULL WHERE id = ?').run(v.id)
      if (state !== 'gone') continue
      // A bookmark not asked about keeps its patient's last visit row (see checkMissing).
      const elsewhere = db.prepare('SELECT 1 FROM assessments WHERE patient_id = ? AND missing IS NULL LIMIT 1').get(v.patient_id)
      if (!patientIds.has(v.patient_id) && !elsewhere && isBookmarked(db, v.patient_id)) continue
      removeVisitIfEmpty(db, v.id)
      touched.add(v.patient_id)
    }
    for (const patientId of touched) {
      const listed = db.prepare('SELECT 1 FROM assessments WHERE patient_id = ? LIMIT 1').get(patientId)
      if (patientIds.has(patientId) && !listed) {
        db.prepare("DELETE FROM marks WHERE kind = 'patient' AND ref_id = ?").run(patientId)
        deletedPatients++
      }
      removePatientIfEmpty(db, patientId)
    }
  })
  await removeOwnFiles(db, ownFiles, deps)
  const deleted = removeFiles.length + deletedPatients
  return { deleted, skipped: fileIds.size + patientIds.size - deleted }
}

/** "Keep": the asked-about work stays stored but hidden, and is not asked about again until the file has been back. */
export function keepMissing(db: Db, ids: MissingIds): void {
  db.transaction(() => {
    const keepFile = db.prepare("UPDATE recordings SET missing = 'kept' WHERE id = ? AND missing = 'missing'")
    const keepVisits = db.prepare("UPDATE assessments SET missing = 'kept' WHERE patient_id = ? AND missing = 'missing'")
    for (const id of ids.recordingIds) keepFile.run(id)
    for (const id of ids.patientIds) keepVisits.run(id)
  })
}

/**
 * Whether a visit is listed as far as its folder goes: one marked gone still is while it holds a recording
 * that is there (`liveVisitIds`), e.g. a file added to it since.
 */
export function visitStillThere(visit: { id: number; missing: string | null }, liveVisitIds: ReadonlySet<number>): boolean {
  return !visit.missing || liveVisitIds.has(visit.id)
}

/** The recordings open in the player, as the renderer last reported them. */
let openIds: ReadonlySet<number> = new Set()
export const openRecordings = (): ReadonlySet<number> => openIds

/**
 * Stores what is open now. Work of a missing recording shows while it is open, so opening or closing one
 * changes what is hidden: true then.
 */
export function setOpenRecordings(db: Db, ids: readonly number[]): boolean {
  const before = openIds
  openIds = new Set(ids)
  const switched = [...before, ...openIds].filter((id) => before.has(id) !== openIds.has(id))
  const isMissing = db.prepare('SELECT 1 FROM recordings WHERE id = ? AND missing IS NOT NULL')
  return switched.some((id) => !!isMissing.get(id))
}

export interface HiddenWork {
  recordingIds: ReadonlySet<number>
  patientIds: ReadonlySet<string>
}

/**
 * What no list may show (guide §1): recordings whose files are gone, answered or not, and patients who left
 * the list only because all their visits are gone. A recording open in the player, and its patient, still
 * show. Patients of a removed source are not in here: their work stays as it was.
 */
export function hiddenWork(db: Db, open: ReadonlySet<number> = openIds): HiddenWork {
  const missing = db.prepare('SELECT id FROM recordings WHERE missing IS NOT NULL').all() as { id: number }[]
  const recordingIds = new Set(missing.map((r) => r.id).filter((id) => !open.has(id)))

  const patientIds = new Set<string>()
  const goneVisits = db.prepare('SELECT DISTINCT patient_id FROM assessments WHERE missing IS NOT NULL').all() as { patient_id: string }[]
  if (goneVisits.length > 0) {
    const visits = db.prepare('SELECT id, patient_id, missing FROM assessments').all() as { id: number; patient_id: string; missing: string | null }[]
    const live = db.prepare('SELECT DISTINCT assessment_id AS id FROM recordings WHERE assessment_id IS NOT NULL AND missing IS NULL').all() as { id: number }[]
    const liveVisitIds = new Set(live.map((v) => v.id))
    for (const v of goneVisits) patientIds.add(v.patient_id)
    for (const v of visits) if (visitStillThere(v, liveVisitIds)) patientIds.delete(v.patient_id)
    const patientOf = db.prepare('SELECT a.patient_id FROM recordings r JOIN assessments a ON a.id = r.assessment_id WHERE r.id = ?')
    for (const id of open) {
      const row = patientOf.get(id) as { patient_id: string } | undefined
      if (row) patientIds.delete(row.patient_id)
    }
  }
  return { recordingIds, patientIds }
}

/** Whether a bookmark's target is hidden. */
export function markHidden(mark: { kind: string; ref_id: string }, hidden: HiddenWork): boolean {
  return mark.kind === 'patient' ? hidden.patientIds.has(mark.ref_id) : hidden.recordingIds.has(Number(mark.ref_id))
}

/** The bookmarks to list: none of a missing recording or patient (guide §1). */
export function shownMarkRows<T extends { kind: string; ref_id: string }>(db: Db): T[] {
  const hidden = hiddenWork(db)
  return (db.prepare('SELECT * FROM marks ORDER BY created_at DESC').all() as T[]).filter((row) => !markHidden(row, hidden))
}

/** The notes to list under "All videos": none of a missing recording (guide §1). */
export function shownNoteRows<T extends { recording_id: number }>(db: Db): T[] {
  const { recordingIds: hidden } = hiddenWork(db)
  return (db.prepare('SELECT * FROM video_notes ORDER BY recording_id, frame').all() as T[]).filter((row) => !hidden.has(row.recording_id))
}

/** Those of `ids` still in the library and not hidden (a Play all queue keeps only these). */
export function shownRecordingIds(db: Db, ids: readonly number[], hidden: HiddenWork = hiddenWork(db)): number[] {
  const inLibrary = db.prepare('SELECT 1 FROM recordings WHERE id = ?')
  return ids.filter((id) => !hidden.recordingIds.has(id) && !!inLibrary.get(id))
}

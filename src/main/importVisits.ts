import { basename, dirname, extname } from 'node:path'
import type { Db } from './dbWrap'
import { parseFolderDate, parsePatientFolder } from './nameParse'
import { pathMatchSql } from './pathKey'
import { recordingRowByPath } from './recordingRows'
import { visibleAssessment } from './sourceFolders'

// Electron-free visit bookkeeping for `diskImport.ts` (guide §11 Browse, guide §7
// compare picks): which visit a picked file joins, and -- for compare's borrow --
// which visit/patient an import created. Unit-tested against sql.js.

export const UNASSIGNED_PATIENT_ID = 'unassigned'
const UNASSIGNED_PATIENT_NAME = 'Unassigned imports'

/** What a folder name says about its patient (by default `nameParse.ts`'s `parsePatientFolder`). */
export type ParseFolderName = (name: string) => { patientId: string; name: string; date: string | null } | null

export interface FolderVisit {
  id: number
  /** True when this call created the visit (it wasn't in the library before). */
  createdVisit: boolean
  /** The patient this call created for the new visit, or null when the patient already existed. */
  createdPatientId: string | null
}

/**
 * The visit a picked file belongs to: its folder's existing library visit if
 * there is one; otherwise a new visit under the patient its folder name
 * describes (the same convention the library scan reads), or
 * under "Unassigned imports" when the name doesn't follow it. The `images`
 * folder of a patient folder belongs to that visit, as in a scan (N9).
 */
export function visitForFolder(db: Db, pickedFolder: string, parse: ParseFolderName = parsePatientFolder, platform: string = process.platform): FolderVisit {
  const parent = dirname(pickedFolder)
  const folder = basename(pickedFolder).toLowerCase() === 'images' && parse(basename(parent)) ? parent : pickedFolder
  // F10: the same folder spelt with another case or separator is the same visit on Windows.
  const match = pathMatchSql('folder_path', platform)
  const existing = db.prepare(`SELECT id FROM assessments WHERE ${match.sql} ORDER BY id LIMIT 1`).get(...match.params(folder)) as { id: number } | undefined
  if (existing) return { id: Number(existing.id), createdVisit: false, createdPatientId: null }
  const parsed = parse(basename(folder))
  const patientId = parsed?.patientId ?? UNASSIGNED_PATIENT_ID
  let createdPatientId: string | null = null
  if (!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(patientId)) {
    db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(patientId, parsed?.name ?? UNASSIGNED_PATIENT_NAME)
    createdPatientId = patientId
  }
  db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, ?)').run(
    patientId,
    folder,
    basename(folder),
    parsed ? (parsed.date ?? parseFolderDate(basename(dirname(folder)))) : null
  )
  const row = db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number } | undefined
  if (!row) throw new Error('could not create a visit for its folder')
  return { id: Number(row.id), createdVisit: true, createdPatientId }
}

/** A recording row an import newly inserted, with the visit/patient the import created for it (null = already existed). */
export interface ImportedRow {
  recordingId: number
  createdVisitId: number | null
  createdPatientId: string | null
}

/**
 * Per-import record of new rows. A visit created earlier in the same import is
 * reported for every file that lands in it, not only the first.
 */
export function createImportedRows(): { add: (visit: FolderVisit, recordingId: number) => ImportedRow; rows: ImportedRow[] } {
  const createdVisits = new Map<number, string | null>()
  const rows: ImportedRow[] = []
  return {
    rows,
    add(visit, recordingId) {
      if (visit.createdVisit) createdVisits.set(visit.id, visit.createdPatientId)
      const createdHere = createdVisits.has(visit.id)
      const row = {
        recordingId,
        createdVisitId: createdHere ? visit.id : null,
        createdPatientId: createdHere ? (createdVisits.get(visit.id) ?? null) : null
      }
      rows.push(row)
      return row
    }
  }
}

/** What probing a picked file found (see `recordings.ts` `probeAndThumbnail`). */
export interface ProbedFile {
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
}

export interface ImportFilesDeps {
  /** Probes and thumbnails one file; a throw means the file can't be read. */
  probe: (filePath: string, kind: 'video' | 'image') => Promise<ProbedFile>
  classify: (ext: string) => 'video' | 'image' | 'other'
  parse?: ParseFolderName
  platform?: string
  /** The listed source folders. Given, a picked file's visit that belongs to a removed source is un-hidden (M9). */
  sources?: readonly string[]
  /**
   * Compare's borrow: a file known only through a linked folder already plays, so it is not filed in a visit.
   * One made for it would be left behind by "Don't add", as such a row is never registered as borrowed (N16).
   */
  borrow?: boolean
}

/**
 * M9: an explicit add (Add from disk, a compare pick) into a visit of a removed source clears that
 * visit's source, so it shows again -- like any added-from-disk visit. A visit of a listed source keeps it.
 * With no source its files are never checked again (missingFiles.ts), so none may stay marked missing.
 */
export function unhideVisit(db: Db, assessmentId: number, sources: readonly string[], platform: string = process.platform): void {
  const row = db.prepare('SELECT source_folder FROM assessments WHERE id = ?').get(assessmentId) as { source_folder: string | null } | undefined
  if (!row || visibleAssessment(row, sources, platform)) return
  db.prepare('UPDATE assessments SET source_folder = NULL, missing = NULL WHERE id = ?').run(assessmentId)
  db.prepare('UPDATE recordings SET missing = NULL WHERE assessment_id = ? AND missing IS NOT NULL').run(assessmentId)
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Guide §11 "Files that are not in the app yet" (F4, T5). Each new file is probed *first*; only then are
 * its visit (and patient) and its recording row written, in one transaction, so a file that can't be read
 * or a failed write leaves no empty visit or patient behind. A file already known only through a linked
 * folder (no visit) is attached to its folder's visit, except for compare (`borrow`); any other known file is left untouched.
 */
export async function importFilesCore(
  db: Db,
  paths: readonly string[],
  deps: ImportFilesDeps
): Promise<{ recordingIds: number[]; skipped: string[]; added: ImportedRow[] }> {
  const parse = deps.parse ?? parsePatientFolder
  const platform = deps.platform ?? process.platform
  const recordingIds: number[] = []
  const skipped: string[] = []
  const added = createImportedRows()
  const unhide = (assessmentId: number): void => {
    if (deps.sources) unhideVisit(db, assessmentId, deps.sources, platform)
  }
  for (const filePath of paths) {
    const name = basename(filePath)
    const existing = recordingRowByPath(db, filePath, platform) as { id: number; assessment_id: number | null; missing?: string | null } | undefined
    if (existing) {
      try {
        if (existing.assessment_id === null && !deps.borrow) {
          db.transaction(() => {
            const visit = visitForFolder(db, dirname(filePath), parse, platform)
            db.prepare('UPDATE recordings SET assessment_id = ? WHERE id = ? AND assessment_id IS NULL').run(visit.id, existing.id)
            unhide(visit.id)
          })
        } else {
          db.transaction(() => {
            if (existing.assessment_id !== null) unhide(Number(existing.assessment_id))
            // The user just picked it from disk, so it is not missing.
            if (existing.missing) db.prepare('UPDATE recordings SET missing = NULL WHERE id = ?').run(existing.id)
          })
        }
        recordingIds.push(Number(existing.id))
      } catch (err) {
        skipped.push(`${name}: could not add it to the library (${message(err)})`)
      }
      continue
    }
    const ext = extname(name).toLowerCase()
    const kind = deps.classify(ext)
    if (kind === 'other') {
      skipped.push(
        ext === '.dcm'
          ? `${name}: DICOM files need converting first (Converter tab)`
          : `${name}: unrecognised file type (if this is a DICOM file, convert it in the Converter tab first)`
      )
      continue
    }
    let probed: ProbedFile
    try {
      probed = await deps.probe(filePath, kind)
    } catch {
      skipped.push(`${name}: could not read this file`)
      continue
    }
    try {
      const { visit, recordingId } = db.transaction(() => {
        const visit = visitForFolder(db, dirname(filePath), parse, platform)
        unhide(visit.id)
        db.prepare(
          `INSERT INTO recordings (assessment_id, file_path, file_name, kind, source, captured_at, fps, frame_count, duration, codec, thumb_path)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`
        ).run(visit.id, filePath, name, kind, probed.fps, probed.frameCount, probed.duration, probed.codec, probed.thumbPath)
        const row = recordingRowByPath(db, filePath, platform) as { id: number } | undefined
        if (!row) throw new Error('the new row could not be read back')
        return { visit, recordingId: Number(row.id) }
      })
      recordingIds.push(recordingId)
      added.add(visit, recordingId)
    } catch (err) {
      skipped.push(`${name}: could not add it to the library (${message(err)})`)
    }
  }
  return { recordingIds, skipped, added: added.rows }
}

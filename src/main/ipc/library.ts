import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, type Dirent } from 'node:fs'
import { mkdir, readdir, stat, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import { isPathList, partitionDroppedPaths, pathKind } from '../droppedPaths'
import { copyViaPart, writeFileViaTemp } from '../partFiles'
import { getDb, getSetting } from '../db'
import { scanLibrary } from '../scan'
import { mapLimit } from '../mapLimit'
import { createSingleFlight } from '../singleFlight'
import { importFilesIntoLibrary, type ImportedRow } from '../diskImport'
import { borrowImported, isBorrowOption, keepBorrowed, releaseBorrowed, type KeepRequest } from '../borrowed'
import { searchFolders } from '../folderSearch'
import { pictureFolderCandidates } from '../pictureFolders'
import { classify, IMAGE_EXT, VIDEO_EXT } from '../mediaTypes'
import { getRecordingById, insertCaptureRecording, toRecording, type RecordingRow } from '../recordings'
import { assertFrame, assertPngData } from '../captureInput'
import { parseSaveAnnotatedOptions, planAnnotatedSave } from '../annotationConflict'
import {
  createAnnotation,
  getAnnotation,
  newAnnotationBasePath,
  refreshThumbnail,
  updateAnnotationShapes
} from '../annotations'
import { ANNOTATION_STALE_PREFIX } from '@shared/types'
import type {
  Annotation,
  FolderHit,
  LibraryAddResult,
  OtherFile,
  PatientTreeNode,
  Recording,
  SaveResult,
  SaveWarning,
  ScanResult,
  StudyType
} from '@shared/types'

const MAX_UNIQUE_SUFFIX_ATTEMPTS = 1000

// Paths handed out by `uniqueOutputPath` but not yet written+released --
// shared by all three capture handlers below so two near-simultaneous
// captures (e.g. main stage + compare pane) can't both pick the same "free"
// path before either has written it: the existsSync scan and the eventual
// writeFile aren't atomic on their own, this in-process reservation is.
const reservedOutputPaths = new Set<string>()

/**
 * Reserves `<dir>/<stem><suffix><ext>` if free, otherwise the next free
 * `<dir>/<stem><suffix> (N)<ext>` -- shared by the three capture handlers
 * below so a second capture of the same (recordingId, frame) never
 * overwrites the first. The caller must release the returned path (via
 * `releaseOutputPath`) once the write finishes, succeeds or fails.
 */
function uniqueOutputPath(dir: string, stem: string, suffix: string, ext: string): string {
  const base = join(dir, `${stem}${suffix}${ext}`)
  if (!existsSync(base) && !reservedOutputPaths.has(base)) {
    reservedOutputPaths.add(base)
    return base
  }
  for (let n = 2; n <= MAX_UNIQUE_SUFFIX_ATTEMPTS; n++) {
    const candidate = join(dir, `${stem}${suffix} (${n})${ext}`)
    if (!existsSync(candidate) && !reservedOutputPaths.has(candidate)) {
      reservedOutputPaths.add(candidate)
      return candidate
    }
  }
  throw new Error(`Could not find a free filename for "${stem}${suffix}${ext}" after ${MAX_UNIQUE_SUFFIX_ATTEMPTS} attempts.`)
}

function releaseOutputPath(path: string): void {
  reservedOutputPaths.delete(path)
}

// Write failures that mean "this place can't take files" (read-only media such
// as a CD, no permission, full or busy drive, folder gone) -- try the next folder.
const UNWRITABLE_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOSPC', 'EBUSY'])
// Paths written to a fallback folder, so the handler's result can say so.
const savedElsewhere = new Set<string>()

/**
 * Writes a new picture (capture / compare / first-time annotation) and returns
 * its reserved path -- the caller releases it (`releaseOutputPath`). Folder
 * order: `pictureFolderCandidates`. A fallback folder is only created when its
 * parent already exists, so a moved/deleted visit folder is never recreated.
 */
async function writeNewPicture(recording: Recording, suffix: string, data: ArrayBuffer): Promise<string> {
  const ext = extname(recording.filePath)
  const stem = basename(recording.filePath, ext)
  const besideVideo = dirname(recording.filePath)
  const visitFolder =
    recording.assessmentId !== null
      ? ((getDb().prepare('SELECT folder_path FROM assessments WHERE id = ?').get(recording.assessmentId) as { folder_path: string } | undefined)?.folder_path ?? null)
      : null
  const candidates = pictureFolderCandidates({
    besideVideo,
    visitFolder,
    rootFolder: getSetting('root_folder'),
    appDataFolder: app.getPath('userData'),
    preferImagesFolder: getSetting('save_captures_to_images_folder') === '1'
  })
  let lastError: unknown = null
  for (const [i, dir] of candidates.entries()) {
    let out: string | null = null
    try {
      if (!existsSync(dir)) {
        if (!existsSync(dirname(dir))) continue
        // Another capture may have made it meanwhile (CR-25); the parent was checked above.
        await mkdir(dir, { recursive: true })
      }
      out = uniqueOutputPath(dir, stem, suffix, '.png')
      // Written as "<out>.part" (registered, so a crash leaves nothing at the next startup) and
      // renamed once complete: a truncated PNG never appears under the final name (A-47).
      await writeFileViaTemp(out, `${out}.part`, Buffer.from(data))
      if (i > 0) savedElsewhere.add(out)
      return out
    } catch (err) {
      // writeFileViaTemp already removed any truncated ".part" (it would show up as a broken picture).
      if (out) releaseOutputPath(out)
      lastError = err
      const code = (err as NodeJS.ErrnoException).code
      const noFreeName = !code && /Could not find a free filename/.test((err as Error).message)
      if (!noFreeName && !UNWRITABLE_CODES.has(code ?? '')) throw err
    }
  }
  throw lastError ?? new Error('No folder could take the picture.')
}

// The tree is rebuilt often: re-list a visit folder only when its modified time changed (A-38).
const otherFilesCache = new Map<string, { mtimeMs: number; files: OtherFile[] }>()

async function otherFilesIn(folderPath: string): Promise<OtherFile[]> {
  let mtimeMs: number
  try {
    mtimeMs = (await stat(folderPath)).mtimeMs
  } catch {
    otherFilesCache.delete(folderPath)
    return []
  }
  const cached = otherFilesCache.get(folderPath)
  if (cached && cached.mtimeMs === mtimeMs) return cached.files
  const files = await listOtherFiles(folderPath)
  otherFilesCache.set(folderPath, { mtimeMs, files })
  return files
}

async function listOtherFiles(folderPath: string): Promise<OtherFile[]> {
  const out: OtherFile[] = []
  let entries: Dirent[]
  try {
    entries = await readdir(folderPath, { withFileTypes: true })
  } catch {
    // An unreadable visit folder must not fail the whole patient tree (E-77).
    return []
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const ext = extname(entry.name)
    if (classify(ext) !== 'other') continue
    out.push({ fileName: entry.name, filePath: join(folderPath, entry.name) })
  }
  return out
}

/**
 * Guide §7: with `{ borrow: true }` (the compare chooser), rows the import newly
 * inserted are registered as borrowed and reported; a file that was already in
 * the library is never borrowed. Guide §11 Add Videos never passes it.
 */
function withBorrow(result: { recordings: Recording[]; skipped: string[]; added: ImportedRow[] }, options: unknown): LibraryAddResult {
  const borrowed = borrowImported(getDb(), result.added, options)
  return { recordings: result.recordings, skipped: result.skipped, ...(borrowed ? { borrowed } : {}) }
}

function isIdList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => Number.isInteger(v))
}

function isKeepList(value: unknown): value is KeepRequest[] {
  return (
    Array.isArray(value) &&
    value.every(
      (v) =>
        !!v &&
        typeof v === 'object' &&
        Number.isInteger((v as KeepRequest).recordingId) &&
        ((v as KeepRequest).patientId == null || typeof (v as KeepRequest).patientId === 'string')
    )
  )
}

const DEFAULT_SEARCH_FOLDERS = ['desktop', 'documents', 'downloads', 'videos', 'pictures'] as const

function parseFolderList(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string' && p.length > 0) : []
  } catch {
    return []
  }
}

export function registerLibraryHandlers(): void {
  // Listing folders is asynchronous, so a second Rescan could otherwise run through the first.
  const scanOnce = createSingleFlight(scanLibrary)

  ipcMain.handle('library:scan', async (): Promise<ScanResult> => {
    const root = getSetting('root_folder')
    if (!root) {
      throw new Error('No root folder set. Open Settings and choose your data folder first.')
    }
    return scanOnce(root)
  })

  ipcMain.handle('library:getPatientTree', async (): Promise<PatientTreeNode[]> => {
    const db = getDb()
    const patients = db.prepare('SELECT id, name FROM patients ORDER BY name').all() as {
      id: string
      name: string
    }[]
    // Three queries for the whole tree, grouped here, instead of two per patient and per visit (A-38).
    type AssessmentRow = { id: number; patient_id: string; folder_path: string; raw_folder_name: string; date: string | null }
    const assessmentRows = db
      .prepare('SELECT id, patient_id, folder_path, raw_folder_name, date FROM assessments ORDER BY date')
      .all() as AssessmentRow[]
    const recordingRows = db.prepare('SELECT * FROM recordings WHERE assessment_id IS NOT NULL ORDER BY captured_at').all() as RecordingRow[]
    const bookmarked = new Set(
      (db.prepare("SELECT ref_id FROM marks WHERE kind = 'patient'").all() as { ref_id: string }[]).map((m) => m.ref_id)
    )
    const recordingsByAssessment = new Map<number, Recording[]>()
    for (const row of recordingRows) {
      const id = Number(row.assessment_id)
      const list = recordingsByAssessment.get(id)
      if (list) list.push(toRecording(row))
      else recordingsByAssessment.set(id, [toRecording(row)])
    }
    const assessmentsByPatient = new Map<string, AssessmentRow[]>()
    for (const row of assessmentRows) {
      const list = assessmentsByPatient.get(row.patient_id)
      if (list) list.push(row)
      else assessmentsByPatient.set(row.patient_id, [row])
    }

    // Folders are listed off the main thread, a few at a time, so a big or network root never freezes it (CR-51).
    const folders = assessmentRows.map((a) => a.folder_path)
    const listed = await mapLimit(folders, 8, otherFilesIn)
    const otherFiles = new Map(folders.map((folder, i) => [folder, listed[i]]))

    return patients.map((patient) => ({
      id: patient.id,
      name: patient.name,
      assessments: (assessmentsByPatient.get(patient.id) ?? []).map((assessment) => ({
        id: assessment.id,
        patientId: assessment.patient_id,
        folderPath: assessment.folder_path,
        rawFolderName: assessment.raw_folder_name,
        date: assessment.date,
        recordings: recordingsByAssessment.get(assessment.id) ?? [],
        otherFiles: otherFiles.get(assessment.folder_path) ?? []
      })),
      bookmarked: bookmarked.has(patient.id)
    }))
  })

  ipcMain.handle(
    'library:setStudyType',
    (_event, recordingId: number, studyType: StudyType): void => {
      getDb().prepare('UPDATE recordings SET study_type = ? WHERE id = ?').run(studyType, recordingId)
    }
  )

  ipcMain.handle('library:getRecording', (_event, recordingId: number) => getRecordingById(recordingId))

  /** Local-only log of a swallowed bookkeeping failure (never sent anywhere -- AGENTS.md no-telemetry policy). */
  function logBookkeeping(what: string, err: unknown): void {
    console.error(`[library] ${what} failed:`, err)
  }
  const result = (path: string, warnings: SaveWarning[], recordingId?: number): SaveResult => {
    const all: SaveWarning[] = savedElsewhere.delete(path) ? [...warnings, 'saved-elsewhere'] : warnings
    return { path, ...(all.length ? { warnings: all } : {}), ...(recordingId !== undefined ? { recordingId } : {}) }
  }

  /**
   * Writes a new annotated picture of `recording` and makes it re-editable: a copy of
   * `baseSource` (kept in userData) becomes its pristine base. A first annotation passes the
   * untouched source picture; "Save as new picture" passes the annotation base of the picture
   * being re-edited (never its burned-in file). Never overwrites anything.
   */
  async function saveNewAnnotatedPicture(
    recording: Recording,
    suffix: string,
    pngData: ArrayBuffer,
    shapesJson: string,
    baseSource: string
  ): Promise<SaveResult> {
    const outPath = await writeNewPicture(recording, suffix, pngData)
    try {
      let newRecordingId: number | null = null
      try {
        const inserted = await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        newRecordingId = inserted.id
      } catch (err) {
        // The picture itself saved fine -- report the failed library link instead of failing the save.
        logBookkeeping('adding annotated picture to library', err)
      }
      if (newRecordingId === null) {
        // No recordings row means no annotation row either: not listed and not re-editable.
        return result(outPath, ['not-in-library', 'not-re-editable'])
      }
      // Inside the try: the picture is saved by now, so nothing here may fail the save (CR-24).
      let basePath: string | null = null
      try {
        basePath = newAnnotationBasePath()
        await copyViaPart(baseSource, basePath, undefined)
        createAnnotation(newRecordingId, shapesJson, basePath)
      } catch (err) {
        // Listed, but behaves like a plain capture (no re-edit). Drop the unreferenced base copy.
        logBookkeeping('creating annotation', err)
        if (basePath) await unlink(basePath).catch(() => undefined)
        return result(outPath, ['not-re-editable'])
      }
      return result(outPath, [])
    } finally {
      releaseOutputPath(outPath)
    }
  }

  ipcMain.handle(
    'library:saveCapture',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<SaveResult> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      assertFrame(frame)
      assertPngData(pngData)
      const outPath = await writeNewPicture(recording, `_f${frame}`, pngData)
      try {
        let inserted
        try {
          inserted = await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        } catch (err) {
          // The capture itself saved fine -- a library-link failure shouldn't fail the save, but say so.
          logBookkeeping('adding capture to library', err)
          return result(outPath, ['not-in-library'])
        }
        return result(outPath, [], inserted.id)
      } finally {
        releaseOutputPath(outPath)
      }
    }
  )

  // Guide §11 "Browse files on disk…": pick files (Ctrl/Shift for several), add them to the library.
  ipcMain.handle('library:importFiles', async (event, addOptions?: unknown): Promise<LibraryAddResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Choose recordings to add',
      properties: ['openFile' as const, 'multiSelections' as const],
      filters: [
        // Built from the app's own media types so the picker can't offer files the import then rejects.
        { name: 'Videos and pictures', extensions: [...VIDEO_EXT, ...IMAGE_EXT].map((e) => e.slice(1)).concat('dcm') },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return { recordings: [], skipped: [], ...(isBorrowOption(addOptions) ? { borrowed: [] } : {}) }
    return withBorrow(await importFilesIntoLibrary(picked.filePaths), addOptions)
  })

  // Guide §7 drag from Windows Explorer onto the compare chooser: the dropped files join the
  // library exactly as Browse picks do. Folders are reported, never walked.
  ipcMain.handle('library:addPaths', async (_event, paths: unknown, options?: unknown): Promise<LibraryAddResult> => {
    if (!isPathList(paths)) throw new Error('Expected a list of file paths.')
    const { files, skipped: notFiles } = await partitionDroppedPaths(paths, pathKind)
    const result = files.length ? await importFilesIntoLibrary(files) : { recordings: [], skipped: [], added: [] }
    return withBorrow({ ...result, skipped: [...notFiles, ...result.skipped] }, options)
  })

  // Guide §7: closing compare -- "Don't add" (or a borrowed file never shown on the right).
  ipcMain.handle('library:releaseBorrowed', (_event, recordingIds: unknown) => {
    if (!isIdList(recordingIds)) throw new Error('Expected a list of recording ids.')
    return releaseBorrowed(getDb(), recordingIds)
  })

  // Guide §7: closing compare -- "Add" (optionally to another patient).
  ipcMain.handle('library:keepBorrowed', (_event, requests: unknown) => {
    if (!isKeepList(requests)) throw new Error('Expected a list of recordings to keep.')
    return keepBorrowed(getDb(), requests)
  })

  // Guide §7 "Choose folders…": the chooser's search box also looks in the chosen folders.
  ipcMain.handle('library:searchFolders', async (_event, query: unknown): Promise<FolderHit[]> => {
    if (typeof query !== 'string') return []
    const roots = parseFolderList(getSetting('compare_search_folders'))
    if (roots.length === 0) return []
    // Windows paths are case-insensitive: a hit spelled differently from its library row is still in the library.
    const inLibrary = getDb().prepare('SELECT 1 FROM recordings WHERE file_path = ? COLLATE NOCASE')
    try {
      return await searchFolders({
        roots,
        query,
        readdir: async (dir) =>
          (await readdir(dir, { withFileTypes: true })).map((d) => ({ name: d.name, isDirectory: d.isDirectory(), isFile: d.isFile() })),
        isExcluded: (path) => !!inLibrary.get(path)
      })
    } catch {
      return []
    }
  })

  ipcMain.handle('library:defaultSearchFolders', (): string[] => {
    const out: string[] = []
    for (const name of DEFAULT_SEARCH_FOLDERS) {
      try {
        const path = app.getPath(name)
        if (path && existsSync(path) && !out.includes(path)) out.push(path)
      } catch {
        // Not defined on this system.
      }
    }
    return out
  })

  // Undo of a just-saved capture (guide §5). Restricted to app-made captures,
  // so it can never delete a patient's original recording.
  ipcMain.handle('library:deleteCapture', async (_event, recordingId: number): Promise<void> => {
    const recording = getRecordingById(recordingId)
    if (!recording) return
    if (recording.source !== 'capture') throw new Error('Only saved captures can be undone.')
    const annotation = getAnnotation(recordingId)
    // File first: if it can't be removed, keep the row (a rescan would re-import the file anyway) and say so.
    try {
      await unlink(recording.filePath)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('The picture file could not be deleted.')
    }
    // Cascades to playlist_items and annotations; the file bookmarks pointing at it go too (A-33).
    getDb().transaction(() => {
      getDb().prepare("DELETE FROM marks WHERE kind = 'file' AND ref_id = ?").run(String(recordingId))
      getDb().prepare('DELETE FROM recordings WHERE id = ?').run(recordingId)
    })
    if (recording.thumbPath) await unlink(recording.thumbPath).catch(() => undefined)
    if (annotation?.basePath) await unlink(annotation.basePath).catch(() => undefined)
  })

  ipcMain.handle(
    'library:saveAnnotatedFrame',
    async (
      _event,
      recordingId: number,
      frame: number,
      pngData: ArrayBuffer,
      shapesJson: string,
      baseData: ArrayBuffer | null,
      compositedFromBase: boolean,
      rawOptions?: unknown
    ): Promise<SaveResult> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      assertFrame(frame)
      assertPngData(pngData)
      const options = parseSaveAnnotatedOptions(rawOptions)
      const existing = getAnnotation(recording.id)

      // Re-annotating an already-annotated picture (by construction an
      // app-made `_annotated` file): overwrite it in place. The renderer
      // composited `pngData` from the annotation's pristine base file, so
      // erased shapes are genuinely gone; `baseData` is not needed.
      const plan = planAnnotatedSave({ kind: recording.kind, stored: existing, compositedFromBase, options })
      if (existing && (plan === 'refuse-loading' || plan === 'refuse-stale' || plan === 'copy-of-annotated' || plan === 'overwrite')) {
        // Checked before anything is written: a refused save changes no file and no row.
        // 'loading': the renderer hadn't loaded this annotation yet, so it composited onto the
        // burned-in file -- writing that would double-burn the saved shapes and drop them from shapes_json.
        // 'stale': the other compare side saved this picture since this side loaded it.
        // A new copy overwrites nothing, so only the 'loading' check applies to it.
        if (plan === 'refuse-loading') {
          throw new Error("This picture's annotation is still loading — try again.")
        }
        if (plan === 'refuse-stale') {
          throw new Error(`${ANNOTATION_STALE_PREFIX} This picture was saved elsewhere since these drawings were started.`)
        }
        // The conflict dialog's "Save as new picture": this side's version as a separate
        // `_annotated` copy, composited on (and based on) the same pristine base.
        // Its own suffix, so a copy written to a fallback folder never gets the original's exact file name.
        if (plan === 'copy-of-annotated') return saveNewAnnotatedPicture(recording, '_copy', pngData, shapesJson, existing.basePath)
        const target = recording.filePath
        if (reservedOutputPaths.has(target)) {
          throw new Error('A save is already in progress for this picture.')
        }
        reservedOutputPaths.add(target)
        try {
          // Atomic overwrite: write a temp file beside the target, then rename over it.
          // Registered as a partial (A-48), so a crash mid-save leaves no hidden copy in the visit folder.
          await writeFileViaTemp(target, join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`), Buffer.from(pngData))
          try {
            await refreshThumbnail(recording.id, target)
          } catch {
            // The picture itself saved fine -- a stale thumbnail shouldn't fail the save.
          }
          let updated: Annotation | null
          try {
            updated = updateAnnotationShapes(recording.id, shapesJson)
          } catch (err) {
            // The picture itself saved fine -- but its stored drawings are now stale, so say so.
            logBookkeeping('recording annotation shapes', err)
            return result(target, ['shapes-not-recorded'])
          }
          // The new version token, so the saving side's next in-place save isn't refused as stale.
          return { path: target, ...(updated ? { annotationUpdatedAt: updated.updatedAt } : {}) }
        } finally {
          releaseOutputPath(target)
        }
      }

      // First annotation of any other picture (a plain capture, a compare
      // capture, or a scanned/imported original): never overwrite the source
      // -- "drawings never change your original recordings". A copy of the
      // untouched source, kept in userData, becomes the pristine base.
      if (plan === 'new-picture') {
        return saveNewAnnotatedPicture(recording, `_f${frame}_annotated`, pngData, shapesJson, recording.filePath)
      }

      // Video source, first-time annotation: write the annotated file plus a
      // hidden pristine base file (in userData, never the patient folder) for later re-edits.
      const outPath = await writeNewPicture(recording, `_f${frame}_annotated`, pngData)
      let basePath: string | null = null
      try {
        let baseWritten = false
        if (baseData) {
          try {
            basePath = newAnnotationBasePath()
            await writeFileViaTemp(basePath, `${basePath}.part`, Buffer.from(baseData))
            baseWritten = true
          } catch (err) {
            // No base means no re-edit support -- the annotated picture itself is still saved.
            logBookkeeping('writing annotation base', err)
          }
        }

        let newRecordingId: number | null = null
        try {
          const inserted = await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
          newRecordingId = inserted.id
        } catch (err) {
          // The picture itself saved fine -- report the failed library link instead of failing the save.
          logBookkeeping('adding annotated frame to library', err)
        }

        const warnings: SaveWarning[] = []
        if (newRecordingId === null) warnings.push('not-in-library')
        if (newRecordingId !== null && baseWritten && basePath) {
          try {
            createAnnotation(newRecordingId, shapesJson, basePath)
          } catch (err) {
            logBookkeeping('creating annotation', err)
            warnings.push('not-re-editable')
          }
        } else {
          warnings.push('not-re-editable')
        }
        // A written base that no annotation row will reference is just clutter.
        if (warnings.includes('not-re-editable') && baseWritten && basePath) await unlink(basePath).catch(() => undefined)
        return result(outPath, warnings)
      } finally {
        releaseOutputPath(outPath)
      }
    }
  )

  ipcMain.handle(
    'library:saveCompareFrame',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<SaveResult> => {
      const recording = getRecordingById(recordingId)
      if (!recording) {
        throw new Error('Recording not found.')
      }
      assertFrame(frame)
      assertPngData(pngData)
      const outPath = await writeNewPicture(recording, `_f${frame}_compare`, pngData)
      try {
        let inserted
        try {
          inserted = await insertCaptureRecording(recording.assessmentId, recording.studyType, outPath, basename(outPath))
        } catch (err) {
          // The capture itself saved fine -- a library-link failure shouldn't fail the save, but say so.
          logBookkeeping('adding capture to library', err)
          return result(outPath, ['not-in-library'])
        }
        return result(outPath, [], inserted.id)
      } finally {
        releaseOutputPath(outPath)
      }
    }
  )
}

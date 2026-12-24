import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { assemblePatientTree, createMtimeCache, type TreeAssessmentRow } from '../patientTree'
import { annotatedSaveOutcome, saveResult } from '../saveOutcome'
import { deleteCapture, deleteCaptureRows } from '../captureDelete'
import { existsSync } from 'node:fs'
import { mkdir, readdir, stat, unlink, realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import { isPathList, partitionDroppedPaths, pathKind, planDrop } from '../droppedPaths'
import { isExportFolder } from '../import'
import { readdirFollowingLinks } from '../scan'
import { listedRecordingCheck, treeRecordingRows } from '../recordingRows'
import { findPatientFolders } from '../patientFolders'
import { walkFiles } from '../folderWalk'
import { copyViaPart, writeFileViaTemp } from '../partFiles'
import { getDb, getSetting, isSaveFailing, setSetting } from '../db'
import { scanSources } from '../scan'
import { NO_SOURCES_MESSAGE } from '../scanSources'
import { addSources, firstExistingSource, readSourceFolders, samePath, SOURCE_FOLDERS_KEY, sourceOf, visibleAssessment } from '../sourceFolders'
import { mapLimit } from '../mapLimit'
import { libraryWork } from '../runningWork'
import { libraryPatientNames } from '../patientNames'
import { createSingleFlight } from '../singleFlight'
import { importFilesIntoLibrary, type ImportedRow } from '../diskImport'
import { checkMissing, deleteMissing, keepMissing, openRecordings, setOpenRecordings, shownRecordingIds, visitStillThere, listFolder, type MissingDeps } from '../missingFiles'
import { borrowImported, isBorrowOption, keepBorrowed, releaseBorrowed, type KeepRequest } from '../borrowed'
import { searchFolders } from '../folderSearch'
import { pictureFolderCandidates } from '../pictureFolders'
import { writeInFirstFolder } from '../pictureWrite'
import { classify, IMAGE_EXT, VIDEO_EXT } from '../mediaTypes'
import { getRecordingById, insertCaptureRecording, toRecording, type RecordingRow } from '../recordings'
import { assertFrame, assertId, assertPngData, assertStudyType } from '../captureInput'
import { newPictureBase, parseSaveAnnotatedOptions, planAnnotatedSave } from '../annotationConflict'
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
  AnnotationView,
  DropToPlayResult,
  FolderSearchResult,
  LibraryAddResult,
  MissingCheckResult,
  MissingDeleteResult,
  MissingIds,
  OtherFile,
  PatientTreeNode,
  Recording,
  SaveResult,
  SaveWarning,
  ScanResult,
  StudyType
} from '@shared/types'

// Paths handed out for a new or overwritten picture but not yet written and released -- shared by the
// capture handlers below so two near-simultaneous captures (e.g. main stage + compare pane) can't both
// pick the same "free" path (see `uniqueOutputPath`).
const reservedOutputPaths = new Set<string>()

function releaseOutputPath(path: string): void {
  reservedOutputPaths.delete(path)
}

// Paths written to a fallback folder, so the handler's result can say so.
const savedElsewhere = new Set<string>()

/**
 * Writes a new picture (capture / compare / first-time annotation) and returns
 * its reserved path -- the caller releases it (`releaseOutputPath`). Folder
 * order: `pictureFolderCandidates`; the fallback rules: `writeInFirstFolder`.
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
    // The source holding the recording, else the first one that exists (guide §5 fallbacks).
    rootFolder: pictureSourceFolder(recording.filePath),
    appDataFolder: app.getPath('userData'),
    preferImagesFolder: getSetting('save_captures_to_images_folder') === '1'
  })
  const saved = await writeInFirstFolder(candidates, { stem, suffix, ext: '.png' }, reservedOutputPaths, {
    exists: existsSync,
    mkdir: (dir) => mkdir(dir, { recursive: true }),
    // Written as "<out>.part" (registered, so a crash leaves nothing at the next startup) and
    // renamed once complete: a truncated PNG never appears under the final name (A-47).
    write: (out) => writeFileViaTemp(out, `${out}.part`, Buffer.from(data))
  })
  if (saved.elsewhere) savedElsewhere.add(saved.path)
  return saved.path
}

function pictureSourceFolder(filePath: string): string | null {
  const sources = readSourceFolders(getSetting)
  return sourceOf(filePath, sources) ?? firstExistingSource(sources, existsSync)
}

// The tree is rebuilt often: re-list a visit folder only when its modified time changed (A-38).
const otherFilesIn = createMtimeCache<OtherFile>(async (folder) => (await stat(folder)).mtimeMs, (folder) => listOtherFiles(folder))

async function listOtherFiles(folderPath: string): Promise<OtherFile[]> {
  const out: OtherFile[] = []
  // An unreadable visit folder must not fail the whole patient tree (E-77): the cache lists nothing for it.
  const entries = await readdir(folderPath, { withFileTypes: true })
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

function isMissingIds(value: unknown): value is MissingIds {
  if (!value || typeof value !== 'object') return false
  const { recordingIds, patientIds } = value as Record<string, unknown>
  return isIdList(recordingIds) && Array.isArray(patientIds) && patientIds.every((id) => typeof id === 'string')
}

/** The single-flight key of a scan of every source (a real path never contains a NUL). */
const ALL_SOURCES = '\u0000all'
/** ...and of a check for missing files. */
const CHECK_MISSING = '\u0000missing'

const missingDeps: MissingDeps = {
  list: (folder) => listFolder(folder, readdir),
  volumeOf: async (folder) => {
    const { dev } = await stat(folder, { bigint: true })
    return dev === 0n ? null : String(dev)
  },
  sources: () => readSourceFolders(getSetting),
  openIds: openRecordings,
  unlink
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

/** Adds files to the library; quitting waits for it (N59). */
const addFiles = (...args: Parameters<typeof importFilesIntoLibrary>): ReturnType<typeof importFilesIntoLibrary> =>
  libraryWork.track(() => importFilesIntoLibrary(...args))

export function registerLibraryHandlers(): void {
  // Listing folders is asynchronous, so a second Rescan could otherwise run through the first: one
  // scan at a time, and a Rescan while one runs joins it. The list is read when the scan starts.
  // The check for missing files takes its turn with them: it must not judge by a listing older than a scan.
  const libraryJob = createSingleFlight(
    async (key: string): Promise<ScanResult | MissingCheckResult> => {
      // One that waited its turn while the app began to close.
      if (libraryWork.signal.aborted) throw new Error('ECM Player is closing.')
      return key === CHECK_MISSING ? checkMissing(getDb(), missingDeps) : scanSources(key === ALL_SOURCES ? readSourceFolders(getSetting) : [key])
    }
  )
  const scanOnce = (key: string): Promise<ScanResult> => libraryWork.track(() => libraryJob(key) as Promise<ScanResult>)

  ipcMain.handle('library:scan', async (_event, sourcePath?: unknown): Promise<ScanResult> => {
    const sources = readSourceFolders(getSetting)
    if (sources.length === 0) throw new Error(NO_SOURCES_MESSAGE)
    if (sourcePath === undefined || sourcePath === null) return scanOnce(ALL_SOURCES)
    // Sources › Add folder… scans just the new source; only a listed one, under its listed spelling.
    const source = typeof sourcePath === 'string' ? sources.find((s) => samePath(s, sourcePath)) : undefined
    if (!source) throw new Error('That folder is not one of your source folders.')
    return scanOnce(source)
  })

  // Guide §1: files deleted from a source folder leave the list.
  ipcMain.handle('library:checkMissing', (_event, openIds: unknown): Promise<MissingCheckResult> => {
    if (!isIdList(openIds)) throw new Error('Expected a list of recording ids.')
    // Also for a check already running, which reads them just before it removes anything.
    setOpenRecordings(getDb(), openIds)
    return libraryWork.track(() => libraryJob(CHECK_MISSING) as Promise<MissingCheckResult>)
  })

  ipcMain.handle('library:deleteMissing', (_event, ids: unknown, openIds: unknown): Promise<MissingDeleteResult> => {
    if (!isMissingIds(ids) || !isIdList(openIds)) throw new Error('Expected the missing recordings and patients to delete.')
    setOpenRecordings(getDb(), openIds)
    return libraryWork.track(() => deleteMissing(getDb(), ids, missingDeps))
  })

  ipcMain.handle('library:keepMissing', (_event, ids: unknown): void => {
    if (!isMissingIds(ids)) throw new Error('Expected the missing recordings and patients to keep.')
    keepMissing(getDb(), ids)
  })

  ipcMain.handle('library:setOpenRecordings', (_event, openIds: unknown): boolean => {
    if (!isIdList(openIds)) throw new Error('Expected a list of recording ids.')
    return setOpenRecordings(getDb(), openIds)
  })

  ipcMain.handle('library:shownRecordingIds', (_event, ids: unknown): number[] => {
    if (!isIdList(ids)) throw new Error('Expected a list of recording ids.')
    return shownRecordingIds(getDb(), ids)
  })

  ipcMain.handle('library:isSaveFailing', (): boolean => isSaveFailing())

  ipcMain.handle('library:getPatientNames', (): { id: string; name: string }[] => libraryPatientNames(getDb()))

  ipcMain.handle('library:getPatientTree', async (): Promise<PatientTreeNode[]> => {
    const db = getDb()
    const patients = db.prepare('SELECT id, name FROM patients ORDER BY name').all() as {
      id: string
      name: string
    }[]
    // Three queries for the whole tree, grouped here, instead of two per patient and per visit (A-38).
    type AssessmentRow = TreeAssessmentRow
    const allAssessmentRows = db
      .prepare('SELECT id, patient_id, folder_path, raw_folder_name, date, source_folder, missing FROM assessments ORDER BY date')
      .all() as AssessmentRow[]
    // A removed source's visits are left out here, never deleted (M3); untagged visits always show (M6).
    const sources = readSourceFolders(getSetting)
    // Files gone from their source folder are left out too, and so are visits whose folder is.
    const recordingRows = treeRecordingRows<RecordingRow>(db)
    const liveVisits = new Set(recordingRows.map((row) => Number(row.assessment_id)))
    const isVisible = (row: TreeAssessmentRow): boolean => visibleAssessment(row, sources) && visitStillThere(row, liveVisits)
    const assessmentRows = allAssessmentRows.filter(isVisible)
    const bookmarked = new Set(
      (db.prepare("SELECT ref_id FROM marks WHERE kind = 'patient'").all() as { ref_id: string }[]).map((m) => m.ref_id)
    )
    // Folders are listed off the main thread, a few at a time, so a big or network root never freezes it (CR-51).
    const folders = assessmentRows.map((a) => a.folder_path)
    const listed = await mapLimit(folders, 8, otherFilesIn)
    const otherFiles = new Map(folders.map((folder, i) => [folder, listed[i]]))

    return assemblePatientTree(
      patients,
      allAssessmentRows,
      recordingRows.map((row) => ({ assessmentId: Number(row.assessment_id), recording: toRecording(row) })),
      otherFiles,
      bookmarked,
      isVisible
    )
  })

  ipcMain.handle(
    'library:setStudyType',
    (_event, recordingId: number, studyType: StudyType): void => {
      assertId(recordingId)
      assertStudyType(studyType)
      getDb().prepare('UPDATE recordings SET study_type = ? WHERE id = ?').run(studyType, recordingId)
    }
  )

  ipcMain.handle('library:getRecording', (_event, recordingId: number) => getRecordingById(recordingId))

  /** Local-only log of a swallowed bookkeeping failure (never sent anywhere -- AGENTS.md no-telemetry policy). */
  function logBookkeeping(what: string, err: unknown): void {
    console.error(`[library] ${what} failed:`, err)
  }
  const result = (path: string, warnings: SaveWarning[], recordingId?: number): SaveResult => saveResult(path, warnings, savedElsewhere, recordingId)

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
    baseSource: string,
    view: AnnotationView | null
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
        createAnnotation(newRecordingId, shapesJson, basePath, { view })
      } catch (err) {
        // Listed, but behaves like a plain capture (no re-edit). Drop the unreferenced base copy.
        logBookkeeping('creating annotation', err)
        if (basePath) await unlink(basePath).catch(() => undefined)
        return result(outPath, ['not-re-editable'], newRecordingId)
      }
      return result(outPath, [], newRecordingId)
    } finally {
      releaseOutputPath(outPath)
    }
  }

  ipcMain.handle(
    'library:saveCapture',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<SaveResult> => 
      libraryWork.track(async () => {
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
      })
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
    return withBorrow(await addFiles(picked.filePaths, isBorrowOption(addOptions)), addOptions)
  })

  // Guide §7 drag from Windows Explorer onto the compare chooser: the dropped files join the
  // library exactly as Browse picks do. Folders are reported, never walked.
  ipcMain.handle('library:addPaths', async (_event, paths: unknown, options?: unknown): Promise<LibraryAddResult> => {
    if (!isPathList(paths)) throw new Error('Expected a list of file paths.')
    const { files, skipped: notFiles } = await partitionDroppedPaths(paths, pathKind)
    const result = files.length ? await addFiles(files, isBorrowOption(options)) : { recordings: [], skipped: [], added: [] }
    return withBorrow({ ...result, skipped: [...notFiles, ...result.skipped] }, options)
  })

  // Guide §12 / §15 drop on the main window: an export set opens Import; a folder of patient folders
  // joins Sources (never played; the renderer then scans it, as after Sources › Add folder…); every other file, and each other folder's videos and
  // pictures, join the library as Browse picks do and come back in drop order to play.
  ipcMain.handle('library:dropToPlay', async (_event, paths: unknown): Promise<DropToPlayResult> => {
    if (!isPathList(paths)) throw new Error('Expected a list of file paths.')
    const plan = await planDrop(paths, {
      kindOf: pathKind,
      isExportFolder,
      holdsPatients: async (folder) => {
        try {
          // One visit folder is played, not made a source, though a source may be one (N19).
          return (await findPatientFolders(folder, readdirFollowingLinks)).folders.some((found) => found.path !== folder)
        } catch {
          return false
        }
      },
      listMedia: async (folder) => {
        const files: string[] = []
        const { truncated } = await walkFiles(folder, ({ path }) => files.push(path), { accept: (name) => classify(extname(name)) !== 'other' })
        return { files, truncated }
      }
    })
    if ('import' in plan) return plan
    // The same rules as Sources › Add folder… (M2), without the picker.
    const { added: sourcesAdded, refusals: sourceRefusals } = addSources(plan.sources, {
      read: () => readSourceFolders(getSetting),
      save: (list) => setSetting(SOURCE_FOLDERS_KEY, JSON.stringify(list))
    })
    const imported = plan.files.length ? await addFiles(plan.files) : { recordings: [], skipped: [] }
    return { recordings: imported.recordings, skipped: [...plan.skipped, ...imported.skipped], label: plan.label, sourcesAdded, sourceRefusals }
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
  ipcMain.handle('library:searchFolders', async (_event, query: unknown): Promise<FolderSearchResult> => {
    const nothing: FolderSearchResult = { hits: [], truncated: false }
    if (typeof query !== 'string') return nothing
    const roots = parseFolderList(getSetting('compare_search_folders'))
    if (roots.length === 0) return nothing
    try {
      return await searchFolders({
        roots,
        query,
        readdir: async (dir) =>
          (await readdirFollowingLinks(dir)).map((d) => ({ name: d.name, isDirectory: d.isDirectory(), isFile: d.isFile() })),
        realpath,
        isExcluded: listedRecordingCheck(getDb(), readSourceFolders(getSetting))
      })
    } catch {
      return nothing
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
    await libraryWork.track(() =>
      deleteCapture(recording, getAnnotation(recordingId)?.basePath ?? null, {
        unlink,
        deleteRows: (id) => deleteCaptureRows(getDb(), id),
        savePending: () => getDb().isDirty()
      })
    )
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
    ): Promise<SaveResult> => 
      libraryWork.track(async () => {
        const recording = getRecordingById(recordingId)
        if (!recording) {
          throw new Error('Recording not found.')
        }
        assertFrame(frame)
        assertPngData(pngData)
        if (baseData !== null) assertPngData(baseData)
        // F46: drawings are saved on pictures and video frames only, never on an unplayable 'other' file.
        if (recording.kind !== 'video' && recording.kind !== 'image') throw new Error('Drawings can only be saved on a video or a picture.')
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
          if (plan === 'copy-of-annotated') return saveNewAnnotatedPicture(recording, '_copy', pngData, shapesJson, newPictureBase(recording.filePath, existing), options.view)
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
              updated = updateAnnotationShapes(recording.id, shapesJson, options.view)
            } catch (err) {
              // The picture itself saved fine -- but its stored drawings are now stale, so say so.
              logBookkeeping('recording annotation shapes', err)
              return result(target, ['shapes-not-recorded'])
            }
            // F44: the annotation row went away while saving (its picture was deleted meanwhile): the
            // picture is written, but its drawings are no longer kept -- say so rather than report success.
            if (!updated) return result(target, ['shapes-not-recorded'])
            // The new version token, so the saving side's next in-place save isn't refused as stale.
            return { path: target, annotationUpdatedAt: updated.updatedAt }
          } finally {
            releaseOutputPath(target)
          }
        }

        // First annotation of any other picture (a plain capture, a compare
        // capture, or a scanned/imported original): never overwrite the source
        // -- "drawings never change your original recordings". A copy of the
        // untouched source, kept in userData, becomes the pristine base.
        if (plan === 'new-picture') {
          return saveNewAnnotatedPicture(recording, `_f${frame}_annotated`, pngData, shapesJson, newPictureBase(recording.filePath, null), options.view)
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

          let annotationCreated = false
          if (newRecordingId !== null && baseWritten && basePath) {
            try {
              createAnnotation(newRecordingId, shapesJson, basePath, { view: options.view })
              annotationCreated = true
            } catch (err) {
              logBookkeeping('creating annotation', err)
            }
          }
          const outcome = annotatedSaveOutcome({ inLibrary: newRecordingId !== null, baseWritten: baseWritten && !!basePath, annotationCreated })
          // A written base that no annotation row will reference is just clutter.
          if (outcome.dropBase && basePath) await unlink(basePath).catch(() => undefined)
          return result(outPath, outcome.warnings, newRecordingId ?? undefined)
        } finally {
          releaseOutputPath(outPath)
        }
      })
  )

  ipcMain.handle(
    'library:saveCompareFrame',
    async (_event, recordingId: number, frame: number, pngData: ArrayBuffer): Promise<SaveResult> => 
      libraryWork.track(async () => {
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
      })
  )
}

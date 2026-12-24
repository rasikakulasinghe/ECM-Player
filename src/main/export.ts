import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, promises as fsp, statfsSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { getDb, getSetting } from './db'
import { getPlaylistTree } from './playlists'
import type { AnnotationView, ExportPlaylistOption, ExportPreflight, ExportProgress, ExportRequest, ExportResult, PlaylistItemNode, Recording } from '@shared/types'
import { parseAnnotationView } from '@shared/annotationView'
import { folderNameProblem, suggestedFolderName } from '@shared/exportName'
import { exportCopyPlan, exportPatientRecords, hasFilesToCopy, leftOutLines, maskShapesJson, neededBytes, perCopyEntries, pruneExcluded } from '@shared/exportContents'
import { exportHidesNames, exportNeedsSafety } from '@shared/exportSafety'
import { CannotCleanError, copyVerified, writeCleanCopy, writeCleanPicture, type CleanDeps } from './exportClean'
import { copyVideoWithoutTags } from './ffmpeg'
import { createExportNamer, createPatientLabeler, longestExportPath, MAX_EXPORT_PATH, playlistFolderNames, slug } from './exportNaming'
import { withRegisteredPartial } from './partials'
import { exportAnnotationRows, exportFileMarks, exportPatientMarks, exportVideoNotes } from './exportMarks'
import { renamePartFolderToFinal, reservePartFolder, sha1Stream } from './partFiles'
import { renameWithRetry } from './renameRetry'

const cleanDeps: CleanDeps = {
  copyVideo: copyVideoWithoutTags,
  freeBytes: (path) => {
    try {
      const s = statfsSync(dirname(path))
      return Number(s.bavail) * Number(s.bsize)
    } catch {
      return null
    }
  }
}

interface PatientRow {
  id: string
  name: string
}

function fileSize(filePath: string): number {
  try {
    return statSync(filePath).size
  } catch {
    return 0
  }
}

function flattenRecordings(items: PlaylistItemNode[]): Recording[] {
  const out: Recording[] = []
  for (const item of items) {
    if (item.kind === 'recording' && item.recording) out.push(item.recording)
    else out.push(...flattenRecordings(item.children))
  }
  return out
}

function patientForRecording(recording: Recording): PatientRow | null {
  if (recording.assessmentId === null) return null
  const row = getDb()
    .prepare(
      `SELECT p.id AS id, p.name AS name
       FROM assessments a JOIN patients p ON p.id = a.patient_id
       WHERE a.id = ?`
    )
    .get(recording.assessmentId) as PatientRow | undefined
  return row ?? null
}

export function getExportOptions(): ExportPlaylistOption[] {
  const playlists = getDb().prepare('SELECT id, name FROM playlists ORDER BY created_at').all() as {
    id: number
    name: string
  }[]

  return playlists.map((playlist) => {
    const items = getPlaylistTree(playlist.id).items
    const recordings = flattenRecordings(items)
    // Each file on disk once, as the export copies it (a duplicate within a playlist is copied once).
    const estimatedBytes = neededBytes(exportCopyPlan([items], (r) => existsSync(r.filePath)), (r) => fileSize(r.filePath))
    return { id: playlist.id, name: playlist.name, itemCount: recordings.length, estimatedBytes }
  })
}

/** Guide §14 checks before Export: free space at the destination, and how many patients are involved. */
export function exportPreflight(destinationFolder: string | null, playlistIds: number[], excludedItemIds: number[] = []): ExportPreflight {
  if (!Array.isArray(playlistIds)) playlistIds = []
  const excluded = new Set(Array.isArray(excludedItemIds) ? excludedItemIds : [])
  if (typeof destinationFolder !== 'string') destinationFolder = null
  let freeBytes: number | null = null
  if (destinationFolder && existsSync(destinationFolder)) {
    try {
      const s = statfsSync(destinationFolder)
      freeBytes = Number(s.bavail) * Number(s.bsize)
    } catch {
      freeBytes = null
    }
  }
  const patientIds = new Set<string>()
  const trees: PlaylistItemNode[][] = []
  for (const id of playlistIds) {
    try {
      const items = pruneExcluded(getPlaylistTree(id).items, excluded)
      trees.push(items)
      for (const r of flattenRecordings(items)) {
        const p = patientForRecording(r)
        if (p) patientIds.add(p.id)
      }
    } catch {
      // Deleted meanwhile -- the run itself will report it.
    }
  }
  // Sized exactly the way runExport copies: each file on disk once per playlist (E-37).
  const plans = exportCopyPlan(trees, (r) => existsSync(r.filePath))
  const needed = neededBytes(plans, (r) => fileSize(r.filePath))
  const missingIds = [...new Set(plans.flatMap((plan) => plan.missing.map((r) => r.id)))]
  const ids = [...new Set(trees.flatMap((items) => flattenRecordings(items).map((r) => r.id)))]
  const drawingBytes = exportAnnotationRows(getDb(), ids).reduce((sum, row) => sum + fileSize(row.base_path), 0)
  return { freeBytes, patientCount: patientIds.size, neededBytes: needed, drawingBytes, missingIds }
}

/**
 * Writes the selected playlists, their media, and the notes/bookmarks that
 * reference them to a self-contained folder under `destinationFolder`. Pure
 * local filesystem work — nothing here ever leaves the device, per the
 * project's no-network policy for patient data.
 */
export async function runExport(
  request: ExportRequest,
  onProgress?: (progress: ExportProgress) => void,
  signal?: AbortSignal
): Promise<ExportResult> {
  const { playlistIds, destinationFolder } = request
  // D4: the stored Hide patient names setting wins over whatever the renderer sent.
  const hidePatientNames = exportHidesNames(request.hidePatientNames, getSetting('hide_patient_names'))
  if (playlistIds.length === 0) throw new Error('Choose at least one playlist to export.')
  const confirmed = !!request.confirmedSafe
  // Counting patients walks the playlists, so only when the answer can matter.
  const patientCount = hidePatientNames || confirmed ? 0 : exportPreflight(null, playlistIds, request.excludedItemIds).patientCount
  if (exportNeedsSafety(hidePatientNames, patientCount, confirmed)) {
    throw new Error('Confirm the drive is kept safe, or turn on Hide patient names.')
  }
  if (!existsSync(destinationFolder)) throw new Error('Destination folder no longer exists.')
  const emit = onProgress ?? (() => {})

  const playlists = playlistIds.map((id) => {
    const row = getDb().prepare('SELECT id, name FROM playlists WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined
    if (!row) throw new Error(`Playlist ${id} not found`)
    return { ...row, items: pruneExcluded(getPlaylistTree(id).items, new Set(request.excludedItemIds ?? [])) }
  })
  // Same rule as the dialog: at least one real file left after unticking.
  if (playlists.every((p) => flattenRecordings(p.items).length === 0)) throw new Error('Nothing ticked to export.')

  // Each file is checked on disk once: a missing one is left out of the whole package (A-42, E-39) --
  // no checksum, media entry, playlist item, note, bookmark or annotation -- and listed as missing.
  const onDisk = new Map<number, boolean>()
  const isOnDisk = (recording: Recording): boolean => {
    if (!onDisk.has(recording.id)) onDisk.set(recording.id, existsSync(recording.filePath))
    return onDisk.get(recording.id)!
  }
  const plans = exportCopyPlan(playlists.map((p) => p.items), isOnDisk)
  if (!hasFilesToCopy(plans)) {
    throw new Error('None of the ticked files were found on this computer, so nothing was exported.')
  }

  // With names hidden, every name written to disk goes through this (A-11, V-11, E-40): playlist,
  // group and folder names keep their text with patient names/IDs masked, media get neutral names.
  const libraryPatients = hidePatientNames ? (getDb().prepare('SELECT id, name FROM patients').all() as PatientRow[]) : []
  const namer = createExportNamer(hidePatientNames, libraryPatients)

  // Fails closed: a typed folder name is masked too while names are hidden.
  const wanted = namer.text(request.folderName?.trim() || suggestedFolderName(playlists.map((p) => namer.text(p.name)))).trim()
  const problem = folderNameProblem(wanted)
  if (problem) throw new Error(problem)
  // F31: refuse up front, before anything is copied, a package whose paths Windows can't hold.
  const longest = longestExportPath(
    destinationFolder,
    wanted,
    namer.playlistNames(playlists.map((p) => p.name)).map((n) => slug(n)),
    plans.flatMap((plan) =>
      plan.present.map((recording) => {
        const patient = patientForRecording(recording)
        const patientFolder = slug(!patient ? 'Unlinked files' : hidePatientNames ? 'P999' : patient.name)
        return { patientFolder, kind: recording.kind, fileName: namer.mediaFileName(recording, hidePatientNames ? 'P999' : (patient?.id ?? 'unlinked')) }
      })
    )
  )
  if (longest > MAX_EXPORT_PATH) {
    throw new Error(
      `Some files would get a path of ${longest} characters, longer than Windows allows (${MAX_EXPORT_PATH}). Choose a folder nearer the top of the drive, or a shorter folder name.`
    )
  }
  // Never merge into or overwrite an earlier export: "(2)", "(3)"… if the name is taken.
  // The package is written into "<name>.part" and renamed to "<name>" only once complete (A-46), so the
  // partials registry only ever lists the ".part" folder -- a stale registry entry can never name a
  // finished export.
  const root = reservePartFolder(destinationFolder, wanted)

  // From here on, any failure removes the folder this run created (E-38) -- never a half-written package.
  // Registered as a partial too, so a quit or crash mid-export removes it (on quit, or at next startup).
  // The rename to the final name happens inside the registered work, so once it is unregistered the
  // registered ".part" path no longer exists.
  return withRegisteredPartial(
    root,
    async () => {
      const result = await writePackage()
      return { ...result, destinationPath: await renamePartFolderToFinal(destinationFolder, wanted, root) }
    },
    () => fsp.rm(root, { recursive: true, force: true })
  )

  async function writePackage(): Promise<ExportResult> {
    mkdirSync(join(root, 'media'), { recursive: true })
    mkdirSync(join(root, 'playlists'), { recursive: true })

    // Assign a stable anonymized label the first time each patient is seen, so
    // every JSON file and media folder for that patient agrees on it.
    const labeler = createPatientLabeler(hidePatientNames)
    const labelFor = labeler.label

    let fileCount = 0
    let totalBytes = 0
    // Guide §14: "A file in two playlists is copied into each playlist's folder, so every folder is
    // complete on its own" -- media/<playlist>/<patient>/<kind>/<id>_<file>. `mediaPatients` tells
    // Import each file's patient folder (manifest v3), instead of it parsing the path.
    const copiesByKey = new Map<string, string>()
    const copiesByRecordingId = new Map<number, string[]>()
    const exportedRecordingIds = new Set<number>()
    const checksums: Record<string, string> = {}
    const mediaPatients: Record<string, string> = {}

    // Playlist names as written to the package (masked and kept distinct while names are hidden).
    const playlistNamesOut = namer.playlistNames(playlists.map((p) => p.name))

    // Case-insensitive: "Cases" and "cases" are the same folder on Windows.
    const playlistFolders = playlistFolderNames(playlistNamesOut)
    const totalToCopy = plans.reduce((n, plan) => n + plan.present.length, 0)
    let copiedSoFar = 0

    // Names hidden: files whose stored names can't be removed (N52). They leave no trace in the package but
    // a line in summary.txt; a file is cleaned once, and a second playlist gets a copy of the clean one.
    const uncleaned = new Map<number, Recording>()
    const cleanCopies = new Map<number, string>()
    const scratch = join(root, 'cleaning.part')

    /** Cleans `recording` into `scratch`; its checksum, or null when it has to be left out. */
    async function cleanToScratch(recording: Recording): Promise<string | null> {
      try {
        return await writeCleanCopy({ path: recording.filePath, kind: recording.kind, extension: extname(recording.filePath) }, scratch, cleanDeps, signal)
      } catch (err) {
        if (!(err instanceof CannotCleanError)) throw err
        // Local log only, without the file's name.
        console.warn(`[export] recording ${recording.id} left out, its tags could not be removed: ${err.name}`)
        uncleaned.set(recording.id, recording)
        return null
      }
    }

    /** Copies the file into the playlist's folder; its path in the package, or null when it has to be left out. */
    async function copyRecording(recording: Recording, playlistFolder: string): Promise<string | null> {
      const key = `${playlistFolder}\u0000${recording.id}`
      const existing = copiesByKey.get(key)
      if (existing) return existing
      if (uncleaned.has(recording.id)) return null

      const cleanSource = cleanCopies.get(recording.id)
      let scratchSha1: string | null = null
      if (hidePatientNames && !cleanSource) {
        scratchSha1 = await cleanToScratch(recording)
        if (scratchSha1 === null) {
          emit({ phase: 'copying', current: ++copiedSoFar, total: totalToCopy, label: 'Left out' })
          return null
        }
      }

      // Only now: a patient whose files are all left out gets no label, so they are not in patients.json either.
      const identity = labelFor(patientForRecording(recording))
      const patientFolder = slug(identity.folderName)
      const folder = join(root, 'media', playlistFolder, patientFolder, recording.kind)
      mkdirSync(folder, { recursive: true })

      const destPath = join(folder, namer.mediaFileName(recording, identity.id))
      // Async so the main process (and the progress bar) keeps running during big copies (E-32).
      // Only files found on disk get here; one that vanished since throws and the export is undone.
      let sha1: string
      if (scratchSha1 !== null) {
        await renameWithRetry(scratch, destPath)
        sha1 = scratchSha1
        cleanCopies.set(recording.id, destPath)
      } else {
        sha1 = await copyVerified(cleanSource ?? recording.filePath, destPath)
      }
      fileCount++
      totalBytes += fileSize(destPath)

      const relative = destPath.slice(root.length + 1).replace(/\\/g, '/')
      checksums[relative] = sha1
      // The exported patient id (the anonymised label when names are hidden), so Import matches by id.
      mediaPatients[relative] = identity.id
      copiesByKey.set(key, relative)
      copiesByRecordingId.set(recording.id, [...(copiesByRecordingId.get(recording.id) ?? []), relative])
      exportedRecordingIds.add(recording.id)
      copiedSoFar++
      emit({ phase: 'copying', current: copiedSoFar, total: totalToCopy, label: hidePatientNames ? relative.slice(relative.lastIndexOf('/') + 1) : recording.fileName })
      return relative
    }

    async function serializeItems(items: PlaylistItemNode[], playlistFolder: string): Promise<unknown[]> {
      const out: unknown[] = []
      for (const item of items) {
        if (item.kind === 'recording' && item.recording) {
          // A file missing on this computer has no entry at all (it's listed in summary.txt instead).
          if (!isOnDisk(item.recording)) continue
          const mediaPath = await copyRecording(item.recording, playlistFolder)
          if (mediaPath === null) continue
          out.push({ kind: 'recording', name: namer.recordingItemName(item.recording.fileName, mediaPath), mediaPath })
        } else {
          out.push({ kind: item.kind, name: namer.itemName(item.name), children: await serializeItems(item.children, playlistFolder) })
        }
      }
      return out
    }

    const playlistManifests: { name: string; fileName: string }[] = []
    for (const [index, playlist] of playlists.entries()) {
      const fileName = `${playlistFolders[index]}.json`
      const items = await serializeItems(playlist.items, playlistFolders[index])
      writeFileSync(join(root, 'playlists', fileName), JSON.stringify({ name: playlistNamesOut[index], items }, null, 2))
      playlistManifests.push({ name: playlistNamesOut[index], fileName: `playlists/${fileName}` })
    }

    if (fileCount === 0) {
      throw new Error('Nothing was exported: names stored inside the ticked files could not be removed, so with names hidden they are all left out.')
    }

    // Patients in the package, and the real id -> exported id mapping that patient bookmarks use too.
    const exportedPatients = labeler.exported()
    const exportedPatientIds = exportedPatients.map((p) => p.realId)
    const patientMarks = request.includeBookmarks !== false ? exportPatientMarks(getDb(), exportedPatientIds) : []
    // With names hidden, patient names in a patient bookmark's note are masked too.
    const { patientsOut, patientBookmarks } = exportPatientRecords(
      exportedPatients,
      patientMarks.map((m) => ({ refId: m.ref_id, note: m.note })),
      hidePatientNames ? namer.text : undefined
    )
    writeFileSync(join(root, 'patients.json'), JSON.stringify(patientsOut, null, 2))

    const recordingIds = Array.from(exportedRecordingIds)
    // `mediaPath` (not the exporter-local numeric id, which is meaningless to
    // an importer) is what lets `import.ts` re-attach a note/bookmark to the
    // right recording once it's been re-inserted under new local ids.
    let notesOut: { mediaPath: string | null; frame: number; note: string }[] = []
    // File bookmarks carry `mediaPath`; patient bookmarks carry the exported patient id instead.
    let bookmarksOut: ({ mediaPath: string; note: string } | { patientId: string; note: string })[] = []
    // Guide §14 "3 · Your data": notes and bookmarks can each be left out.
    const includeNotes = request.includeNotes !== false
    const includeBookmarks = request.includeBookmarks !== false
    if (recordingIds.length > 0) {
      if (includeNotes) {
        const noteRows = exportVideoNotes(getDb(), recordingIds)
        // Every copy is its own recording on the other computer, so each gets the note.
        notesOut = perCopyEntries(noteRows, (r) => r.recording_id, (r) => r.note, copiesByRecordingId, hidePatientNames ? namer.text : null).map(
          ({ row, mediaPath, note }) => ({ mediaPath, frame: row.frame, note })
        )
      }

      if (includeBookmarks) {
        // Every bookmark counts, whatever its note -- an empty note is the default (A-26, E-36).
        const markRows = exportFileMarks(getDb(), recordingIds)
        bookmarksOut = perCopyEntries(markRows, (m) => Number(m.ref_id), (m) => m.note, copiesByRecordingId, hidePatientNames ? namer.text : null).map(({ mediaPath, note }) => ({
          mediaPath,
          note
        }))
      }
    }
    // Patient bookmarks of every exported patient, keyed by the exported id (the P01 label with names hidden).
    if (includeBookmarks) bookmarksOut.push(...patientBookmarks)
    writeFileSync(join(root, 'notes.json'), JSON.stringify(notesOut, null, 2))

    // Guide §14 "Your data: annotations (pictures saved with your drawings)": each annotated
    // picture's shapes plus its pristine base, so it stays re-editable on the other computer.
    const includeAnnotations = request.includeAnnotations !== false
    const annotationsOut: { mediaPath: string; shapesJson: string; basePath: string; view?: AnnotationView }[] = []
    let annotationsSkipped = 0
    /** Recordings whose drawings are left out because their base picture can't be cleaned. */
    const annotationsUncleaned = new Set<number>()
    if (includeAnnotations && recordingIds.length > 0) {
      const rows = exportAnnotationRows(getDb(), recordingIds)
      for (const row of rows) {
        if (!existsSync(row.base_path)) {
          annotationsSkipped++
          continue
        }
        mkdirSync(join(root, 'annotations'), { recursive: true })
        const baseRel = `annotations/${row.recording_id}.png`
        if (hidePatientNames) {
          // A base can be a copy of an original picture, tags and all.
          try {
            checksums[baseRel] = await writeCleanPicture(row.base_path, join(root, baseRel))
          } catch (err) {
            if (!(err instanceof CannotCleanError)) throw err
            annotationsUncleaned.add(row.recording_id)
            continue
          }
        } else {
          checksums[baseRel] = await copyVerified(row.base_path, join(root, baseRel))
        }
        fileCount++
        totalBytes += fileSize(join(root, baseRel))
        // D9: the brightness/contrast baked into the picture travels with its drawings.
        const view = parseAnnotationView(row.view_json)
        for (const mediaPath of copiesByRecordingId.get(row.recording_id) ?? [])
          annotationsOut.push({ mediaPath, shapesJson: hidePatientNames ? maskShapesJson(row.shapes_json, namer.text) : row.shapes_json, basePath: baseRel, ...(view ? { view } : {}) })
      }
    }
    writeFileSync(join(root, 'annotations.json'), JSON.stringify(annotationsOut, null, 2))
    writeFileSync(join(root, 'bookmarks.json'), JSON.stringify(bookmarksOut, null, 2))

    emit({ phase: 'writing-manifest', current: totalToCopy, total: totalToCopy, label: 'export.json' })

    const manifest = {
      packageId: 'ECM Player Export',
      // v3: per-playlist media folders + `mediaPatients`; annotations.json.
      manifestVersion: 3,
      exportId: randomUUID(),
      exportedAt: new Date().toISOString(),
      hidePatientNames,
      playlists: playlistManifests,
      // Lets the receiver tell "none" from "left out" (guide §14 Your data).
      includesNotes: includeNotes,
      includesBookmarks: includeBookmarks,
      includesAnnotations: includeAnnotations,
      mediaPatients,
      fileCount,
      totalBytes,
      checksums
    }
    // Named `export.json` (not `manifest.json`) to match the Import flow's
    // expectation of "importing its export.json".
    writeFileSync(join(root, 'export.json'), JSON.stringify(manifest, null, 2))

    // Guide §14: "summary.txt, a plain list you can read".
    const lines: string[] = [
      'ECM Player export',
      `Exported: ${new Date(manifest.exportedAt).toLocaleString()}`,
      `Files: ${fileCount} (${(totalBytes / (1024 * 1024)).toFixed(1)} MB)`,
      `Patients: ${patientsOut.length}${hidePatientNames ? ' (names hidden)' : ''}`,
      `Notes: ${includeNotes ? notesOut.length : 'not included'} · Bookmarks: ${includeBookmarks ? bookmarksOut.length : 'not included'} · Annotations: ${includeAnnotations ? `${annotationsOut.length}${annotationsSkipped ? ` (${annotationsSkipped} left out: original picture missing)` : ''}${annotationsUncleaned.size ? ` (${annotationsUncleaned.size} left out: names stored inside the original picture could not be removed)` : ''}` : 'not included'}`,
      ''
    ]
    // With names hidden, file names are left out of this readable file and group/folder names are masked.
    let counter = 0
    // Never assigns a new patient label: patients.json is already written, so a missing file whose
    // patient has no file in the package is named "patient not in this export".
    const whoFor = (recording: Recording): string => {
      const patient = patientForRecording(recording)
      if (!patient) return labelFor(null).name
      return labeler.nameOf(patient.id) ?? 'patient not in this export'
    }
    const fileLabel = (recording: Recording): string => {
      counter++
      if (!hidePatientNames) return recording.fileName
      return `${recording.kind === 'image' ? 'Picture' : 'Video'} ${counter} (${whoFor(recording)})`
    }
    // The first label each file got in the playlists below.
    const listedAs = new Map<number, string>()
    const describe = (items: PlaylistItemNode[], depth: number): void => {
      for (const item of items) {
        const pad = '  '.repeat(depth)
        if (item.kind === 'recording' && item.recording) {
          // Files left out aren't in the package; they're listed under "Left out" below.
          if (exportedRecordingIds.has(item.recording.id)) {
            const label = fileLabel(item.recording)
            if (!listedAs.has(item.recording.id)) listedAs.set(item.recording.id, label)
            lines.push(`${pad}- ${label}`)
          }
        } else {
          const label = namer.summaryLabel(item.kind, item.name)
          lines.push(`${pad}+ ${label}${item.kind === 'linked_folder' ? ' (folder)' : ''}`)
          describe(item.children, depth + 1)
        }
      }
    }
    for (const [index, p] of playlists.entries()) {
      lines.push(`Playlist: ${playlistNamesOut[index]}`)
      describe(p.items, 1)
      lines.push('')
    }
    // Named the same way as the files above (masked with names hidden), each once.
    const missingFiles: string[] = []
    const listedMissing = new Set<number>()
    for (const plan of plans) {
      for (const recording of plan.missing) {
        if (listedMissing.has(recording.id)) continue
        listedMissing.add(recording.id)
        missingFiles.push(fileLabel(recording))
      }
    }
    lines.push(...leftOutLines('missing on this computer', missingFiles))
    const uncleanedFiles = [...uncleaned.values()].map(fileLabel)
    // The picture itself is in the package; only its editable drawings are not.
    for (const id of annotationsUncleaned) uncleanedFiles.push(`${listedAs.get(id) ?? 'Picture'}: only its editable drawings`)
    lines.push(...leftOutLines('names stored inside the file could not be removed', uncleanedFiles))
    // F43: items whose recording was removed from the library are counted, not dropped silently.
    const unavailable = plans.reduce((sum, plan) => sum + plan.unavailable, 0)
    if (unavailable > 0) {
      lines.push(`Left out (no longer in the library): ${unavailable}`)
      lines.push('')
    }
    writeFileSync(join(root, 'summary.txt'), lines.join('\r\n'))

    emit({ phase: 'done', current: totalToCopy, total: totalToCopy, label: 'Done' })
    return { destinationPath: root, fileCount, totalBytes, missingFiles, uncleanedFiles }
  }
}

import { firstExistingSource, readSourceFolders, samePath } from './sourceFolders'
import { app } from 'electron'
import {
  accessSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readFileSync,
} from 'node:fs'
import { access, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { getDb, getSetting, setSetting } from './db'
import { classify } from './mediaTypes'
import { probeAndThumbnail } from './recordings'
import { ChecksumMismatchError, copyViaPart, sha1Stream } from './partFiles'
import { assessmentFolderNames, localPatientIdFor, resolveImportedPatient } from './importIds'
import * as playlists from './playlists'
import type {
  AnnotationView,
  ImportConflicts,
  ImportProgress,
  ImportResolutions,
  ImportLeftOutFile,
  ImportRunResult,
  ImportVerifyResult,
  PatientConflict,
  PlaylistConflict,
  RelinkResult
} from '@shared/types'
import { createAnnotation, newAnnotationBasePath } from './annotations'
import { parseAnnotationView } from '@shared/annotationView'
import { UNSAFE_PACKAGE_MESSAGE, findUnsafeManifestEntry, isOutside, packageFile, safeFolderName, safePackagePath } from './packagePaths'
import { pathKey } from './pathKey'
import {
  DAMAGED_PACKAGE_MESSAGE,
  findInvalidPackageShape,
  isValidShapesJson,
  listsUnsafeMedia,
  matchImportedPatient,
  mediaKeysToImport,
  mediaStatus,
  noteMediaPath,
  verifyCounts
} from './importShape'
import {
  findPreviousImport,
  hasAnnotation,
  insertFileMarkIfNew,
  insertNoteIfNew,
  insertPatientMarkIfNew,
  localPictureToKeep,
  mergeExportedItems,
  parseImportedPackages,
  pickReusableCopy,
  upsertImportedPackage,
  upsertImportedRecording
} from './importDedupe'

interface ExportManifest {
  packageId?: string
  manifestVersion?: number
  /** v3: each media file's exported patient id, matching patients.json (files sit under media/<playlist>/<patient>/…). */
  mediaPatients?: Record<string, string>
  includesNotes?: boolean
  includesBookmarks?: boolean
  includesAnnotations?: boolean
  exportId: string
  exportedAt: string
  hidePatientNames: boolean
  playlists: { name: string; fileName: string }[]
  fileCount: number
  totalBytes: number
  // Absent on a package exported before checksums existed (the pre-rename
  // `manifest.json` format): the media is then what the playlists list (ND2).
  checksums?: Record<string, string>
}

interface ExportedPatient {
  id: string
  name: string
}

interface ExportedPlaylistItem {
  kind: 'recording' | 'group' | 'linked_folder'
  name?: string | null
  mediaPath?: string
  children?: ExportedPlaylistItem[]
}

interface ExportedPlaylist {
  name: string
  items: ExportedPlaylistItem[]
}

interface ExportedNote {
  mediaPath?: string | null
  /** The oldest packages: the exporter's recording number instead of `mediaPath` (see `noteMediaPath`). */
  recordingId?: number
  frame: number
  note: string
}

/** A file bookmark (`mediaPath`) or, from newer packages, a patient bookmark (`patientId`, an id in patients.json). */
interface ExportedBookmark {
  mediaPath?: string | null
  patientId?: string
  note: string
}

/** Streamed SHA-1 (A-15); '' when unreadable. */
async function sha1File(filePath: string): Promise<string> {
  return sha1Stream(filePath).catch(() => '')
}

/**
 * Guide §15: whether a dropped folder is an export set (holds `export.json`, or the legacy
 * `manifest.json`). Existence only -- the package is read and checked when Import opens on it.
 */
export async function isExportFolder(folderPath: string): Promise<boolean> {
  for (const name of ['export.json', 'manifest.json']) {
    try {
      if ((await stat(join(folderPath, name))).isFile()) return true
    } catch {
      // Not there (or unreadable): try the other name.
    }
  }
  return false
}

function readManifest(folderPath: string): ExportManifest {
  // `export.json` is the current name; `manifest.json` is accepted so a
  // package exported before this rename still imports cleanly.
  const exportJsonPath = join(folderPath, 'export.json')
  const legacyPath = join(folderPath, 'manifest.json')
  const path = existsSync(exportJsonPath) ? exportJsonPath : legacyPath
  if (!existsSync(path)) throw new Error('This folder does not contain an export.json package.')
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    console.warn(`[import] refusing a package: unreadable export.json (${(err as Error).message})`)
    throw new Error(DAMAGED_PACKAGE_MESSAGE)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(DAMAGED_PACKAGE_MESSAGE)
  const manifest = parsed as ExportManifest
  if ((manifest.manifestVersion ?? 1) > SUPPORTED_MANIFEST_VERSION) {
    throw new Error('This export was made by a newer ECM Player. Update the app to import it.')
  }
  // Every path the package names is untrusted -- refuse the whole package before touching any file.
  const unsafe = findUnsafeManifestEntry(manifest)
  if (unsafe) {
    console.warn(`[import] refusing a package: unsafe ${unsafe}`)
    throw new Error(UNSAFE_PACKAGE_MESSAGE)
  }
  return manifest
}

/** Newest package format this build understands (v3: per-playlist media folders, mediaPatients, annotations). */
const SUPPORTED_MANIFEST_VERSION = 3

function readPlaylist(folderPath: string, fileName: string): unknown {
  const path = packageFile(folderPath, fileName)
  if (!path || !existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

function readJsonList(folderPath: string, fileName: string): unknown {
  const path = packageFile(folderPath, fileName)
  if (!path) throw new Error(UNSAFE_PACKAGE_MESSAGE)
  if (!existsSync(path)) return []
  return JSON.parse(readFileSync(path, 'utf8'))
}

interface PackageContents {
  manifest: ExportManifest
  patients: ExportedPatient[]
  /** Aligned with `manifest.playlists`; null where the playlist file is absent. */
  playlists: (ExportedPlaylist | null)[]
  notes: ExportedNote[]
  bookmarks: ExportedBookmark[]
}

/**
 * Reads and shape-checks every JSON file Import uses, before any file is
 * copied or any row written. Unparseable or malformed JSON refuses the package.
 */
function readPackageContents(folderPath: string): PackageContents {
  const manifest = readManifest(folderPath)
  let raw: { patients: unknown; playlists: unknown[]; notes: unknown; bookmarks: unknown }
  try {
    raw = {
      patients: readJsonList(folderPath, 'patients.json'),
      playlists: Array.isArray(manifest.playlists) ? manifest.playlists.map((ref) => readPlaylist(folderPath, ref.fileName)) : [],
      notes: readJsonList(folderPath, 'notes.json'),
      bookmarks: readJsonList(folderPath, 'bookmarks.json')
    }
  } catch (err) {
    console.warn(`[import] refusing a package: unreadable JSON (${(err as Error).message})`)
    throw new Error(DAMAGED_PACKAGE_MESSAGE)
  }
  const invalid = findInvalidPackageShape({ manifest, ...raw })
  if (invalid) {
    console.warn(`[import] refusing a package: ${invalid}`)
    throw new Error(DAMAGED_PACKAGE_MESSAGE)
  }
  if (listsUnsafeMedia(manifest.checksums, raw.playlists as (ExportedPlaylist | null)[])) {
    console.warn('[import] refusing a package: unsafe media path in a playlist')
    throw new Error(UNSAFE_PACKAGE_MESSAGE)
  }
  return {
    manifest,
    patients: raw.patients as ExportedPatient[],
    playlists: raw.playlists as (ExportedPlaylist | null)[],
    notes: raw.notes as ExportedNote[],
    bookmarks: raw.bookmarks as ExportedBookmark[]
  }
}

function readAnnotations(folderPath: string): { mediaPath: string; shapesJson: string; basePath: string; view: AnnotationView | null }[] {
  // A link inside the package that leads outside it is refused like any other unsafe path (E-67).
  const path = packageFile(folderPath, 'annotations.json')
  if (!path) throw new Error(UNSAFE_PACKAGE_MESSAGE)
  let text: string
  try {
    text = readFileSync(path, 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [] // Older packages have no annotations.json.
    throw err
  }
  // F5: a damaged annotations.json refuses the package like any other damaged JSON, rather than
  // silently importing it without its drawings.
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    console.warn(`[import] refusing a package: unreadable annotations.json (${(err as Error).message})`)
    throw new Error(DAMAGED_PACKAGE_MESSAGE)
  }
  if (!Array.isArray(parsed)) throw new Error(DAMAGED_PACKAGE_MESSAGE)
  return (parsed as { mediaPath: unknown; shapesJson: unknown; basePath: unknown; view?: unknown }[])
    .filter(
      (a): a is { mediaPath: string; shapesJson: string; basePath: string; view?: unknown } =>
        typeof a?.mediaPath === 'string' && typeof a?.shapesJson === 'string' && typeof a?.basePath === 'string' && /^annotations\/[^\\/]+\.png$/.test(a.basePath)
    )
    // D9: the brightness/contrast baked into the picture (absent in older packages).
    .map((a) => ({ mediaPath: a.mediaPath, shapesJson: a.shapesJson, basePath: a.basePath, view: parseAnnotationView(a.view ?? null) }))
}

export async function verifyImportPackage(folderPath: string, onProgress?: (p: ImportProgress) => void): Promise<ImportVerifyResult> {
  const emit = onProgress ?? (() => {})
  // Same read + shape check as runImport, so a damaged package is refused here, before conflict choices.
  const { manifest, patients, playlists: exportedPlaylists } = readPackageContents(folderPath)
  const playlistNames = manifest.playlists.map((p) => p.name)

  // The annotation bases are checked too, when the package has checksums.
  const relativePaths = [...new Set([...Object.keys(manifest.checksums ?? {}), ...mediaKeysToImport(manifest.checksums, exportedPlaylists)])]
  const files: ImportVerifyResult['files'] = []
  for (let i = 0; i < relativePaths.length; i++) {
    const relativePath = relativePaths[i]
    emit({ phase: 'verifying', current: i + 1, total: relativePaths.length, label: relativePath })
    files.push(await verifyOne(relativePath))
  }
  async function verifyOne(relativePath: string): Promise<ImportVerifyResult['files'][number]> {
    // No recorded checksum (a legacy package, or an export-side hash-read
    // failure that wrote an empty string) means there's nothing to verify
    // against -- that must never read as "ok".
    const expected = manifest.checksums?.[relativePath]
    // Unsafe keys were refused in readManifest; null here means a link inside the package leads outside it.
    const fullPath = packageFile(folderPath, relativePath)
    if (!fullPath) return { relativePath, status: 'mismatch' as const }
    const exists = existsSync(fullPath)
    return { relativePath, status: mediaStatus(expected, { exists, sha1: exists && expected ? await sha1File(fullPath) : null }) }
  }

  emit({ phase: 'done', current: relativePaths.length, total: relativePaths.length, label: 'Verified' })

  return {
    ...verifyCounts(files),
    packageName: basename(folderPath),
    patients,
    playlistNames,
    files
  }
}

export function detectConflicts(folderPath: string): ImportConflicts {
  const { manifest, patients: importedPatients } = readPackageContents(folderPath)

  const localPatients = getDb().prepare('SELECT id, name FROM patients').all() as { id: string; name: string }[]
  const localPatientById = new Map(localPatients.map((p) => [p.id, p.name]))
  const patientConflicts: PatientConflict[] = []
  for (const p of importedPatients) {
    const localName = localPatientById.get(localPatientIdFor(manifest, p.id))
    if (localName !== undefined && localName !== p.name) {
      patientConflicts.push({ importedId: p.id, importedName: p.name, localName })
    }
  }

  const localPlaylistNames = new Set(
    (getDb().prepare('SELECT name FROM playlists').all() as { name: string }[]).map((p) => p.name)
  )
  const playlistConflicts: PlaylistConflict[] = manifest.playlists
    .filter((p) => localPlaylistNames.has(p.name))
    .map((p) => ({ importedName: p.name }))

  // Not a conflict -- a re-import is allowed and adds only what is missing; the dialog just says so.
  const previous = findPreviousImport(parseImportedPackages(getSetting('imported_packages')), manifest.exportId)
  const alreadyImportedAt = previous && typeof previous.importedAt === 'string' ? previous.importedAt : null

  return { patientConflicts, playlistConflicts, alreadyImportedAt }
}

/** Where an import's files are kept: the chosen "Copy files to" folder, else `<first source folder>/_Imported`; one subfolder per export. */
function importDestRoot(exportId: string, copyTo: string | null | undefined, packageFolder: string): string {
  if (copyTo) {
    if (!existsSync(copyTo)) throw new Error('The "Copy files to" folder no longer exists.')
    // Never inside the package being imported (its files would be read again on a later re-import).
    if (!isOutside(packageFolder, copyTo)) throw new Error('Choose a "Copy files to" folder outside the export folder.')
    try {
      accessSync(copyTo, fsConstants.W_OK)
    } catch {
      throw new Error('The "Copy files to" folder can\'t be written to.')
    }
    return join(copyTo, exportId)
  }
  return join(firstExistingSource(readSourceFolders(getSetting), existsSync) ?? app.getPath('userData'), '_Imported', exportId)
}

/** The default "Copy files to" folder shown in Import (guide §15). */
export function defaultImportCopyTo(): string {
  return join(firstExistingSource(readSourceFolders(getSetting), existsSync) ?? app.getPath('userData'), '_Imported')
}

function uniquePlaylistName(desiredName: string): string {
  const exists = (name: string): boolean => !!getDb().prepare('SELECT 1 FROM playlists WHERE name = ?').get(name)
  if (!exists(desiredName)) return desiredName
  let n = 2
  while (exists(`${desiredName} (imported ${n})`)) n++
  return `${desiredName} (imported ${n})`
}

interface ProbedImportFile {
  relativePath: string
  /** The exported patient id this file belongs to, or null for "Unlinked files". */
  importedPatientId: string | null
  destPath: string
  fileName: string
  kind: 'video' | 'image'
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
  /** An earlier import's copy was reused: its row keeps the visit it already has. */
  reusedEarlierCopy?: boolean
}

/** Probes an already-copied file (no DB access). Returns null for a file that isn't a recording. */
async function probeImportedFile(destPath: string): Promise<Omit<ProbedImportFile, 'relativePath' | 'importedPatientId'> | null> {
  if (!existsSync(destPath)) return null
  const dotIdx = destPath.lastIndexOf('.')
  const kind = classify(dotIdx === -1 ? '' : destPath.slice(dotIdx))
  if (kind === 'other') return null

  let fps: number | null = null
  let frameCount: number | null = null
  let duration: number | null = null
  let codec: string | null = null
  let thumbPath: string | null = null
  try {
    const result = await probeAndThumbnail(destPath, kind)
    fps = result.fps
    frameCount = result.frameCount
    duration = result.duration
    codec = result.codec
    thumbPath = result.thumbPath
  } catch {
    // keep the file even if probing fails
  }
  return { destPath, fileName: basename(destPath), kind, fps, frameCount, duration, codec, thumbPath }
}

/**
 * Imports a package in three phases, so a failure never leaves a half-imported library:
 * 1. read and shape-check every JSON file (nothing touched yet);
 * 2. copy and probe media files and copy annotation bases (files only, no DB writes);
 * 3. every DB write in one transaction -- all of this import's rows land, or none do.
 * Files copied before a failure stay on disk (reused on retry); orphaned annotation
 * bases are swept at startup.
 */
export async function runImport(
  folderPath: string,
  resolutions: ImportResolutions,
  onProgress?: (p: ImportProgress) => void
): Promise<ImportRunResult> {
  const emit = onProgress ?? (() => {})

  // Phase 1: read + validate ------------------------------------------------
  const { manifest, patients: importedPatients, playlists: exportedPlaylists, notes, bookmarks } = readPackageContents(folderPath)
  const annotations = readAnnotations(folderPath)
  const importedLabel = `Imported ${manifest.exportedAt.slice(0, 10)}`

  // Phase 2: files ------------------------------------------------------------
  const destRoot = importDestRoot(manifest.exportId, resolutions.copyTo, folderPath)
  mkdirSync(destRoot, { recursive: true })

  const assessmentFolderByImportedPatientId = new Map<string, string>()
  const folderNames = assessmentFolderNames(importedPatients)
  for (const p of importedPatients) {
    const assessmentFolder = join(destRoot, folderNames.get(p.id) ?? safeFolderName(p.name))
    mkdirSync(assessmentFolder, { recursive: true })
    assessmentFolderByImportedPatientId.set(p.id, assessmentFolder)
  }
  // Fallback assessment for media not tied to any patient ("Unlinked files"
  // in export.ts never appears in patients.json, so it needs its own local
  // patient row rather than going through the conflict-resolution path).
  const unlinkedFolder = join(destRoot, 'Unlinked files')

  // Annotation base images (v3) are checksummed but are not recordings -- they're used further down.
  const allMediaPaths = mediaKeysToImport(manifest.checksums, exportedPlaylists)
  const probedFiles: ProbedImportFile[] = []
  const filesLeftOut: ImportLeftOutFile[] = []
  for (let i = 0; i < allMediaPaths.length; i++) {
    const relativePath = allMediaPaths[i]
    emit({ phase: 'importing', current: i + 1, total: allMediaPaths.length, label: relativePath })
    const sourcePath = packageFile(folderPath, relativePath)
    if (!sourcePath || !existsSync(sourcePath)) {
      // Null: a link leading outside the package, which the check step also calls damaged.
      filesLeftOut.push({ relativePath, why: sourcePath ? 'missing' : 'damaged' })
      continue
    }

    // relativePath looks like media/<patient-folder>/<kind>/<id>_<file>, where
    // <patient-folder> is slug(patient.id) when the export hid patient names
    // (patients.json's `id` field is then the anonymized label, not the real
    // id) or slug(patient.name) otherwise -- see export.ts's `labelFor`.
    // v3 packages name each file's patient folder in `mediaPatients` (files sit under
    // media/<playlist>/<patient>/…); older ones use media/<patient>/… directly.
    const matchedPatient = matchImportedPatient(relativePath, manifest, importedPatients)

    let destPath = safePackagePath(join(destRoot, '_media'), relativePath.replace(/^media[\\/]/, ''))
    if (!destPath) {
      filesLeftOut.push({ relativePath, why: 'unsupported' })
      continue
    }
    // N1: a picture with a drawing here is never replaced by the package's version of it.
    const kept = localPictureToKeep(getDb(), destPath, existsSync)
    // The same teaching set imported before under another export id: reuse that copy instead of copying
    // every file again, when its content matches the package checksum (guide §15).
    const earlierCopies = kept ? [] : (getDb().prepare('SELECT file_path FROM recordings WHERE file_name = ?').all(basename(destPath)) as { file_path: string }[]).map((r) => r.file_path)
    const reused = await pickReusableCopy(earlierCopies, relativePath, manifest.checksums?.[relativePath], sha1Stream, existsSync)
    if (kept) {
      destPath = kept
    } else if (reused) {
      destPath = reused
    } else {
      mkdirSync(dirname(destPath), { recursive: true })
      // E-43: reused only when it matches the package checksum; otherwise copied via a registered ".part".
      try {
        await copyViaPart(sourcePath, destPath, manifest.checksums?.[relativePath])
      } catch (err) {
        // Guide §15: a damaged file is named, here and at the check step; the rest still import (F7).
        if (!(err instanceof ChecksumMismatchError)) throw err
        filesLeftOut.push({ relativePath, why: 'damaged' })
        continue
      }
    }

    const probed = await probeImportedFile(destPath)
    if (probed) probedFiles.push({ ...probed, relativePath, importedPatientId: matchedPatient?.id ?? null, reusedEarlierCopy: !!reused })
    else filesLeftOut.push({ relativePath, why: 'unsupported' })
  }

  // Annotations (v3): copy each re-editable picture's exported base now; its row is written in phase 3.
  const importedMediaPaths = new Set(probedFiles.map((f) => f.relativePath))
  const annotationCopies: { mediaPath: string; shapesJson: string; base: string; view: AnnotationView | null }[] = []
  for (const a of annotations) {
    if (!importedMediaPaths.has(a.mediaPath)) continue
    const source = packageFile(folderPath, a.basePath)
    const checksum = manifest.checksums?.[a.basePath]
    // Only bases the package itself lists (and checksums), and only well-formed shape lists.
    if (!source || !checksum || !existsSync(source) || checksum !== (await sha1File(source)) || !isValidShapesJson(a.shapesJson)) {
      filesLeftOut.push({ relativePath: a.mediaPath, why: 'drawings' })
      continue
    }
    try {
      const base = newAnnotationBasePath()
      await copyViaPart(source, base, checksum)
      annotationCopies.push({ mediaPath: a.mediaPath, shapesJson: a.shapesJson, base, view: a.view })
    } catch {
      // The picture itself imports fine; it just won't be re-editable.
      filesLeftOut.push({ relativePath: a.mediaPath, why: 'drawings' })
    }
  }

  if (probedFiles.some((f) => f.importedPatientId === null || !assessmentFolderByImportedPatientId.has(f.importedPatientId))) {
    mkdirSync(unlinkedFolder, { recursive: true })
  }

  // Phase 3: every DB write, in one transaction ---------------------------------
  const result = getDb().transaction((): ImportRunResult => {
    // Resolve each imported patient to a local patient id -- either an
    // existing local patient (merge) or a freshly inserted one (no conflict,
    // or keep-separate with an id suffix).
    const assessmentIdByImportedPatientId = new Map<string, number>()
    const localPatientIdByImportedPatientId = new Map<string, string>()
    let patientCount = 0
    for (const p of importedPatients) {
      const assessmentFolder = assessmentFolderByImportedPatientId.get(p.id)!
      const { localPatientId, created } = resolveImportedPatient(getDb(), {
        desiredId: localPatientIdFor(manifest, p.id),
        name: p.name,
        resolution: resolutions.patients[p.id],
        assessmentFolder
      })
      if (created) patientCount++
      localPatientIdByImportedPatientId.set(p.id, localPatientId)

      const info = getDb()
        .prepare(
          `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
           VALUES (?, ?, ?, NULL)
           ON CONFLICT(folder_path) DO UPDATE SET patient_id = excluded.patient_id`
        )
        .run(localPatientId, assessmentFolder, importedLabel)
      const row = getDb().prepare('SELECT id FROM assessments WHERE folder_path = ?').get(assessmentFolder) as
        | { id: number }
        | undefined
      assessmentIdByImportedPatientId.set(p.id, row?.id ?? Number(info.lastInsertRowid))
    }

    // F14: the "Unlinked files" patient and visit only when some file matches no imported patient.
    const needsUnlinked = probedFiles.some((f) => f.importedPatientId === null || !assessmentIdByImportedPatientId.get(f.importedPatientId))
    if (needsUnlinked && !getDb().prepare("SELECT 1 FROM patients WHERE id = 'unlinked'").get()) {
      getDb().prepare("INSERT INTO patients (id, name) VALUES ('unlinked', 'Unlinked files')").run()
    }
    if (needsUnlinked) {
      getDb()
        .prepare(
          `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
           VALUES ('unlinked', ?, ?, NULL)
           ON CONFLICT(folder_path) DO NOTHING`
        )
        .run(unlinkedFolder, importedLabel)
    }
    const unlinkedRow = (needsUnlinked ? getDb().prepare('SELECT id FROM assessments WHERE folder_path = ?').get(unlinkedFolder) : undefined) as
      | { id: number }
      | undefined
    const unlinkedAssessmentId = unlinkedRow?.id ?? null

    const recordingIdByMediaPath = new Map<string, number>()
    let recordingCount = 0
    for (const f of probedFiles) {
      const assessmentId = (f.importedPatientId !== null && assessmentIdByImportedPatientId.get(f.importedPatientId)) || unlinkedAssessmentId
      if (!assessmentId) continue
      const { id, added } = upsertImportedRecording(getDb(), assessmentId, f)
      recordingIdByMediaPath.set(f.relativePath, id)
      if (added) recordingCount++
    }

    // Playlists -------------------------------------------------------------
    let playlistCount = 0
    const importedPlaylistIds: number[] = []
    manifest.playlists.forEach((ref, i) => {
      const exported = exportedPlaylists[i]
      if (!exported) return
      const resolution = resolutions.playlists[ref.name]
      const localExisting = getDb().prepare('SELECT id FROM playlists WHERE name = ?').get(ref.name) as
        | { id: number }
        | undefined

      let targetPlaylistId: number
      const merging = !!localExisting && resolution === 'merge'
      if (merging && localExisting) {
        targetPlaylistId = localExisting.id
      } else if (localExisting) {
        targetPlaylistId = playlists.createPlaylist(uniquePlaylistName(ref.name)).id
        playlistCount++
      } else {
        targetPlaylistId = playlists.createPlaylist(ref.name).id
        playlistCount++
      }
      if (!importedPlaylistIds.includes(targetPlaylistId)) importedPlaylistIds.push(targetPlaylistId)
      // Merge adds only the new items (guide §15); a new or Keep-both playlist gets the export as-is.
      mergeExportedItems(getDb(), targetPlaylistId, exported.items, {
        recordingIdFor: (mediaPath) => recordingIdByMediaPath.get(mediaPath),
        addRecording: playlists.addRecordingToPlaylist,
        addGroup: (playlistId, parentGroupId, name) => playlists.addGroup(playlistId, parentGroupId, name).id,
        merge: merging
      })
    })

    // Notes, annotations & bookmarks ---------------------------------------------
    let noteCount = 0
    let notesLeftOut = 0
    for (const note of notes) {
      const mediaPath = noteMediaPath(note, allMediaPaths)
      const recordingId = mediaPath === null ? undefined : recordingIdByMediaPath.get(mediaPath)
      if (!recordingId) {
        notesLeftOut++
        continue
      }
      if (insertNoteIfNew(getDb(), recordingId, note.frame, note.note, new Date().toISOString())) noteCount++
    }

    let annotationCount = 0
    for (const a of annotationCopies) {
      const recordingId = recordingIdByMediaPath.get(a.mediaPath)
      if (!recordingId) continue
      // Never overwrite a drawing already on this recording (e.g. edited locally since the
      // last import). The base copied for it is left unreferenced; the startup sweep removes it.
      if (hasAnnotation(getDb(), recordingId)) continue
      try {
        // A rollback would restore a replaced annotation row, so its old base must survive until then.
        createAnnotation(recordingId, a.shapesJson, a.base, { keepReplacedBase: true, view: a.view })
        annotationCount++
      } catch {
        // The picture itself imported fine; it just won't be re-editable.
      }
    }

    let bookmarkCount = 0
    let bookmarksLeftOut = 0
    for (const bookmark of bookmarks) {
      if (bookmark.patientId !== undefined) {
        // Patient bookmark: attach to the resolved local patient (merge, keep-separate or new).
        const localPatientId = localPatientIdByImportedPatientId.get(bookmark.patientId)
        if (!localPatientId) {
          bookmarksLeftOut++
          continue
        }
        // Merging into a patient that already has this very bookmark doesn't add a second copy.
        if (insertPatientMarkIfNew(getDb(), localPatientId, bookmark.note, new Date().toISOString())) bookmarkCount++
        continue
      }
      // The oldest packages don't say which recording a bookmark belongs to.
      const recordingId = bookmark.mediaPath ? recordingIdByMediaPath.get(bookmark.mediaPath) : undefined
      if (!recordingId) {
        bookmarksLeftOut++
        continue
      }
      if (insertFileMarkIfNew(getDb(), recordingId, bookmark.note, new Date().toISOString())) bookmarkCount++
    }

    // Track this package so Settings' Import & Export tab can show its status
    // and offer "Locate…" if `folderPath` later disappears (e.g. a removable drive).
    // A re-import replaces the package's entry rather than listing it twice.
    const packageList = upsertImportedPackage(parseImportedPackages(getSetting('imported_packages')), {
      id: manifest.exportId,
      name: basename(folderPath),
      folderPath,
      importedAt: new Date().toISOString(),
      missing: false
    })
    setSetting('imported_packages', JSON.stringify(packageList))

    return { annotations: annotationCount, playlistIds: importedPlaylistIds, patients: patientCount, playlists: playlistCount, recordings: recordingCount, notes: noteCount, bookmarks: bookmarkCount, notesLeftOut, bookmarksLeftOut, filesLeftOut }
  })

  emit({ phase: 'done', current: allMediaPaths.length, total: allMediaPaths.length, label: 'Done' })
  return result
}

export function relinkImportedPackage(packageId: string, newFolderPath: string): void {
  if (!existsSync(newFolderPath)) throw new Error('That folder does not exist.')
  // F17: only the same export may take its place -- not any folder that happens to exist.
  const manifest = readManifest(newFolderPath)
  if (typeof manifest.exportId === 'string' && manifest.exportId !== packageId) {
    throw new Error('That folder holds a different export, not the one imported here.')
  }
  const list = parseImportedPackages(getSetting('imported_packages'))
  const next = list.map((p) => (p.id === packageId ? { ...p, folderPath: newFolderPath, missing: false } : p))
  setSetting('imported_packages', JSON.stringify(next))
}

/** Best-effort search for a folder that may have replaced `deadPath` -- same name, in its old parent or any source folder. */
export async function findRelinkCandidates(deadPath: string): Promise<RelinkResult> {
  const targetName = basename(deadPath).toLowerCase()
  const parent = dirname(deadPath)
  const searchDirs = [parent, ...readSourceFolders(getSetting).filter((source) => !samePath(source, parent))]

  const candidates = new Set<string>()
  for (const dir of searchDirs) {
    try {
      // A missing folder throws, and is skipped like an unreadable one.
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const full = join(dir, entry.name)
        if (pathKey(full) === pathKey(deadPath)) continue
        if (entry.name.toLowerCase() === targetName) candidates.add(full)
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return { candidates: Array.from(candidates).map((path) => ({ path })) }
}

/** How long one package folder check may take at startup before it counts as missing (an offline share). */
const PACKAGE_CHECK_MS = 3000

/**
 * Flags imported packages whose folder is gone. Checked asynchronously and in parallel, so an offline
 * network share never blocks startup (F17); the list is re-read before writing so nothing changed
 * meanwhile is lost.
 */
export async function markImportedPackagesMissing(): Promise<void> {
  const list = parseImportedPackages(getSetting('imported_packages'))
  if (list.length === 0) return
  const missingById = new Map<string, boolean>()
  await Promise.all(
    list.map(async (p) => {
      let timer: NodeJS.Timeout | undefined
      const present = await Promise.race([
        access(p.folderPath).then(
          () => true,
          () => false
        ),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), PACKAGE_CHECK_MS)
        })
      ])
      if (timer) clearTimeout(timer)
      missingById.set(`${p.id}\u0000${p.folderPath}`, !present)
    })
  )
  const current = parseImportedPackages(getSetting('imported_packages'))
  const next = current.map((p) => {
    const missing = missingById.get(`${p.id}\u0000${p.folderPath}`)
    return missing === undefined ? p : { ...p, missing }
  })
  setSetting('imported_packages', JSON.stringify(next))
}


import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import {
  accessSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { getDb, getSetting, setSetting } from './db'
import { classify } from './mediaTypes'
import { probeAndThumbnail } from './recordings'
import { copyViaPart, sha1Stream } from './partFiles'
import { assessmentFolderNames, localPatientIdFor } from './importIds'
import * as playlists from './playlists'
import type {
  ImportConflicts,
  ImportProgress,
  ImportResolutions,
  ImportRunResult,
  ImportVerifyResult,
  ImportedPackageStatus,
  PatientConflict,
  PlaylistConflict,
  RelinkResult
} from '@shared/types'
import { createAnnotation, newAnnotationBasePath } from './annotations'
import { UNSAFE_PACKAGE_MESSAGE, findUnsafeManifestEntry, isOutside, safeFolderName, safePackagePath } from './packagePaths'
import { DAMAGED_PACKAGE_MESSAGE, findInvalidPackageShape } from './importShape'
import {
  hasAnnotation,
  insertFileMarkIfNew,
  insertNoteIfNew,
  insertPatientMarkIfNew,
  mergeExportedItems,
  parseImportedPackages,
  upsertImportedPackage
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
  // `manifest.json` format) -- every reader treats a missing map as `{}`.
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
  mediaPath: string | null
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

/**
 * A file inside the package: `safePackagePath`, plus a check that a symlink or junction inside the
 * package doesn't lead outside it. A path that doesn't exist is returned as-is; callers check existsSync.
 */
function packageFile(folderPath: string, rel: string): string | null {
  const full = safePackagePath(folderPath, rel)
  if (!full) return null
  let realFull: string
  try {
    realFull = realpathSync(full)
  } catch {
    return full
  }
  try {
    return isOutside(realpathSync(folderPath), realFull) ? null : full
  } catch {
    return null
  }
}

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
  return {
    manifest,
    patients: raw.patients as ExportedPatient[],
    playlists: raw.playlists as (ExportedPlaylist | null)[],
    notes: raw.notes as ExportedNote[],
    bookmarks: raw.bookmarks as ExportedBookmark[]
  }
}

function readAnnotations(folderPath: string): { mediaPath: string; shapesJson: string; basePath: string }[] {
  // A link inside the package that leads outside it is refused like any other unsafe path (E-67).
  const path = packageFile(folderPath, 'annotations.json')
  if (!path) throw new Error(UNSAFE_PACKAGE_MESSAGE)
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'))
    return Array.isArray(parsed)
      ? (parsed as { mediaPath: unknown; shapesJson: unknown; basePath: unknown }[]).filter(
          (a): a is { mediaPath: string; shapesJson: string; basePath: string } =>
            typeof a?.mediaPath === 'string' && typeof a?.shapesJson === 'string' && typeof a?.basePath === 'string' && /^annotations\/[^\\/]+\.png$/.test(a.basePath)
        )
      : []
  } catch {
    return [] // Older packages have no annotations.json.
  }
}

export async function verifyImportPackage(folderPath: string, onProgress?: (p: ImportProgress) => void): Promise<ImportVerifyResult> {
  const emit = onProgress ?? (() => {})
  // Same read + shape check as runImport, so a damaged package is refused here, before conflict choices.
  const { manifest, patients } = readPackageContents(folderPath)
  const playlistNames = manifest.playlists.map((p) => p.name)

  const relativePaths = Object.keys(manifest.checksums ?? {})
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
    if (!expected) return { relativePath, status: 'missing' as const }
    // Unsafe keys were refused in readManifest; null here means a link inside the package leads outside it.
    const fullPath = packageFile(folderPath, relativePath)
    if (!fullPath) return { relativePath, status: 'mismatch' as const }
    if (!existsSync(fullPath)) return { relativePath, status: 'missing' as const }
    const actual = await sha1File(fullPath)
    if (actual !== expected) return { relativePath, status: 'mismatch' as const }
    return { relativePath, status: 'ok' as const }
  }

  const badFileCount = files.filter((f) => f.status !== 'ok').length
  emit({ phase: 'done', current: relativePaths.length, total: relativePaths.length, label: 'Verified' })

  return {
    ok: badFileCount === 0,
    packageName: basename(folderPath),
    patients,
    playlistNames,
    files,
    badFileCount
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
  const previous = parseImportedPackages(getSetting('imported_packages')).find((p) => p.id === manifest.exportId)
  const alreadyImportedAt = previous && typeof previous.importedAt === 'string' ? previous.importedAt : null

  return { patientConflicts, playlistConflicts, alreadyImportedAt }
}

/** Where an import's files are kept: the chosen "Copy files to" folder, else `<data folder>/_Imported`; one subfolder per export. */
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
  const root = getSetting('root_folder')
  const base = root && existsSync(root) ? root : app.getPath('userData')
  return join(base, '_Imported', exportId)
}

/** The default "Copy files to" folder shown in Import (guide §15). */
export function defaultImportCopyTo(): string {
  const root = getSetting('root_folder')
  return join(root && existsSync(root) ? root : app.getPath('userData'), '_Imported')
}

function slug(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ')
  return cleaned.length > 0 ? cleaned : 'untitled'
}

function uniquePatientId(desiredId: string): string {
  const exists = (id: string): boolean => !!getDb().prepare('SELECT 1 FROM patients WHERE id = ?').get(id)
  if (!exists(desiredId)) return desiredId
  // Numeric suffix (matches `uniquePlaylistName`) -- a letter suffix would
  // overflow past 'Z' into non-alphanumeric characters after 25 collisions.
  let n = 2
  while (exists(`${desiredId}-${n}`)) n++
  return `${desiredId}-${n}`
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

/** Upserts the recording row for `f.destPath`; `added` is false when that file was already in the library (a re-import). */
function insertImportedRecording(destAssessmentId: number, f: ProbedImportFile): { id: number; added: boolean } {
  const before = getDb().prepare('SELECT id FROM recordings WHERE file_path = ?').get(f.destPath) as { id: number } | undefined
  const info = getDb()
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET assessment_id = excluded.assessment_id`
    )
    .run(destAssessmentId, f.destPath, f.fileName, f.kind, f.fps, f.frameCount, f.duration, f.codec, f.thumbPath)
  const row = getDb().prepare('SELECT id FROM recordings WHERE file_path = ?').get(f.destPath) as { id: number } | undefined
  return { id: row?.id ?? Number(info.lastInsertRowid), added: !before }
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
  mkdirSync(unlinkedFolder, { recursive: true })

  // Annotation base images (v3) are checksummed but are not recordings -- they're used further down.
  const allMediaPaths = Object.keys(manifest.checksums ?? {}).filter((p) => !/^annotations[\\/]/.test(p))
  const probedFiles: ProbedImportFile[] = []
  for (let i = 0; i < allMediaPaths.length; i++) {
    const relativePath = allMediaPaths[i]
    emit({ phase: 'importing', current: i + 1, total: allMediaPaths.length, label: relativePath })
    const sourcePath = packageFile(folderPath, relativePath)
    if (!sourcePath || !existsSync(sourcePath)) continue

    // relativePath looks like media/<patient-folder>/<kind>/<id>_<file>, where
    // <patient-folder> is slug(patient.id) when the export hid patient names
    // (patients.json's `id` field is then the anonymized label, not the real
    // id) or slug(patient.name) otherwise -- see export.ts's `labelFor`.
    // v3 packages name each file's patient folder in `mediaPatients` (files sit under
    // media/<playlist>/<patient>/…); older ones use media/<patient>/… directly.
    const underMedia = relativePath.startsWith('media/') || relativePath.startsWith('media\\')
    const exportedPatientId = manifest.mediaPatients?.[relativePath]
    const patientFolderSeg = underMedia ? relativePath.split(/[\\/]/)[1] : null
    const matchedPatient =
      exportedPatientId !== undefined
        ? importedPatients.find((p) => p.id === exportedPatientId)
        : importedPatients.find((p) => slug(manifest.hidePatientNames ? p.id : p.name) === patientFolderSeg)

    const destPath = safePackagePath(join(destRoot, '_media'), relativePath.replace(/^media[\\/]/, ''))
    if (!destPath) continue
    mkdirSync(dirname(destPath), { recursive: true })
    // E-43: reused only when it matches the package checksum; otherwise copied via a registered ".part".
    await copyViaPart(sourcePath, destPath, manifest.checksums?.[relativePath])

    const probed = await probeImportedFile(destPath)
    if (probed) probedFiles.push({ ...probed, relativePath, importedPatientId: matchedPatient?.id ?? null })
  }

  // Annotations (v3): copy each re-editable picture's exported base now; its row is written in phase 3.
  const importedMediaPaths = new Set(probedFiles.map((f) => f.relativePath))
  const annotationCopies: { mediaPath: string; shapesJson: string; base: string }[] = []
  for (const a of annotations) {
    const source = packageFile(folderPath, a.basePath)
    // Only bases the package itself lists (and checksums), and only well-formed shape lists.
    if (!importedMediaPaths.has(a.mediaPath) || !source || !manifest.checksums?.[a.basePath] || !existsSync(source)) continue
    if (manifest.checksums[a.basePath] !== (await sha1File(source))) continue
    let shapesOk = false
    try {
      const parsed: unknown = JSON.parse(a.shapesJson)
      shapesOk = Array.isArray(parsed) && parsed.every((s) => s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && typeof (s as { kind?: unknown }).kind === 'string')
    } catch {
      shapesOk = false
    }
    if (!shapesOk) continue
    try {
      const base = newAnnotationBasePath()
      copyFileSync(source, base)
      annotationCopies.push({ mediaPath: a.mediaPath, shapesJson: a.shapesJson, base })
    } catch {
      // The picture itself imports fine; it just won't be re-editable.
    }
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
      const desiredId = localPatientIdFor(manifest, p.id)
      const localExists = !!getDb().prepare('SELECT 1 FROM patients WHERE id = ?').get(desiredId)
      const resolution = resolutions.patients[p.id]
      // A re-import of this package: its folder already belongs to the patient the earlier import chose
      // (merged, kept separate or new), so that patient is reused instead of making another one (E-27).
      const earlier = getDb().prepare('SELECT patient_id FROM assessments WHERE folder_path = ?').get(assessmentFolder) as
        | { patient_id: string }
        | undefined
      let localPatientId = desiredId

      if (earlier) {
        localPatientId = earlier.patient_id
      } else if (localExists && resolution === 'keep-separate') {
        localPatientId = uniquePatientId(desiredId)
        getDb().prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(localPatientId, p.name)
        patientCount++
      } else if (!localExists) {
        getDb().prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(desiredId, p.name)
        patientCount++
      }
      // else: merge -- reuse the existing local patient as-is.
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

    if (!getDb().prepare("SELECT 1 FROM patients WHERE id = 'unlinked'").get()) {
      getDb().prepare("INSERT INTO patients (id, name) VALUES ('unlinked', 'Unlinked files')").run()
    }
    getDb()
      .prepare(
        `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
         VALUES ('unlinked', ?, ?, NULL)
         ON CONFLICT(folder_path) DO NOTHING`
      )
      .run(unlinkedFolder, importedLabel)
    const unlinkedRow = getDb().prepare('SELECT id FROM assessments WHERE folder_path = ?').get(unlinkedFolder) as
      | { id: number }
      | undefined
    const unlinkedAssessmentId = unlinkedRow?.id ?? null

    const recordingIdByMediaPath = new Map<string, number>()
    let recordingCount = 0
    for (const f of probedFiles) {
      const assessmentId = (f.importedPatientId !== null && assessmentIdByImportedPatientId.get(f.importedPatientId)) || unlinkedAssessmentId
      if (!assessmentId) continue
      const { id, added } = insertImportedRecording(assessmentId, f)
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
    for (const note of notes) {
      if (!note.mediaPath) continue
      const recordingId = recordingIdByMediaPath.get(note.mediaPath)
      if (!recordingId) continue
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
        createAnnotation(recordingId, a.shapesJson, a.base, { keepReplacedBase: true })
        annotationCount++
      } catch {
        // The picture itself imported fine; it just won't be re-editable.
      }
    }

    let bookmarkCount = 0
    for (const bookmark of bookmarks) {
      if (bookmark.patientId !== undefined) {
        // Patient bookmark: attach to the resolved local patient (merge, keep-separate or new).
        const localPatientId = localPatientIdByImportedPatientId.get(bookmark.patientId)
        if (!localPatientId) continue
        // Merging into a patient that already has this very bookmark doesn't add a second copy.
        if (insertPatientMarkIfNew(getDb(), localPatientId, bookmark.note, new Date().toISOString())) bookmarkCount++
        continue
      }
      if (!bookmark.mediaPath) continue
      const recordingId = recordingIdByMediaPath.get(bookmark.mediaPath)
      if (!recordingId) continue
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

    return { annotations: annotationCount, playlistIds: importedPlaylistIds, patients: patientCount, playlists: playlistCount, recordings: recordingCount, notes: noteCount, bookmarks: bookmarkCount }
  })

  emit({ phase: 'done', current: allMediaPaths.length, total: allMediaPaths.length, label: 'Done' })
  return result
}

export function relinkImportedPackage(packageId: string, newFolderPath: string): void {
  if (!existsSync(newFolderPath)) throw new Error('That folder does not exist.')
  const list = parseImportedPackages(getSetting('imported_packages'))
  const next = list.map((p) => (p.id === packageId ? { ...p, folderPath: newFolderPath, missing: false } : p))
  setSetting('imported_packages', JSON.stringify(next))
}

/** Best-effort search for a folder that may have replaced `deadPath` -- same name, in its old parent or the library root. */
export function findRelinkCandidates(deadPath: string): RelinkResult {
  const targetName = basename(deadPath).toLowerCase()
  const parent = dirname(deadPath)
  const searchDirs = [parent]
  const root = getSetting('root_folder')
  if (root) searchDirs.push(root)

  const candidates = new Set<string>()
  for (const dir of searchDirs) {
    try {
      if (!existsSync(dir)) continue
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const full = join(dir, entry.name)
        if (full === deadPath) continue
        if (entry.name.toLowerCase() === targetName) candidates.add(full)
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return { candidates: Array.from(candidates).map((path) => ({ path })) }
}

export function markImportedPackagesMissing(): void {
  const list = parseImportedPackages(getSetting('imported_packages'))
  if (list.length === 0) return
  const next = list.map((p) => ({ ...p, missing: !existsSync(p.folderPath) }))
  setSetting('imported_packages', JSON.stringify(next))
}

export function generatePackageId(): string {
  return randomUUID()
}

export function statSafe(path: string): ReturnType<typeof statSync> | null {
  try {
    return statSync(path)
  } catch {
    return null
  }
}

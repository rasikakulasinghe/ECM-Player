import { randomUUID, createHash } from 'node:crypto'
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

interface ExportedBookmark {
  mediaPath: string | null
  note: string
}

function sha1File(filePath: string): string {
  try {
    return createHash('sha1').update(readFileSync(filePath)).digest('hex')
  } catch {
    return ''
  }
}

function readManifest(folderPath: string): ExportManifest {
  // `export.json` is the current name; `manifest.json` is accepted so a
  // package exported before this rename still imports cleanly.
  const exportJsonPath = join(folderPath, 'export.json')
  const legacyPath = join(folderPath, 'manifest.json')
  const path = existsSync(exportJsonPath) ? exportJsonPath : legacyPath
  if (!existsSync(path)) throw new Error('This folder does not contain an export.json package.')
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as ExportManifest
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

function readPatients(folderPath: string): ExportedPatient[] {
  const path = join(folderPath, 'patients.json')
  if (!existsSync(path)) return []
  return JSON.parse(readFileSync(path, 'utf8')) as ExportedPatient[]
}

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

function readPlaylist(folderPath: string, fileName: string): ExportedPlaylist | null {
  const path = packageFile(folderPath, fileName)
  if (!path || !existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8')) as ExportedPlaylist
}

function readNotes(folderPath: string): ExportedNote[] {
  const path = join(folderPath, 'notes.json')
  if (!existsSync(path)) return []
  return JSON.parse(readFileSync(path, 'utf8')) as ExportedNote[]
}

function readAnnotations(folderPath: string): { mediaPath: string; shapesJson: string; basePath: string }[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(folderPath, 'annotations.json'), 'utf-8'))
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

function readBookmarks(folderPath: string): ExportedBookmark[] {
  const path = join(folderPath, 'bookmarks.json')
  if (!existsSync(path)) return []
  return JSON.parse(readFileSync(path, 'utf8')) as ExportedBookmark[]
}

export function verifyImportPackage(folderPath: string, onProgress?: (p: ImportProgress) => void): ImportVerifyResult {
  const emit = onProgress ?? (() => {})
  const manifest = readManifest(folderPath)
  const patients = readPatients(folderPath)
  const playlistNames = manifest.playlists.map((p) => p.name)

  const relativePaths = Object.keys(manifest.checksums ?? {})
  const files = relativePaths.map((relativePath, i) => {
    emit({ phase: 'verifying', current: i + 1, total: relativePaths.length, label: relativePath })
    // No recorded checksum (a legacy package, or an export-side hash-read
    // failure that wrote an empty string) means there's nothing to verify
    // against -- that must never read as "ok".
    const expected = manifest.checksums?.[relativePath]
    if (!expected) return { relativePath, status: 'missing' as const }
    // Unsafe keys were refused in readManifest; null here means a link inside the package leads outside it.
    const fullPath = packageFile(folderPath, relativePath)
    if (!fullPath) return { relativePath, status: 'mismatch' as const }
    if (!existsSync(fullPath)) return { relativePath, status: 'missing' as const }
    const actual = sha1File(fullPath)
    if (actual !== expected) return { relativePath, status: 'mismatch' as const }
    return { relativePath, status: 'ok' as const }
  })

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
  const importedPatients = readPatients(folderPath)
  const manifest = readManifest(folderPath)

  const localPatients = getDb().prepare('SELECT id, name FROM patients').all() as { id: string; name: string }[]
  const localPatientById = new Map(localPatients.map((p) => [p.id, p.name]))
  const patientConflicts: PatientConflict[] = []
  for (const p of importedPatients) {
    const localName = localPatientById.get(p.id)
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

  return { patientConflicts, playlistConflicts }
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

async function importRecordingFile(destAssessmentId: number, sourcePath: string, fileName: string): Promise<number | null> {
  if (!existsSync(sourcePath)) return null
  const dotIdx = sourcePath.lastIndexOf('.')
  const kind = classify(dotIdx === -1 ? '' : sourcePath.slice(dotIdx))
  if (kind === 'other') return null

  let fps: number | null = null
  let frameCount: number | null = null
  let duration: number | null = null
  let codec: string | null = null
  let thumbPath: string | null = null
  try {
    const result = await probeAndThumbnail(sourcePath, kind)
    fps = result.fps
    frameCount = result.frameCount
    duration = result.duration
    codec = result.codec
    thumbPath = result.thumbPath
  } catch {
    // keep the file even if probing fails
  }

  const info = getDb()
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET assessment_id = excluded.assessment_id`
    )
    .run(destAssessmentId, sourcePath, fileName, kind, fps, frameCount, duration, codec, thumbPath)
  const row = getDb().prepare('SELECT id FROM recordings WHERE file_path = ?').get(sourcePath) as { id: number } | undefined
  return row?.id ?? Number(info.lastInsertRowid)
}

export async function runImport(
  folderPath: string,
  resolutions: ImportResolutions,
  onProgress?: (p: ImportProgress) => void
): Promise<ImportRunResult> {
  const emit = onProgress ?? (() => {})
  const manifest = readManifest(folderPath)
  const importedPatients = readPatients(folderPath)

  const destRoot = importDestRoot(manifest.exportId, resolutions.copyTo, folderPath)
  mkdirSync(destRoot, { recursive: true })

  // Resolve each imported patient to a local patient id -- either an
  // existing local patient (merge) or a freshly inserted one (no conflict,
  // or keep-separate with an id suffix).
  const assessmentIdByImportedPatientId = new Map<string, number>()
  let patientCount = 0
  for (const p of importedPatients) {
    const localExists = !!getDb().prepare('SELECT 1 FROM patients WHERE id = ?').get(p.id)
    const resolution = resolutions.patients[p.id]
    let localPatientId = p.id

    if (localExists && resolution === 'keep-separate') {
      localPatientId = uniquePatientId(p.id)
      getDb()
        .prepare('INSERT INTO patients (id, name) VALUES (?, ?)')
        .run(localPatientId, p.name)
      patientCount++
    } else if (!localExists) {
      getDb().prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(p.id, p.name)
      patientCount++
    }
    // else: merge -- reuse the existing local patient as-is.

    const assessmentFolder = join(destRoot, safeFolderName(p.name))
    mkdirSync(assessmentFolder, { recursive: true })
    const info = getDb()
      .prepare(
        `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
         VALUES (?, ?, ?, NULL)
         ON CONFLICT(folder_path) DO UPDATE SET patient_id = excluded.patient_id`
      )
      .run(localPatientId, assessmentFolder, `Imported ${manifest.exportedAt.slice(0, 10)}`)
    const row = getDb().prepare('SELECT id FROM assessments WHERE folder_path = ?').get(assessmentFolder) as
      | { id: number }
      | undefined
    assessmentIdByImportedPatientId.set(p.id, row?.id ?? Number(info.lastInsertRowid))
  }

  // Fallback assessment for media not tied to any patient ("Unlinked files"
  // in export.ts never appears in patients.json, so it needs its own local
  // patient row rather than going through the conflict-resolution path above).
  const unlinkedFolder = join(destRoot, 'Unlinked files')
  mkdirSync(unlinkedFolder, { recursive: true })
  if (!getDb().prepare("SELECT 1 FROM patients WHERE id = 'unlinked'").get()) {
    getDb().prepare("INSERT INTO patients (id, name) VALUES ('unlinked', 'Unlinked files')").run()
  }
  getDb()
    .prepare(
      `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date)
       VALUES ('unlinked', ?, ?, NULL)
       ON CONFLICT(folder_path) DO NOTHING`
    )
    .run(unlinkedFolder, `Imported ${manifest.exportedAt.slice(0, 10)}`)
  const unlinkedRow = getDb().prepare('SELECT id FROM assessments WHERE folder_path = ?').get(unlinkedFolder) as
    | { id: number }
    | undefined
  const unlinkedAssessmentId = unlinkedRow?.id ?? null

  const mediaRoot = join(folderPath, 'media')
  const recordingIdByMediaPath = new Map<string, number>()
  // Annotation base images (v3) are checksummed but are not recordings -- they're used further down.
  const allMediaPaths = Object.keys(manifest.checksums ?? {}).filter((p) => !/^annotations[\\/]/.test(p))
  let recordingCount = 0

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
    const assessmentId = (matchedPatient && assessmentIdByImportedPatientId.get(matchedPatient.id)) ?? unlinkedAssessmentId
    if (!assessmentId) continue

    const destPath = safePackagePath(join(destRoot, '_media'), relativePath.replace(/^media[\\/]/, ''))
    if (!destPath) continue
    mkdirSync(dirname(destPath), { recursive: true })
    if (!existsSync(destPath)) copyFileSync(sourcePath, destPath)

    const recordingId = await importRecordingFile(assessmentId, destPath, basename(destPath))
    if (recordingId !== null) {
      recordingIdByMediaPath.set(relativePath, recordingId)
      recordingCount++
    }
  }

  // Playlists -------------------------------------------------------------
  function createItemsFromExport(playlistId: number, parentGroupId: number | null, items: ExportedPlaylistItem[]): void {
    for (const item of items) {
      if (item.kind === 'recording' && item.mediaPath) {
        const recordingId = recordingIdByMediaPath.get(item.mediaPath)
        if (recordingId) playlists.addRecordingToPlaylist(playlistId, recordingId, parentGroupId)
      } else if (item.kind === 'group') {
        const group = playlists.addGroup(playlistId, parentGroupId, item.name ?? 'Group')
        createItemsFromExport(playlistId, group.id, item.children ?? [])
      }
      // linked_folder items aren't recreated on import -- the source folder
      // belongs to the exporter's machine, not this one.
    }
  }

  let playlistCount = 0
  const localPlaylistIdByImportedName = new Map<string, number>()
  const importedPlaylistIds: number[] = []
  for (const ref of manifest.playlists) {
    const exported = readPlaylist(folderPath, ref.fileName)
    if (!exported) continue
    const resolution = resolutions.playlists[ref.name]
    const localExisting = getDb().prepare('SELECT id FROM playlists WHERE name = ?').get(ref.name) as
      | { id: number }
      | undefined

    let targetPlaylistId: number
    if (localExisting && resolution === 'merge') {
      targetPlaylistId = localExisting.id
    } else if (localExisting) {
      const created = playlists.createPlaylist(uniquePlaylistName(ref.name))
      targetPlaylistId = created.id
      playlistCount++
    } else {
      const created = playlists.createPlaylist(ref.name)
      targetPlaylistId = created.id
      playlistCount++
    }
    localPlaylistIdByImportedName.set(ref.name, targetPlaylistId)
    if (!importedPlaylistIds.includes(targetPlaylistId)) importedPlaylistIds.push(targetPlaylistId)
    createItemsFromExport(targetPlaylistId, null, exported.items)
  }

  // Notes & bookmarks -------------------------------------------------------
  let noteCount = 0
  for (const note of readNotes(folderPath)) {
    if (!note.mediaPath) continue
    const recordingId = recordingIdByMediaPath.get(note.mediaPath)
    if (!recordingId) continue
    getDb()
      .prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)')
      .run(recordingId, note.frame, note.note, new Date().toISOString())
    noteCount++
  }

  // Annotations (v3): recreate each picture's re-editable drawings from its exported base.
  let annotationCount = 0
  for (const a of readAnnotations(folderPath)) {
    const recordingId = recordingIdByMediaPath.get(a.mediaPath)
    const source = packageFile(folderPath, a.basePath)
    // Only bases the package itself lists (and checksums), and only well-formed shape lists.
    if (!recordingId || !source || !manifest.checksums?.[a.basePath] || !existsSync(source)) continue
    if (manifest.checksums[a.basePath] !== sha1File(source)) continue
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
      createAnnotation(recordingId, a.shapesJson, base)
      annotationCount++
    } catch {
      // The picture itself imported fine; it just won't be re-editable.
    }
  }

  let bookmarkCount = 0
  for (const bookmark of readBookmarks(folderPath)) {
    if (!bookmark.mediaPath) continue
    const recordingId = recordingIdByMediaPath.get(bookmark.mediaPath)
    if (!recordingId) continue
    getDb()
      .prepare("INSERT INTO marks (kind, ref_id, note, created_at) VALUES ('file', ?, ?, ?)")
      .run(String(recordingId), bookmark.note, new Date().toISOString())
    bookmarkCount++
  }

  // Track this package so Settings' Import & Export tab can show its status
  // and offer "Locate…" if `folderPath` later disappears (e.g. a removable drive).
  const raw = getSetting('imported_packages')
  const existingList: ImportedPackageStatus[] = raw ? (JSON.parse(raw) as ImportedPackageStatus[]) : []
  existingList.push({
    id: manifest.exportId,
    name: basename(folderPath),
    folderPath,
    importedAt: new Date().toISOString(),
    missing: false
  })
  setSetting('imported_packages', JSON.stringify(existingList))

  emit({ phase: 'done', current: allMediaPaths.length, total: allMediaPaths.length, label: 'Done' })

  return { annotations: annotationCount, playlistIds: importedPlaylistIds, patients: patientCount, playlists: playlistCount, recordings: recordingCount, notes: noteCount, bookmarks: bookmarkCount }
}

export function relinkImportedPackage(packageId: string, newFolderPath: string): void {
  if (!existsSync(newFolderPath)) throw new Error('That folder does not exist.')
  const raw = getSetting('imported_packages')
  const list: ImportedPackageStatus[] = raw ? (JSON.parse(raw) as ImportedPackageStatus[]) : []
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
  const raw = getSetting('imported_packages')
  if (!raw) return
  const list: ImportedPackageStatus[] = JSON.parse(raw) as ImportedPackageStatus[]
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

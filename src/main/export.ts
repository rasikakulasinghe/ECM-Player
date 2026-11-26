import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from './db'
import { getPlaylistTree } from './playlists'
import type { ExportPlaylistOption, ExportRequest, ExportResult, PlaylistItemNode, Recording } from '@shared/types'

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
    const recordings = flattenRecordings(getPlaylistTree(playlist.id).items)
    const estimatedBytes = recordings.reduce((sum, r) => sum + fileSize(r.filePath), 0)
    return { id: playlist.id, name: playlist.name, itemCount: recordings.length, estimatedBytes }
  })
}

function slug(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
  return cleaned.length > 0 ? cleaned : 'untitled'
}

/**
 * Writes the selected playlists, their media, and the notes/bookmarks that
 * reference them to a self-contained folder under `destinationFolder`. Pure
 * local filesystem work — nothing here ever leaves the device, per the
 * project's no-network policy for patient data.
 */
export async function runExport(request: ExportRequest): Promise<ExportResult> {
  const { playlistIds, hidePatientNames, destinationFolder } = request
  if (playlistIds.length === 0) throw new Error('Choose at least one playlist to export.')
  if (!existsSync(destinationFolder)) throw new Error('Destination folder no longer exists.')

  const playlists = playlistIds.map((id) => {
    const row = getDb().prepare('SELECT id, name FROM playlists WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined
    if (!row) throw new Error(`Playlist ${id} not found`)
    return { ...row, items: getPlaylistTree(id).items }
  })

  const exportName = `${slug(playlists.map((p) => p.name).join(' + '))}_${new Date().toISOString().slice(0, 10)}`
  const root = join(destinationFolder, exportName)
  mkdirSync(root, { recursive: true })
  mkdirSync(join(root, 'media'), { recursive: true })
  mkdirSync(join(root, 'playlists'), { recursive: true })

  // Assign a stable anonymized label the first time each patient is seen, so
  // every JSON file and media folder for that patient agrees on it.
  const patientLabel = new Map<string, string>()
  const patientName = new Map<string, string>()
  let nextOrdinal = 1
  function labelFor(patient: PatientRow | null): { id: string; name: string; folderName: string } {
    if (!patient) return { id: 'unlinked', name: 'Unlinked files', folderName: 'Unlinked files' }
    if (!patientLabel.has(patient.id)) {
      const ordinal = String(nextOrdinal).padStart(2, '0')
      patientLabel.set(patient.id, `P${ordinal}`)
      patientName.set(patient.id, hidePatientNames ? `Patient ${ordinal}` : patient.name)
      nextOrdinal++
    }
    const label = patientLabel.get(patient.id)!
    return { id: hidePatientNames ? label : patient.id, name: patientName.get(patient.id)!, folderName: hidePatientNames ? label : patient.name }
  }

  let fileCount = 0
  let totalBytes = 0
  const copiedByRecordingId = new Map<number, string>()
  const exportedRecordingIds = new Set<number>()

  function copyRecording(recording: Recording): string {
    const existing = copiedByRecordingId.get(recording.id)
    if (existing) return existing

    const identity = labelFor(patientForRecording(recording))
    const folder = join(root, 'media', slug(identity.folderName), recording.kind)
    mkdirSync(folder, { recursive: true })

    const destPath = join(folder, `${recording.id}_${slug(recording.fileName)}`)
    if (existsSync(recording.filePath)) {
      copyFileSync(recording.filePath, destPath)
      fileCount++
      totalBytes += fileSize(destPath)
    }

    const relative = destPath.slice(root.length + 1).replace(/\\/g, '/')
    copiedByRecordingId.set(recording.id, relative)
    exportedRecordingIds.add(recording.id)
    return relative
  }

  function serializeItems(items: PlaylistItemNode[]): unknown[] {
    return items.map((item) => {
      if (item.kind === 'recording' && item.recording) {
        return { kind: 'recording', name: item.recording.fileName, mediaPath: copyRecording(item.recording) }
      }
      return { kind: item.kind, name: item.name, children: serializeItems(item.children) }
    })
  }

  const playlistManifests: { name: string; fileName: string }[] = []
  for (const playlist of playlists) {
    const fileName = `${slug(playlist.name)}.json`
    writeFileSync(
      join(root, 'playlists', fileName),
      JSON.stringify({ name: playlist.name, items: serializeItems(playlist.items) }, null, 2)
    )
    playlistManifests.push({ name: playlist.name, fileName: `playlists/${fileName}` })
  }

  const patientsOut = Array.from(patientLabel.keys()).map((realId) => ({
    id: hidePatientNames ? patientLabel.get(realId)! : realId,
    name: patientName.get(realId) ?? ''
  }))
  writeFileSync(join(root, 'patients.json'), JSON.stringify(patientsOut, null, 2))

  const recordingIds = Array.from(exportedRecordingIds)
  let notesOut: { recordingId: number; frame: number; note: string }[] = []
  let bookmarksOut: { note: string }[] = []
  if (recordingIds.length > 0) {
    const placeholders = recordingIds.map(() => '?').join(',')
    const noteRows = getDb()
      .prepare(`SELECT recording_id, frame, note FROM video_notes WHERE recording_id IN (${placeholders}) AND note != ''`)
      .all(...recordingIds) as { recording_id: number; frame: number; note: string }[]
    notesOut = noteRows.map((r) => ({ recordingId: r.recording_id, frame: r.frame, note: r.note }))

    const markRows = getDb()
      .prepare(`SELECT note FROM marks WHERE kind = 'file' AND ref_id IN (${placeholders}) AND note != ''`)
      .all(...recordingIds) as { note: string }[]
    bookmarksOut = markRows.map((m) => ({ note: m.note }))
  }
  writeFileSync(join(root, 'notes.json'), JSON.stringify(notesOut, null, 2))
  writeFileSync(join(root, 'bookmarks.json'), JSON.stringify(bookmarksOut, null, 2))

  const manifest = {
    packageId: 'ECM Player Export',
    manifestVersion: 1,
    exportId: randomUUID(),
    exportedAt: new Date().toISOString(),
    hidePatientNames,
    playlists: playlistManifests,
    fileCount,
    totalBytes
  }
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2))

  return { destinationPath: root, fileCount, totalBytes }
}

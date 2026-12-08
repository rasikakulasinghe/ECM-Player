import { existsSync, realpathSync, type Dirent } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import {
  getRecordingById,
  getRecordingByPath,
  insertRecordingIfMissing,
  probeAndThumbnail,
  toRecording,
  type ProbeAndThumbnailResult,
  type RecordingRow
} from './recordings'
import { pathKey } from './pathKey'
import type {
  FolderPreviewResult,
  LinkedFolderScanResult,
  PlaylistDetail,
  PlaylistItemKind,
  PlaylistItemNode,
  PlaylistSummary
} from '@shared/types'
import { parsePatientFolder } from './nameParse'
import { walkFiles } from './folderWalk'
import { rewritePathPrefix, wouldCreateCycle } from './playlistTree'

interface PlaylistItemRow {
  id: number
  playlist_id: number
  parent_group_id: number | null
  position: number
  kind: PlaylistItemKind
  recording_id: number | null
  name: string | null
  folder_path: string | null
  linked_at: string | null
  added_at: string | null
}

function nextPosition(playlistId: number, parentGroupId: number | null): number {
  const rows = (
    parentGroupId === null
      ? getDb()
          .prepare('SELECT position FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS NULL')
          .all(playlistId)
      : getDb()
          .prepare('SELECT position FROM playlist_items WHERE playlist_id = ? AND parent_group_id = ?')
          .all(playlistId, parentGroupId)
  ) as { position: number }[]
  return rows.reduce((max, r) => Math.max(max, r.position), -1) + 1
}

export function listPlaylists(): PlaylistSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT pl.id, pl.name, pl.created_at,
              COUNT(r.id) AS item_count,
              COALESCE(SUM(r.duration), 0) AS total_duration
       FROM playlists pl
       LEFT JOIN playlist_items pi ON pi.playlist_id = pl.id AND pi.kind = 'recording'
       LEFT JOIN recordings r ON r.id = pi.recording_id
       GROUP BY pl.id
       ORDER BY pl.created_at`
    )
    .all() as { id: number; name: string; created_at: string; item_count: number; total_duration: number }[]

  return rows.map((r) => ({ id: r.id, name: r.name, itemCount: r.item_count, totalDuration: r.total_duration, createdAt: r.created_at }))
}

export function createPlaylist(name: string): PlaylistSummary {
  const createdAt = new Date().toISOString()
  const info = getDb()
    .prepare('INSERT INTO playlists (name, created_at) VALUES (?, ?)')
    .run(name, createdAt)
  return { id: Number(info.lastInsertRowid), name, itemCount: 0, totalDuration: 0, createdAt }
}

export function renamePlaylist(playlistId: number, name: string): void {
  getDb().prepare('UPDATE playlists SET name = ? WHERE id = ?').run(name, playlistId)
}

export function removePlaylist(playlistId: number): void {
  getDb().prepare('DELETE FROM playlists WHERE id = ?').run(playlistId)
}

function itemNode(row: PlaylistItemRow, recordingsById: Map<number, RecordingRow>, children: PlaylistItemNode[]): PlaylistItemNode {
  if (row.kind === 'recording') {
    const recRow = row.recording_id !== null ? recordingsById.get(row.recording_id) : undefined
    return {
      id: row.id,
      kind: 'recording',
      position: row.position,
      recording: recRow ? toRecording(recRow) : null,
      name: null,
      folderPath: null,
      linkedAt: null,
      missing: false,
      children: [],
      addedAt: row.added_at
    }
  }
  return {
    id: row.id,
    kind: row.kind,
    position: row.position,
    recording: null,
    name: row.name,
    folderPath: row.folder_path,
    linkedAt: row.linked_at,
    missing: row.kind === 'linked_folder' && row.folder_path !== null ? !existsSync(row.folder_path) : false,
    children,
    addedAt: row.added_at
  }
}

function buildTree(items: PlaylistItemRow[], recordingsById: Map<number, RecordingRow>, parentId: number | null): PlaylistItemNode[] {
  return items
    .filter((i) => i.parent_group_id === parentId)
    .sort((a, b) => a.position - b.position)
    .map((row) => itemNode(row, recordingsById, buildTree(items, recordingsById, row.id)))
}

export function getPlaylistTree(playlistId: number): PlaylistDetail {
  const playlist = getDb().prepare('SELECT id, name, created_at FROM playlists WHERE id = ?').get(playlistId) as
    | { id: number; name: string; created_at: string }
    | undefined
  if (!playlist) throw new Error(`Playlist ${playlistId} not found`)

  const items = getDb()
    .prepare('SELECT * FROM playlist_items WHERE playlist_id = ?')
    .all(playlistId) as PlaylistItemRow[]

  const recordingIds = items.filter((i) => i.recording_id !== null).map((i) => i.recording_id as number)
  const recordingsById = new Map<number, RecordingRow>()
  if (recordingIds.length > 0) {
    const placeholders = recordingIds.map(() => '?').join(',')
    const rows = getDb()
      .prepare(`SELECT * FROM recordings WHERE id IN (${placeholders})`)
      .all(...recordingIds) as RecordingRow[]
    rows.forEach((r) => recordingsById.set(r.id, r))
  }

  const tree = buildTree(items, recordingsById, null)
  let itemCount = 0
  let totalDuration = 0
  for (const id of recordingIds) {
    const rec = recordingsById.get(id)
    if (rec) {
      itemCount++
      totalDuration += rec.duration ?? 0
    }
  }

  return { id: playlist.id, name: playlist.name, itemCount, totalDuration, createdAt: playlist.created_at, items: tree }
}

export function addRecordingToPlaylist(playlistId: number, recordingId: number, parentGroupId: number | null): void {
  if (!getRecordingById(recordingId)) throw new Error(`Recording ${recordingId} not found`)
  const position = nextPosition(playlistId, parentGroupId)
  getDb()
    .prepare(
      'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id) VALUES (?, ?, ?, ?, ?)'
    )
    .run(playlistId, parentGroupId, position, 'recording', recordingId)
}

/**
 * Inserts `recordingId` right after the first playlist row for `afterRecordingId`
 * (user guide §5: a capture made while playing a playlist goes right after its
 * video). Later siblings shift down by one. A row inside a linked folder is
 * owned by that folder's rescans, so the capture goes after the linked folder
 * itself instead. Falls back to appending at the top level.
 */
export function insertRecordingAfter(playlistId: number, afterRecordingId: number, recordingId: number): void {
  if (!getRecordingById(recordingId)) throw new Error(`Recording ${recordingId} not found`)
  type Row = { id: number; parent_group_id: number | null; position: number; kind: string }
  const db = getDb()
  let anchor = db
    .prepare(
      "SELECT id, parent_group_id, position, kind FROM playlist_items WHERE playlist_id = ? AND kind = 'recording' AND recording_id = ? ORDER BY position LIMIT 1"
    )
    .get(playlistId, afterRecordingId) as Row | undefined
  if (anchor && anchor.parent_group_id !== null) {
    const parent = db.prepare('SELECT id, parent_group_id, position, kind FROM playlist_items WHERE id = ?').get(anchor.parent_group_id) as Row | undefined
    if (parent?.kind === 'linked_folder') anchor = parent
  }
  if (!anchor) {
    addRecordingToPlaylist(playlistId, recordingId, null)
    return
  }
  // Shift and insert commit together, so a failed insert leaves no position gap (E-64).
  db.transaction(() => {
    if (anchor.parent_group_id === null) {
      db.prepare('UPDATE playlist_items SET position = position + 1 WHERE playlist_id = ? AND parent_group_id IS NULL AND position > ?').run(playlistId, anchor.position)
    } else {
      db.prepare('UPDATE playlist_items SET position = position + 1 WHERE playlist_id = ? AND parent_group_id = ? AND position > ?').run(
        playlistId,
        anchor.parent_group_id,
        anchor.position
      )
    }
    // `added_at` marks it NEW in the tree -- it was added for the user, not by them.
    db.prepare('INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id, added_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      playlistId,
      anchor.parent_group_id,
      anchor.position + 1,
      'recording',
      recordingId,
      new Date().toISOString()
    )
  })
}

export function addGroup(playlistId: number, parentGroupId: number | null, name: string): PlaylistItemNode {
  const position = nextPosition(playlistId, parentGroupId)
  const info = getDb()
    .prepare('INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name) VALUES (?, ?, ?, ?, ?)')
    .run(playlistId, parentGroupId, position, 'group', name)
  return {
    id: Number(info.lastInsertRowid),
    kind: 'group',
    position,
    recording: null,
    name,
    folderPath: null,
    linkedAt: null,
    missing: false,
    children: [],
    addedAt: null
  }
}

export function renameItem(itemId: number, name: string): void {
  getDb().prepare('UPDATE playlist_items SET name = ? WHERE id = ?').run(name, itemId)
}

export function removeItem(itemId: number): void {
  getDb().prepare('DELETE FROM playlist_items WHERE id = ?').run(itemId)
}

export function moveItem(itemId: number, direction: 'up' | 'down'): void {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item) return

  const siblings = (
    item.parent_group_id === null
      ? getDb()
          .prepare(
            'SELECT id, position FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS NULL ORDER BY position'
          )
          .all(item.playlist_id)
      : getDb()
          .prepare(
            'SELECT id, position FROM playlist_items WHERE playlist_id = ? AND parent_group_id = ? ORDER BY position'
          )
          .all(item.playlist_id, item.parent_group_id)
  ) as { id: number; position: number }[]

  const index = siblings.findIndex((s) => s.id === itemId)
  const swapIndex = direction === 'up' ? index - 1 : index + 1
  if (index === -1 || swapIndex < 0 || swapIndex >= siblings.length) return

  const a = siblings[index]
  const b = siblings[swapIndex]
  const update = getDb().prepare('UPDATE playlist_items SET position = ? WHERE id = ?')
  getDb().transaction(() => {
    update.run(b.position, a.id)
    update.run(a.position, b.id)
  })
}

export function moveItemToGroup(itemId: number, newParentGroupId: number): void {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item) return
  if (newParentGroupId === item.parent_group_id) return

  const group = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(newParentGroupId) as
    | PlaylistItemRow
    | undefined
  if (!group || group.kind !== 'group' || group.playlist_id !== item.playlist_id) return
  // A group can't go inside itself or one of its own descendants (A-19/E-23).
  const parentOf = (id: number): number | null => {
    const row = getDb().prepare('SELECT parent_group_id FROM playlist_items WHERE id = ?').get(id) as { parent_group_id: number | null } | undefined
    return row?.parent_group_id ?? null
  }
  if (wouldCreateCycle(parentOf, itemId, newParentGroupId)) return

  const position = nextPosition(item.playlist_id, newParentGroupId)
  getDb()
    .prepare('UPDATE playlist_items SET parent_group_id = ?, position = ? WHERE id = ?')
    .run(newParentGroupId, position, itemId)
}

/**
 * Walks a folder's video/image files and mirrors it under the given parent
 * playlist item: existing children (matched by recording file path, or by
 * subfolder path for nested linked folders) are reused, so re-running this
 * on a rescan only adds what's new.
 *
 * `isRescan` marks newly-inserted rows with `added_at` (backing the "NEW"
 * badge) when this walk was triggered by rescanning an already-linked
 * folder -- never during the initial `addLinkedFolder` call, even though
 * that walk also recurses into subfolders. The flag is passed through
 * unchanged to every recursive call so the whole walk agrees.
 */
async function syncFolderChildren(
  playlistId: number,
  parentItemId: number,
  folderPath: string,
  isRescan: boolean
): Promise<LinkedFolderScanResult> {
  const skipped: string[] = []
  const addedAt = isRescan ? new Date().toISOString() : null

  let entries: Dirent[]
  try {
    entries = await readdir(folderPath, { withFileTypes: true })
  } catch (err) {
    return { added: 0, skipped: [`${folderPath}: ${(err as Error).message}`] }
  }

  type Planned =
    | { type: 'dir'; name: string; fullPath: string }
    | { type: 'file'; name: string; fullPath: string; kind: 'video' | 'image'; probed: ProbeAndThumbnailResult | null }
  const planned: Planned[] = []

  // Probe first (slow, async, no DB writes), so the write below is one short transaction.
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(folderPath, entry.name)
    if (entry.isDirectory()) {
      planned.push({ type: 'dir', name: entry.name, fullPath })
      continue
    }
    if (!entry.isFile()) continue
    const kind = classify(extname(entry.name))
    if (kind === 'other') continue
    try {
      const probed = getRecordingByPath(fullPath) ? null : await probeAndThumbnail(fullPath, kind)
      planned.push({ type: 'file', name: entry.name, fullPath, kind, probed })
    } catch (err) {
      skipped.push(`${fullPath}: ${(err as Error).message}`)
    }
  }

  // One transaction, one persist for this folder level. Children are re-read
  // inside it, so a scan that finished meanwhile is never duplicated (A-50).
  const subfolders: { id: number; fullPath: string }[] = []
  const added = getDb().transaction(() => {
    let count = 0
    const existingChildren = getDb()
      .prepare('SELECT * FROM playlist_items WHERE parent_group_id = ?')
      .all(parentItemId) as PlaylistItemRow[]
    const existingByRecordingId = new Set<number>()
    const existingFolderByPath = new Map<string, number>()
    for (const child of existingChildren) {
      if (child.kind === 'recording' && child.recording_id !== null) existingByRecordingId.add(child.recording_id)
      if (child.kind === 'linked_folder' && child.folder_path !== null) existingFolderByPath.set(pathKey(child.folder_path), child.id)
    }

    for (const item of planned) {
      if (item.type === 'dir') {
        let childItemId = existingFolderByPath.get(pathKey(item.fullPath))
        if (childItemId === undefined) {
          const position = nextPosition(playlistId, parentItemId)
          const info = getDb()
            .prepare(
              'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name, folder_path, linked_at, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            )
            .run(playlistId, parentItemId, position, 'linked_folder', item.name, item.fullPath, new Date().toISOString(), addedAt)
          childItemId = Number(info.lastInsertRowid)
          count++
        }
        subfolders.push({ id: childItemId, fullPath: item.fullPath })
        continue
      }
      try {
        const existing = getRecordingByPath(item.fullPath)
        const recording =
          existing ?? (item.probed ? insertRecordingIfMissing(item.fullPath, item.name, item.kind, item.probed) : null)
        if (!recording) {
          // Row vanished between probe and write; picked up on the next rescan.
          skipped.push(`${item.fullPath}: recording went missing during scan`)
          continue
        }
        if (!existingByRecordingId.has(recording.id)) {
          const position = nextPosition(playlistId, parentItemId)
          getDb()
            .prepare(
              'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id, added_at) VALUES (?, ?, ?, ?, ?, ?)'
            )
            .run(playlistId, parentItemId, position, 'recording', recording.id, addedAt)
          existingByRecordingId.add(recording.id)
          count++
        }
      } catch (err) {
        skipped.push(`${item.fullPath}: ${(err as Error).message}`)
      }
    }
    return count
  })

  let total = added
  for (const sub of subfolders) {
    const res = await syncFolderChildren(playlistId, sub.id, sub.fullPath, isRescan)
    total += res.added
    skipped.push(...res.skipped)
  }
  return { added: total, skipped }
}

/** A linked folder's root path as the OS spells it (case, junctions), so case variants compare equal (E-33). */
function canonicalFolder(p: string): string {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}

export async function addLinkedFolder(
  playlistId: number,
  parentGroupId: number | null,
  folderPath: string
): Promise<LinkedFolderScanResult> {
  folderPath = canonicalFolder(folderPath)
  const position = nextPosition(playlistId, parentGroupId)
  const info = getDb()
    .prepare(
      'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name, folder_path, linked_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(playlistId, parentGroupId, position, 'linked_folder', basename(folderPath), folderPath, new Date().toISOString())
  const itemId = Number(info.lastInsertRowid)

  // Never a rescan -- the initial link never marks its (possibly nested)
  // discoveries as "NEW".
  const result = await syncFolderChildren(playlistId, itemId, folderPath, false)
  getDb().prepare('UPDATE playlist_items SET linked_at = ? WHERE id = ?').run(new Date().toISOString(), itemId)
  return result
}

/**
 * Points an existing `linked_folder` item at a new path (the folder it used
 * to point at having moved or become unreachable, per the Relink dialog) and
 * immediately rescans it, so the UI's "missing" badge clears in one step.
 */
export async function relinkFolder(itemId: number, newFolderPath: string): Promise<LinkedFolderScanResult> {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item || item.kind !== 'linked_folder') {
    throw new Error(`Playlist item ${itemId} is not a linked folder`)
  }
  if (!existsSync(newFolderPath)) throw new Error('That folder does not exist.')
  newFolderPath = canonicalFolder(newFolderPath)
  // Nested linked sub-folders keep their place under the new root, so the rescan matches them
  // instead of creating duplicates of every one (E-24).
  const oldPath = item.folder_path
  getDb().transaction(() => {
    getDb().prepare('UPDATE playlist_items SET folder_path = ? WHERE id = ?').run(newFolderPath, itemId)
    if (!oldPath) return
    const descendants = getDb()
      .prepare("SELECT id, folder_path FROM playlist_items WHERE playlist_id = ? AND kind = 'linked_folder' AND folder_path IS NOT NULL AND id <> ?")
      .all(item.playlist_id, itemId) as { id: number; folder_path: string }[]
    for (const d of descendants) {
      const moved = rewritePathPrefix(d.folder_path, oldPath, newFolderPath)
      if (moved !== null && moved !== d.folder_path) getDb().prepare('UPDATE playlist_items SET folder_path = ? WHERE id = ?').run(moved, d.id)
    }
  })
  return rescanLinkedFolder(itemId)
}

// One rescan at a time per linked folder item (A-50). Same path in flight: share
// its promise. A different path (relink) waits for the running scan to finish.
const rescans = new Map<number, { path: string; promise: Promise<LinkedFolderScanResult> }>()

export function rescanLinkedFolder(itemId: number): Promise<LinkedFolderScanResult> {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item || item.kind !== 'linked_folder' || !item.folder_path) {
    return Promise.reject(new Error(`Playlist item ${itemId} is not a linked folder`))
  }
  const path = item.folder_path
  const current = rescans.get(itemId)
  if (current && pathKey(current.path) === pathKey(path)) return current.promise

  const previous = current ? current.promise.catch(() => undefined) : Promise.resolve()
  const promise: Promise<LinkedFolderScanResult> = previous
    .then(() => runRescan(itemId))
    .finally(() => {
      if (rescans.get(itemId)?.promise === promise) rescans.delete(itemId)
    })
  rescans.set(itemId, { path, promise })
  return promise
}

async function runRescan(itemId: number): Promise<LinkedFolderScanResult> {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item || item.kind !== 'linked_folder' || !item.folder_path) {
    throw new Error(`Playlist item ${itemId} is not a linked folder`)
  }
  const result = await syncFolderChildren(item.playlist_id, itemId, item.folder_path, true)
  getDb().prepare('UPDATE playlist_items SET linked_at = ? WHERE id = ?').run(new Date().toISOString(), itemId)
  return result
}

/**
 * Read-only recursive media/dedup count for the "New playlist from
 * folder…" preview dialog -- never probes, thumbnails, or writes to the DB,
 * just counts what `syncFolderChildren` would eventually see.
 */
export async function previewFolder(folderPath: string): Promise<FolderPreviewResult> {
  let mediaCount = 0
  let alreadyInLibraryCount = 0
  let videoCount = 0
  let pictureCount = 0
  const patientIds = new Set<string>()

  // Asynchronous and bounded, so a huge or slow folder cannot freeze the app (A-39).
  await walkFiles(folderPath, ({ path: fullPath, dir, name }) => {
    const kind = classify(extname(name))
    if (kind === 'other') return
    mediaCount++
    if (kind === 'video') videoCount++
    else pictureCount++
    // A patient is named by the nearest patient-style folder (id_code_NAME, dated or not) on the way down.
    const rel = relative(folderPath, dir)
    for (const seg of [basename(folderPath), ...(rel ? rel.split(/[\\/]/) : [])].reverse()) {
      const parsed = parsePatientFolder(seg)
      if (parsed) {
        patientIds.add(parsed.patientId)
        break
      }
    }
    if (getRecordingByPath(fullPath)) alreadyInLibraryCount++
  })

  return { mediaCount, alreadyInLibraryCount, videoCount, pictureCount, patientCount: patientIds.size }
}

/** Clears the one-time "NEW" badge on every item in this playlist, after the user has viewed it once (called from `selectPlaylist`, never from a rescan). */
export function clearNewBadges(playlistId: number): void {
  getDb()
    .prepare('UPDATE playlist_items SET added_at = NULL WHERE playlist_id = ? AND added_at IS NOT NULL')
    .run(playlistId)
}

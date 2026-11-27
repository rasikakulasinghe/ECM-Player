import { existsSync, readdirSync, type Dirent } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { ensureRecordingForFile, getRecordingById, toRecording, type RecordingRow } from './recordings'
import type {
  LinkedFolderScanResult,
  PlaylistDetail,
  PlaylistItemKind,
  PlaylistItemNode,
  PlaylistSummary
} from '@shared/types'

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
    .all() as { id: number; name: string; item_count: number; total_duration: number }[]

  return rows.map((r) => ({ id: r.id, name: r.name, itemCount: r.item_count, totalDuration: r.total_duration }))
}

export function createPlaylist(name: string): PlaylistSummary {
  const info = getDb()
    .prepare('INSERT INTO playlists (name, created_at) VALUES (?, ?)')
    .run(name, new Date().toISOString())
  return { id: Number(info.lastInsertRowid), name, itemCount: 0, totalDuration: 0 }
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
      children: []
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
    children
  }
}

function buildTree(items: PlaylistItemRow[], recordingsById: Map<number, RecordingRow>, parentId: number | null): PlaylistItemNode[] {
  return items
    .filter((i) => i.parent_group_id === parentId)
    .sort((a, b) => a.position - b.position)
    .map((row) => itemNode(row, recordingsById, buildTree(items, recordingsById, row.id)))
}

export function getPlaylistTree(playlistId: number): PlaylistDetail {
  const playlist = getDb().prepare('SELECT id, name FROM playlists WHERE id = ?').get(playlistId) as
    | { id: number; name: string }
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

  return { id: playlist.id, name: playlist.name, itemCount, totalDuration, items: tree }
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
    children: []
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
  update.run(b.position, a.id)
  update.run(a.position, b.id)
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
 */
async function syncFolderChildren(playlistId: number, parentItemId: number, folderPath: string): Promise<LinkedFolderScanResult> {
  let added = 0
  const skipped: string[] = []

  let entries: Dirent[]
  try {
    entries = readdirSync(folderPath, { withFileTypes: true })
  } catch (err) {
    return { added: 0, skipped: [`${folderPath}: ${(err as Error).message}`] }
  }

  const existingChildren = getDb()
    .prepare('SELECT * FROM playlist_items WHERE parent_group_id = ?')
    .all(parentItemId) as PlaylistItemRow[]
  const existingByRecordingId = new Map<number, number>()
  for (const child of existingChildren) {
    if (child.kind === 'recording' && child.recording_id !== null) existingByRecordingId.set(child.recording_id, child.id)
  }
  const existingFolderByPath = new Map<string, number>()
  for (const child of existingChildren) {
    if (child.kind === 'linked_folder' && child.folder_path !== null) existingFolderByPath.set(child.folder_path, child.id)
  }

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(folderPath, entry.name)

    if (entry.isDirectory()) {
      let childItemId = existingFolderByPath.get(fullPath)
      if (childItemId === undefined) {
        const position = nextPosition(playlistId, parentItemId)
        const info = getDb()
          .prepare(
            'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name, folder_path, linked_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(playlistId, parentItemId, position, 'linked_folder', entry.name, fullPath, new Date().toISOString())
        childItemId = Number(info.lastInsertRowid)
        added++
      }
      const sub = await syncFolderChildren(playlistId, childItemId, fullPath)
      added += sub.added
      skipped.push(...sub.skipped)
      continue
    }

    if (!entry.isFile()) continue
    const kind = classify(extname(entry.name))
    if (kind === 'other') continue

    try {
      const recording = await ensureRecordingForFile(fullPath, entry.name, kind)
      if (!existingByRecordingId.has(recording.id)) {
        const position = nextPosition(playlistId, parentItemId)
        getDb()
          .prepare(
            'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id) VALUES (?, ?, ?, ?, ?)'
          )
          .run(playlistId, parentItemId, position, 'recording', recording.id)
        added++
      }
    } catch (err) {
      skipped.push(`${fullPath}: ${(err as Error).message}`)
    }
  }

  return { added, skipped }
}

export async function addLinkedFolder(
  playlistId: number,
  parentGroupId: number | null,
  folderPath: string
): Promise<LinkedFolderScanResult> {
  const position = nextPosition(playlistId, parentGroupId)
  const info = getDb()
    .prepare(
      'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name, folder_path, linked_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(playlistId, parentGroupId, position, 'linked_folder', basename(folderPath), folderPath, new Date().toISOString())
  const itemId = Number(info.lastInsertRowid)

  const result = await syncFolderChildren(playlistId, itemId, folderPath)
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
  getDb().prepare('UPDATE playlist_items SET folder_path = ? WHERE id = ?').run(newFolderPath, itemId)
  return rescanLinkedFolder(itemId)
}

export async function rescanLinkedFolder(itemId: number): Promise<LinkedFolderScanResult> {
  const item = getDb().prepare('SELECT * FROM playlist_items WHERE id = ?').get(itemId) as
    | PlaylistItemRow
    | undefined
  if (!item || item.kind !== 'linked_folder' || !item.folder_path) {
    throw new Error(`Playlist item ${itemId} is not a linked folder`)
  }
  const result = await syncFolderChildren(item.playlist_id, itemId, item.folder_path)
  getDb().prepare('UPDATE playlist_items SET linked_at = ? WHERE id = ?').run(new Date().toISOString(), itemId)
  return result
}

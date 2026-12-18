import type { Db } from './dbWrap'
import { rewritePathPrefix } from './playlistTree'

// Electron-free playlist row writes, so they can be unit-tested against sql.js (T1, T2).

type ItemRow = { id: number; parent_group_id: number | null; position: number; kind: string; playlist_id: number; folder_path: string | null }

/** The position after the last item under `parentGroupId` (top level when null). */
export function nextPosition(db: Db, playlistId: number, parentGroupId: number | null): number {
  const rows = (
    parentGroupId === null
      ? db.prepare('SELECT position FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS NULL').all(playlistId)
      : db.prepare('SELECT position FROM playlist_items WHERE playlist_id = ? AND parent_group_id = ?').all(playlistId, parentGroupId)
  ) as { position: number }[]
  return rows.reduce((max, r) => Math.max(max, r.position), -1) + 1
}

const itemById = (db: Db, id: number): ItemRow | undefined =>
  db.prepare('SELECT id, parent_group_id, position, kind, playlist_id, folder_path FROM playlist_items WHERE id = ?').get(id) as ItemRow | undefined

/**
 * Inserts `recordingId` right after the first playlist row for `afterRecordingId` (guide §5: a capture made
 * while playing a playlist goes right after its video); later siblings shift down by one. A row inside a
 * linked folder -- at any depth -- is owned by that folder's rescans, so the capture goes after the
 * outermost linked folder instead (F2). Falls back to appending at the top level.
 */
export function insertRecordingAfterRows(db: Db, playlistId: number, afterRecordingId: number, recordingId: number): void {
  let anchor = db
    .prepare(
      "SELECT id, parent_group_id, position, kind, playlist_id, folder_path FROM playlist_items WHERE playlist_id = ? AND kind = 'recording' AND recording_id = ? ORDER BY position LIMIT 1"
    )
    .get(playlistId, afterRecordingId) as ItemRow | undefined
  // Climb to the outermost linked folder above the row (a broken, looping chain stops the climb).
  const seen = new Set<number>()
  for (let cursor = anchor; cursor && cursor.parent_group_id !== null && !seen.has(cursor.id); ) {
    seen.add(cursor.id)
    const parent = itemById(db, cursor.parent_group_id)
    if (!parent) break
    if (parent.kind === 'linked_folder') anchor = parent
    cursor = parent
  }
  db.transaction(() => {
    if (!anchor) {
      db.prepare('INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id) VALUES (?, NULL, ?, ?, ?)').run(
        playlistId,
        nextPosition(db, playlistId, null),
        'recording',
        recordingId
      )
      return
    }
    // Shift and insert commit together, so a failed insert leaves no position gap (E-64).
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

/**
 * Points linked folder `itemId` at `newFolderPath`. Its nested linked sub-folders keep their place under the
 * new root, so the rescan matches them instead of duplicating them (E-24). Only rows reachable from this
 * folder through `parent_group_id` are rewritten -- never a sibling link that happens to sit under the old
 * path (D5).
 */
export function relinkFolderRows(db: Db, itemId: number, newFolderPath: string): void {
  const item = itemById(db, itemId)
  if (!item || item.kind !== 'linked_folder') throw new Error(`Playlist item ${itemId} is not a linked folder`)
  const oldPath = item.folder_path
  db.transaction(() => {
    db.prepare('UPDATE playlist_items SET folder_path = ? WHERE id = ?').run(newFolderPath, itemId)
    if (!oldPath) return
    const children = db.prepare('SELECT id, kind, folder_path FROM playlist_items WHERE parent_group_id = ?')
    const update = db.prepare('UPDATE playlist_items SET folder_path = ? WHERE id = ?')
    const seen = new Set<number>([itemId])
    const queue = [itemId]
    while (queue.length) {
      const parent = queue.shift()!
      for (const child of children.all(parent) as { id: number; kind: string; folder_path: string | null }[]) {
        if (seen.has(child.id)) continue
        seen.add(child.id)
        queue.push(child.id)
        if (child.kind !== 'linked_folder' || !child.folder_path) continue
        const moved = rewritePathPrefix(child.folder_path, oldPath, newFolderPath)
        if (moved !== null && moved !== child.folder_path) update.run(moved, child.id)
      }
    }
  })
}

/** Groups rows by parent once (F13: the tree builder used to re-filter the whole list for every node). */
export function childrenByParent<T extends { parent_group_id: number | null; position: number }>(rows: readonly T[]): Map<number | null, T[]> {
  const out = new Map<number | null, T[]>()
  for (const row of rows) {
    const list = out.get(row.parent_group_id)
    if (list) list.push(row)
    else out.set(row.parent_group_id, [row])
  }
  for (const list of out.values()) list.sort((a, b) => a.position - b.position)
  return out
}

export type PlannedFolderEntry =
  | { type: 'dir'; name: string; fullPath: string }
  | { type: 'file'; name: string; fullPath: string }

/**
 * One folder level of a linked-folder sync, in one transaction: adds a row for each new subfolder and each
 * file not already a child of `parentItemId` (matched by recording id, or by `pathKey` of a subfolder path),
 * so re-running it on a rescan only adds what's new. `addedAt` (set only on a rescan) marks new rows NEW.
 * `recordingFor` finds or inserts the file's recording row (null: skipped). Returns what it did.
 */
export function writeFolderLevel(
  db: Db,
  args: {
    playlistId: number
    parentItemId: number
    planned: readonly PlannedFolderEntry[]
    addedAt: string | null
    keyOf: (path: string) => string
    recordingFor: (entry: PlannedFolderEntry & { type: 'file' }) => { id: number } | null
  }
): { added: number; subfolders: { id: number; fullPath: string }[]; skipped: string[] } {
  const { playlistId, parentItemId, planned, addedAt, keyOf, recordingFor } = args
  const subfolders: { id: number; fullPath: string }[] = []
  const skipped: string[] = []
  // Children are re-read inside the transaction, so a scan that finished meanwhile is never duplicated (A-50).
  const added = db.transaction(() => {
    let count = 0
    const existingChildren = db.prepare('SELECT kind, recording_id, folder_path, id FROM playlist_items WHERE parent_group_id = ?').all(parentItemId) as {
      id: number
      kind: string
      recording_id: number | null
      folder_path: string | null
    }[]
    const existingByRecordingId = new Set<number>()
    const existingFolderByPath = new Map<string, number>()
    for (const child of existingChildren) {
      if (child.kind === 'recording' && child.recording_id !== null) existingByRecordingId.add(child.recording_id)
      if (child.kind === 'linked_folder' && child.folder_path !== null) existingFolderByPath.set(keyOf(child.folder_path), child.id)
    }
    for (const entry of planned) {
      if (entry.type === 'dir') {
        let childItemId = existingFolderByPath.get(keyOf(entry.fullPath))
        if (childItemId === undefined) {
          const info = db
            .prepare(
              'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, name, folder_path, linked_at, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            )
            .run(playlistId, parentItemId, nextPosition(db, playlistId, parentItemId), 'linked_folder', entry.name, entry.fullPath, new Date().toISOString(), addedAt)
          childItemId = Number(info.lastInsertRowid)
          existingFolderByPath.set(keyOf(entry.fullPath), childItemId)
          count++
        }
        subfolders.push({ id: childItemId, fullPath: entry.fullPath })
        continue
      }
      try {
        const recording = recordingFor(entry)
        if (!recording) {
          // Row vanished between probe and write; picked up on the next rescan.
          skipped.push(`${entry.fullPath}: recording went missing during scan`)
          continue
        }
        if (!existingByRecordingId.has(recording.id)) {
          db.prepare('INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id, added_at) VALUES (?, ?, ?, ?, ?, ?)').run(
            playlistId,
            parentItemId,
            nextPosition(db, playlistId, parentItemId),
            'recording',
            recording.id,
            addedAt
          )
          existingByRecordingId.add(recording.id)
          count++
        }
      } catch (err) {
        skipped.push(`${entry.fullPath}: ${(err as Error).message}`)
      }
    }
    return count
  })
  return { added, subfolders, skipped }
}

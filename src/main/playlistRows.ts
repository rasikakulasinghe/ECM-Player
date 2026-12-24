import { posix, win32 } from 'node:path'
import type { PlaylistItemNode } from '@shared/types'
import { linkFailed, type LinkResult } from '@shared/linkResult'
import type { Db } from './dbWrap'
import { rewritePathPrefix, wouldCreateCycle } from './playlistTree'

// Electron-free playlist row writes, so they can be unit-tested against sql.js (T1, T2).

type ItemRow = { id: number; parent_group_id: number | null; position: number; kind: string; playlist_id: number; folder_path: string | null }

/** The position after the last item under `parentGroupId` (top level when null). */
export function nextPosition(db: Db, playlistId: number, parentGroupId: number | null): number {
  const row = db.prepare('SELECT MAX(position) AS last FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ?').get(playlistId, parentGroupId) as { last: number | null }
  return (row.last ?? -1) + 1
}

const itemById = (db: Db, id: number): ItemRow | undefined =>
  db.prepare('SELECT id, parent_group_id, position, kind, playlist_id, folder_path FROM playlist_items WHERE id = ?').get(id) as ItemRow | undefined

/** The playlist's rows of one recording, in the order the tree shows them. */
function rowsOfRecording(db: Db, playlistId: number, recordingId: number): ItemRow[] {
  const all = db.prepare('SELECT id, parent_group_id, position, kind, playlist_id, folder_path, recording_id FROM playlist_items WHERE playlist_id = ?').all(playlistId) as (ItemRow & {
    recording_id: number | null
  })[]
  const byParent = childrenByParent(all)
  const out: ItemRow[] = []
  const walk = (parentId: number | null): void => {
    for (const row of byParent.get(parentId) ?? []) {
      if (row.kind === 'recording' && row.recording_id === recordingId) out.push(row)
      walk(row.id)
    }
  }
  walk(null)
  return out
}

/**
 * Inserts `recordingId` right after the row for `afterRecordingId` that is playing (guide §5: a capture made
 * while playing a playlist goes right after its video); later siblings shift down by one. `occurrence` says
 * which one when the playlist holds it more than once: 0 is the first in tree order, as in the Play all
 * queue (N25). A row inside a linked folder -- at any depth -- is owned by that folder's rescans, so the capture
 * goes after the outermost linked folder instead (F2). Falls back to appending at the top level.
 */
export function insertRecordingAfterRows(db: Db, playlistId: number, afterRecordingId: number, recordingId: number, occurrence = 0): void {
  const places = rowsOfRecording(db, playlistId, afterRecordingId)
  let anchor: ItemRow | undefined = places[occurrence] ?? places[0]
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

/** Every playlist with its count and running time, both without the hidden recordings (missingFiles.ts). */
export function playlistSummaryRows(db: Db, hidden: ReadonlySet<number>): { id: number; name: string; created_at: string; item_count: number; total_duration: number }[] {
  return db
    .prepare(
      `SELECT pl.id, pl.name, pl.created_at,
              COUNT(r.id) AS item_count,
              COALESCE(SUM(r.duration), 0) AS total_duration
       FROM playlists pl
       LEFT JOIN playlist_items pi ON pi.playlist_id = pl.id AND pi.kind = 'recording'
       LEFT JOIN recordings r ON r.id = pi.recording_id AND r.id NOT IN (${[...hidden].map(Number).join(',')})
       GROUP BY pl.id
       ORDER BY pl.created_at`
    )
    .all() as { id: number; name: string; created_at: string; item_count: number; total_duration: number }[]
}

/** A playlist's rows without those of hidden recordings; with `includeHidden`, all of them (an Undo snapshot). */
export function playlistItemRows<T extends { recording_id: number | null }>(db: Db, playlistId: number, hidden: ReadonlySet<number>, includeHidden = false): T[] {
  const rows = db.prepare('SELECT * FROM playlist_items WHERE playlist_id = ?').all(playlistId) as T[]
  return includeHidden ? rows : rows.filter((row) => row.recording_id === null || !hidden.has(row.recording_id))
}

/** Swaps an item with the next one up or down that shows; the hidden rows between them keep their places. */
export function moveItemRow(db: Db, itemId: number, direction: 'up' | 'down', hidden: ReadonlySet<number>): void {
  const item = itemById(db, itemId)
  if (!item) return
  const siblings = (
    db
      .prepare('SELECT id, position, recording_id FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? ORDER BY position')
      .all(item.playlist_id, item.parent_group_id) as { id: number; position: number; recording_id: number | null }[]
  ).filter((s) => s.id === itemId || s.recording_id === null || !hidden.has(s.recording_id))
  const index = siblings.findIndex((s) => s.id === itemId)
  const a = siblings[index]
  const b = siblings[direction === 'up' ? index - 1 : index + 1]
  if (!a || !b) return
  const update = db.prepare('UPDATE playlist_items SET position = ? WHERE id = ?')
  db.transaction(() => {
    update.run(b.position, a.id)
    update.run(a.position, b.id)
  })
}

/**
 * Moves an item into a group, or (null) to the playlist's top level (F87): to the end, or with `beforeId` in front
 * of that item (null: behind all of them), also within its own group (N109). Does nothing for a file
 * inside a linked folder, which follows the folder (guide §11), for a target that is not a group of the same
 * playlist, and for a group into itself or one inside it (A-19, E-23).
 */
export function moveItemToGroupRow(db: Db, itemId: number, groupId: number | null, beforeId?: number | null): void {
  const item = itemById(db, itemId)
  if (!item || (beforeId === undefined && groupId === item.parent_group_id)) return
  if (item.parent_group_id !== null && itemById(db, item.parent_group_id)?.kind === 'linked_folder') return
  if (groupId !== null) {
    const group = itemById(db, groupId)
    if (!group || group.kind !== 'group' || group.playlist_id !== item.playlist_id) return
    if (wouldCreateCycle((id) => itemById(db, id)?.parent_group_id ?? null, itemId, groupId)) return
  }
  // All rows, hidden ones too: they keep their places among the others.
  const siblings = db
    .prepare('SELECT id, position FROM playlist_items WHERE playlist_id = ? AND parent_group_id IS ? AND id <> ? ORDER BY position, id')
    .all(item.playlist_id, groupId, itemId) as { id: number; position: number }[]
  const before = siblings.findIndex((s) => s.id === beforeId)
  const at = before === -1 ? siblings.length : before
  const place = db.prepare('UPDATE playlist_items SET position = ? WHERE id = ?')
  db.transaction(() => {
    siblings.forEach((s, i) => {
      const position = i < at ? i : i + 1
      if (s.position !== position) place.run(position, s.id)
    })
    db.prepare('UPDATE playlist_items SET parent_group_id = ?, position = ? WHERE id = ?').run(groupId, at, itemId)
  })
}

/** Runs the first scan of a folder just linked as `itemId`. One that failed leaves no row behind, or a retry would link it twice (N113). */
export async function keepIfLinked<T extends LinkResult>(db: Db, itemId: number, scan: () => Promise<T>): Promise<T> {
  let linked = false
  try {
    const result = await scan()
    linked = !linkFailed(result)
    return result
  } finally {
    if (!linked) db.prepare('DELETE FROM playlist_items WHERE id = ?').run(itemId)
  }
}

const ITEM_KINDS: readonly unknown[] = ['recording', 'group', 'linked_folder']

function isSnapshotItem(value: unknown): value is PlaylistItemNode {
  if (!value || typeof value !== 'object') return false
  const { kind, position, recording, name, folderPath, linkedAt, addedAt, children } = value as Record<string, unknown>
  if (!ITEM_KINDS.includes(kind) || !Number.isInteger(position)) return false
  if (![name, folderPath, linkedAt, addedAt].every((text) => text === null || typeof text === 'string')) return false
  if (recording !== null) {
    if (!recording || typeof recording !== 'object') return false
    const { id, fileName } = recording as Record<string, unknown>
    if (!Number.isInteger(id) || typeof fileName !== 'string') return false
  }
  return Array.isArray(children) && children.every(isSnapshotItem)
}

/** Throws unless `items` is what a playlist snapshot holds: it comes back from the renderer. */
export function assertSnapshotItems(items: unknown): asserts items is PlaylistItemNode[] {
  if (!Array.isArray(items) || !items.every(isSnapshotItem)) throw new Error('Invalid playlist items.')
}

/**
 * Undo: writes a snapshot's items back as rows, all or none. The given items go to the end of `parentGroupId`
 * (top level when null) in snapshot order; everything below them is as it was, positions and dates included.
 * It never looks on disk, so a linked folder that is gone and its missing recordings return too. Returns a
 * line for each recording that is no longer in the library; those are left out.
 */
export function restoreItemRows(db: Db, playlistId: number, parentGroupId: number | null, items: readonly PlaylistItemNode[]): string[] {
  if (!db.prepare('SELECT 1 FROM playlists WHERE id = ?').get(playlistId)) throw new Error('That playlist no longer exists.')
  if (parentGroupId !== null) {
    const parent = itemById(db, parentGroupId)
    if (!parent || parent.playlist_id !== playlistId || parent.kind === 'recording') throw new Error('The group it was in is no longer in the playlist.')
  }
  const failures: string[] = []
  const inLibrary = db.prepare('SELECT 1 FROM recordings WHERE id = ?')
  const insert = db.prepare(
    'INSERT INTO playlist_items (playlist_id, parent_group_id, position, kind, recording_id, name, folder_path, linked_at, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
  const byPosition = (nodes: readonly PlaylistItemNode[]): PlaylistItemNode[] => [...nodes].sort((a, b) => a.position - b.position)
  const write = (node: PlaylistItemNode, parentId: number | null, position: number): void => {
    if (node.kind === 'recording') {
      if (!node.recording || !inLibrary.get(node.recording.id)) {
        failures.push(node.recording ? `${node.recording.fileName}: no longer in the library` : 'a recording that is no longer in the library')
        return
      }
      insert.run(playlistId, parentId, position, node.kind, node.recording.id, null, null, null, node.addedAt)
      return
    }
    const id = Number(insert.run(playlistId, parentId, position, node.kind, null, node.name, node.folderPath, node.linkedAt, node.addedAt).lastInsertRowid)
    for (const child of byPosition(node.children)) write(child, id, child.position)
  }
  db.transaction(() => {
    const end = nextPosition(db, playlistId, parentGroupId)
    byPosition(items).forEach((node, i) => write(node, parentGroupId, end + i))
  })
  return failures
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
 * `recordingFor` finds or inserts the file's recording row (null: skipped). Returns what it did, or null,
 * having written nothing, when `parentItemId` is gone or was pointed at another folder during the scan (N21).
 */
export function writeFolderLevel(
  db: Db,
  args: {
    playlistId: number
    parentItemId: number
    /** The folder that was listed. */
    folderPath: string
    planned: readonly PlannedFolderEntry[]
    addedAt: string | null
    keyOf: (path: string) => string
    recordingFor: (entry: PlannedFolderEntry & { type: 'file' }) => { id: number } | null
  }
): { added: number; subfolders: { id: number; fullPath: string }[]; skipped: string[] } | null {
  const { playlistId, parentItemId, folderPath, planned, addedAt, keyOf, recordingFor } = args
  const subfolders: { id: number; fullPath: string }[] = []
  const skipped: string[] = []
  // Children are re-read inside the transaction, so a scan that finished meanwhile is never duplicated (A-50).
  const added = db.transaction(() => {
    const parent = itemById(db, parentItemId)
    if (!parent || parent.folder_path === null || keyOf(parent.folder_path) !== keyOf(folderPath)) return null
    let count = 0
    // Once, then counted up: asking for every file made a big folder take minutes (N20).
    let position = nextPosition(db, playlistId, parentItemId)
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
            .run(playlistId, parentItemId, position++, 'linked_folder', entry.name, entry.fullPath, new Date().toISOString(), addedAt)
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
            position++,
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
  return added === null ? null : { added, subfolders, skipped }
}

/** The recordings a playlist holds. By subquery, not one parameter per item: SQLite allows only so many (N20). */
export function playlistRecordingRows<T>(db: Db, playlistId: number): T[] {
  return db.prepare('SELECT * FROM recordings WHERE id IN (SELECT recording_id FROM playlist_items WHERE playlist_id = ?)').all(playlistId) as T[]
}

/**
 * The path and name of a folder being linked. Kept as the user chose it: the real path of a mapped drive is
 * \\server\share, under which none of the library's recordings are stored, so each would be added again (N22).
 */
export function linkedFolderPlace(chosen: string, platform: string = process.platform): { path: string; name: string } {
  const { basename, resolve } = platform === 'win32' ? win32 : posix
  const path = resolve(chosen)
  // A whole drive has no name of its own.
  return { path, name: basename(path) || path }
}

/** Stamps a linked folder as scanned, unless it was pointed at another folder during that scan (N21). */
export function markLinkedFolderScanned(db: Db, itemId: number, folderPath: string, at: string): void {
  db.prepare('UPDATE playlist_items SET linked_at = ? WHERE id = ? AND folder_path = ?').run(at, itemId, folderPath)
}

import { existsSync } from 'node:fs'
import { getDb } from './db'
import { thumbnail } from './ffmpeg'

/**
 * Rebuilds thumbnails whose cached file is gone (an earlier build kept the cache in
 * a folder Chromium wipes at every start). Only recordings whose source file still
 * exists are touched; a failure leaves that row as it was. Returns how many were rebuilt.
 */
export async function repairMissingThumbnails(): Promise<number> {
  const rows = getDb()
    .prepare('SELECT id, file_path, kind, thumb_path FROM recordings WHERE thumb_path IS NOT NULL')
    .all() as { id: number; file_path: string; kind: string; thumb_path: string }[]
  let repaired = 0
  for (const row of rows) {
    if (existsSync(row.thumb_path) || !existsSync(row.file_path)) continue
    try {
      const path = await thumbnail(row.file_path, row.kind === 'image')
      if (path !== row.thumb_path) getDb().prepare('UPDATE recordings SET thumb_path = ? WHERE id = ?').run(path, row.id)
      repaired++
    } catch {
      // Unreadable source -- the placeholder stays.
    }
  }
  return repaired
}

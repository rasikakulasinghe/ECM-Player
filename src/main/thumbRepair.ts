import { existsSync } from 'node:fs'
import { getDb } from './db'
import { thumbnail } from './ffmpeg'
import { repairedPathToStore } from './scanSkip'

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
  // Written in batches: every write saves the whole database file.
  const changed: { id: number; path: string }[] = []
  const save = (): void => {
    if (changed.length === 0) return
    const update = getDb().prepare('UPDATE recordings SET thumb_path = ? WHERE id = ?')
    getDb().transaction(() => {
      for (const c of changed) update.run(c.path, c.id)
    })
    changed.length = 0
  }
  for (const row of rows) {
    if (existsSync(row.thumb_path) || !existsSync(row.file_path)) continue
    try {
      const path = await thumbnail(row.file_path, row.kind === 'image')
      const store = repairedPathToStore(row.thumb_path, path)
      if (store) changed.push({ id: row.id, path: store })
      repaired++
      if (changed.length >= 25) save()
    } catch {
      // Unreadable source -- the placeholder stays.
    }
  }
  save()
  return repaired
}

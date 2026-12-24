import type { Db } from './dbWrap'

/** Changes one note or bookmark, and says so when it is gone: an edit that changed nothing was not saved (N64). */
export function updateNoteRow(db: Db, table: 'marks' | 'video_notes', column: 'note' | 'frame', id: number, value: string | number): void {
  if (!db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)) {
    throw new Error(`This ${table === 'marks' ? 'bookmark' : 'note'} no longer exists.`)
  }
  db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(value, id)
}

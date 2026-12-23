import { ipcMain } from 'electron'
import { getDb } from '../db'
import { assertMarkInput } from '../captureInput'
import { hiddenWork, markHidden } from '../missingFiles'
import type { Mark } from '@shared/types'

interface MarkRow {
  id: number
  kind: 'patient' | 'file'
  ref_id: string
  note: string
  created_at: string
}

function toMark(row: MarkRow): Mark {
  return { id: row.id, kind: row.kind, refId: row.ref_id, note: row.note, createdAt: row.created_at }
}

export function registerMarkHandlers(): void {
  // Bookmarks of missing recordings and patients are left out (guide §1).
  ipcMain.handle('marks:list', (): Mark[] => {
    const hidden = hiddenWork(getDb())
    const rows = getDb().prepare('SELECT * FROM marks ORDER BY created_at DESC').all() as MarkRow[]
    return rows.filter((row) => !markHidden(row, hidden)).map(toMark)
  })

  ipcMain.handle(
    'marks:add',
    (_event, kind: 'patient' | 'file', refId: string, note: string): Mark => {
      assertMarkInput(kind, refId, note)
      const createdAt = new Date().toISOString()
      const info = getDb()
        .prepare('INSERT INTO marks (kind, ref_id, note, created_at) VALUES (?, ?, ?, ?)')
        .run(kind, refId, note, createdAt)
      return { id: Number(info.lastInsertRowid), kind, refId, note, createdAt }
    }
  )

  ipcMain.handle('marks:update', (_event, id: number, note: string): void => {
    getDb().prepare('UPDATE marks SET note = ? WHERE id = ?').run(note, id)
  })

  ipcMain.handle('marks:remove', (_event, id: number): void => {
    getDb().prepare('DELETE FROM marks WHERE id = ?').run(id)
  })
}

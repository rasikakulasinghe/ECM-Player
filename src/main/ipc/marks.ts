import { ipcMain } from 'electron'
import { getDb } from '../db'
import { assertId, assertMarkInput, assertNoteText } from '../captureInput'
import { updateNoteRow } from '../noteEdits'
import { shownMarkRows } from '../missingFiles'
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
    return shownMarkRows<MarkRow>(getDb()).map(toMark)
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
    assertId(id)
    assertNoteText(note)
    updateNoteRow(getDb(), 'marks', 'note', id, note)
  })

  ipcMain.handle('marks:remove', (_event, id: number): void => {
    assertId(id)
    getDb().prepare('DELETE FROM marks WHERE id = ?').run(id)
  })
}

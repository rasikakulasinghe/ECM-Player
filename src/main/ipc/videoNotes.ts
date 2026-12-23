import { ipcMain } from 'electron'
import { getDb } from '../db'
import { assertId, assertNoteText } from '../captureInput'
import { hiddenWork } from '../missingFiles'
import type { VideoNote } from '@shared/types'

interface VideoNoteRow {
  id: number
  recording_id: number
  frame: number
  note: string
  created_at: string
}

function toVideoNote(row: VideoNoteRow): VideoNote {
  return { id: row.id, recordingId: row.recording_id, frame: row.frame, note: row.note, createdAt: row.created_at }
}

export function registerVideoNoteHandlers(): void {
  ipcMain.handle('videoNotes:list', (_event, recordingId: number): VideoNote[] => {
    const rows = getDb()
      .prepare('SELECT * FROM video_notes WHERE recording_id = ? ORDER BY frame')
      .all(recordingId) as VideoNoteRow[]
    return rows.map(toVideoNote)
  })

  ipcMain.handle(
    'videoNotes:add',
    (_event, recordingId: number, frame: number, note: string): VideoNote => {
      assertId(recordingId)
      assertNoteText(note)
      if (!Number.isFinite(frame)) throw new Error('Invalid frame.')
      const at = Math.max(0, Math.round(frame))
      const createdAt = new Date().toISOString()
      const info = getDb()
        .prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)')
        .run(recordingId, at, note, createdAt)
      return { id: Number(info.lastInsertRowid), recordingId, frame: at, note, createdAt }
    }
  )

  ipcMain.handle('videoNotes:update', (_event, id: number, note: string): void => {
    assertId(id)
    assertNoteText(note)
    getDb().prepare('UPDATE video_notes SET note = ? WHERE id = ?').run(note, id)
  })

  // Guide §8 "All videos": every note, for the grouped-by-patient view -- but none of a missing recording (guide §1).
  ipcMain.handle('videoNotes:listAll', (): VideoNote[] => {
    const { recordingIds: hidden } = hiddenWork(getDb())
    const rows = getDb().prepare('SELECT * FROM video_notes ORDER BY recording_id, frame').all() as VideoNoteRow[]
    return rows.filter((row) => !hidden.has(row.recording_id)).map(toVideoNote)
  })

  // Guide §8 "Move a note to the frame on screen now".
  ipcMain.handle('videoNotes:setFrame', (_event, id: number, frame: number): void => {
    if (!Number.isFinite(frame)) throw new Error('Invalid frame.')
    getDb().prepare('UPDATE video_notes SET frame = ? WHERE id = ?').run(Math.max(0, Math.round(frame)), id)
  })

  ipcMain.handle('videoNotes:remove', (_event, id: number): void => {
    getDb().prepare('DELETE FROM video_notes WHERE id = ?').run(id)
  })
}

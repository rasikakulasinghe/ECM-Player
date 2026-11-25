import { ipcMain } from 'electron'
import { getDb } from '../db'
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
      const createdAt = new Date().toISOString()
      const info = getDb()
        .prepare('INSERT INTO video_notes (recording_id, frame, note, created_at) VALUES (?, ?, ?, ?)')
        .run(recordingId, frame, note, createdAt)
      return { id: Number(info.lastInsertRowid), recordingId, frame, note, createdAt }
    }
  )

  ipcMain.handle('videoNotes:update', (_event, id: number, note: string): void => {
    getDb().prepare('UPDATE video_notes SET note = ? WHERE id = ?').run(note, id)
  })

  ipcMain.handle('videoNotes:remove', (_event, id: number): void => {
    getDb().prepare('DELETE FROM video_notes WHERE id = ?').run(id)
  })
}

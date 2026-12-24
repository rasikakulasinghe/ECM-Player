import { ipcMain } from 'electron'
import { getDb } from '../db'
import { assertId, assertNoteText } from '../captureInput'
import { updateNoteRow } from '../noteEdits'
import { shownNoteRows } from '../missingFiles'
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
    updateNoteRow(getDb(), 'video_notes', 'note', id, note)
  })

  // Guide §8 "All videos": every note, for the grouped-by-patient view -- but none of a missing recording (guide §1).
  ipcMain.handle('videoNotes:listAll', (): VideoNote[] => {
    return shownNoteRows<VideoNoteRow>(getDb()).map(toVideoNote)
  })

  // Guide §8 "Move a note to the frame on screen now".
  ipcMain.handle('videoNotes:setFrame', (_event, id: number, frame: number): void => {
    assertId(id)
    if (!Number.isFinite(frame)) throw new Error('Invalid frame.')
    updateNoteRow(getDb(), 'video_notes', 'frame', id, Math.max(0, Math.round(frame)))
  })

  ipcMain.handle('videoNotes:remove', (_event, id: number): void => {
    assertId(id)
    getDb().prepare('DELETE FROM video_notes WHERE id = ?').run(id)
  })
}

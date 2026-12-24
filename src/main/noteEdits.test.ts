import initSqlJs from 'sql.js'
import { expect, it } from 'vitest'
import { wrap } from './dbWrap'
import { updateNoteRow } from './noteEdits'

it('updateNoteRow changes the note, and refuses one that is gone (N64)', async () => {
  const SQL = await initSqlJs()
  const db = wrap(new SQL.Database(), () => undefined)
  db.exec('CREATE TABLE video_notes (id INTEGER PRIMARY KEY, frame INTEGER, note TEXT)')
  db.exec('CREATE TABLE marks (id INTEGER PRIMARY KEY, note TEXT)')
  db.exec("INSERT INTO video_notes VALUES (1, 5, 'a')")
  updateNoteRow(db, 'video_notes', 'note', 1, 'b')
  updateNoteRow(db, 'video_notes', 'frame', 1, 9)
  expect(db.prepare('SELECT * FROM video_notes').all()).toEqual([{ id: 1, frame: 9, note: 'b' }])
  expect(() => updateNoteRow(db, 'video_notes', 'note', 2, 'x')).toThrow('This note no longer exists.')
  expect(() => updateNoteRow(db, 'marks', 'note', 1, 'x')).toThrow('This bookmark no longer exists.')
})

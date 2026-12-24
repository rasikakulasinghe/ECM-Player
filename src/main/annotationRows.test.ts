import initSqlJs from 'sql.js'
import { expect, it } from 'vitest'
import { updateShapesRow } from './annotationRows'
import { createTables, migrate } from './dbSchema'
import { wrap } from './dbWrap'

it('updateShapesRow changes the shapes and the date, never the base, and the view only when given (NT3)', async () => {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  createTables(raw)
  const db = wrap(raw, () => {})
  migrate(raw, db)
  db.prepare("INSERT INTO recordings (id, file_path, file_name, kind) VALUES (1, 'a.png', 'a.png', 'image')").run()
  const view = JSON.stringify({ brightness: 120, contrast: 90 })
  db.prepare("INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at, view_json) VALUES (1, 'base.png', '[]', 't1', 't1', ?)").run(view)
  const row = (): unknown => db.prepare('SELECT base_path, shapes_json, created_at, updated_at, view_json FROM annotations').get()

  updateShapesRow(db, 1, '[1]', undefined, 't2')
  expect(row()).toEqual({ base_path: 'base.png', shapes_json: '[1]', created_at: 't1', updated_at: 't2', view_json: view })
  updateShapesRow(db, 1, '[2]', { brightness: 80, contrast: 100 }, 't3')
  expect(row()).toMatchObject({ base_path: 'base.png', updated_at: 't3', view_json: JSON.stringify({ brightness: 80, contrast: 100 }) })
  updateShapesRow(db, 1, '[2]', null, 't4')
  expect(row()).toMatchObject({ view_json: null })
})

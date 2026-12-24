import { describe, expect, it } from 'vitest'
import initSqlJs from 'sql.js'
import { deleteCapture, deleteCaptureRows } from './captureDelete'
import { wrap } from './dbWrap'

function deps(failing: Record<string, string> = {}, savePending = false) {
  const log: string[] = []
  return {
    log,
    savePending: () => savePending,
    unlink: async (path: string): Promise<void> => {
      log.push(`unlink ${path}`)
      if (failing[path]) throw Object.assign(new Error('x'), { code: failing[path] })
    },
    deleteRows: (id: number): void => {
      log.push(`rows ${id}`)
    }
  }
}
const capture = { id: 7, source: 'capture', filePath: 'C:/v/cap.png', thumbPath: 'C:/t/7.jpg' }

describe('deleteCapture (T15)', () => {
  it('refuses anything but a saved capture, touching nothing', async () => {
    for (const source of ['scan', 'converted', null]) {
      const d = deps()
      await expect(deleteCapture({ ...capture, source }, null, d)).rejects.toThrow('Only saved captures')
      expect(d.log).toEqual([])
    }
  })
  it('removes the file before the rows, then the thumbnail and the annotation base', async () => {
    const d = deps()
    await deleteCapture(capture, 'C:/a/base.png', d)
    expect(d.log).toEqual(['unlink C:/v/cap.png', 'rows 7', 'unlink C:/t/7.jpg', 'unlink C:/a/base.png'])
  })
  it('keeps the thumbnail and the annotation base while the deletion is not saved to disk', async () => {
    const d = deps({}, true)
    await deleteCapture(capture, 'C:/a/base.png', d)
    expect(d.log).toEqual(['unlink C:/v/cap.png', 'rows 7'])
  })
  it('keeps the rows when the file cannot be removed', async () => {
    const d = deps({ 'C:/v/cap.png': 'EBUSY' })
    await expect(deleteCapture(capture, null, d)).rejects.toThrow('could not be deleted')
    expect(d.log).toEqual(['unlink C:/v/cap.png'])
  })
  it('goes on when the file is already gone, and ignores a thumbnail that fails', async () => {
    const d = deps({ 'C:/v/cap.png': 'ENOENT', 'C:/t/7.jpg': 'EBUSY' })
    await deleteCapture(capture, null, d)
    expect(d.log).toEqual(['unlink C:/v/cap.png', 'rows 7', 'unlink C:/t/7.jpg'])
  })
})

it("deleteCaptureRows leaves a patient's bookmark with the same number (NT20)", async () => {
  const SQL = await initSqlJs()
  const db = wrap(new SQL.Database(), () => undefined)
  db.exec('CREATE TABLE marks (kind TEXT, ref_id TEXT)')
  db.exec('CREATE TABLE recordings (id INTEGER)')
  db.exec("INSERT INTO marks VALUES ('file', '7'), ('patient', '7'), ('file', '8')")
  db.exec('INSERT INTO recordings VALUES (7), (8)')
  deleteCaptureRows(db, 7)
  expect(db.prepare('SELECT * FROM marks').all()).toEqual([{ kind: 'patient', ref_id: '7' }, { kind: 'file', ref_id: '8' }])
  expect(db.prepare('SELECT id FROM recordings').all()).toEqual([{ id: 8 }])
})

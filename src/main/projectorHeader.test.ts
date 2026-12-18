import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { wrap } from './dbWrap'
import { headerForRecording, projectorHeader } from './projectorHeader'

const patients = [
  { id: '1042', name: 'Jane Doe' },
  { id: '77', name: 'Alan Smith' }
]

describe('projectorHeader (CR-6)', () => {
  it('names the patient and file while names are shown', () => {
    expect(projectorHeader('Jane Doe echo.mp4', '1042', patients, false)).toEqual({ patientLabel: 'Jane Doe', fileName: 'Jane Doe echo.mp4' })
  })

  it('hides the patient, and any library name in the file name', () => {
    expect(projectorHeader('Jane Doe vs Smith.mp4', '1042', patients, true)).toEqual({
      patientLabel: 'Patient #1042',
      fileName: 'Patient #1042 vs Patient #77.mp4'
    })
  })

  it('has no patient for a linked file, and still masks its name', () => {
    expect(projectorHeader('smith.mp4', null, patients, true)).toEqual({ patientLabel: null, fileName: 'Patient #77.mp4' })
  })
})

describe('headerForRecording', () => {
  const library = async () => {
    const raw = new (await initSqlJs()).Database()
    raw.run(`
      CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE assessments (id INTEGER PRIMARY KEY, patient_id TEXT);
      CREATE TABLE recordings (id INTEGER PRIMARY KEY, assessment_id INTEGER, file_name TEXT);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO patients VALUES ('1042', 'Jane Doe'), ('77', 'Alan Smith');
      INSERT INTO assessments VALUES (5, '77'), (6, '1042');
      INSERT INTO recordings VALUES (1, 6, 'echo.mp4'), (2, NULL, 'Jane Doe.mp4');
    `)
    return wrap(raw, () => {})
  }

  it('finds the patient of the recording through its visit', async () => {
    const db = await library()
    expect(headerForRecording(db, 1, false)).toEqual({ patientLabel: 'Jane Doe', fileName: 'echo.mp4' })
    expect(headerForRecording(db, 2, false)).toEqual({ patientLabel: null, fileName: 'Jane Doe.mp4' })
    expect(headerForRecording(db, 99, false)).toBeNull()
  })

  it('hides names for anything but an explicit false', async () => {
    const db = await library()
    for (const hide of [true, undefined, null, 0, 'false']) {
      expect(headerForRecording(db, 1, hide)?.patientLabel).toBe('Patient #1042')
      expect(headerForRecording(db, 2, hide)?.fileName).toBe('Patient #1042.mp4')
    }
  })

  it('hides names while the stored setting is on, whatever the renderer sent (D4)', async () => {
    const db = await library()
    db.prepare("INSERT INTO settings (key, value) VALUES ('hide_patient_names', '1')").run()
    expect(headerForRecording(db, 1, false)?.patientLabel).toBe('Patient #1042')
  })
})

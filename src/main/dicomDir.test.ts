import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseDicomDir, seriesKeys } from './dicomDir'

const NAME = 'DOE JOHN'

// A minimal explicit-VR little-endian file, enough for the DICOMDIR walk.
const u16 = (n: number): Buffer => Buffer.from([n & 0xff, n >> 8])
const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function element(group: number, tag: number, vr: string, value: string): Buffer {
  const bytes = Buffer.from(value.length % 2 ? `${value} ` : value, 'latin1')
  return Buffer.concat([u16(group), u16(tag), Buffer.from(vr), u16(bytes.length), bytes])
}
function dicomDir(records: Buffer[][] | null): Buffer {
  const parts = [Buffer.alloc(128), Buffer.from('DICM'), element(0x0002, 0x0010, 'UI', '1.2.840.10008.1.2.1'), element(0x0004, 0x1130, 'CS', 'ECM')]
  if (records) {
    const items = records.map((elements) => {
      const body = Buffer.concat(elements)
      return Buffer.concat([u16(0xfffe), u16(0xe000), u32(body.length), body])
    })
    const body = Buffer.concat(items)
    parts.push(u16(0x0004), u16(0x1220), Buffer.from('SQ'), u16(0), u32(body.length), body)
  }
  return Buffer.concat(parts)
}
const record = (type: string, ...elements: Buffer[]): Buffer[] => [element(0x0004, 0x1430, 'CS', type), ...elements]

describe('parseDicomDir error texts (CR-11)', () => {
  let base = ''
  // The folder carries the patient's name, as copied discs often do.
  const folder = (name: string, content?: Buffer): string => {
    const path = join(base, `${NAME} ${name}`)
    mkdirSync(path)
    if (content) writeFileSync(join(path, 'DICOMDIR'), content)
    return path
  }
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'ecm-dicomdir-'))
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  it('says what is wrong without a path', async () => {
    expect((await parseDicomDir(folder('none'))).errors).toEqual(['No DICOMDIR found. Point this at a folder, drive, or disc that contains one.'])
    expect((await parseDicomDir(folder('junk', Buffer.from('not dicom')))).errors).toEqual(['Could not read or parse the DICOMDIR.'])
    expect((await parseDicomDir(folder('empty', dicomDir(null)))).errors).toEqual(['DICOMDIR has no directory record sequence.'])
  })

  it('counts missing files without naming them or the series', async () => {
    const content = dicomDir([
      record('PATIENT', element(0x0010, 0x0010, 'PN', 'DOE^JOHN')),
      record('SERIES', element(0x0008, 0x103e, 'LO', `${NAME} LV`), element(0x0020, 0x000e, 'UI', '1.2.3')),
      record('IMAGE', element(0x0004, 0x1500, 'CS', 'IMAGES\\HERE')),
      record('IMAGE', element(0x0004, 0x1500, 'CS', 'IMAGES\\GONE'))
    ])
    const root = folder('disc', content)
    mkdirSync(join(root, 'IMAGES'))
    writeFileSync(join(root, 'IMAGES', 'HERE'), 'x')
    const result = await parseDicomDir(root)
    expect(result.errors).toEqual(['1 referenced file could not be found on disk.'])
    expect(result.series).toMatchObject([{ seriesUid: '1.2.3', patientName: NAME, instanceCount: 1, rootPath: root }])
    expect(result.files.get('1.2.3')).toEqual([join(root, 'IMAGES', 'HERE')])
  })
})

describe('seriesKeys (F23)', () => {
  const s = (seriesUid: string, patientId: string, refs: string[] = ['A\\1']) => ({ seriesUid, patientId, patientName: 'X', studyDate: null, seriesDescription: 'S', refs })
  it('gives a series without a UID the same key on every read', () => {
    const [a] = seriesKeys([s('', 'p1')])
    const [b] = seriesKeys([s('', 'p1')])
    expect(a).toBe(b)
    expect(a).toMatch(/^dicomdir-/)
    expect(seriesKeys([s('', 'p1', ['A\\2'])])[0]).not.toBe(a)
  })
  it('keeps a plain UID, and tells two patients sharing one apart', () => {
    expect(seriesKeys([s('1.2', 'p1')])).toEqual(['1.2'])
    const [k1, k2] = seriesKeys([s('1.2', 'p1'), s('1.2', 'p2')])
    expect(k1).not.toBe(k2)
    expect(k1.startsWith('1.2#')).toBe(true)
  })
})

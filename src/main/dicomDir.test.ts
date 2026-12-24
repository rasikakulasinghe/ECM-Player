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

describe('parseDicomDir structure (T12)', () => {
  let base = ''
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'ecm-dicomdir-t12-'))
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  /** A disc folder holding the given image files, with the DICOMDIR at `dirOf` (relative). */
  function disc(name: string, images: string[], content: Buffer, dirOf = ''): string {
    const root = join(base, name)
    const dir = join(root, dirOf)
    mkdirSync(join(dir, 'IMG'), { recursive: true })
    for (const f of images) writeFileSync(join(dir, 'IMG', f), 'x')
    writeFileSync(join(dir, 'DICOMDIR'), content)
    return root
  }
  const img = (f: string): Buffer[] => record('IMAGE', element(0x0004, 0x1500, 'CS', `IMG\\${f}`))

  it('groups several patients and series, each series with its own patient and study date', async () => {
    const content = dicomDir([
      record('PATIENT', element(0x0010, 0x0010, 'PN', 'ONE^A'), element(0x0010, 0x0020, 'LO', 'P1')),
      record('STUDY', element(0x0008, 0x0020, 'DA', '20260101')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.1')),
      img('A1'),
      img('A2'),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.2')),
      img('A3'),
      record('PATIENT', element(0x0010, 0x0010, 'PN', 'TWO^B'), element(0x0010, 0x0020, 'LO', 'P2')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '2.1')),
      img('B1')
    ])
    const root = disc('multi', ['A1', 'A2', 'A3', 'B1'], content)
    const result = await parseDicomDir(root)
    expect(result.errors).toEqual([])
    expect(result.series.map((s) => [s.seriesUid, s.patientName, s.patientId, s.studyDate, s.instanceCount])).toEqual([
      ['1.1', 'ONE A', 'P1', '20260101', 2],
      ['1.2', 'ONE A', 'P1', '20260101', 1],
      // The second patient has no study record: the first patient's date doesn't carry over (F23).
      ['2.1', 'TWO B', 'P2', null, 1]
    ])
    expect(result.files.get('1.1')).toEqual([join(root, 'IMG', 'A1'), join(root, 'IMG', 'A2')])
    expect(result.series.map((s) => s.identity)).toEqual([
      { seriesUid: '1.1', patientId: 'P1', patientName: 'ONE A' },
      { seriesUid: '1.2', patientId: 'P1', patientName: 'ONE A' },
      { seriesUid: '2.1', patientId: 'P2', patientName: 'TWO B' }
    ])
  })

  const numbered = (f: string, n: string): Buffer[] => [...img(f), element(0x0020, 0x0013, 'IS', n)]

  it('puts the files in instance order; ties and missing numbers keep the directory’s order, missing last (N32)', async () => {
    const files = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']
    const content = dicomDir([
      record('PATIENT', element(0x0010, 0x0020, 'LO', 'P1')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.1')),
      numbered('F1', '10'),
      img('F2'),
      numbered('F3', '2'),
      numbered('F4', '1'),
      img('F5'),
      numbered('F6', '2')
    ])
    const root = disc('shuffled', files, content)
    const result = await parseDicomDir(root)
    expect(result.files.get('1.1')).toEqual(['F4', 'F3', 'F6', 'F1', 'F2', 'F5'].map((f) => join(root, 'IMG', f)))
  })

  it('joins a series listed twice, with every file once (N36)', async () => {
    const content = dicomDir([
      record('PATIENT', element(0x0010, 0x0020, 'LO', 'P1')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.1')),
      numbered('F3', '3'),
      numbered('F1', '1'),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.2')),
      img('G1'),
      record('SERIES', element(0x0020, 0x000e, 'UI', '1.1')),
      numbered('F2', '2'),
      numbered('F3', '3')
    ])
    const root = disc('twice', ['F1', 'F2', 'F3', 'G1'], content)
    const result = await parseDicomDir(root)
    expect(result.series.map((s) => [s.seriesUid, s.instanceCount])).toEqual([
      ['1.1', 3],
      ['1.2', 1]
    ])
    expect(result.files.get('1.1')).toEqual(['F1', 'F2', 'F3'].map((f) => join(root, 'IMG', f)))
  })

  it('makes the key of a series without a UID from the directory’s order, so saved jobs still find it (N32)', async () => {
    const content = dicomDir([record('PATIENT', element(0x0010, 0x0020, 'LO', 'P1')), record('SERIES'), numbered('F2', '2'), numbered('F1', '1')])
    const root = disc('no-uid', ['F1', 'F2'], content)
    const [series] = (await parseDicomDir(root)).series
    const refs = ['IMG\\F2', 'IMG\\F1']
    expect(series.seriesUid).toBe(seriesKeys([{ seriesUid: '', patientId: 'P1', patientName: 'Unknown patient', studyDate: null, seriesDescription: 'Series', refs }])[0])
  })

  it('leaves out a series with no images', async () => {
    const content = dicomDir([
      record('PATIENT', element(0x0010, 0x0010, 'PN', 'ONE^A')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '9.1')),
      record('SERIES', element(0x0020, 0x000e, 'UI', '9.2')),
      img('C1')
    ])
    const result = await parseDicomDir(disc('empty-series', ['C1'], content))
    expect(result.series.map((s) => s.seriesUid)).toEqual(['9.2'])
  })

  it('finds a DICOMDIR one folder down and resolves files beside it', async () => {
    const content = dicomDir([record('PATIENT', element(0x0010, 0x0010, 'PN', 'ONE^A')), record('SERIES', element(0x0020, 0x000e, 'UI', '7.1')), img('D1')])
    const root = disc('nested', ['D1'], content, 'VENDOR')
    const result = await parseDicomDir(root)
    expect(result.series).toMatchObject([{ seriesUid: '7.1', instanceCount: 1, rootPath: root }])
    expect(result.files.get('7.1')).toEqual([join(root, 'VENDOR', 'IMG', 'D1')])
  })
})

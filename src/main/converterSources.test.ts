import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachVisits, converterKind, groupSeries, restoreSeries, scanSources, type DiscReader } from './converterSources'
import { readInstanceHeader } from './dicomHeader'
import type { ConverterSourceItem, DicomDirResult } from '@shared/types'

const dirs: string[] = []
function folder(files: Record<string, Buffer | string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'sources-'))
  dirs.push(root)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), content)
  }
  return root
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** One Explicit VR Little Endian element. */
function element(group: number, tag: number, vr: string, value: Buffer | string): Buffer {
  let data = typeof value === 'string' ? Buffer.from(value, 'latin1') : value
  if (data.length % 2) data = Buffer.concat([data, Buffer.from([vr === 'UI' ? 0 : 0x20])])
  const long = vr === 'OB' || vr === 'OW'
  const head = Buffer.alloc(long ? 12 : 8)
  head.writeUInt16LE(group, 0)
  head.writeUInt16LE(tag, 2)
  head.write(vr, 4, 'latin1')
  if (long) head.writeUInt32LE(data.length, 8)
  else head.writeUInt16LE(data.length, 6)
  return Buffer.concat([head, data])
}

const u16 = (n: number): Buffer => Buffer.from([n & 255, n >> 8])

function dicom(o: { series?: string; instance?: number; patient?: string; id?: string; image?: boolean; padding?: number; frameTime?: number; frames?: number } = {}): Buffer {
  const parts = [
    Buffer.alloc(128),
    Buffer.from('DICM'),
    element(2, 0x10, 'UI', '1.2.840.10008.1.2.1'),
    element(8, 0x18, 'UI', `${o.series ?? '1.2.3'}.${o.instance ?? 1}`),
    element(0x10, 0x10, 'PN', o.patient ?? 'DOE^JANE'),
    element(0x10, 0x20, 'LO', o.id ?? 'ID1'),
    // A large private element pushes the pixel data past the first read.
    ...(o.padding ? [element(0x11, 0x10, 'OB', Buffer.alloc(o.padding))] : []),
    ...(o.frameTime ? [element(0x18, 0x1063, 'DS', String(o.frameTime))] : []),
    element(0x20, 0x0e, 'UI', o.series ?? '1.2.3'),
    element(0x20, 0x13, 'IS', String(o.instance ?? 1))
  ]
  if (o.image !== false) {
    if (o.frames) parts.push(element(0x28, 0x08, 'IS', String(o.frames)))
    parts.push(element(0x28, 0x10, 'US', u16(2)), element(0x28, 0x11, 'US', u16(2)), element(0x7fe0, 0x10, 'OW', Buffer.alloc(8)))
  }
  return Buffer.concat(parts)
}

const noDisc: DiscReader = { findDicomDir: () => null, readDicomDir: () => ({ series: [], errors: [] }), seriesFiles: () => [] }

/** A disc whose DICOMDIR (in `root`) lists one series, "9.9", made of `files`. */
function disc(root: string, files: string[], errors: string[] = []): DiscReader & { readDicomDir: ReturnType<typeof vi.fn> } {
  const result: DicomDirResult = {
    series: [{ seriesUid: '9.9', seriesDescription: 'LV', patientName: 'DOE JANE', patientId: 'ID1', studyDate: null, instanceCount: files.length, rootPath: root }],
    errors
  }
  return { findDicomDir: () => join(root, 'DICOMDIR'), readDicomDir: vi.fn(() => result), seriesFiles: () => files }
}

describe('converterKind', () => {
  it('knows every video type and the pictures', () => {
    for (const ext of ['avi', 'mp4', 'mov', 'mkv', 'webm', 'wmv', 'mpg', 'mpeg', 'm4v', 'flv', '3gp', 'ts', 'mts', 'm2ts', 'vob', 'ogv']) {
      expect(converterKind(`a.${ext.toUpperCase()}`)).toBe('video')
    }
    for (const ext of ['jpg', 'jpeg', 'png', 'bmp', 'tif', 'tiff']) expect(converterKind(`a.${ext}`)).toBe('image')
    expect(converterKind('a.txt')).toBeNull()
    expect(converterKind('IM0001')).toBeNull()
  })
})

describe('readInstanceHeader', () => {
  it('reads an image header, even past the first read', async () => {
    const root = folder({ big: dicom({ instance: 7, padding: 600 * 1024 }) })
    const header = await readInstanceHeader(join(root, 'big'))
    expect(header).toMatchObject({ seriesUid: '1.2.3', instanceNumber: 7, patientName: 'DOE JANE', patientId: 'ID1', fps: 15, frames: 1, window: null })
  })
  it('reads the speed and the number of frames (N33)', async () => {
    const root = folder({ clip: dicom({ frameTime: 20, frames: 40 }) })
    expect(await readInstanceHeader(join(root, 'clip'))).toMatchObject({ fps: 50, frames: 40 })
  })
  it('refuses non-images and files it cannot parse', async () => {
    const root = folder({ report: dicom({ image: false }), broken: dicom().subarray(0, 150), text: 'hello' })
    for (const name of ['report', 'broken', 'text', 'missing']) expect(await readInstanceHeader(join(root, name))).toBeNull()
  })
})

describe('scanSources', () => {
  it('adds videos and pictures directly, from a folder or picked files', async () => {
    const root = folder({ 'a.wmv': 'x', 'sub/b.mpg': 'x', 'c.ts': 'x', 'd.png': 'x', 'notes.txt': 'x' })
    const scan = await scanSources([root], 'folder', noDisc)
    expect(scan.media.map((m) => [m.label, m.kind]).sort()).toEqual([['a.wmv', 'video'], ['b.mpg', 'video'], ['c.ts', 'video'], ['d.png', 'image']])
    expect(scan).toMatchObject({ series: [], discRoot: null, skipped: 0, truncated: false })
    const picked = await scanSources([join(root, 'a.wmv'), join(root, 'notes.txt')], 'files', noDisc)
    expect(picked.media.map((m) => m.label)).toEqual(['a.wmv'])
    expect(picked.skipped).toBe(1)
  })

  it('groups loose DICOM by series in instance order, and counts what it cannot use', async () => {
    const root = folder({
      'x.dcm': dicom({ instance: 10 }),
      y: dicom({ instance: 2 }),
      '1.2.840.55': dicom({ instance: 3 }),
      other: dicom({ series: '4.5', patient: 'ROE^RICHARD', id: 'ID2' }),
      report: dicom({ image: false }),
      'junk.dcm': 'not dicom'
    })
    const scan = await scanSources([root], 'folder', noDisc)
    const first = scan.series.find((s) => s.patientId === 'ID1')!
    expect(first.dicomFiles).toEqual([join(root, 'y'), join(root, '1.2.840.55'), join(root, 'x.dcm')])
    expect(first.instanceCount).toBe(3)
    expect(scan.series.map((s) => s.patientName).sort()).toEqual(['DOE JANE', 'ROE RICHARD'])
    expect(scan.media).toEqual([])
    expect(scan.skipped).toBe(2)
  })

  it('does not list a DICOMDIR’s files twice, and shows its missing files', async () => {
    const root = folder({ DICOMDIR: dicom({ image: false }), 'DICOM/IM1': dicom({ series: '9.9' }), 'copy/IM1': dicom({ series: '9.9' }) })
    const reader = disc(root, [join(root, 'DICOM', 'IM1')], ['A referenced file could not be found.'])
    const scan = await scanSources([root], 'folder', reader)
    expect(scan.series).toHaveLength(1)
    expect(scan).toMatchObject({ discRoot: root, dicomErrors: ['A referenced file could not be found.'], skipped: 0, media: [] })
  })

  it('counts a picture of a listed series that the DICOMDIR leaves out (N39)', async () => {
    const root = folder({ DICOMDIR: 'x', IM1: dicom({ series: '9.9' }), IM2: dicom({ series: '9.9', instance: 2 }) })
    const scan = await scanSources([root], 'folder', disc(root, [join(root, 'IM1')]))
    expect(scan.series).toHaveLength(1)
    expect(scan.skipped).toBe(1)
  })

  it('reads the disc when the DICOMDIR file itself is picked', async () => {
    const root = folder({ DICOMDIR: 'x', IM1: dicom({ series: '9.9' }) })
    const reader = disc(root, [join(root, 'IM1')])
    const scan = await scanSources([join(root, 'DICOMDIR'), join(root, 'IM1')], 'files', reader)
    expect(reader.readDicomDir).toHaveBeenCalledWith(root)
    expect(scan.series.map((s) => s.seriesUid)).toEqual(['9.9'])
    expect(scan.skipped).toBe(0)
  })

  it('takes the folder holding the DICOMDIR as the disc, beside ordinary videos', async () => {
    const root = folder({ 'cd/DICOMDIR': 'x', 'cd/IM1': dicom({ series: '9.9' }), 'talk.mp4': 'x' })
    const reader = disc(join(root, 'cd'), [join(root, 'cd', 'IM1')])
    const scan = await scanSources([root], 'folder', reader)
    expect(scan.discRoot).toBe(join(root, 'cd'))
    expect(scan.media.map((m) => m.label)).toEqual(['talk.mp4'])
    expect(scan.series).toHaveLength(1)
  })

  it('uses what it found when the walk is capped', async () => {
    const root = folder({ 'a.mp4': 'x', 'b.mp4': 'x', 'c.mp4': 'x' })
    const scan = await scanSources([root], 'folder', noDisc, { maxFiles: 2 })
    expect(scan.media).toHaveLength(2)
    expect(scan.truncated).toBe(true)
  })
})

describe('groupSeries', () => {
  const header = (patientId: string, path: string) => ({
    path,
    seriesUid: '1.2',
    sopUid: '',
    seriesDescription: '',
    seriesNumber: '1',
    instanceNumber: null,
    patientName: '',
    patientId,
    studyDate: null,
    fps: 30,
    frames: 1,
    window: null
  })
  it('keeps patients apart even when they share a Series UID', () => {
    const series = groupSeries([header('A', 'a10'), header('B', 'b1'), header('A', 'a2')])
    expect(series).toHaveLength(2)
    expect(new Set(series.map((s) => s.seriesUid)).size).toBe(2)
    expect(series[0].dicomFiles).toEqual(['a2', 'a10'])
  })
  it('gives a later, different pick of a series its own key, and the same pick the same key', () => {
    const [one] = groupSeries([header('A', 'a1')])
    const [two] = groupSeries([header('A', 'a2')])
    expect(two.seriesUid).not.toBe(one.seriesUid)
    expect(groupSeries([header('A', 'a1')])[0].seriesUid).toBe(one.seriesUid)
  })
  it('drops a copied instance, but not instances that only share a UID', () => {
    const at = (path: string, instanceNumber: number) => ({ ...header('A', path), sopUid: '7', instanceNumber })
    expect(groupSeries([at('x/1', 1), at('y/1', 1), at('x/2', 2)])[0].dicomFiles).toEqual(['x/1', 'x/2'])
  })
})

describe('attachVisits', () => {
  const picked = (filePath: string): ConverterSourceItem => ({ key: filePath, label: 'x', filePath, kind: 'video', isDicom: false, assessmentId: null })
  const rows = [
    { file_path: 'C:\\Data\\Visit\\A.mp4', assessment_id: 3 },
    { file_path: 'c:\\data\\visit\\a.mp4', assessment_id: 8 }
  ]
  it('keeps the visit of a library file, whatever the case or separator', () => {
    const out = attachVisits([picked('c:/data/VISIT/a.mp4'), picked('C:\\Data\\other.mp4')], rows, 'win32')
    expect(out.map((i) => i.assessmentId)).toEqual([3, null])
  })
})

describe('restoreSeries', () => {
  const item = (over: Partial<ConverterSourceItem>): ConverterSourceItem => ({
    key: '1.2.3',
    label: 'x',
    filePath: null,
    kind: 'dicom-series',
    isDicom: true,
    assessmentId: null,
    ...over
  })
  const deps = (known: string[] = []) => ({ readDicomDir: vi.fn((): DicomDirResult => ({ series: [], errors: [] })), seriesFiles: () => known, register: vi.fn() })

  it('registers a loose series’ own files after a restart', async () => {
    const root = folder({ IM1: dicom() })
    const d = deps()
    await restoreSeries(item({ dicomFiles: [join(root, 'IM1')] }), d)
    expect(d.register).toHaveBeenCalledWith('1.2.3', [join(root, 'IM1')])
  })
  it('fails with a count, not paths, when files are gone', async () => {
    const root = folder({ IM1: dicom() })
    const d = deps()
    const run = () => restoreSeries(item({ dicomFiles: [join(root, 'IM1'), join(root, 'DOE_JANE')] }), d)
    await expect(run()).rejects.toThrow("1 of this series' 2 files can't be found")
    await expect(run()).rejects.not.toThrow(/DOE_JANE/)
    expect(d.register).not.toHaveBeenCalled()
  })
  it('keeps a loose list already registered', async () => {
    const root = folder({ IM1: dicom() })
    const d = deps(['f'])
    await restoreSeries(item({ dicomFiles: [join(root, 'IM1')] }), d)
    expect(d.register).not.toHaveBeenCalled()
  })
  /** `readDicomDir` lists the files of whichever root is present, as dicom.ts does. */
  const reader = (present: Record<string, string[]>, known: string[] = [], errors: string[] = []) => {
    let files = known
    const readDicomDir = vi.fn((root: string): DicomDirResult => {
      if (present[root]) files = present[root]
      return { series: [], errors: present[root] ? errors : ['No DICOMDIR found.'] }
    })
    return { readDicomDir, seriesFiles: () => files, register: vi.fn() }
  }
  const SOME_MISSING = ['1 referenced file could not be found on disk.']

  describe('a series added from a disc copy (CR-13)', () => {
    const setUp = (count = 1) => {
      const copy = folder({ IM1: dicom() })
      const original = folder({ IM1: dicom(), IM2: dicom() })
      return { copy, original, from: item({ dicomRoot: copy, dicomFallbackRoot: original, dicomFileCount: count }) }
    }

    it('reads the copy, even when the series was last read from the disc', async () => {
      const { copy, original, from } = setUp()
      const d = reader({ [copy]: [join(copy, 'IM1')] }, [join(original, 'IM1')])
      expect(await restoreSeries(from, d)).toEqual([join(copy, 'IM1')])
      expect(d.readDicomDir.mock.calls).toEqual([[copy]])
    })

    it('reads nothing while the copied files are listed', async () => {
      const { copy, from } = setUp()
      const d = reader({}, [join(copy, 'IM1')])
      expect(await restoreSeries(from, d)).toEqual([join(copy, 'IM1')])
      expect(d.readDicomDir).not.toHaveBeenCalled()
    })

    it('reads the disc when a restart removed the copy', async () => {
      const { copy, original, from } = setUp()
      rmSync(copy, { recursive: true, force: true })
      const d = reader({ [original]: [join(original, 'IM1')] })
      expect(await restoreSeries(from, d)).toEqual([join(original, 'IM1')])
    })

    it('reads the disc when listed files have gone, or the copy is incomplete', async () => {
      const { copy, original, from } = setUp()
      const gone = reader({ [original]: [join(original, 'IM1')] }, [join(copy, 'IM2')])
      expect(await restoreSeries(from, gone)).toEqual([join(original, 'IM1')])

      const both = [join(original, 'IM1'), join(original, 'IM2')]
      const partial = reader({ [copy]: [join(copy, 'IM1')], [original]: both }, [], SOME_MISSING)
      expect(await restoreSeries({ ...from, dicomFileCount: 2 }, partial)).toEqual(both)
    })

    it('fails when neither the copy nor the disc has every file (N34)', async () => {
      const { copy, original, from } = setUp(3)
      const both = [join(original, 'IM1'), join(original, 'IM2')]
      await expect(restoreSeries(from, reader({ [copy]: [join(copy, 'IM1')], [original]: both }))).rejects.toThrow("1 of this series' 3 files")
      await expect(restoreSeries(from, reader({ [copy]: [join(copy, 'IM1')] }))).rejects.toThrow("2 of this series' 3 files")
    })
  })

  describe('a clip of a series (N33)', () => {
    const setUp = () => {
      const root = folder({ IM1: dicom(), IM2: dicom(), IM3: dicom() })
      const files = ['IM1', 'IM2', 'IM3'].map((f) => join(root, f))
      return { root, files, clip: item({ key: '1.2.3|clip-1-2', dicomRoot: root, dicomFileCount: 3, dicomClip: { seriesKey: '1.2.3', start: 1, count: 2 } }) }
    }
    it('gets its own files, looked up under the series', async () => {
      const { root, files, clip } = setUp()
      const d = reader({ [root]: files })
      const seriesFiles = vi.fn((key: string) => (key === '1.2.3' ? d.seriesFiles() : []))
      expect(await restoreSeries(clip, { ...d, seriesFiles })).toEqual(files.slice(1))
      const loose = deps()
      expect(await restoreSeries({ ...clip, dicomRoot: undefined, dicomFiles: files }, loose)).toEqual(files.slice(1))
      expect(loose.register).toHaveBeenCalledWith('1.2.3', files)
    })
    it('fails when the series no longer has the files it was split from', async () => {
      const { root, files, clip } = setUp()
      await expect(restoreSeries(clip, reader({ [root]: files.slice(0, 2) }))).rejects.toThrow("1 of this series' 3 files")
      await expect(restoreSeries({ ...clip, dicomFileCount: 2 }, reader({ [root]: files }))).rejects.toThrow(/have changed/)
    })
  })

  describe('a disc series after a restart (N34)', () => {
    it('reads the DICOMDIR again only when its files are not known', async () => {
      const root = folder({ IM1: dicom() })
      const files = [join(root, 'IM1')]
      const from = item({ dicomRoot: root, dicomFileCount: 1 })
      const cold = reader({ [root]: files })
      expect(await restoreSeries(from, cold)).toEqual(files)
      expect(cold.readDicomDir).toHaveBeenCalledWith(root)
      const warm = reader({ [root]: files }, files)
      expect(await restoreSeries(from, warm)).toEqual(files)
      expect(warm.readDicomDir).not.toHaveBeenCalled()
    })

    it('fails with a count when fewer files are found than when it was added, on every try until they are back', async () => {
      const root = folder({ IM1: dicom(), IM2: dicom() })
      const present = { [root]: [join(root, 'IM1')] }
      const d = reader(present)
      const from = item({ dicomRoot: root, dicomFileCount: 2 })
      await expect(restoreSeries(from, d)).rejects.toThrow("1 of this series' 2 files can't be found")
      await expect(restoreSeries(from, d)).rejects.toThrow("1 of this series' 2 files can't be found")
      present[root] = [join(root, 'IM1'), join(root, 'IM2')]
      expect(await restoreSeries(from, d)).toEqual(present[root])
    })

    it('files that were missing already when it was added, or belong to other series, don’t block it', async () => {
      const root = folder({ IM1: dicom() })
      const d = reader({ [root]: [join(root, 'IM1')] }, [], SOME_MISSING)
      expect(await restoreSeries(item({ dicomRoot: root, dicomFileCount: 1 }), d)).toEqual([join(root, 'IM1')])
    })

    it('an item saved without a count is refused on any DICOMDIR error, also on a retry or for the next series', async () => {
      const root = folder({ IM1: dicom() })
      const files = [join(root, 'IM1')]
      const old = item({ dicomRoot: root })
      const d = reader({ [root]: files }, [], SOME_MISSING)
      await expect(restoreSeries(old, d)).rejects.toThrow(/some of the files its disc lists are missing/)
      await expect(restoreSeries(old, d)).rejects.toThrow(/some of the files its disc lists are missing/)
      expect(await restoreSeries(old, reader({ [root]: files }))).toEqual(files)
    })
  })
})

it('restoreSeries stops when the job is canceled (N42)', async () => {
  const root = folder({ IM1: 'x' })
  const readDicomDir = vi.fn(async () => ({ series: [], errors: [] }))
  const item = { key: 's', label: 'S', filePath: null, kind: 'video', isDicom: true, assessmentId: null, dicomRoot: root, dicomFileCount: 1 } as ConverterSourceItem
  const deps = { readDicomDir, seriesFiles: () => [join(root, 'IM1')], register: () => undefined }
  expect(await restoreSeries(item, deps)).toHaveLength(1)
  await expect(restoreSeries(item, { ...deps, signal: AbortSignal.abort() })).rejects.toThrow('Aborted')
  expect(readDicomDir).not.toHaveBeenCalled()
})

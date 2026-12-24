import { describe, expect, it, vi } from 'vitest'
import { clipItems, findClips, splitClips } from './dicomClips'
import type { DicomInstanceHeader } from './dicomHeader'
import type { ConverterSourceItem } from '@shared/types'

const file = (fps: number, frames = 1) => ({ fps, frames })
const brief = (clips: ReturnType<typeof splitClips>) => clips?.map((c) => [c.start, c.count])

describe('splitClips (N33)', () => {
  it('makes a clip of each multi-frame file when their speeds differ', () => {
    expect(brief(splitClips([file(30, 40), file(50, 60)]))).toEqual([[0, 1], [1, 1]])
    expect(brief(splitClips([file(30, 40), file(30, 40), file(50, 60)]))).toEqual([[0, 1], [1, 1], [2, 1]])
  })
  it('keeps one video when the speeds are the same, give or take rounding', () => {
    expect(splitClips([file(30, 40), file(1000 / 33.3, 60), file(1000 / 33, 60)])).toBeNull()
    expect(splitClips([file(30, 40)])).toBeNull()
    expect(splitClips([])).toBeNull()
  })
  it('keeps one video when every file is a single frame', () => {
    expect(splitClips([file(30), file(50)])).toBeNull()
  })
  it('keeps neighbouring single frames of one speed together', () => {
    expect(brief(splitClips([file(15), file(15), file(30, 40), file(15), file(25), file(25)]))).toEqual([[0, 2], [2, 1], [3, 1], [4, 2]])
  })
})

const header = (path: string, over: Partial<DicomInstanceHeader> = {}): DicomInstanceHeader => ({
  path,
  window: null,
  seriesUid: '1.1',
  sopUid: '',
  seriesDescription: '',
  seriesNumber: '',
  instanceNumber: null,
  patientName: 'DOE JANE',
  patientId: 'P1',
  studyDate: null,
  fps: 30,
  frames: 40,
  ...over
})

describe('findClips (N33, N35)', () => {
  const reader = (headers: Record<string, DicomInstanceHeader | null>) => vi.fn(async (path: string) => headers[path])
  it('splits by the files’ own headers, and says whose they are', async () => {
    const read = reader({ a: header('a'), b: header('b', { fps: 50 }) })
    expect(await findClips(['a', 'b'], undefined, undefined, read)).toMatchObject({ clips: [{ start: 0 }, { start: 1 }], identity: { seriesUid: '1.1', patientId: 'P1' } })
    expect(await findClips(['a'], undefined, undefined, read)).toBeNull()
  })
  it('refuses another patient’s files, and files it can’t read', async () => {
    const read = reader({ a: header('a'), b: header('b', { patientId: 'P2', fps: 50 }), c: null })
    await expect(findClips(['a', 'b'], undefined, undefined, read)).rejects.toThrow(/another series or patient/)
    await expect(findClips(['a', 'c'], undefined, undefined, read)).rejects.toThrow('Could not read an instance')
  })
  it('stops reading when aborted', async () => {
    const read = reader({ a: header('a') })
    await expect(findClips(['a'], undefined, AbortSignal.abort(), read)).rejects.toThrow('Aborted')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('clipItems (N33)', () => {
  it('names each clip, masked too, and keeps what the series needs to be read again', () => {
    const item: ConverterSourceItem = { key: 's', label: 'DOE — LV', maskedLabel: 'Patient 1 — LV', filePath: null, kind: 'dicom-series', isDicom: true, dicomRoot: 'D:\\', dicomFileCount: 2, assessmentId: null }
    const identity = { seriesUid: '1.1', patientId: 'P1', patientName: '' }
    const [first, second] = clipItems(item, [{ start: 0, count: 1 }, { start: 1, count: 2 }], 3, identity)
    expect(first).toMatchObject({ label: 'DOE — LV (clip 1 of 2)', maskedLabel: 'Patient 1 — LV (clip 1 of 2)', dicomRoot: 'D:\\' })
    expect(second).toMatchObject({ dicomClip: { seriesKey: 's', start: 1, count: 2 }, dicomFileCount: 3, dicomIdentity: identity })
    expect(new Set([item.key, first.key, second.key]).size).toBe(3)
  })
})

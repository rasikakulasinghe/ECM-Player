import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chooseDestination, encodeOptions, jobReadPaths, mergeEnqueued, pickOutputPath, prepareFolders, resolveFormat, skipReason } from './converterPlan'
import { PATIENT_FOLDER_DESTINATION } from '@shared/types'
import { normaliseRestoredJob, RESUME_PENDING } from './converterStop'

describe('format and options (T6)', () => {
  it('"Same as input" keeps the kind; DICOM becomes MP4', () => {
    expect(resolveFormat('same', { isDicom: true, kind: 'dicom-series' })).toBe('h264')
    expect(resolveFormat('same', { isDicom: false, kind: 'image' })).toBe('png-still')
    expect(resolveFormat('same', { isDicom: false, kind: 'video' })).toBe('h264')
    expect(resolveFormat('h265', { isDicom: false, kind: 'image' })).toBe('h265')
  })
  it('skips the lossless MKV for a non-DICOM source only', () => {
    expect(skipReason('lossless-mkv', { isDicom: false })).toMatch(/only applies to DICOM/)
    expect(skipReason('lossless-mkv', { isDicom: true })).toBeNull()
    expect(skipReason('h264', { isDicom: false })).toBeNull()
  })
  it('De-identify strips the metadata', () => {
    expect(encodeOptions({ quality: 20, scalePercent: 100, stripAudio: false, deIdentify: true }).stripMetadata).toBe(true)
    expect(encodeOptions({ quality: 20, scalePercent: 100, stripAudio: true, deIdentify: false })).toEqual({ quality: 20, scalePercent: 100, stripAudio: true, stripMetadata: false })
  })
})

describe('pickOutputPath (T7)', () => {
  const dest = join('C:', 'v')
  it('skips the source, other jobs, files on disk and .part files', () => {
    const onDisk = new Set([join(dest, 'a_2.mp4'), `${join(dest, 'a_3.mp4')}.part`])
    const res = pickOutputPath({ destination: dest, baseName: 'a', ext: '.mp4', pngSequence: false, taken: new Set([join(dest, 'a.mp4').toLowerCase()]), exists: (p) => onDisk.has(p) })
    expect(res).toEqual({ outputPath: join(dest, 'a_4.mp4'), nextIndex: 5 })
  })
  it('names a PNG sequence folder without an extension', () => {
    expect(pickOutputPath({ destination: dest, baseName: 'a', ext: '.png', pngSequence: true, taken: new Set(), exists: () => false }).outputPath).toBe(join(dest, 'a'))
  })
})

describe('mergeEnqueued (T8)', () => {
  type J = { id: string; sourceKey: string; status: string }
  const job = (id: string, sourceKey: string, status = 'queued'): J => ({ id, sourceKey, status })
  it('replaces a stale row for the same source, but never one still in flight', () => {
    const queue = [job('1', 'a', 'error'), job('2', 'b', 'running'), job('3', 'c', 'canceled')]
    const merged = mergeEnqueued(queue, [job('n1', 'a'), job('n2', 'b'), job('n3', 'c')], (j) => j.status === 'running' || j.id === '3')
    expect(merged.map((j) => j.id)).toEqual(['2', '3', 'n1'])
  })
})

describe('chooseDestination (T9, F30)', () => {
  it('takes the first writable candidate, else the Converted fallback, and says which', () => {
    expect(chooseDestination(['V', 'S'], (d) => d === 'S', 'R')).toEqual({ dir: 'S', usedFallback: false })
    expect(chooseDestination(['V'], () => false, 'R')).toEqual({ dir: join('R', 'Converted'), usedFallback: true })
    // A patient folder that is itself named "Converted" is not the fallback.
    expect(chooseDestination([join('R', 'Converted')], () => true, 'R')).toEqual({ dir: join('R', 'Converted'), usedFallback: false })
  })
})

describe('prepareFolders (N30)', () => {
  const make = (dir: string): void => {
    if (dir.startsWith('X:')) throw Object.assign(new Error(`ENOENT: no such file or directory, mkdir '${dir}'`), { code: 'ENOENT' })
  }
  it('goes on while any batch has a usable folder', () => {
    expect(() => prepareFolders(['X:\\DOE JANE', 'C:\\ok'], make)).not.toThrow()
    expect(() => prepareFolders(['X:\\DOE JANE', PATIENT_FOLDER_DESTINATION], make)).not.toThrow()
    expect(() => prepareFolders([], make)).not.toThrow()
  })
  it('fails when there is none, without naming the folder', () => {
    expect(() => prepareFolders(['X:\\DOE JANE'], make)).toThrow('Could not use the output folder (ENOENT)')
    expect(() => prepareFolders(['X:\\DOE JANE'], make)).not.toThrow(/DOE/)
  })
})

describe('jobReadPaths (T10)', () => {
  it('a DICOM job reads its series files and its DICOMDIR; another job its source', () => {
    expect(jobReadPaths({ key: 's1', isDicom: true, dicomRoot: 'D:', filePath: null }, () => ['D:\\IM1'])).toEqual(['D:\\IM1', join('D:', 'DICOMDIR')])
    expect(jobReadPaths({ key: 'f', isDicom: false, filePath: 'C:\\a.mp4' }, () => [])).toEqual(['C:\\a.mp4'])
    expect(jobReadPaths(undefined, () => [])).toEqual([])
  })
})

describe('a batch stopped by a quit (D1, F21)', () => {
  it('a job saved with a pending resume restores as queued at 0 %', () => {
    expect(normaliseRestoredJob({ status: 'paused', message: RESUME_PENDING, progressPct: 70, options: undefined })).toMatchObject({ status: 'queued', progressPct: 0, message: null })
  })
})

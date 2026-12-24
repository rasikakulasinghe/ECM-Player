import { describe, expect, it } from 'vitest'
import type { ConverterJobOptions, ConverterJobState, ConverterQueueState, ConverterSourceItem } from '@shared/types'
import { converterPane, deIdentifyAfterHideChange, interruptedBatch, isUnfinishedJob, nextPresetState, resumeGroups } from './converterRules'

describe('interruptedBatch (N126)', () => {
  const saved = { destinationFolder: 'C:/out', options: {}, jobs: [{ status: 'error' }], sources: [] } as unknown as ConverterQueueState
  it('is the saved queue only while this session has no jobs of its own', () => {
    expect(interruptedBatch([], saved)).toBe(saved)
    expect(interruptedBatch([], null)).toBeNull()
  })
  it('is not a batch that ended in this session with a failure', () => {
    expect(interruptedBatch([{ status: 'error' }], saved)).toBeNull()
  })
})

describe('deIdentifyAfterHideChange (N72)', () => {
  it('ticks the box when hiding is turned on, whatever it was', () => {
    expect(deIdentifyAfterHideChange(false, false, true)).toBe(true)
    expect(deIdentifyAfterHideChange(true, false, true)).toBe(true)
  })
  it('keeps what the user chose while hiding stays on, and when it is turned off', () => {
    expect(deIdentifyAfterHideChange(false, true, true)).toBe(false)
    expect(deIdentifyAfterHideChange(true, true, false)).toBe(true)
    expect(deIdentifyAfterHideChange(false, true, false)).toBe(false)
  })
})

describe('isUnfinishedJob (T30)', () => {
  it('treats queued, running and paused as unfinished', () => {
    expect(['queued', 'running', 'paused'].every((s) => isUnfinishedJob(s as never))).toBe(true)
    expect(['done', 'error', 'skipped', 'canceled'].some((s) => isUnfinishedJob(s as never))).toBe(false)
  })
})

describe('resumeGroups (T30, N30)', () => {
  const options = (over: Partial<ConverterJobOptions> = {}): ConverterJobOptions => ({ format: 'h264', quality: 18, scalePercent: 100, stripAudio: false, deIdentify: false, ...over })
  const source = (key: string): ConverterSourceItem => ({ key, label: key, filePath: key, kind: 'video', isDicom: false, assessmentId: null })
  const job = (sourceKey: string, status: ConverterJobState['status'], over: Partial<ConverterJobState> = {}): ConverterJobState => ({
    id: sourceKey,
    sourceLabel: sourceKey,
    sourceKey,
    status,
    progressPct: 0,
    outputPath: null,
    message: null,
    outputRecordingId: null,
    ...over
  })
  const state = (jobs: ConverterJobState[]): ConverterQueueState => ({ destinationFolder: 'new', options: options(), jobs, sources: jobs.map((j) => source(j.sourceKey)) })
  const brief = (s: ConverterQueueState) => resumeGroups(s).map((g) => [g.sources.map((i) => i.key), g.destinationFolder, g.options.deIdentify])

  it('re-runs unfinished and failed sources only', () => {
    const s = state([job('a', 'done'), job('b', 'error'), job('c', 'paused'), job('d', 'canceled'), job('e', 'skipped')])
    expect(brief(s)).toEqual([[['b', 'c'], 'new', false]])
    expect(resumeGroups(state([job('a', 'done')]))).toEqual([])
  })
  it('gives each job of two mixed batches its own options and folder back', () => {
    const older = { options: options({ deIdentify: true }), destination: 'old' }
    const newer = { options: options(), destination: 'new' }
    expect(brief(state([job('a', 'paused', older), job('b', 'queued', newer), job('c', 'error', older)]))).toEqual([
      [['a', 'c'], 'old', true],
      [['b'], 'new', false]
    ])
  })
  it('uses the queue’s values for a job saved without its own', () => {
    expect(resumeGroups(state([job('a', 'queued'), job('b', 'queued', { options: options(), destination: 'new' })]))).toMatchObject([
      { sources: [{ key: 'a' }, { key: 'b' }], destinationFolder: 'new', options: options() }
    ])
  })
})

describe('converterPane (N124)', () => {
  const job = (status: ConverterJobState['status']): { status: ConverterJobState['status'] } => ({ status })
  it('keeps the results on screen when a batch ends, whatever its outcome', () => {
    for (const status of ['done', 'error', 'skipped', 'canceled'] as const) {
      expect(converterPane([job(status)], false)).toEqual({ preview: false, list: true, hint: false })
    }
  })
  it('shows the one-file preview together with finished results', () => {
    expect(converterPane([job('done'), job('error')], true)).toEqual({ preview: true, list: true, hint: false })
  })
  it('hides the preview while any job is unfinished', () => {
    for (const status of ['queued', 'running', 'paused'] as const) {
      expect(converterPane([job('done'), job(status)], true)).toEqual({ preview: false, list: true, hint: false })
    }
  })
  it('without jobs shows the preview, or else the hint', () => {
    expect(converterPane([], true)).toEqual({ preview: true, list: false, hint: false })
    expect(converterPane([], false)).toEqual({ preview: false, list: false, hint: true })
  })
})

describe('nextPresetState (T31)', () => {
  it('the lossless preset picks the lossless format, and leaving it goes back to Same', () => {
    const lossless = nextPresetState({ preset: 'balanced', format: 'h265' }, { kind: 'preset', id: 'lossless' })
    expect(lossless).toEqual({ preset: 'lossless', format: 'lossless-mkv' })
    expect(nextPresetState(lossless, { kind: 'preset', id: 'small' })).toEqual({ preset: 'small', format: 'same' })
  })
  it('keeps a hand-picked format when another preset is chosen', () => {
    expect(nextPresetState({ preset: 'balanced', format: 'h265' }, { kind: 'preset', id: 'small' })).toEqual({ preset: 'small', format: 'h265' })
  })
  it('a hand-picked format makes the lossless preset custom', () => {
    expect(nextPresetState({ preset: 'lossless', format: 'lossless-mkv' }, { kind: 'format', id: 'h264' })).toEqual({ preset: 'custom', format: 'h264' })
    expect(nextPresetState({ preset: 'balanced', format: 'same' }, { kind: 'format', id: 'lossless-mkv' })).toEqual({ preset: 'lossless', format: 'lossless-mkv' })
  })
  it('without DICOM sources neither lossless preset nor format stays', () => {
    expect(nextPresetState({ preset: 'lossless', format: 'lossless-mkv' }, { kind: 'no-dicom' })).toEqual({ preset: 'visually-lossless', format: 'same' })
    expect(nextPresetState({ preset: 'custom', format: 'lossless-mkv' }, { kind: 'no-dicom' })).toEqual({ preset: 'custom', format: 'same' })
    const plain = { preset: 'balanced' as const, format: 'h264' as const }
    expect(nextPresetState(plain, { kind: 'no-dicom' })).toBe(plain)
  })
})

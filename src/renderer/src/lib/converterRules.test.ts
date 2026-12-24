import { describe, expect, it } from 'vitest'
import { deIdentifyAfterHideChange, isUnfinishedJob, nextPresetState, unfinishedSources } from './converterRules'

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

describe('isUnfinishedJob / unfinishedSources (T30)', () => {
  it('treats queued, running and paused as unfinished', () => {
    expect(['queued', 'running', 'paused'].every((s) => isUnfinishedJob(s as never))).toBe(true)
    expect(['done', 'error', 'skipped', 'canceled'].some((s) => isUnfinishedJob(s as never))).toBe(false)
  })
  it('re-runs unfinished and failed sources only', () => {
    const sources = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }]
    const jobs = [
      { sourceKey: 'a', status: 'done' as const },
      { sourceKey: 'b', status: 'error' as const },
      { sourceKey: 'c', status: 'paused' as const }
    ]
    expect(unfinishedSources(sources, jobs).map((s) => s.key)).toEqual(['b', 'c'])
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

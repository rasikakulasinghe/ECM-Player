import { describe, expect, it } from 'vitest'
import type { ConverterJobStatus } from '@shared/types'
import { PAUSED_NOTE, RESUME_PENDING, STOPPING, normaliseRestoredJob, normaliseRestoredOptions, settleStoppedRun } from './converterStop'

function job(status: ConverterJobStatus, message: string | null = null) {
  return { status, progressPct: 40, message }
}
const none = { pause: false, cancel: false, resumeWhenStopped: false }

describe('settleStoppedRun', () => {
  it('leaves a run nobody stopped as it ended', () => {
    for (const status of ['done', 'error', 'skipped'] as const) {
      const j = job(status, 'msg')
      expect(settleStoppedRun(j, none)).toBe(false)
      expect(j).toEqual({ status, progressPct: 40, message: 'msg' })
    }
  })

  it('a paused run ends paused with the note, never stuck on "Pausing…" (A-24, E-34)', () => {
    const j = job('paused', STOPPING)
    expect(settleStoppedRun(j, { ...none, pause: true })).toBe(true)
    expect(j).toEqual({ status: 'paused', progressPct: 0, message: PAUSED_NOTE })
  })

  it('a decode or ffmpeg error after Pause does not overwrite the pause (A-24)', () => {
    const j = job('error', 'decode failed')
    settleStoppedRun(j, { ...none, pause: true })
    expect(j.status).toBe('paused')
    expect(j.message).toBe(PAUSED_NOTE)
  })

  it('a run that finished just as Cancel landed ends canceled (E-35)', () => {
    const j = job('done')
    expect(settleStoppedRun(j, { ...none, cancel: true })).toBe(true)
    expect(j).toEqual({ status: 'canceled', progressPct: 0, message: null })
  })

  it('Cancel beats Pause, and a pending Resume', () => {
    const j = job('paused', STOPPING)
    expect(settleStoppedRun(j, { pause: true, cancel: true, resumeWhenStopped: true })).toBe(true)
    expect(j).toEqual({ status: 'canceled', progressPct: 0, message: null })
  })

  it('Cancel beats a run that failed or was skipped', () => {
    for (const status of ['error', 'skipped'] as const) {
      const j = job(status, 'msg')
      settleStoppedRun(j, { ...none, cancel: true })
      expect(j).toEqual({ status: 'canceled', progressPct: 0, message: null })
    }
  })

  it('Resume pressed while stopping requeues once the run has stopped', () => {
    const j = job('paused', RESUME_PENDING)
    settleStoppedRun(j, { ...none, pause: true, resumeWhenStopped: true })
    expect(j).toEqual({ status: 'queued', progressPct: 0, message: null })
  })

  it('a skipped job that was paused ends paused', () => {
    const j = job('skipped', 'Lossless only applies to DICOM')
    settleStoppedRun(j, { ...none, pause: true })
    expect(j).toEqual({ status: 'paused', progressPct: 0, message: PAUSED_NOTE })
  })
})

describe('normaliseRestoredJob', () => {
  it('queues a job a crash left running, from the start (CR-37)', () => {
    expect(normaliseRestoredJob({ status: 'running' as const, message: STOPPING, progressPct: 62 })).toEqual({ status: 'queued', message: null, progressPct: 0 })
  })
  it('turns a saved "Pausing…" into the paused note', () => {
    expect(normaliseRestoredJob({ status: 'paused' as const, message: STOPPING })).toEqual({ status: 'paused', message: PAUSED_NOTE })
  })
  it('requeues a pause that had a pending resume', () => {
    expect(normaliseRestoredJob({ status: 'paused' as const, message: RESUME_PENDING })).toEqual({ status: 'queued', progressPct: 0, message: null })
  })
  it('leaves other jobs alone', () => {
    const j = { status: 'error' as const, message: STOPPING }
    expect(normaliseRestoredJob(j)).toBe(j)
  })
})

describe('the removed dicom-jpegls format (CR-14)', () => {
  const old = { format: 'dicom-jpegls' as never, quality: 18, scalePercent: 100, stripAudio: false, deIdentify: true }

  it('runs a saved batch as lossless-mkv, keeping its other options', () => {
    expect(normaliseRestoredOptions(old)).toEqual({ ...old, format: 'lossless-mkv' })
    expect(normaliseRestoredJob({ status: 'queued' as const, message: null, options: old }).options?.format).toBe('lossless-mkv')
  })

  it('leaves other formats alone', () => {
    const h264 = { ...old, format: 'h264' as const }
    expect(normaliseRestoredOptions(h264)).toBe(h264)
  })
})

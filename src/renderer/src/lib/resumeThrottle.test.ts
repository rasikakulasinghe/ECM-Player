import { describe, expect, it } from 'vitest'
import { shouldSaveResume } from './resumeThrottle'

describe('shouldSaveResume', () => {
  it('saves the first resume point', () => {
    expect(shouldSaveResume(null, { recordingId: 1, positionSeconds: 0 })).toBe(true)
  })

  it('skips an unchanged point (same recording, |Δpos| < 1 s), e.g. while paused', () => {
    const last = { recordingId: 1, positionSeconds: 42 }
    expect(shouldSaveResume(last, { recordingId: 1, positionSeconds: 42 })).toBe(false)
    expect(shouldSaveResume(last, { recordingId: 1, positionSeconds: 42.9 })).toBe(false)
    expect(shouldSaveResume(last, { recordingId: 1, positionSeconds: 41.2 })).toBe(false)
  })

  it('saves once the position moved by at least 1 s, either direction', () => {
    const last = { recordingId: 1, positionSeconds: 42 }
    expect(shouldSaveResume(last, { recordingId: 1, positionSeconds: 47 })).toBe(true)
    expect(shouldSaveResume(last, { recordingId: 1, positionSeconds: 41 })).toBe(true)
  })

  it('saves when the recording changed, even at the same position', () => {
    expect(shouldSaveResume({ recordingId: 1, positionSeconds: 10 }, { recordingId: 2, positionSeconds: 10 })).toBe(true)
  })
})

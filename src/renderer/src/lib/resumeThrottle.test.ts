import { describe, expect, it } from 'vitest'
import { isPlayFailure, resumePositionOf, seekRequestExpired, shouldSaveResume } from './resumeThrottle'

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

it('resumePositionOf keeps the last position while nothing real can replace it (N80)', () => {
  expect(resumePositionOf({ isVideo: true, mediaReady: true, seconds: 42 })).toBe(42)
  expect(resumePositionOf({ isVideo: true, mediaReady: true, seconds: 0 })).toBe(0)
  expect(resumePositionOf({ isVideo: true, mediaReady: false, seconds: 0 })).toBeNull()
  expect(resumePositionOf({ isVideo: false, mediaReady: true, seconds: 0 })).toBeNull()
  expect(resumePositionOf({ isVideo: true, mediaReady: true, seconds: undefined })).toBeNull()
})

it('seekRequestExpired does not count the time a video is being prepared (N82)', () => {
  const at = (over: object): boolean => seekRequestExpired({ askedAt: 0, preparing: false, preparedAt: 0, now: 60_000, ...over })
  expect(at({ preparing: true })).toBe(false)
  expect(at({ preparedAt: 50_000 })).toBe(false)
  expect(at({ preparedAt: 40_000 })).toBe(true)
  expect(at({ now: 15_000 })).toBe(false)
})

it('isPlayFailure ignores an interrupted play (N83)', () => {
  expect(isPlayFailure(new DOMException('x', 'AbortError'))).toBe(false)
  expect(isPlayFailure(new DOMException('x', 'NotSupportedError'))).toBe(true)
})

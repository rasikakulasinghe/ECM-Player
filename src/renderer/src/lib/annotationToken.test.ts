import { describe, expect, it } from 'vitest'
import { adoptedAnnotation, mayAdopt, tokenAfterRead, tokenAfterSave, tokenFor } from './annotationToken'

const T1 = '2026-12-01T10:00:00.000Z'
const T2 = '2026-12-01T10:00:05.000Z'
const T3 = '2026-12-01T10:00:09.000Z'

describe('tokenAfterRead', () => {
  it('takes the first read for a recording', () => {
    expect(tokenAfterRead(null, { recordingId: 7, updatedAt: T1 })).toEqual({ recordingId: 7, updatedAt: T1 })
  })

  it('a re-read of the same recording does not advance the token', () => {
    const t = { recordingId: 7, updatedAt: T1 }
    expect(tokenAfterRead(t, { recordingId: 7, updatedAt: T2 })).toBe(t)
  })

  it('a read for another recording replaces it; no read keeps it', () => {
    const t = { recordingId: 7, updatedAt: T1 }
    expect(tokenAfterRead(t, { recordingId: 8, updatedAt: T2 })).toEqual({ recordingId: 8, updatedAt: T2 })
    expect(tokenAfterRead(t, null)).toBe(t)
  })
})

describe('tokenAfterSave', () => {
  it('quick double save: each save result advances the token straight away', () => {
    let t = tokenAfterRead(null, { recordingId: 7, updatedAt: T1 })
    t = tokenAfterSave(t, 7, T2)
    expect(tokenFor(t, 7)).toBe(T2)
    t = tokenAfterSave(t, 7, T3)
    expect(tokenFor(t, 7)).toBe(T3)
    // The re-read after the first save lands late with T2: the token stays at T3.
    expect(tokenFor(tokenAfterRead(t, { recordingId: 7, updatedAt: T2 }), 7)).toBe(T3)
  })

  it('no returned version (shapes not recorded) keeps the token', () => {
    const t = { recordingId: 7, updatedAt: T1 }
    expect(tokenAfterSave(t, 7, undefined)).toBe(t)
  })

  it('a result for a recording the side no longer shows changes nothing', () => {
    const t = { recordingId: 8, updatedAt: T1 }
    expect(tokenAfterSave(t, 7, T2)).toBe(t)
    expect(tokenAfterSave(null, 7, T2)).toBeNull()
  })
})

describe('tokenFor', () => {
  it('is null for another recording or no token', () => {
    expect(tokenFor({ recordingId: 8, updatedAt: T1 }, 7)).toBeNull()
    expect(tokenFor(null, 7)).toBeNull()
  })
})

describe('mayAdopt', () => {
  const base = { recordingId: 7, shownRecordingId: 7, loadedAnnotationRecordingId: 7, unsavedCount: 0 }

  it('a clean side showing the picture adopts', () => {
    expect(mayAdopt(base)).toBe(true)
  })

  it('a dirty side keeps its layer (and old token) unless forced', () => {
    expect(mayAdopt({ ...base, unsavedCount: 2 })).toBe(false)
    expect(mayAdopt({ ...base, unsavedCount: 2, force: true })).toBe(true)
  })

  it('not when showing another picture or its annotation is not loaded', () => {
    expect(mayAdopt({ ...base, shownRecordingId: 8 })).toBe(false)
    expect(mayAdopt({ ...base, shownRecordingId: null })).toBe(false)
    expect(mayAdopt({ ...base, loadedAnnotationRecordingId: null, force: true })).toBe(false)
  })

  it('dirty side keeps old token: its next save sends the old version', () => {
    const t = { recordingId: 7, updatedAt: T1 }
    // The other side saved T2; this side declines the adopt, so its token is unchanged.
    const after = mayAdopt({ ...base, unsavedCount: 1 }) ? tokenAfterSave(t, 7, T2) : t
    expect(tokenFor(after, 7)).toBe(T1)
  })
})

describe('adoptedAnnotation (N85)', () => {
  const current = { recordingId: 5, shapesJson: '[]', updatedAt: T1, view: { brightness: 100, contrast: 100 } }
  it('takes the brightness of a save made on the other side with its drawings', () => {
    const saved = { shapesJson: '[1]', updatedAt: T2, view: { brightness: 130, contrast: 90 } }
    expect(adoptedAnnotation(current, saved)).toEqual({ recordingId: 5, ...saved })
  })
  it('keeps its own when the save names none', () => {
    expect(adoptedAnnotation(current, { shapesJson: '[1]', updatedAt: T2 }).view).toEqual(current.view)
  })
})

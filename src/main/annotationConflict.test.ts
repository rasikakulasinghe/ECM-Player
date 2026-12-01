import { describe, expect, it } from 'vitest'
import { annotationSaveConflict, parseSaveAnnotatedOptions } from './annotationConflict'

const T1 = '2026-12-01T10:00:00.000Z'
const T2 = '2026-12-01T10:00:05.123Z'

describe('annotationSaveConflict', () => {
  it('allows a normal re-save when the token matches the stored row', () => {
    expect(annotationSaveConflict({ updatedAt: T1 }, true, T1)).toBeNull()
  })

  it('refuses as stale when the other side saved first', () => {
    expect(annotationSaveConflict({ updatedAt: T2 }, true, T1)).toBe('stale')
  })

  it('refuses as stale when no token was sent', () => {
    expect(annotationSaveConflict({ updatedAt: T1 }, true, null)).toBe('stale')
  })

  it('reports loading when the renderer did not composite from the base (checked before the token)', () => {
    expect(annotationSaveConflict({ updatedAt: T1 }, false, T1)).toBe('loading')
    expect(annotationSaveConflict({ updatedAt: T2 }, false, T1)).toBe('loading')
  })

  it('has nothing to decide without a stored annotation (a first-time save)', () => {
    expect(annotationSaveConflict(null, false, null)).toBeNull()
    expect(annotationSaveConflict(null, true, T1)).toBeNull()
  })

  it('a quick second save with the token from the first save result succeeds', () => {
    // First save moved the row to T2 and returned T2; the second save sends T2.
    expect(annotationSaveConflict({ updatedAt: T2 }, true, T2)).toBeNull()
  })
})

describe('annotationSaveConflict with asNewCopy', () => {
  it('skips the stale check (a copy overwrites nothing), even without a token', () => {
    expect(annotationSaveConflict({ updatedAt: T2 }, true, null, true)).toBeNull()
    expect(annotationSaveConflict({ updatedAt: T2 }, true, T1, true)).toBeNull()
  })

  it('still reports loading when not composited from the base', () => {
    expect(annotationSaveConflict({ updatedAt: T1 }, false, null, true)).toBe('loading')
  })
})

describe('parseSaveAnnotatedOptions', () => {
  it('reads well-formed options', () => {
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: T1, asNewCopy: true })).toEqual({ expectedUpdatedAt: T1, asNewCopy: true })
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: T1 })).toEqual({ expectedUpdatedAt: T1, asNewCopy: false })
  })

  it('falls back to no token and no copy for missing or garbage options', () => {
    const none = { expectedUpdatedAt: null, asNewCopy: false }
    expect(parseSaveAnnotatedOptions(undefined)).toEqual(none)
    expect(parseSaveAnnotatedOptions(null)).toEqual(none)
    expect(parseSaveAnnotatedOptions('x')).toEqual(none)
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: 5, asNewCopy: 'yes' })).toEqual(none)
  })
})

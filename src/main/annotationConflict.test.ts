import { describe, expect, it } from 'vitest'
import { annotationSaveConflict, parseSaveAnnotatedOptions, planAnnotatedSave, newPictureBase } from './annotationConflict'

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
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: T1, asNewCopy: true })).toEqual({ expectedUpdatedAt: T1, asNewCopy: true, view: null })
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: T1 })).toEqual({ expectedUpdatedAt: T1, asNewCopy: false, view: null })
    // D9: the sun baked into the save.
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: null, view: { brightness: 120, contrast: 80 } }).view).toEqual({ brightness: 120, contrast: 80 })
  })

  it('falls back to no token and no copy for missing or garbage options', () => {
    const none = { expectedUpdatedAt: null, asNewCopy: false, view: null }
    expect(parseSaveAnnotatedOptions(undefined)).toEqual(none)
    expect(parseSaveAnnotatedOptions(null)).toEqual(none)
    expect(parseSaveAnnotatedOptions('x')).toEqual(none)
    expect(parseSaveAnnotatedOptions({ expectedUpdatedAt: 5, asNewCopy: 'yes' })).toEqual(none)
  })
})

it('newPictureBase takes the stored base, never the annotated file (NT21)', () => {
  expect(newPictureBase('C:/v/a_annotated.png', { basePath: 'C:/u/base.png' })).toBe('C:/u/base.png')
  expect(newPictureBase('C:/v/a.png', null)).toBe('C:/v/a.png')
})

describe('planAnnotatedSave (V-2)', () => {
  const stored = { updatedAt: 'T1' }
  const plan = (over: Partial<Parameters<typeof planAnnotatedSave>[0]>): ReturnType<typeof planAnnotatedSave> =>
    planAnnotatedSave({ kind: 'image', stored, compositedFromBase: true, options: { expectedUpdatedAt: 'T1', asNewCopy: false }, ...over })

  it('overwrites an annotated picture in place when the version matches', () => {
    expect(plan({})).toBe('overwrite')
  })
  it('refuses a save composited onto the burned-in file, or on a stale version', () => {
    expect(plan({ compositedFromBase: false })).toBe('refuse-loading')
    expect(plan({ options: { expectedUpdatedAt: 'T0', asNewCopy: false } })).toBe('refuse-stale')
    expect(plan({ options: { expectedUpdatedAt: null, asNewCopy: false } })).toBe('refuse-stale')
  })
  it('"Save as new picture" is allowed on a stale version but not while loading', () => {
    expect(plan({ options: { expectedUpdatedAt: 'T0', asNewCopy: true } })).toBe('copy-of-annotated')
    expect(plan({ compositedFromBase: false, options: { expectedUpdatedAt: 'T0', asNewCopy: true } })).toBe('refuse-loading')
  })
  it('a picture with no annotation becomes a new picture; a video frame is saved with its own base', () => {
    expect(plan({ stored: null })).toBe('new-picture')
    expect(plan({ kind: 'video', stored: null })).toBe('video')
    expect(plan({ kind: 'video', stored })).toBe('video')
  })
})

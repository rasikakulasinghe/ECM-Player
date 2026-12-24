import { describe, expect, it } from 'vitest'
import type { Annotation } from '@shared/types'
import { annotationAfterLoad } from './annotationAfterLoad'

const of = (recordingId: number): Annotation => ({ recordingId }) as Annotation

describe('annotationAfterLoad (E-81)', () => {
  it('shows what was read, including nothing', () => {
    expect(annotationAfterLoad(of(1), 1, { ok: true, annotation: null })).toBeNull()
    const read = of(1)
    expect(annotationAfterLoad(null, 1, { ok: true, annotation: read })).toBe(read)
  })
  it("keeps this recording's annotation when the re-read fails, but not another's", () => {
    expect(annotationAfterLoad(of(1), 1, { ok: false })).toBeUndefined()
    expect(annotationAfterLoad(of(2), 1, { ok: false })).toBeNull()
    expect(annotationAfterLoad(null, 1, { ok: false })).toBeNull()
  })
})

it('annotationAfterLoad: a read nobody waits for any more changes nothing (NT34)', () => {
  expect(annotationAfterLoad(null, 1, { ok: true, annotation: of(1) }, false)).toBeUndefined()
  expect(annotationAfterLoad(of(2), 1, { ok: false }, false)).toBeUndefined()
})

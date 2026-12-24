import { describe, expect, it } from 'vitest'
import type { Annotation } from '@shared/types'
import { annotatedSavePlan } from './annotatedSave'

const annotation = { recordingId: 1, basePath: 'C:/base.png' } as Annotation
const frame = { source: {} as CanvasImageSource, width: 10, height: 8, filter: 'brightness(130%)', shapes: [] }

describe('annotatedSavePlan (NT36)', () => {
  it('saves an annotated picture in place, on its clean base, with the version it started from', () => {
    const plan = annotatedSavePlan({ isPicture: true, recordingId: 1, annotation, token: 'T1' })
    expect(plan).toMatchObject({ inPlace: true, basePath: 'C:/base.png', expectedUpdatedAt: 'T1' })
    expect(plan.layers(frame)).toEqual({ picture: frame, clean: null })
  })
  it('makes a new picture of one without drawings, or while another picture\'s are still held', () => {
    for (const other of [null, { ...annotation, recordingId: 2 }]) {
      expect(annotatedSavePlan({ isPicture: true, recordingId: 1, annotation: other, token: 'T1' })).toMatchObject({ inPlace: false, basePath: null, expectedUpdatedAt: null })
    }
  })
  it('keeps the clean frame of a video, without brightness or drawings', () => {
    const plan = annotatedSavePlan({ isPicture: false, recordingId: 1, annotation, token: 'T1' })
    expect(plan).toMatchObject({ inPlace: false, basePath: null, expectedUpdatedAt: null })
    expect(plan.layers(frame).clean).toEqual({ source: frame.source, width: 10, height: 8 })
  })
})

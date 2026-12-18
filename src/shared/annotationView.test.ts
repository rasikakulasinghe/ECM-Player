import { describe, expect, it } from 'vitest'
import { parseAnnotationView } from './annotationView'

describe('parseAnnotationView (D9)', () => {
  it('reads an object or its JSON', () => {
    expect(parseAnnotationView({ brightness: 120, contrast: 90 })).toEqual({ brightness: 120, contrast: 90 })
    expect(parseAnnotationView('{"brightness":110,"contrast":100}')).toEqual({ brightness: 110, contrast: 100 })
  })
  it('keeps values within the sliders', () => {
    expect(parseAnnotationView({ brightness: 999, contrast: -4 })).toEqual({ brightness: 150, contrast: 50 })
  })
  it('is null for anything else', () => {
    expect(parseAnnotationView(null)).toBeNull()
    expect(parseAnnotationView('not json')).toBeNull()
    expect(parseAnnotationView({ brightness: 'x', contrast: 100 })).toBeNull()
    expect(parseAnnotationView({ brightness: Number.NaN, contrast: 100 })).toBeNull()
  })
})

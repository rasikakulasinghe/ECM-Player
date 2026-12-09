import { describe, expect, it } from 'vitest'
import { batchCrf, sliderQuality } from './converterQuality'

describe('converter quality', () => {
  it('raises a preset CRF for H.265 only', () => {
    expect(batchCrf(18, { format: 'h265', preset: 'visually-lossless' })).toBe(22)
    expect(batchCrf(18, { format: 'h265', preset: 'custom' })).toBe(18)
    expect(batchCrf(18, { format: 'h264', preset: 'visually-lossless' })).toBe(18)
  })

  it('restores the slider so a resumed batch is not raised twice (CR-34)', () => {
    const choice = { format: 'h265', preset: 'visually-lossless' } as const
    expect(batchCrf(sliderQuality(22, choice), choice)).toBe(22)
    expect(sliderQuality(22, { format: 'h265' })).toBe(22)
  })
})

import { describe, expect, it } from 'vitest'
import { frameByteSize, planRawPixels } from './dicomPixels'

describe('planRawPixels', () => {
  it('plain 8-bit gray and RGB need no filter', () => {
    expect(planRawPixels({ samplesPerPixel: 1, bitsAllocated: 8, photometric: 'MONOCHROME2' })).toEqual({ ok: true, format: 'gray8', filter: null })
    expect(planRawPixels({ samplesPerPixel: 3, bitsAllocated: 8, photometric: 'RGB', planarConfiguration: 0 })).toEqual({ ok: true, format: 'rgb24', filter: null })
  })
  it('MONOCHROME1 is inverted', () => {
    expect(planRawPixels({ samplesPerPixel: 1, bitsAllocated: 8, photometric: 'MONOCHROME1' })).toEqual({ ok: true, format: 'gray8', filter: 'negate' })
  })
  it('12-bit data in 16 bits is scaled to full range', () => {
    const plan = planRawPixels({ samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, photometric: 'MONOCHROME2' })
    expect(plan).toMatchObject({ ok: true, format: 'gray16le' })
    expect(plan.ok && plan.filter).toContain('val*16')
  })
  it('refuses combinations it cannot show correctly', () => {
    expect(planRawPixels({ samplesPerPixel: 3, bitsAllocated: 8, photometric: 'YBR_FULL' }).ok).toBe(false)
    expect(planRawPixels({ samplesPerPixel: 3, bitsAllocated: 8, photometric: 'RGB', planarConfiguration: 1 }).ok).toBe(false)
    expect(planRawPixels({ samplesPerPixel: 1, bitsAllocated: 16, pixelRepresentation: 1 }).ok).toBe(false)
    expect(planRawPixels({ samplesPerPixel: 1, bitsAllocated: 32 }).ok).toBe(false)
  })
})

describe('frameByteSize', () => {
  it('computes the size and rejects a missing geometry', () => {
    expect(frameByteSize(4, 5, 3, 8)).toBe(60)
    expect(frameByteSize(4, 5, 1, 16)).toBe(40)
    expect(frameByteSize(0, 5, 1, 8)).toBe(0)
  })
})

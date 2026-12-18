import { describe, expect, it } from 'vitest'
import { DEFAULT_DICOM_FPS, fragmentsForFrame, frameByteSize, frameRateFor, planRawPixels } from './dicomPixels'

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
    // Pinned: `lutyuv` and `lut` are not exact on gray16, and geq needs nearest interpolation (CR-14).
    expect(plan.ok && plan.filter).toBe('geq=lum=clip(lum(X\\,Y)*16\\,0\\,65535):interpolation=nearest')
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

describe('frameRateFor (F24)', () => {
  it('prefers Frame Time, then the Frame Time Vector, Cine Rate and the recommended rate', () => {
    expect(frameRateFor({ frameTime: 20, cineRate: 30 })).toBe(50)
    expect(frameRateFor({ frameTimeVector: '0\\40\\40\\40', cineRate: 30 })).toBe(25)
    expect(frameRateFor({ cineRate: 30, recommendedRate: 60 })).toBe(30)
    expect(frameRateFor({ recommendedRate: 60 })).toBe(60)
  })
  it('falls back to 15 and skips nonsense', () => {
    expect(frameRateFor({})).toBe(DEFAULT_DICOM_FPS)
    expect(frameRateFor({ frameTime: 0, cineRate: -1, recommendedRate: 25 })).toBe(25)
  })
})

describe('fragmentsForFrame', () => {
  it('one frame takes every fragment; matching counts take one each; otherwise unknown', () => {
    expect(fragmentsForFrame(0, 1, 3)).toEqual({ start: 0, count: 3 })
    expect(fragmentsForFrame(2, 4, 4)).toEqual({ start: 2, count: 1 })
    expect(fragmentsForFrame(1, 4, 9)).toBeNull()
  })
})

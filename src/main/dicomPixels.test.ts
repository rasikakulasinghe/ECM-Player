import { describe, expect, it } from 'vitest'
import { DEFAULT_DICOM_FPS, bitLayoutError, fragmentsForFrame, frameByteSize, frameRateFor, greyRangeOf, planRawPixels } from './dicomPixels'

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
    expect(plan.ok && plan.filter).toBe('geq=lum=bitand(lum(X\\,Y)\\,4095)*16:interpolation=nearest')
  })
  it('8-bit grey in fewer bits is masked and scaled the same way; colour is refused (N37)', () => {
    const plan = planRawPixels({ samplesPerPixel: 1, bitsAllocated: 8, bitsStored: 6, highBit: 5, photometric: 'MONOCHROME1' })
    expect(plan).toEqual({ ok: true, format: 'gray8', filter: 'geq=lum=bitand(lum(X\\,Y)\\,63)*4:interpolation=nearest,negate' })
    expect(planRawPixels({ samplesPerPixel: 3, bitsAllocated: 8, bitsStored: 6, photometric: 'RGB' }).ok).toBe(false)
  })
  it('refuses unusual bit layouts (N37)', () => {
    const gray = { samplesPerPixel: 1, bitsAllocated: 16, photometric: 'MONOCHROME2' }
    expect(planRawPixels({ ...gray, bitsStored: 12, highBit: 11 }).ok).toBe(true)
    // Stored in the upper bits of the word.
    expect(planRawPixels({ ...gray, bitsStored: 12, highBit: 15 }).ok).toBe(false)
    expect(planRawPixels({ ...gray, bitsStored: 17, highBit: 16 }).ok).toBe(false)
    expect(planRawPixels({ ...gray, bitsAllocated: 8, bitsStored: 12, highBit: 11 }).ok).toBe(false)
    expect(planRawPixels({ ...gray, bitsStored: 0 }).ok).toBe(false)
    expect(bitLayoutError({ bitsAllocated: 8 })).toBeNull()
    expect(bitLayoutError({ bitsAllocated: 8, bitsStored: 8, highBit: 6 })).toMatch(/high bit=6/)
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

describe('the window of a DICOM picture (N38)', () => {
  const gray = { samplesPerPixel: 1, bitsAllocated: 16, bitsStored: 12, photometric: 'MONOCHROME2' }
  it('gives the stored values shown as black and white', () => {
    expect(greyRangeOf({ center: 150, width: 101 })).toEqual({ black: 99.5, white: 199.5 })
    expect(greyRangeOf({ center: 40, width: 401, slope: 2, intercept: -1000 })).toEqual({ black: 419.75, white: 619.75 })
    expect(greyRangeOf({ center: 100, width: 50, shape: 'LINEAR_EXACT' })).toEqual({ black: 75, white: 125 })
  })
  it('ignores one that is missing or makes no sense', () => {
    for (const tags of [{}, { center: 5 }, { center: 5, width: 1 }, { center: 5, width: -3 }, { center: NaN, width: 9 }, { center: 5, width: 9, slope: 0 }, { center: 5, width: 9, shape: 'SIGMOID' }]) {
      expect(greyRangeOf(tags), JSON.stringify(tags)).toBeNull()
    }
    // Outside everything 12 bits can hold: a blank picture.
    const plain = planRawPixels(gray)
    expect(planRawPixels({ ...gray, window: { black: 5000, white: 6000 } })).toEqual(plain)
    expect(planRawPixels({ ...gray, window: { black: -90, white: 0 } })).toEqual(plain)
  })
  it('takes the place of the plain scaling, before MONOCHROME1 is inverted, and leaves colour alone', () => {
    const filter = 'geq=lum=clip(round((bitand(lum(X\\,Y)\\,4095)-(99.5))/(100)*65535)\\,0\\,65535):interpolation=nearest'
    const window = { black: 99.5, white: 199.5 }
    expect(planRawPixels({ ...gray, window })).toMatchObject({ filter })
    expect(planRawPixels({ ...gray, photometric: 'MONOCHROME1', window })).toMatchObject({ filter: `${filter},negate` })
    expect(planRawPixels({ samplesPerPixel: 3, bitsAllocated: 8, photometric: 'RGB', window })).toMatchObject({ filter: null })
  })
})

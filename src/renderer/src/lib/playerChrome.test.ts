import { describe, expect, it } from 'vitest'
import { SLIDER_PAGE_SECONDS, formatTime, seekPercent, sliderKeySeek, stageInfoLine, timeAtFraction } from './playerChrome'

describe('formatTime', () => {
  it('formats minutes, seconds and hundredths', () => {
    expect(formatTime(9)).toBe('00:09.00')
    expect(formatTime(75.5)).toBe('01:15.50')
  })

  it('never shows NaN or a 60th second', () => {
    expect(formatTime(NaN)).toBe('00:00.00')
    expect(formatTime(-3)).toBe('00:00.00')
    expect(formatTime(Infinity)).toBe('00:00.00')
    expect(formatTime(59.999)).toBe('01:00.00')
  })
})

describe('seekPercent', () => {
  it('is the share of the length played', () => {
    expect(seekPercent(3, 9)).toBeCloseTo(33.333, 2)
    expect(seekPercent(9, 9)).toBe(100)
  })

  it('is 0 for an unknown length and clamped to 0–100', () => {
    expect(seekPercent(3, 0)).toBe(0)
    expect(seekPercent(3, NaN)).toBe(0)
    expect(seekPercent(12, 9)).toBe(100)
    expect(seekPercent(-1, 9)).toBe(0)
  })
})

describe('stageInfoLine', () => {
  it('shows patient, frame and fps for a video', () => {
    expect(stageInfoLine({ patientId: '204817', isImage: false, frame: 0, frameCount: 450, fps: 50 })).toBe('204817 · Frame 0 / 450 · 50 fps')
  })

  it('says Still image for a picture', () => {
    expect(stageInfoLine({ patientId: '204817', isImage: true, frame: 0, frameCount: null, fps: null })).toBe('204817 · Still image')
  })

  it('leaves out missing parts, never null or NaN', () => {
    expect(stageInfoLine({ patientId: null, isImage: false, frame: 12, frameCount: null, fps: null })).toBe('')
    expect(stageInfoLine({ patientId: undefined, isImage: false, frame: NaN, frameCount: 450, fps: null })).toBe('Frame 0 / 450')
    expect(stageInfoLine({ patientId: '204817', isImage: false, frame: 3, frameCount: null, fps: 29.97 })).toBe('204817 · 29.97 fps')
    expect(stageInfoLine({ patientId: null, isImage: true, frame: 0, frameCount: null, fps: null })).toBe('Still image')
  })
})

describe('timeAtFraction', () => {
  it('maps a share of the time line to a time, clamped to 0–1', () => {
    expect(timeAtFraction(0.5, 9)).toBe(4.5)
    expect(timeAtFraction(-0.2, 9)).toBe(0)
    expect(timeAtFraction(1.4, 9)).toBe(9)
  })

  it('is 0 for an unknown or non-positive length', () => {
    expect(timeAtFraction(0.5, 0)).toBe(0)
    expect(timeAtFraction(0.5, -3)).toBe(0)
    expect(timeAtFraction(0.5, NaN)).toBe(0)
    expect(timeAtFraction(NaN, 9)).toBe(0)
  })
})

describe('sliderKeySeek', () => {
  it('Home / End go to the start and the end', () => {
    expect(sliderKeySeek('Home', 4, 9)).toBe(0)
    expect(sliderKeySeek('End', 4, 9)).toBe(9)
  })

  it('Page Up / Down move by a page, clamped to [0, duration]', () => {
    expect(sliderKeySeek('PageUp', 2, 9)).toBe(2 + SLIDER_PAGE_SECONDS)
    expect(sliderKeySeek('PageUp', 7, 9)).toBe(9)
    expect(sliderKeySeek('PageDown', 7, 9)).toBe(7 - SLIDER_PAGE_SECONDS)
    expect(sliderKeySeek('PageDown', 2, 9)).toBe(0)
    expect(sliderKeySeek('End', 2, 0)).toBe(0)
  })

  it('is null for other keys', () => {
    expect(sliderKeySeek('ArrowRight', 2, 9)).toBeNull()
    expect(sliderKeySeek(' ', 2, 9)).toBeNull()
  })
})

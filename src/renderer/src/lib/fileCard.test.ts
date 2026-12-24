import { describe, expect, it } from 'vitest'
import { captureChip, cardBadge, cardMeta, formatCardDate, formatCardDuration, tileLabel } from './fileCard'

describe('formatCardDate', () => {
  it('treats a date that cannot exist as unreadable (F60)', () => {
    expect(formatCardDate('2026-13-45')).toBeNull()
    expect(formatCardDate('2026-02-30')).toBeNull()
    expect(formatCardDate('2024-02-29')).toBe('02/29/2024')
  })

  it('shows the named day for a date or a local date-time', () => {
    expect(formatCardDate('2026-09-12')).toBe('09/12/2026')
    expect(formatCardDate('2026-10-31T23:59:51.887')).toBe('10/31/2026')
  })
  it('shows the local day of a zoned time', () => {
    const d = new Date(2026, 8, 12, 12, 0, 0)
    expect(formatCardDate(d.toISOString())).toBe('09/12/2026')
  })
  it('is null for missing or unreadable values', () => {
    expect(formatCardDate(null)).toBeNull()
    expect(formatCardDate('yesterday')).toBeNull()
  })
})

describe('formatCardDuration', () => {
  it('formats mm:ss', () => {
    expect(formatCardDuration(9)).toBe('00:09')
    expect(formatCardDuration(75.4)).toBe('01:15')
    expect(formatCardDuration(59.7)).toBe('01:00')
  })
  it('never shows a clip as 00:00 (N135)', () => {
    expect(formatCardDuration(0.3)).toBe('00:01')
  })
  it('is null when unknown', () => {
    expect(formatCardDuration(null)).toBeNull()
    expect(formatCardDuration(0)).toBeNull()
  })
})

describe('cardMeta', () => {
  it('joins date, length and fps for a video', () => {
    expect(cardMeta({ kind: 'video', capturedAt: '2026-09-12', duration: 9, fps: 50 })).toBe('09/12/2026 · 00:09 · 50 fps')
  })
  it('says Picture for a still', () => {
    expect(cardMeta({ kind: 'image', capturedAt: '2026-09-12', duration: null, fps: null })).toBe('09/12/2026 · Picture')
  })
  it('leaves missing values out without a stray separator', () => {
    expect(cardMeta({ kind: 'video', capturedAt: null, duration: null, fps: 29.97 })).toBe('29.97 fps')
    expect(cardMeta({ kind: 'video', capturedAt: null, duration: 11, fps: null })).toBe('00:11')
    expect(cardMeta({ kind: 'video', capturedAt: null, duration: null, fps: null })).toBe('')
    expect(cardMeta({ kind: 'image', capturedAt: null, duration: null, fps: null })).toBe('Picture')
  })
  it("falls back to the visit's date", () => {
    expect(cardMeta({ kind: 'image', capturedAt: null, duration: null, fps: null }, '2026-08-25')).toBe('08/25/2026 · Picture')
  })
})

describe('tileLabel', () => {
  it('shows the length or Picture', () => {
    expect(tileLabel({ kind: 'video', duration: 14 })).toBe('00:14')
    expect(tileLabel({ kind: 'image', duration: null })).toBe('Picture')
    expect(tileLabel({ kind: 'video', duration: null })).toBeNull()
  })
})

describe('captureChip', () => {
  it('reads the frame number from the name', () => {
    expect(captureChip({ source: 'capture', fileName: 'x_f96.png' })).toBe('CAPTURE f96')
    expect(captureChip({ source: 'capture', fileName: 'x_f96_annotated.png' })).toBe('CAPTURE f96')
    expect(captureChip({ source: 'capture', fileName: 'x_f96_f0 (2).png' })).toBe('CAPTURE f96')
  })
  it('keeps a real frame 0', () => {
    expect(captureChip({ source: 'capture', fileName: 'x_f0.png' })).toBe('CAPTURE f0')
  })
  it('says only CAPTURE without a frame number', () => {
    expect(captureChip({ source: 'capture', fileName: 'x.png' })).toBe('CAPTURE')
    expect(captureChip({ source: 'capture', fileName: 'x_f12abc.png' })).toBe('CAPTURE')
  })
  it('is null for other files', () => {
    expect(captureChip({ source: null, fileName: 'x_f96.png' })).toBeNull()
    expect(captureChip({ source: 'converted', fileName: 'x_f96.mp4' })).toBeNull()
  })
})

describe('cardBadge', () => {
  it('shows IMG for a capture, whatever its study type', () => {
    expect(cardBadge({ source: 'capture', kind: 'image', studyType: 'ECHO' }).label).toBe('IMG')
    expect(cardBadge({ source: null, kind: 'video', studyType: 'ECHO' }).label).toBe('ECHO')
  })
})

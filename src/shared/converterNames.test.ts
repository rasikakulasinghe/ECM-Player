import { describe, expect, it } from 'vitest'
import { fileSlug, hideSourceLabel } from './converterNames'

describe('hideSourceLabel', () => {
  const label = 'DOE JOHN — LV 4C'
  const masked = 'Patient 1 — LV 4C'

  it('hides the label as shown and as it appears in an output path or an error', () => {
    expect(hideSourceLabel(label, label, masked)).toBe(masked)
    expect(hideSourceLabel(`D:/out/${fileSlug(label)}_2.mp4`, label, masked)).toBe('D:/out/Patient_1_—_LV_4C_2.mp4')
    expect(hideSourceLabel(`Command failed: ffmpeg out/${fileSlug(label)}.mp4.part`, label, masked)).not.toContain('DOE')
  })

  it('replaces whole words only (F41)', () => {
    expect(hideSourceLabel('LI_2.mp4 from SLICE LINE', 'LI', 'P1')).toBe('P1_2.mp4 from SLICE LINE')
  })

  it('leaves text alone for a label that names nothing (F41)', () => {
    expect(hideSourceLabel('file.mp4: could not read file', '???', 'P1')).toBe('file.mp4: could not read file')
    expect(hideSourceLabel('some text', '', 'P1')).toBe('some text')
  })

  it('leaves text alone for a source with nothing to hide', () => {
    expect(hideSourceLabel('D:/out/clip.mp4', 'clip.avi', undefined)).toBe('D:/out/clip.mp4')
  })

  it('drops characters a file name cannot have', () => {
    expect(fileSlug('a\\b/c:d')).toBe('abcd')
  })
})

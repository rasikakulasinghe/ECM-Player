import { describe, expect, it } from 'vitest'
import { finalOutputName, outputStem } from './converterName'

const jobId = '3f9a1c2e-7b44-4d1a-9e0f-123456789abc'

describe('finalOutputName (CR-36)', () => {
  const names = (): (() => string) => {
    let n = 2
    return () => `D:/Out/clip_${n++}.mp4`
  }

  it("keeps the job's own reserved name, whatever its case", () => {
    expect(finalOutputName('D:/Out/clip.mp4', names(), () => false, new Set(['d:/out/clip.mp4']))).toBe('D:/Out/clip.mp4')
  })

  it('skips names with a file or reserved by another job', () => {
    const inUse = new Set(['d:/out/clip.mp4', 'd:/out/clip_2.mp4'])
    expect(finalOutputName('D:/Out/clip.mp4', names(), (p) => p === 'D:/Out/clip.mp4', inUse)).toBe('D:/Out/clip_3.mp4')
  })
})

describe('converter output stem', () => {
  it('de-identified: a neutral stem from the job id, never the source name', () => {
    expect(outputStem('05996_26_BONAKA_20261031120551887.mp4', jobId, true, false)).toBe('converted_3f9a1c2e')
    expect(outputStem('JANE DOE — LV', jobId, true, false)).toBe('converted_3f9a1c2e')
  })

  it('otherwise: the source name without its extension, made safe', () => {
    expect(outputStem('05996_26_BONAKA_20261031120551887.mp4', jobId, false, false)).toBe('05996_26_BONAKA_20261031120551887')
    expect(outputStem('LV view: 4ch?.avi', jobId, false, false)).toBe('LV_view_4ch')
    expect(outputStem('   ', jobId, false, false)).toBe('file')
  })

  it('is valid on Windows: no trailing dots or spaces, no reserved device names', () => {
    expect(outputStem('scan. ', jobId, false, false)).toBe('scan')
    expect(outputStem('CON.mp4', jobId, false, false)).toBe('_CON')
    expect(outputStem('nul', jobId, false, false)).toBe('_nul')
    expect(outputStem('...', jobId, false, false)).toBe('file')
  })
})

describe('outputStem extensions (CR-35)', () => {
  it('drops the extension from the end only', () => {
    expect(outputStem('a.mp4_clip.mp4', 'id', false, false)).toBe('a.mp4_clip')
  })
  it('keeps a DICOM series description whole', () => {
    expect(outputStem('LV 2.5', 'id', false, true)).toBe('LV_2.5')
  })
})

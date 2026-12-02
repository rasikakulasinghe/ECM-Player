import { describe, expect, it } from 'vitest'
import { outputStem } from './converterName'

const jobId = '3f9a1c2e-7b44-4d1a-9e0f-123456789abc'

describe('converter output stem', () => {
  it('de-identified: a neutral stem from the job id, never the source name', () => {
    expect(outputStem('05996_26_BONAKA_20261031120551887.mp4', jobId, true)).toBe('converted_3f9a1c2e')
    expect(outputStem('JANE DOE — LV', jobId, true)).toBe('converted_3f9a1c2e')
  })

  it('otherwise: the source name without its extension, made safe', () => {
    expect(outputStem('05996_26_BONAKA_20261031120551887.mp4', jobId, false)).toBe('05996_26_BONAKA_20261031120551887')
    expect(outputStem('LV view: 4ch?.avi', jobId, false)).toBe('LV_view_4ch')
    expect(outputStem('   ', jobId, false)).toBe('file')
  })

  it('is valid on Windows: no trailing dots or spaces, no reserved device names', () => {
    expect(outputStem('scan. ', jobId, false)).toBe('scan')
    expect(outputStem('CON.mp4', jobId, false)).toBe('_CON')
    expect(outputStem('nul', jobId, false)).toBe('_nul')
    expect(outputStem('...', jobId, false)).toBe('file')
  })
})

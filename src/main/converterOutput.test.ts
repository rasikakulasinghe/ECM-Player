import { describe, expect, it } from 'vitest'
import { isConverterOutput } from './converterOutput'

const jobs = [{ outputPath: 'D:\\Out\\copy.mp4' }, { outputPath: null }, {}]

describe('isConverterOutput', () => {
  it('accepts only a path a job produced, whatever its case', () => {
    expect(isConverterOutput(jobs, 'd:\\out\\COPY.mp4')).toBe(true)
    for (const path of ['D:\\Out\\other.mp4', 'D:\\Out', 'C:\\Windows\\System32\\cmd.exe', '', undefined, 7]) {
      expect(isConverterOutput(jobs, path)).toBe(false)
    }
  })
})

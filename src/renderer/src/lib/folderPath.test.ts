import { describe, expect, it } from 'vitest'
import { normalizeFolderPath } from './folderPath'

describe('normalizeFolderPath (F60)', () => {
  it('ignores case, trailing separators and which separator is used', () => {
    expect(normalizeFolderPath('D:/Exports/Teaching/')).toBe(normalizeFolderPath('d:\\exports\\teaching'))
  })
})

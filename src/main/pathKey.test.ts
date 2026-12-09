import { describe, expect, it } from 'vitest'
import { pathKey } from './pathKey'

describe('pathKey', () => {
  it('folds case and separators on win32', () => {
    expect(pathKey('D:\\Rec\\a.mp4', 'win32')).toBe(pathKey('d:/rec/A.MP4', 'win32'))
  })
  it('leaves other platforms untouched', () => {
    expect(pathKey('/Rec/a.mp4', 'linux')).toBe('/Rec/a.mp4')
    expect(pathKey('/Rec/a.mp4', 'linux')).not.toBe(pathKey('/rec/A.mp4', 'linux'))
  })
})

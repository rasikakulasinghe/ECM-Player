import { describe, expect, it } from 'vitest'
import { nearest, normalizeFolderPath, pushRecentFolder } from './folderPath'

describe('normalizeFolderPath (F60)', () => {
  it('ignores case, trailing separators and which separator is used', () => {
    expect(normalizeFolderPath('D:/Exports/Teaching/')).toBe(normalizeFolderPath('d:\\exports\\teaching'))
  })
})

describe('pushRecentFolder (F86, T34)', () => {
  it('puts the folder first and drops another spelling of it', () => {
    expect(pushRecentFolder(['D:/a', 'd:\\B\\', 'C:/c'], 'D:\\b')).toEqual(['D:\\b', 'D:/a', 'C:/c'])
  })
  it('keeps at most five', () => {
    expect(pushRecentFolder(['1', '2', '3', '4', '5'], '6')).toEqual(['6', '1', '2', '3', '4'])
  })
})

describe('nearest (T38)', () => {
  it('picks the closest value, and the first one on a tie', () => {
    expect(nearest(4, [1, 3, 5, 10])).toBe(3)
    expect(nearest(0.75, [0.5, 1, 1.5])).toBe(0.5)
    expect(nearest(7, [1, 3, 5, 10])).toBe(5)
    expect(nearest(100, [1, 3, 5, 10])).toBe(10)
  })
})

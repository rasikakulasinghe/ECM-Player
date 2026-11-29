import { describe, expect, it } from 'vitest'
import { toFileUrl } from './fileUrl'

describe('toFileUrl', () => {
  it('converts Windows paths to file URLs', () => {
    expect(toFileUrl('C:\\Patients\\Jane Doe\\echo 1.mp4')).toBe('file:///C:/Patients/Jane%20Doe/echo%201.mp4')
  })

  it('escapes ? and # so they stay part of the path', () => {
    expect(toFileUrl('C:\\a?b\\c#1.png')).toBe('file:///C:/a%3Fb/c%231.png')
  })

  it('appends a cache-busting version only when non-zero', () => {
    expect(toFileUrl('/x/y.png', 3)).toBe('file:///x/y.png?v=3')
    expect(toFileUrl('/x/y.png', 0)).toBe('file:///x/y.png')
  })
})

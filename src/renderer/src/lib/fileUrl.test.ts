import { describe, expect, it } from 'vitest'
import { toFileUrl } from './fileUrl'

describe('toFileUrl', () => {
  it('converts Windows paths to file URLs', () => {
    expect(toFileUrl('C:\\Patients\\Jane Doe\\echo 1.mp4')).toBe('file:///C:/Patients/Jane%20Doe/echo%201.mp4')
  })

  it('escapes ? and # so they stay part of the path', () => {
    expect(toFileUrl('C:\\a?b\\c#1.png')).toBe('file:///C:/a%3Fb/c%231.png')
  })

  it('does not throw on a name with a broken Unicode character, and keeps whole ones (N135)', () => {
    expect(toFileUrl('C:\\a\uD83D.mp4')).toBe('file:///C:/a%EF%BF%BD.mp4')
    expect(toFileUrl('C:\\a\uDE00.mp4')).toBe('file:///C:/a%EF%BF%BD.mp4')
    expect(toFileUrl('C:\\a\u{1F600}.mp4')).toBe('file:///C:/a%F0%9F%98%80.mp4')
  })

  it('appends a cache-busting version only when non-zero', () => {
    expect(toFileUrl('/x/y.png', 3)).toBe('file:///x/y.png?v=3')
    expect(toFileUrl('/x/y.png', 0)).toBe('file:///x/y.png')
  })
})

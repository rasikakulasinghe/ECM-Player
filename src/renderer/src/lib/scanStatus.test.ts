import { describe, expect, it } from 'vitest'
import { forSources, NO_SCANS, scanEnded, scanMessage, scanRead, scanStarted } from './scanStatus'

describe('scans that overlap (N117)', () => {
  it('goes on scanning until the last one ends', () => {
    const two = scanStarted(scanStarted(NO_SCANS))
    expect(scanEnded(two).running).toBe(1)
    expect(scanEnded(scanEnded(two)).running).toBe(0)
  })
  it('a scan of one source keeps the warning about another', () => {
    const s = scanRead(NO_SCANS, undefined, ['E:\\A', 'F:\\B'])
    expect(scanRead(s, 'E:\\A', []).unreadable).toEqual(['F:\\B'])
    expect(scanRead(s, 'G:\\C', ['G:\\C']).unreadable).toEqual(['E:\\A', 'F:\\B', 'G:\\C'])
    expect(scanRead(s, undefined, []).unreadable).toEqual([])
  })
  it('a removed source takes its warning along', () => {
    const s = scanRead(NO_SCANS, undefined, ['E:\\A', 'F:\\B'])
    expect(scanMessage(forSources(s, ['F:\\B']))).toContain('"F:\\B"')
    expect(scanMessage(forSources(s, []))).toBeNull()
  })
  it('says a failure too, until the next scan starts', () => {
    const s = { ...scanRead(NO_SCANS, undefined, ['E:\\A']), failed: 'Disk full.' }
    expect(scanMessage(s)).toMatch(/^Disk full\. Could not read/)
    expect(scanMessage(scanStarted(s))).toMatch(/^Could not read/)
  })
})

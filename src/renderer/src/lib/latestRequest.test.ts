import { describe, expect, it } from 'vitest'
import { createLatestRequest } from './latestRequest'

describe('createLatestRequest', () => {
  it('treats a lone request as the latest', () => {
    const req = createLatestRequest()
    const a = req.begin()
    expect(req.isLatest(a)).toBe(true)
  })

  it('a newer request supersedes an older one', () => {
    const req = createLatestRequest()
    const a = req.begin()
    const b = req.begin()
    expect(req.isLatest(a)).toBe(false)
    expect(req.isLatest(b)).toBe(true)
  })

  it('re-selecting the same recording (A -> B -> A) still supersedes the first A', () => {
    const req = createLatestRequest()
    const firstA = req.begin()
    req.begin() // B
    const secondA = req.begin()
    expect(req.isLatest(firstA)).toBe(false)
    expect(req.isLatest(secondA)).toBe(true)
  })

  it('separate trackers are independent', () => {
    const playback = createLatestRequest()
    const notes = createLatestRequest()
    const p = playback.begin()
    notes.begin()
    notes.begin()
    expect(playback.isLatest(p)).toBe(true)
  })
})

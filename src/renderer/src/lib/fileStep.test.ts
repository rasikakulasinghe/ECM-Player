import { describe, expect, it } from 'vitest'
import { carriedPlay, carryOnLoad, fileStepTargets, matchesFileFilters, queueStepAvailable } from './fileStep'

const f = (id: number, kind: string, studyType = 'ECHO') => ({ id, kind, studyType })
const list = [f(1, 'video'), f(2, 'image'), f(3, 'video', 'CATH'), f(4, 'video'), f(5, 'other')]

describe('matchesFileFilters', () => {
  it('applies kind and study type together', () => {
    expect(matchesFileFilters(f(1, 'video'), 'all', 'all')).toBe(true)
    expect(matchesFileFilters(f(1, 'video'), 'image', 'all')).toBe(false)
    expect(matchesFileFilters(f(3, 'video', 'CATH'), 'video', 'ECHO')).toBe(false)
  })
})

describe('fileStepTargets', () => {
  it('walks list order including pictures and other files', () => {
    const t = fileStepTargets(list, 2, 'all', 'all', null)
    expect(t.prev?.id).toBe(1)
    expect(t.next?.id).toBe(3)
  })
  it('disables the ends', () => {
    expect(fileStepTargets(list, 1, 'all', 'all', null).prev).toBeNull()
    expect(fileStepTargets(list, 5, 'all', 'all', null).next).toBeNull()
  })
  it('respects the filters', () => {
    const t = fileStepTargets(list, 1, 'video', 'all', null)
    expect(t.next?.id).toBe(3)
    expect(fileStepTargets(list, 1, 'all', 'CATH', null).next?.id).toBe(3)
  })
  it('goes to the nearest visible file when the current one is filtered out', () => {
    const t = fileStepTargets(list, 2, 'video', 'all', null)
    expect(t.prev?.id).toBe(1)
    expect(t.next?.id).toBe(3)
    expect(fileStepTargets(list, 5, 'video', 'all', null).next).toBeNull()
  })
  it('skips the compare right-side file', () => {
    const t = fileStepTargets(list, 2, 'all', 'all', 3)
    expect(t.next?.id).toBe(4)
    expect(fileStepTargets(list, 4, 'all', 'all', 5).next).toBeNull()
  })
  it('gives nothing for a file outside the list', () => {
    expect(fileStepTargets(list, 99, 'all', 'all', null)).toEqual({ prev: null, next: null })
    expect(fileStepTargets(list, null, 'all', 'all', null)).toEqual({ prev: null, next: null })
  })
})

describe('queueStepAvailable', () => {
  it('disables at the ends', () => {
    expect(queueStepAvailable(2, 7)).toEqual({ prev: true, next: true })
    expect(queueStepAvailable(0, 7).prev).toBe(false)
    expect(queueStepAvailable(6, 7).next).toBe(false)
  })
})

describe('carriedPlay', () => {
  it('uses the video state on a video', () => {
    expect(carriedPlay(true, true, 1, null)).toBe(true)
    expect(carriedPlay(true, false, 1, { recordingId: 1, play: true })).toBe(false)
  })
  it('passes the last video state through a picture', () => {
    expect(carriedPlay(false, false, 2, { recordingId: 2, play: true })).toBe(true)
  })
  it('does not carry after a list click', () => {
    expect(carriedPlay(false, false, 2, { recordingId: 7, play: true })).toBe(false)
    expect(carriedPlay(false, false, 2, null)).toBe(false)
  })
})

describe('carryOnLoad', () => {
  it('plays and spends the carry for its own file', () => {
    expect(carryOnLoad({ recordingId: 3, play: true }, 3)).toEqual({ play: true, carry: null })
  })
  it('spends a paused carry too, without playing', () => {
    expect(carryOnLoad({ recordingId: 3, play: false }, 3)).toEqual({ play: false, carry: null })
  })
  it('ignores another file and keeps the carry', () => {
    const c = { recordingId: 3, play: true }
    expect(carryOnLoad(c, 4)).toEqual({ play: false, carry: c })
    expect(carryOnLoad(null, 3)).toEqual({ play: false, carry: null })
  })
})

describe('matchesFileFilters with no study type', () => {
  it('fails a study filter but passes "all"', () => {
    const r = { kind: 'video', studyType: null }
    expect(matchesFileFilters(r, 'all', 'all')).toBe(true)
    expect(matchesFileFilters(r, 'all', 'ECHO')).toBe(false)
  })
})

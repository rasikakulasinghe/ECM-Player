import { describe, expect, it } from 'vitest'
import type { VideoNote } from '@shared/types'
import { mayClearPlaybackLoading, playbackAnswerPatch, videoNotesAfterLoad } from './staleLoads'

const note = { id: 1, recordingId: 7, frame: 3, note: 'x', createdAt: '' } as VideoNote

describe('playbackAnswerPatch', () => {
  it('writes the path or error of the newest request for the selected recording', () => {
    expect(playbackAnswerPatch({ latest: true, stillSelected: true, path: 'a.mp4' })).toEqual({ playbackPath: 'a.mp4' })
    expect(playbackAnswerPatch({ latest: true, stillSelected: true, error: 'bad' })).toEqual({ playbackError: 'bad' })
  })
  it('writes nothing for an older request or a recording no longer selected, even a rejection', () => {
    expect(playbackAnswerPatch({ latest: false, stillSelected: true, path: 'a.mp4' })).toBeNull()
    expect(playbackAnswerPatch({ latest: true, stillSelected: false, error: 'bad' })).toBeNull()
  })
  it('only the newest request clears the spinner', () => {
    expect(mayClearPlaybackLoading(true)).toBe(true)
    expect(mayClearPlaybackLoading(false)).toBe(false)
  })
})

describe('videoNotesAfterLoad', () => {
  it('replaces the list on success, ignores a stale answer', () => {
    expect(videoNotesAfterLoad({ latest: true, stillSelected: true, loaded: [note], shownFor: null, requestedFor: 7 })).toEqual({ notes: [note] })
    expect(videoNotesAfterLoad({ latest: false, stillSelected: true, loaded: [note], shownFor: null, requestedFor: 7 })).toBeNull()
    expect(videoNotesAfterLoad({ latest: true, stillSelected: false, loaded: [note], shownFor: null, requestedFor: 7 })).toBeNull()
  })
  it('a failed reload of the same recording keeps its notes; a failed load of another shows none', () => {
    expect(videoNotesAfterLoad({ latest: true, stillSelected: true, loaded: null, shownFor: 7, requestedFor: 7 })).toBeNull()
    expect(videoNotesAfterLoad({ latest: true, stillSelected: true, loaded: null, shownFor: 3, requestedFor: 7 })).toEqual({ notes: [] })
  })
})

import { describe, expect, it } from 'vitest'
import { planMirror, recordingToSwitchTo } from './projectorMirror'

describe('planMirror', () => {
  it('plays along and tolerates small drift', () => {
    expect(planMirror({ playing: true, time: 10, frame: 250, fps: 25, elTime: 9.8, elPaused: false })).toEqual({ seekTo: null, play: null })
  })
  it('starts playing a paused projector video', () => {
    expect(planMirror({ playing: true, time: 10, frame: 250, fps: 25, elTime: 10, elPaused: true })).toEqual({ seekTo: null, play: true })
  })
  it('corrects drift past the threshold while playing', () => {
    expect(planMirror({ playing: true, time: 10, frame: 250, fps: 25, elTime: 8, elPaused: false })).toEqual({ seekTo: 10, play: null })
  })
  it('pauses and lands on the frame when the Stage is paused', () => {
    expect(planMirror({ playing: false, time: 4, frame: 100, fps: 25, elTime: 4.5, elPaused: false })).toEqual({ seekTo: 4, play: false })
    expect(planMirror({ playing: false, time: 4, frame: 100, fps: 25, elTime: 4, elPaused: true })).toEqual({ seekTo: null, play: null })
  })
  it('works without fps by using the sent time', () => {
    expect(planMirror({ playing: false, time: 3, frame: 0, fps: null, elTime: 0, elPaused: true })).toEqual({ seekTo: 3, play: null })
  })
  it('does nothing when there is no target at all', () => {
    expect(planMirror({ playing: false, time: undefined, frame: 10, fps: null, elTime: 0, elPaused: true })).toEqual({ seekTo: null, play: null })
  })
})

describe('recordingToSwitchTo', () => {
  it('follows the Stage after a Swap, otherwise stays', () => {
    expect(recordingToSwitchTo(1, 2)).toBe(2)
    expect(recordingToSwitchTo(1, 1)).toBeNull()
    expect(recordingToSwitchTo(1, undefined)).toBeNull()
  })
})

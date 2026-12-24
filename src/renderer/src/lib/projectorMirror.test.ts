import { describe, expect, it } from 'vitest'
import type { ProjectorSyncPayload, Shape } from '@shared/types'
import { applyPlaybackSpeed, awayPayload, blankToggle, createSyncMemory, frozenPayload, idlePayload, mirroredPicture, planMirror, projectorOpenPatch, projectorToggle, shownRecordingId, stillPayload, whenOwned } from './projectorMirror'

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
  it('leaves a video that just ended alone, but follows a loop or a jump back (N106)', () => {
    const ended = { playing: true, frame: 0, fps: 25, elTime: 10, elPaused: true, elEnded: true, elDuration: 10 }
    expect(planMirror({ ...ended, time: 9.9 })).toEqual({ seekTo: null, play: null })
    expect(planMirror({ ...ended, time: 0.1 })).toEqual({ seekTo: 0.1, play: true })
    // A clip shorter than the drift allowed still loops.
    expect(planMirror({ ...ended, elTime: 0.3, elDuration: 0.3, time: 0.05 }).play).toBe(true)
  })
  it('does nothing when there is no target at all', () => {
    expect(planMirror({ playing: false, time: undefined, frame: 10, fps: null, elTime: 0, elPaused: true })).toEqual({ seekTo: null, play: null })
  })
})

const laser: Shape = { id: 'l', kind: 'laser', color: 'red', width: 2, points: [], createdAt: 0 }
const line: Shape = { id: 'a', kind: 'line', color: 'red', width: 2, from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }
const live: ProjectorSyncPayload = {
  recordingId: 1,
  frame: 50,
  time: 2,
  playing: true,
  zoom: 2,
  pan: { x: 3, y: 4 },
  brightness: 120,
  contrast: 90,
  shapes: [line, laser],
  inProgress: line,
  hidePatientNames: false,
  speed: 1,
  compare: { recordingId: 2, time: 5, shapes: [laser, line] }
}

describe('shownRecordingId', () => {
  it('shows the opening recording until a sync, then whatever the sync names', () => {
    expect(shownRecordingId(1, null)).toBe(1)
    expect(shownRecordingId(1, live)).toBe(1)
    expect(shownRecordingId(7, live)).toBe(1)
  })
  it('shows nothing when no recording is selected', () => {
    expect(shownRecordingId(1, idlePayload(false))).toBeNull()
  })
  it('shows nothing for a missing or garbled opening id (CR-46)', () => {
    for (const id of [0, Number.NaN, -1, 1.5]) expect(shownRecordingId(id, null)).toBeNull()
  })
})

describe('projectorToggle', () => {
  it('has nothing to do while closed with no file (the button is disabled)', () => {
    expect(projectorToggle(false, false)).toBeNull()
  })
  it('opens on a selection, and always closes an open window', () => {
    expect(projectorToggle(false, true)).toBe('open')
    expect(projectorToggle(true, true)).toBe('close')
    expect(projectorToggle(true, false)).toBe('close')
  })
})

describe('projector window state', () => {
  it('lifts blank on close, and ignores K without a window', () => {
    expect(projectorOpenPatch(false)).toEqual({ projectorOpen: false, projectorBlank: false })
    expect(projectorOpenPatch(true)).toEqual({ projectorOpen: true })
    expect(blankToggle(false, false)).toBeNull()
    expect(blankToggle(true, false)).toBe(true)
    expect(blankToggle(true, true)).toBe(false)
  })
  it('neither sends nor remembers a sync once closed', () => {
    let open = true
    const sent: ProjectorSyncPayload[] = []
    const memory = createSyncMemory((p) => sent.push(p), () => open)
    memory.send(live)
    expect(memory.last()).toBe(live)
    open = false
    memory.forget()
    memory.send(live)
    expect(sent).toHaveLength(1)
    expect(memory.last()).toBeNull()
  })
})

describe('whenOwned', () => {
  it("never uses one file's view state under another's id", () => {
    expect(whenOwned(1, 1, () => 'live', 'still')).toBe('live')
    expect(whenOwned(1, 2, () => 'live', 'still')).toBe('still')
    expect(whenOwned(null, 2, () => 'live', 'still')).toBe('still')
  })
})

describe('stillPayload', () => {
  it('carries no view state or drawings from another file', () => {
    expect(stillPayload({ recordingId: 3, frame: 0, hidePatientNames: true, speed: 1 })).toMatchObject({
      recordingId: 3,
      zoom: 1,
      brightness: 100,
      contrast: 100,
      shapes: [],
      playing: false,
      hidePatientNames: true,
      compare: null
    })
  })
})

describe('frozenPayload', () => {
  it('still says the saved brightness is in the file, also once a discarded side falls back to it (N84)', () => {
    const f = frozenPayload({ ...live, brightness: 130, viewInFile: true, baseImagePath: 'C:/base.png' }, { discardLeft: true })
    expect(f).toMatchObject({ baseImagePath: null, viewInFile: true, brightness: 130 })
  })
  it('pauses at the given positions and drops the stroke in progress and laser', () => {
    const f = frozenPayload(live, { time: 2.2, frame: 55, compareTime: 5.2 })
    expect(f).toMatchObject({ playing: false, time: 2.2, frame: 55, zoom: 2, inProgress: null, shapes: [line] })
    expect(f.compare).toEqual({ recordingId: 2, time: 5.2, playing: false, shapes: [line] })
  })
  it('drops the drawings of a side whose unsaved work was discarded', () => {
    const withBase = { ...live, baseImagePath: 'base.png', burnedShapeIds: ['a'] }
    const left = frozenPayload(withBase, { discardLeft: true })
    expect(left).toMatchObject({ shapes: [], baseImagePath: null })
    expect(left.burnedShapeIds).toBeUndefined()
    expect(left.compare?.shapes).toEqual([line])
    const right = frozenPayload(withBase, { discardRight: true })
    expect(right.shapes).toEqual([line])
    expect(right.compare).toMatchObject({ shapes: [], baseImagePath: null })
  })
  it('keeps the last positions when none are given', () => {
    expect(frozenPayload(live)).toMatchObject({ time: 2, frame: 50 })
  })
})

describe('playback speed', () => {
  it('sets the rate and the default rate, which loading a source goes back to', () => {
    const video = { playbackRate: 1, defaultPlaybackRate: 1 }
    applyPlaybackSpeed(video, 0.5)
    expect(video).toEqual({ playbackRate: 0.5, defaultPlaybackRate: 0.5 })
    applyPlaybackSpeed(video, undefined)
    expect(video).toEqual({ playbackRate: 1, defaultPlaybackRate: 1 })
    expect(() => applyPlaybackSpeed(null, 2)).not.toThrow()
  })
  it('is carried by every payload that shows a file', () => {
    expect(stillPayload({ recordingId: 3, frame: 0, hidePatientNames: false, speed: 0.5 }).speed).toBe(0.5)
    const away = { last: live, selectedId: 1, frame: 50, hidePatientNames: false, speed: 2 }
    expect(awayPayload(away).speed).toBe(2)
    expect(awayPayload({ ...away, selectedId: 9 }).speed).toBe(2)
    expect(frozenPayload({ ...live, speed: 0.5 }).speed).toBe(0.5)
  })
})

describe('awayPayload', () => {
  const base = { last: live, selectedId: 1, frame: 50, hidePatientNames: true, speed: 1 }
  it('freezes the last picture of the selected file, following Hide patient names', () => {
    expect(awayPayload(base)).toMatchObject({ recordingId: 1, playing: false, zoom: 2, hidePatientNames: true })
  })
  it("never carries another file's drawings or view", () => {
    expect(awayPayload({ ...base, selectedId: 9, frame: 0 })).toMatchObject({ recordingId: 9, zoom: 1, shapes: [], compare: null })
  })
  it('is black with nothing selected', () => {
    expect(awayPayload({ ...base, selectedId: null }).idle).toBe(true)
  })
})

describe('mirroredPicture (N106)', () => {
  const s = { fileSrc: 'file', baseSrc: 'base', failedBase: false, loadedSrc: null, failedSrc: null }
  it('wants the base while there is one, else the file', () => {
    expect(mirroredPicture(s)).toEqual({ src: 'base', base: true, ready: false, failed: false })
    expect(mirroredPicture({ ...s, baseSrc: null, loadedSrc: 'file' })).toEqual({ src: 'file', base: false, ready: true, failed: false })
  })
  it('keeps the old drawings until the wanted image has loaded', () => {
    expect(mirroredPicture({ ...s, loadedSrc: 'file' }).ready).toBe(false)
    expect(mirroredPicture({ ...s, loadedSrc: 'base' }).ready).toBe(true)
  })
  it('falls back to the file, and fails only with that', () => {
    expect(mirroredPicture({ ...s, failedBase: true, failedSrc: 'base' })).toMatchObject({ src: 'file', failed: false })
    expect(mirroredPicture({ ...s, failedBase: true, failedSrc: 'file' }).failed).toBe(true)
  })
})

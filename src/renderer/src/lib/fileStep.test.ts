import { describe, expect, it } from 'vitest'
import { skipStep, skippedMessage, playOnceLoaded, carriedPlay, carryOnLoad, fileStepTargets, advanceStillWanted, matchesFileFilters, queueStepAvailable, arrowKeyAction, autoAdvanceTarget, countdownApplies, chainAfter, dwellApplies, endedAction, seekedByHand, switchBlocked, frameAt, stillListed } from './fileStep'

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

describe('playOnceLoaded (N77)', () => {
  it("starts Play all's video when it loads, once", () => {
    const first = carryOnLoad(playOnceLoaded(3), 3)
    expect(first).toEqual({ play: true, carry: null })
    expect(carryOnLoad(first.carry, 3).play).toBe(false)
  })
  it('keeps playing through a picture when an arrow leaves it', () => {
    expect(carriedPlay(false, false, 2, playOnceLoaded(2))).toBe(true)
  })
  it('starts no other file', () => {
    expect(carryOnLoad(playOnceLoaded(3), 4).play).toBe(false)
  })
})

describe('matchesFileFilters with no study type', () => {
  it('fails a study filter but passes "all"', () => {
    const r = { kind: 'video', studyType: null }
    expect(matchesFileFilters(r, 'all', 'all')).toBe(true)
    expect(matchesFileFilters(r, 'all', 'ECHO')).toBe(false)
  })
})

describe('autoAdvanceTarget', () => {
  const files = [f(1, 'video'), f(2, 'image'), f(3, 'image'), f(4, 'video', 'CATH'), f(5, 'other')]
  const next = (id: number, seconds = 5, study: 'all' | 'ECHO' = 'all') => autoAdvanceTarget(files, id, 'next', 'all', study, seconds)?.id ?? null

  it('walks video, picture, picture, video', () => {
    expect([next(1), next(2), next(3)]).toEqual([2, 3, 4])
  })
  it('goes straight to the next video when pictures are skipped', () => {
    expect(next(1, 0)).toBe(4)
  })
  it('stays on the last file, or when only skipped files follow', () => {
    expect(next(5)).toBeNull()
    expect(next(4)).toBeNull()
    expect(next(1, 0, 'ECHO')).toBeNull()
  })
  it('picks a random other file from the same set', () => {
    const pick = (r: number) => autoAdvanceTarget(files, 1, 'random', 'all', 'all', 5, () => r)?.id
    expect([pick(0), pick(0.5), pick(0.99)]).toEqual([2, 3, 4])
    expect(autoAdvanceTarget([f(1, 'video'), f(5, 'other')], 1, 'random', 'all', 'all', 5)).toBeNull()
  })
  it('never moves in Stop or Loop mode, or from a file outside the list', () => {
    expect(autoAdvanceTarget(files, 1, 'stop', 'all', 'all', 5)).toBeNull()
    expect(autoAdvanceTarget(files, 1, 'loop', 'all', 'all', 5)).toBeNull()
    expect(autoAdvanceTarget(files, 99, 'next', 'all', 'all', 5)).toBeNull()
  })
})

describe('endedAction', () => {
  const base = { repeat: false, mode: 'next' as const, inQueue: false, compareOpen: false, byHand: false }
  it('advances with Repeat off', () => {
    expect(endedAction(base)).toBe('advance')
    expect(endedAction({ ...base, mode: 'random' })).toBe('advance')
  })
  it('keeps Stop and Loop as they were', () => {
    expect(endedAction({ ...base, mode: 'stop' })).toBe('none')
    expect(endedAction({ ...base, mode: 'loop' })).toBe('replay')
  })
  it('does nothing with Repeat on, in Compare, or after reaching the end by hand', () => {
    expect(endedAction({ ...base, repeat: true })).toBe('none')
    expect(endedAction({ ...base, compareOpen: true })).toBe('none')
    expect(endedAction({ ...base, compareOpen: true, inQueue: true })).toBe('none')
    expect(endedAction({ ...base, byHand: true })).toBe('none')
    expect(endedAction({ ...base, byHand: true, inQueue: true })).toBe('none')
  })
  it('leaves Play all to its own queue', () => {
    expect(endedAction({ ...base, inQueue: true })).toBe('queueNext')
    expect(endedAction({ ...base, inQueue: true, mode: 'random' })).toBe('queueRandom')
  })
  it('lets Play all go on when the setting is Stop or Loop (N79)', () => {
    expect(endedAction({ ...base, inQueue: true, mode: 'stop' })).toBe('queueNext')
    expect(endedAction({ ...base, inQueue: true, mode: 'loop' })).toBe('queueNext')
    expect(endedAction({ ...base, inQueue: true, mode: 'loop', byHand: true })).toBe('none')
    expect(endedAction({ ...base, inQueue: true, mode: 'loop', repeat: true })).toBe('none')
  })
})

describe('skipping in Play all (N78)', () => {
  it('goes on the way it was going, and turns round at the first item', () => {
    expect(skipStep(false, 2)).toBe('queueNext')
    expect(skipStep(true, 2)).toBe('queuePrev')
    expect(skipStep(true, 0)).toBe('queueNext')
  })
  it('says how many were skipped', () => {
    expect(skippedMessage(1)).toBe("Play all skipped 1 file that can't be played.")
    expect(skippedMessage(3)).toBe("Play all has skipped 3 files that can't be played.")
  })
})

describe('countdownApplies', () => {
  const base = { chain: 3, selection: 3, isPicture: true, repeat: false, drawMode: false, comparing: false, inQueue: false, mode: 'next' as const, pictureSeconds: 5 }
  it('counts down on a picture auto-advance opened', () => {
    expect(countdownApplies(base)).toBe(true)
  })
  it('does not on a picture opened by hand', () => {
    expect(countdownApplies({ ...base, chain: null })).toBe(false)
    expect(countdownApplies({ ...base, selection: 4 })).toBe(false)
  })
  it('is cancelled by Repeat, Draw or Compare, and leaves Play all alone', () => {
    for (const patch of [{ repeat: true }, { drawMode: true }, { comparing: true }, { inQueue: true }]) {
      expect(countdownApplies({ ...base, ...patch })).toBe(false)
    }
  })
  it('needs an advancing mode, a picture and a duration', () => {
    for (const patch of [{ mode: 'stop' as const }, { mode: 'loop' as const }, { isPicture: false }, { pictureSeconds: 0 }]) {
      expect(countdownApplies({ ...base, ...patch })).toBe(false)
    }
  })
})

describe('arrowKeyAction', () => {
  const base = { ctrl: true, shift: false, repeatOn: true, keyRepeat: false }
  it('steps one file per Ctrl+arrow press while Repeat is on', () => {
    expect(arrowKeyAction(base)).toBe('file')
    expect(arrowKeyAction({ ...base, keyRepeat: true })).toBe('held')
  })
  it('steps through the video otherwise', () => {
    expect(arrowKeyAction({ ...base, repeatOn: false })).toBe('seek')
    expect(arrowKeyAction({ ...base, ctrl: false })).toBe('seek')
    expect(arrowKeyAction({ ...base, shift: true })).toBe('seek')
  })
})

describe('switchBlocked', () => {
  const none = { leavePrompt: false, compareChooser: false, modal: false, typing: false, stroke: false }
  it('blocks the switch for a dialog, typing or a stroke in progress', () => {
    expect(switchBlocked(none)).toBe(false)
    for (const patch of [{ leavePrompt: true }, { compareChooser: true }, { modal: true }, { typing: true }, { stroke: true }]) {
      expect(switchBlocked({ ...none, ...patch })).toBe(true)
    }
  })
})

describe('seekedByHand', () => {
  it('counts a paused seek, and a seek straight to the end while playing', () => {
    expect(seekedByHand(true, 2, 10)).toBe(true)
    expect(seekedByHand(false, 10, 10)).toBe(true)
  })
  it('does not count a seek elsewhere while playing', () => {
    expect(seekedByHand(false, 2, 10)).toBe(false)
  })
})

describe('chainAfter', () => {
  const off = { repeat: false, drawMode: false, comparing: false }
  it('stays cancelled after Repeat, Draw or Compare go off again', () => {
    for (const patch of [{ repeat: true }, { drawMode: true }, { comparing: true }]) {
      expect(chainAfter(chainAfter(3, { ...off, ...patch }), off)).toBeNull()
    }
    expect(chainAfter(3, off)).toBe(3)
  })
})

describe('dwellApplies', () => {
  it('runs for a Play all picture, but not while comparing', () => {
    expect(dwellApplies({ isPicture: true, inQueue: true, compareOpen: false })).toBe(true)
    expect(dwellApplies({ isPicture: true, inQueue: true, compareOpen: true })).toBe(false)
    expect(dwellApplies({ isPicture: true, inQueue: false, compareOpen: false })).toBe(false)
  })
  it('is held while drawing (F70)', () => {
    expect(dwellApplies({ isPicture: true, inQueue: true, compareOpen: false, drawMode: true })).toBe(false)
  })
})

describe('advanceStillWanted (CR-33)', () => {
  it("keeps Play all's picture advance when Repeat is on", () => {
    const queued = { kind: 'queueNext' as const, selection: 4, chain: null }
    const withRepeat = { selection: 4, chain: null, repeat: true, comparing: false, resumed: false }
    expect(advanceStillWanted(queued, { ...withRepeat, picture: true })).toBe(true)
    expect(advanceStillWanted(queued, { ...withRepeat, picture: false })).toBe(false)
    expect(advanceStillWanted(queued, { ...withRepeat, picture: true, selection: 5 })).toBe(false)
  })

  const pending = { kind: 'advance' as const, selection: 4, chain: 4 }
  const now = { selection: 4, chain: 4, repeat: false, comparing: false, resumed: false }
  it('stays pending while nothing about the file changed', () => {
    expect(advanceStillWanted(pending, now)).toBe(true)
  })
  it('is dropped by another pick, a cancelled countdown, Repeat, Compare or going back to the video', () => {
    for (const change of [{ selection: 5 }, { chain: null }, { repeat: true }, { comparing: true }, { resumed: true }]) {
      expect(advanceStillWanted(pending, { ...now, ...change })).toBe(false)
    }
  })
})

it('frameAt stops at the last frame (N99)', () => {
  expect(frameAt(2, 30, 60)).toBe(59)
  expect(frameAt(1, 30, 60)).toBe(30)
  expect(frameAt(2, 30, null)).toBe(60)
})

it('stillListed drops a picked file that left the list (N123)', () => {
  const picked = [{ id: 1 }]
  expect(stillListed(picked, [{ id: 1 }, { id: 2 }])).toBe(picked)
  expect(stillListed(picked, [{ id: 2 }])).toEqual([])
})

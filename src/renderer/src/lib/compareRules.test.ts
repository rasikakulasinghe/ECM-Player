import { describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import {
  compareStatusText,
  expireLaser,
  leaveGuardApplies,
  linkApplies,
  linkedRightTime,
  offsetAfterLeftSelect,
  offsetAfterLinkToggle,
  offsetAfterRightSelect,
  planLinkedFollow,
  relinkOffset,
  reopensRightSide,
  swapOffset,
  guardedTabChange,
  rightReloads,
  swapPlan,
  tabChangeNeedsRightGuard,
  repeatOnCompareOpen,
  rightVideoLoops
} from './compareRules'

const laser = (id: string, createdAt: number): Shape => ({ id, color: 'red', width: 2, kind: 'laser', points: [], createdAt })

describe('reopensRightSide (A-31)', () => {
  const open = { compareOpen: true, compareRecordingId: 2, selectedRecordingId: 1 }
  it('swaps when the right-side recording is opened', () => {
    expect(reopensRightSide(open, 2, false)).toBe(true)
  })
  it('does not swap for another recording, with compare closed, or during Swap itself', () => {
    expect(reopensRightSide(open, 3, false)).toBe(false)
    expect(reopensRightSide({ ...open, compareOpen: false }, 2, false)).toBe(false)
    expect(reopensRightSide(open, 2, true)).toBe(false)
    expect(reopensRightSide({ ...open, selectedRecordingId: null }, 2, false)).toBe(false)
  })
})

describe('tabChangeNeedsRightGuard (E-49)', () => {
  it('guards leaving the Player with compare open', () => {
    expect(tabChangeNeedsRightGuard('player', 'playlists', true)).toBe(true)
  })
  it('does not guard otherwise', () => {
    expect(tabChangeNeedsRightGuard('player', 'playlists', false)).toBe(false)
    expect(tabChangeNeedsRightGuard('converter', 'playlists', true)).toBe(false)
    expect(tabChangeNeedsRightGuard('player', 'player', true)).toBe(false)
  })
})

describe('expireLaser (E-52)', () => {
  it('keeps the same array when nothing expired', () => {
    const prev = [laser('a', 1000), laser('b', 1500)]
    expect(expireLaser(prev, 1600, 1000)).toBe(prev)
  })
  it('drops expired strokes into a new array', () => {
    const prev = [laser('a', 0), laser('b', 1500)]
    const next = expireLaser(prev, 1600, 1000)
    expect(next).not.toBe(prev)
    expect(next.map((s) => s.id)).toEqual(['b'])
  })
})

describe('swapPlan (E-48)', () => {
  it('hands each side its place in seconds, whatever the frame rates', () => {
    expect(swapPlan({ live: 2, pending: null }, { live: 3.21, pending: null })).toEqual({ compareStartTime: 2, leftSeek: 3.21 })
  })
  it('passes on places the videos have not reached yet (N102)', () => {
    expect(swapPlan({ live: 0, pending: 5 }, { live: null, pending: 7 })).toEqual({ compareStartTime: 5, leftSeek: 7 })
  })
  it('does not seek a left side that starts at the beginning', () => {
    expect(swapPlan({ live: null, pending: null }, { live: 0, pending: null })).toEqual({ compareStartTime: 0, leftSeek: null })
  })
})

it('rightReloads: only another file, or one that failed (N100)', () => {
  const a = { id: 1, filePath: 'C:/a.png' }
  expect(rightReloads(a, { ...a }, false)).toBe(false)
  expect(rightReloads(a, a, true)).toBe(true)
  expect(rightReloads(a, { id: 1, filePath: 'D:/a.png' }, false)).toBe(true)
  expect(rightReloads(null, a, false)).toBe(true)
})

describe('guardedTabChange (NT35)', () => {
  const run = (s: { from: string; to: string; compareOpen: boolean }, leftAsks: boolean): { log: string[]; answers: (() => void)[] } => {
    const log: string[] = []
    const answers: (() => void)[] = []
    guardedTabChange(s, {
      askLeft: (proceed) => {
        log.push('left')
        if (leftAsks) answers.push(proceed)
        return leftAsks
      },
      askRight: (proceed) => {
        log.push('right')
        answers.push(proceed)
      },
      go: () => void log.push('go')
    })
    return { log, answers }
  }
  it('asks about the left, then the right, and switches only after both answers', () => {
    const { log, answers } = run({ from: 'player', to: 'playlists', compareOpen: true }, true)
    expect(log).toEqual(['left'])
    answers[0]()
    expect(log).toEqual(['left', 'right'])
    answers[1]()
    expect(log).toEqual(['left', 'right', 'go'])
  })
  it('asks nothing outside the player', () => {
    expect(run({ from: 'playlists', to: 'player', compareOpen: true }, true).log).toEqual(['go'])
  })
})

describe('linkApplies (E-87)', () => {
  it('needs a video on both sides', () => {
    expect(linkApplies('video', 'video')).toBe(true)
    expect(linkApplies('image', 'video')).toBe(false)
    expect(linkApplies('video', 'image')).toBe(false)
    expect(linkApplies(undefined, 'video')).toBe(false)
  })
})

describe('leaveGuardApplies', () => {
  const base = { swapping: false, hasGuard: true, currentId: 1, nextId: 2 }
  it('asks when moving to another recording with a guard in place', () => {
    expect(leaveGuardApplies(base)).toBe(true)
  })
  it('never asks during Swap, with no guard, with nothing open, or for the same recording', () => {
    expect(leaveGuardApplies({ ...base, swapping: true })).toBe(false)
    expect(leaveGuardApplies({ ...base, hasGuard: false })).toBe(false)
    expect(leaveGuardApplies({ ...base, currentId: null })).toBe(false)
    expect(leaveGuardApplies({ ...base, nextId: 1 })).toBe(false)
  })
})

describe('linked playback offset', () => {
  it('targets left + offset, holding the first or last frame outside the range', () => {
    // F60: a duration not known yet never gives NaN.
    expect(linkedRightTime(3, 0, Number.NaN)).toBe(3)
    expect(linkedRightTime(3, -5, 0)).toBe(0)
    expect(linkedRightTime(3, 0, 10)).toBe(3)
    expect(linkedRightTime(3, 1.5, 10)).toBe(4.5)
    expect(linkedRightTime(1, -2, 10)).toBe(0)
    expect(linkedRightTime(9, 4, 10)).toBe(10)
  })
  it('keeps the gap on relink and negates it on swap', () => {
    expect(relinkOffset(2, 5)).toBe(3)
    expect(relinkOffset(5, 2)).toBe(-3)
    expect(swapOffset(3)).toBe(-3)
    expect(Object.is(swapOffset(0), 0)).toBe(true)
  })
})

describe('offset transitions', () => {
  it('resets for a new file on either side, but not for the same one or a Swap', () => {
    expect(offsetAfterLeftSelect(3, 1, 2, false)).toBe(0)
    expect(offsetAfterLeftSelect(3, 1, 1, false)).toBe(3)
    expect(offsetAfterLeftSelect(-3, 1, 2, true)).toBe(-3)
    expect(offsetAfterRightSelect(3, 2, 5)).toBe(0)
    expect(offsetAfterRightSelect(3, 2, 2)).toBe(3)
  })
  it('takes the standing gap only when linking again with both times known', () => {
    expect(offsetAfterLinkToggle(false, 0, { left: 2, right: 5 })).toBe(3)
    expect(offsetAfterLinkToggle(true, 1, { left: 2, right: 5 })).toBe(1)
    expect(offsetAfterLinkToggle(false, 1, null)).toBe(1)
  })
})

describe('planLinkedFollow', () => {
  const base = { leftTime: 2, leftPlaying: true, offset: 1, rightDuration: 10, rightTime: 3, rightPaused: false, rightEnded: false }
  it('plays along and tolerates small drift', () => {
    expect(planLinkedFollow({ ...base, rightTime: 3.15 })).toEqual({ seekTo: null, play: null })
    expect(planLinkedFollow({ ...base, rightTime: 3.5 })).toEqual({ seekTo: 3, play: null })
    expect(planLinkedFollow({ ...base, rightPaused: true })).toEqual({ seekTo: null, play: true })
  })
  it('lands exactly while paused, even for one frame', () => {
    expect(planLinkedFollow({ ...base, leftPlaying: false, rightTime: 2.98 })).toEqual({ seekTo: 3, play: false })
    expect(planLinkedFollow({ ...base, leftPlaying: false, rightPaused: true })).toEqual({ seekTo: null, play: null })
  })
  it('holds the first frame before the right file starts', () => {
    expect(planLinkedFollow({ ...base, offset: -5, rightTime: 1 })).toEqual({ seekTo: 0, play: false })
    expect(planLinkedFollow({ ...base, offset: -5, rightTime: 0, rightPaused: true })).toEqual({ seekTo: null, play: null })
  })
  it('holds the last frame past the right file end, without restarting it', () => {
    expect(planLinkedFollow({ ...base, offset: 20, rightTime: 10, rightPaused: true, rightEnded: true })).toEqual({ seekTo: null, play: null })
    expect(planLinkedFollow({ ...base, leftTime: 8.9, rightTime: 10, rightPaused: true, rightEnded: true })).toEqual({ seekTo: null, play: null })
  })
  it('restarts an ended right side when the left goes back (loop or seek)', () => {
    expect(planLinkedFollow({ ...base, leftTime: 0, rightTime: 10, rightPaused: true, rightEnded: true })).toEqual({ seekTo: 1, play: true })
  })
})

describe('compareStatusText', () => {
  it('shows the offset while linked', () => {
    expect(compareStatusText(true, 0, 0)).toBe('Offset +0.00 s')
    expect(compareStatusText(true, -0.001, 0)).toBe('Offset +0.00 s')
    expect(compareStatusText(true, 1.234, 1)).toBe('Offset +1.23 s')
    expect(compareStatusText(true, -2.5, 0)).toBe('Offset -2.50 s')
  })
  it('shows no offset when a picture makes linking meaningless', () => {
    expect(compareStatusText(true, 0, 0, false)).toBe('')
    expect(compareStatusText(false, 0, 1, false)).toBe('Right side active')
  })
  it('names the active side while unlinked', () => {
    expect(compareStatusText(false, 3, 0)).toBe('Left side active')
    expect(compareStatusText(false, 3, 1)).toBe('Right side active')
  })
})

describe('Repeat around compare', () => {
  it('turns Repeat on when compare opens and remembers the old state', () => {
    expect(repeatOnCompareOpen(false, false, true)).toEqual({ repeat: true, repeatBeforeCompare: false })
  })
  it('leaves it alone when only the right file changes', () => {
    expect(repeatOnCompareOpen(true, false, true)).toEqual({ repeat: false, repeatBeforeCompare: true })
  })
  it('loops the right video only when the left is not driving it', () => {
    expect(rightVideoLoops(true, false)).toBe(true)
    expect(rightVideoLoops(true, true)).toBe(false)
    expect(rightVideoLoops(false, false)).toBe(false)
  })
  it('restarts a linked right video, shorter or longer, when the left loops', () => {
    const looped = { leftTime: 0, leftPlaying: true, offset: 0 }
    expect(planLinkedFollow({ ...looped, rightDuration: 3, rightTime: 3, rightPaused: true, rightEnded: true })).toEqual({ seekTo: 0, play: true })
    expect(planLinkedFollow({ ...looped, rightDuration: 20, rightTime: 10, rightPaused: false, rightEnded: false })).toEqual({ seekTo: 0, play: null })
  })
})

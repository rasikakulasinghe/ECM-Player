import { describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import { expireLaser, leaveGuardApplies, linkApplies, projectorClosesOnChange, reopensRightSide, swapPlan, tabChangeNeedsRightGuard } from './compareRules'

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

describe('projectorClosesOnChange (E-47)', () => {
  it('stays open for the change Swap made', () => {
    expect(projectorClosesOnChange(1, 2, true, 2)).toBe(false)
  })
  it('closes on a normal change while open', () => {
    expect(projectorClosesOnChange(1, 3, true, null)).toBe(true)
    expect(projectorClosesOnChange(1, 3, true, 2)).toBe(true)
  })
  it('does nothing when closed or unchanged', () => {
    expect(projectorClosesOnChange(1, 3, false, null)).toBe(false)
    expect(projectorClosesOnChange(1, 1, true, null)).toBe(false)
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

describe('swapPlan (E-47, E-48)', () => {
  it('hands each side its place and marks the swap for the projector', () => {
    expect(swapPlan({ id: 1, fps: 25 }, { id: 2, fps: 30 }, 50, 3)).toEqual({ compareStartTime: 2, compareSwapTo: 2, seekFrame: 90 })
  })
  it('sets no start time or swap marker when both sides show the same recording', () => {
    expect(swapPlan({ id: 1, fps: 25 }, { id: 1, fps: 25 }, 50, 2)).toEqual({ seekFrame: 50 })
  })
  it('seeks only when the right side has fps and a position', () => {
    expect(swapPlan({ id: 1, fps: null }, { id: 2, fps: null }, 50, 3)).toEqual({ compareStartTime: 0, compareSwapTo: 2 })
    expect(swapPlan({ id: 1, fps: 25 }, { id: 2, fps: 30 }, 0, 0)).toEqual({ compareStartTime: 0, compareSwapTo: 2 })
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

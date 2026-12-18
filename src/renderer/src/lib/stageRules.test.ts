import { describe, expect, it } from 'vitest'
import { keySide, leavePromptAfter, playAllPictureSeconds, stageEscLayer, type LeaveReason, type StageEscState } from './stageRules'

describe('playAllPictureSeconds (F70)', () => {
  it('uses a positive setting, else 5 s', () => {
    expect(playAllPictureSeconds(8)).toBe(8)
    expect(playAllPictureSeconds(Number.NaN)).toBe(5)
    expect(playAllPictureSeconds(undefined)).toBe(5)
    expect(playAllPictureSeconds(0)).toBe(5)
    expect(playAllPictureSeconds('3')).toBe(5)
  })
})

describe('leavePromptAfter (T26)', () => {
  type P = { reason: LeaveReason; id: string }
  const user: P = { reason: 'navigate', id: 'user' }
  const auto: P = { reason: 'navigate', id: 'auto' }
  const close: P = { reason: 'close', id: 'close' }
  it('keeps the first switch, lets closing replace it', () => {
    expect(leavePromptAfter(null, user)).toBe(user)
    expect(leavePromptAfter(user, auto)).toBe(user)
    expect(leavePromptAfter(user, close)).toBe(close)
    expect(leavePromptAfter(close, auto)).toBe(close)
  })
})

describe('stageEscLayer (T27)', () => {
  const none: StageEscState = {
    othersFirst: false,
    brightnessOpen: false,
    drawMode: false,
    rightLabel: false,
    label: false,
    drawMenu: false,
    fullscreen: false,
    zoomMode: false,
    rightActive: false,
    rightZoomed: false,
    zoomed: false
  }
  it('closes one layer per press, innermost first', () => {
    const all: StageEscState = { ...none, brightnessOpen: true, drawMode: true, rightLabel: true, label: true, drawMenu: true, fullscreen: true, zoomMode: true, zoomed: true }
    expect(stageEscLayer(all)).toBe('brightness')
    expect(stageEscLayer({ ...all, brightnessOpen: false })).toBe('rightLabel')
    expect(stageEscLayer({ ...all, brightnessOpen: false, rightLabel: false })).toBe('label')
    expect(stageEscLayer({ ...all, brightnessOpen: false, rightLabel: false, label: false })).toBe('drawMenu')
    expect(stageEscLayer({ ...none, drawMode: true, fullscreen: true })).toBe('drawMode')
    expect(stageEscLayer({ ...none, fullscreen: true, zoomMode: true })).toBe('fullscreen')
    expect(stageEscLayer({ ...none, zoomMode: true, zoomed: true })).toBe('zoomMode')
    expect(stageEscLayer({ ...none, zoomMode: true, rightActive: true, rightZoomed: true })).toBe('rightZoom')
    expect(stageEscLayer({ ...none, zoomed: true })).toBe('zoom')
  })
  it('lets Esc through when another layer owns it or nothing is open', () => {
    expect(stageEscLayer({ ...none, othersFirst: true, drawMode: true })).toBeNull()
    expect(stageEscLayer(none)).toBeNull()
  })
})

describe('keySide (F66)', () => {
  it('acts on the active side', () => {
    expect(keySide({ compareOpen: true, activePane: 1, hasRight: true, linkActive: false })).toEqual({ recording: 'right', transport: 'right' })
    expect(keySide({ compareOpen: true, activePane: 0, hasRight: true, linkActive: false })).toEqual({ recording: 'left', transport: 'left' })
  })
  it('plays and steps from the left while linked, which drives both', () => {
    expect(keySide({ compareOpen: true, activePane: 1, hasRight: true, linkActive: true })).toEqual({ recording: 'right', transport: 'left' })
  })
  it('stays on the left without compare or a right recording', () => {
    expect(keySide({ compareOpen: false, activePane: 1, hasRight: true, linkActive: false }).recording).toBe('left')
    expect(keySide({ compareOpen: true, activePane: 1, hasRight: false, linkActive: false }).recording).toBe('left')
  })
})

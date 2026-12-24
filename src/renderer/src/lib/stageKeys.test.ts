import { describe, expect, it } from 'vitest'
import { stageKeyAction } from './stageKeys'

const press = (key: string, over: Partial<Parameters<typeof stageKeyAction>[0]> = {}): string => stageKeyAction({ key, ctrl: false, shift: false, repeat: false, ...over })

describe('stageKeyAction', () => {
  it('ignores the player letters while Ctrl is held, and redoes with Ctrl+Shift+Z (N91)', () => {
    for (const key of ['c', 'C', 'f', 'r', 'b', ' ', '1']) expect(press(key, { ctrl: true })).toBe('none')
    expect(press('z', { ctrl: true })).toBe('undo')
    expect(press('Z', { ctrl: true, shift: true })).toBe('redo')
    expect(press('y', { ctrl: true })).toBe('redo')
    expect(press('s', { ctrl: true })).toBe('save')
    expect(press('d', { ctrl: true })).toBe('compare')
    expect(press('ArrowLeft', { ctrl: true })).toBe('plain')
    expect(press('c')).toBe('plain')
  })
  it('acts once for a held key, except stepping and undo (N90)', () => {
    for (const key of ['c', 'C', 'b', ' ', 'd', 'u']) expect(press(key, { repeat: true })).toBe('held')
    expect(press('s', { ctrl: true, repeat: true })).toBe('held')
    for (const key of ['Tab', 'ArrowDown', 'PageDown']) expect(press(key, { repeat: true })).toBe('none')
    expect(press('ArrowRight', { repeat: true })).toBe('plain')
    expect(press('z', { ctrl: true, repeat: true })).toBe('undo')
  })
})

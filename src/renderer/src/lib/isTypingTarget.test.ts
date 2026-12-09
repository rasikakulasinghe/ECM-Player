import { describe, expect, it } from 'vitest'
import { isTypingTarget } from './isTypingTarget'

const el = (tagName: string, type?: string, isContentEditable = false): EventTarget => ({ tagName, type, isContentEditable }) as unknown as EventTarget

describe('isTypingTarget', () => {
  it('counts text fields, text areas, selects and editable content for any key', () => {
    for (const target of [el('INPUT', 'text'), el('INPUT', 'search'), el('INPUT', 'number'), el('TEXTAREA'), el('SELECT'), el('DIV', undefined, true)]) {
      expect(isTypingTarget(target, 'p')).toBe(true)
      expect(isTypingTarget(target)).toBe(true)
    }
  })

  it('leaves shortcuts working on a checkbox, radio or slider, except the keys the control uses', () => {
    expect(isTypingTarget(el('INPUT', 'checkbox'), 'p')).toBe(false)
    expect(isTypingTarget(el('INPUT', 'checkbox'), 'ArrowLeft')).toBe(false)
    expect(isTypingTarget(el('INPUT', 'checkbox'), ' ')).toBe(true)
    expect(isTypingTarget(el('INPUT', 'radio'), 'ArrowDown')).toBe(true)
    expect(isTypingTarget(el('INPUT', 'range'), 'ArrowRight')).toBe(true)
    expect(isTypingTarget(el('INPUT', 'range'), ' ')).toBe(false)
    expect(isTypingTarget(el('INPUT', 'range'))).toBe(false)
  })

  it('ignores other elements and no element', () => {
    expect(isTypingTarget(el('BUTTON'), ' ')).toBe(false)
    expect(isTypingTarget(null, ' ')).toBe(false)
    expect(isTypingTarget({} as EventTarget, 'p')).toBe(false)
  })
})

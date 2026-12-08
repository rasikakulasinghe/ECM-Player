// Whether a focused element uses a key itself, so app shortcuts must leave it alone (CR-56).
// Duck-typed rather than `instanceof HTMLElement`, so it can be tested without a DOM.

interface TargetLike {
  tagName?: string
  type?: string
  isContentEditable?: boolean
}

const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/** Input types that take no typing, with the keys each still uses; every other type is a text field. */
const CONTROL_KEYS: Record<string, readonly string[]> = {
  checkbox: [' '],
  radio: [' ', ...ARROWS],
  range: [...ARROWS, 'Home', 'End', 'PageUp', 'PageDown'],
  button: [' '],
  submit: [' '],
  reset: [' '],
  file: [' '],
  color: [' ']
}

/** `key` is the one being pressed; without it only places that take typed text count. */
export function isTypingTarget(el: EventTarget | null, key?: string): boolean {
  const target = el as TargetLike | null
  if (!target) return false
  if (target.tagName === 'INPUT') {
    const keys = CONTROL_KEYS[(target.type ?? '').toLowerCase()]
    return keys ? key !== undefined && keys.includes(key) : true
  }
  return target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || !!target.isContentEditable
}

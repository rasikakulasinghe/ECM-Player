// ND6: while patient names are hidden, a box holding one shows it hidden until the box is opened (N75).

/**
 * What an edit box shows. `locked` means read-only: the masked text can then never be typed into and
 * saved in place of the real one. A text without a name is an ordinary box.
 */
export function editBoxState(value: string, masked: string, opened: boolean): { shown: string; locked: boolean } {
  return masked === value || opened ? { shown: value, locked: false } : { shown: masked, locked: true }
}

/** Whether the box is open after an event: typing keeps it open, so a name being typed never locks it midway. */
export function boxOpened(event: 'click' | 'openKey' | 'type' | 'blur'): boolean {
  return event !== 'blur'
}

/** Keys that open a locked box. Not focus: a rename box focuses itself, and Tab passes through a list of notes. */
export function keyOpensBox(key: string): boolean {
  return key === 'Enter' || key === 'F2'
}

/**
 * The items whose text, as shown, holds `query` (trimmed and lower-cased; empty finds all). One being edited
 * (`editing`) stays, or it would vanish once its text no longer matches (N122).
 */
export function matchingShown<T>(
  items: readonly T[],
  query: string,
  mask: (text: string) => string,
  textsOf: (item: T) => readonly string[],
  editing: (item: T) => boolean = () => false
): T[] {
  return query ? items.filter((item) => editing(item) || textsOf(item).some((text) => mask(text).toLowerCase().includes(query))) : [...items]
}

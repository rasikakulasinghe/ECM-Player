import { describe, expect, it } from 'vitest'
import { maskText } from '@shared/patientMask'
import { boxOpened, editBoxState, keyOpensBox, matchingShown } from './maskedEdit'

const hide = (text: string): string => maskText(text, [{ id: '1042', name: 'Jane Doe' }])
const show = (text: string): string => text
const note = 'Jane Doe: apex'

describe('editBoxState (N75, ND6)', () => {
  it('shows a name masked and read-only until the box is opened', () => {
    expect(editBoxState(note, hide(note), false)).toEqual({ shown: 'Patient #1042: apex', locked: true })
    expect(editBoxState(note, hide(note), true)).toEqual({ shown: note, locked: false })
  })
  it('is an ordinary box for a text without a name, or with names shown', () => {
    expect(editBoxState('apex', hide('apex'), false)).toEqual({ shown: 'apex', locked: false })
    expect(editBoxState(note, show(note), false)).toEqual({ shown: note, locked: false })
  })
  it('opens on a click or key, stays open while a name is typed, and is masked again on leaving', () => {
    for (const event of ['click', 'openKey', 'type'] as const) expect(editBoxState(note, hide(note), boxOpened(event)).locked).toBe(false)
    expect(editBoxState(note, hide(note), boxOpened('blur'))).toEqual({ shown: 'Patient #1042: apex', locked: true })
  })
  it('opens on Enter or F2, not on Tab, Escape or typing', () => {
    expect(['Enter', 'F2'].every(keyOpensBox)).toBe(true)
    expect(['Tab', 'Escape', 'a', 'Delete'].some(keyOpensBox)).toBe(false)
  })
})

describe('matchingShown', () => {
  const notes = [{ note }, { note: 'mitral' }]
  const find = (q: string, mask: (text: string) => string): string[] => matchingShown(notes, q, mask, (n) => [n.note]).map((n) => n.note)

  it("doesn't find a note by a name it hides", () => {
    expect(find('jane', hide)).toEqual([])
    expect(find('apex', hide)).toEqual([note])
    expect(find('patient #1042', hide)).toEqual([note])
  })
  it('keeps the one being edited though it no longer matches (N122)', () => {
    expect(matchingShown(notes, 'apex', show, (n) => [n.note], (n) => n.note === 'mitral')).toEqual(notes)
  })
  it('finds the name when names are shown, and everything without a query', () => {
    expect(find('jane', show)).toEqual([note])
    expect(find('', hide)).toHaveLength(2)
  })
})

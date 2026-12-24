import { describe, expect, it, vi } from 'vitest'
import type { Shape } from '@shared/types'
import { projectorShapes } from './projectorMirror'
import { snapshotSaved, unsavedDrawingCount } from './annotationDiff'
import { appEscapeAction, shortcutMayOpen, type EscapeState } from './escapeLayer'
import { runStartupLoads } from './startupLoads'
import { nextComparePick } from './fileStep'

const sh = (id: string): Shape => ({ id, kind: 'line', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, color: '#fff', width: 2 }) as unknown as Shape

describe('projectorShapes (T39)', () => {
  const payload = { shapes: [sh('a'), sh('b')], inProgress: sh('c'), baseImagePath: 'C:/base.png', burnedShapeIds: ['a'] }
  it('draws the synced shapes and the stroke in progress', () => {
    expect(projectorShapes(payload, null).map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
  it('leaves out burned-in shapes while the annotated file stands in for a failed base', () => {
    expect(projectorShapes(payload, 'C:/base.png').map((s) => s.id)).toEqual(['b', 'c'])
  })
  it('is empty before the first sync', () => {
    expect(projectorShapes(null, null)).toEqual([])
  })
})

describe('unsavedDrawingCount (T39)', () => {
  it('counts new shapes, changed saved ones and a label being typed', () => {
    const saved = new Map([['s', sh('s')]])
    expect(unsavedDrawingCount([sh('s'), sh('n'), sh('k')], snapshotSaved([sh('k')]), saved, null)).toBe(1)
    expect(unsavedDrawingCount([sh('n')], null, saved, null)).toBe(2) // 'n' new, 's' removed
    expect(unsavedDrawingCount([sh('s')], null, saved, { value: 'hi', editing: null })).toBe(1)
    expect(unsavedDrawingCount([sh('s')], null, saved, { value: '  ', editing: null })).toBe(0)
    expect(unsavedDrawingCount([sh('s')], null, saved, { value: 'same', editing: { text: 'same' } })).toBe(0)
  })
  it('counts a shape saved to a new file, then moved; moved back it is saved again (N86)', () => {
    const moved = { ...sh('k'), to: { x: 9, y: 9 } } as Shape
    const saved = snapshotSaved([sh('k')])
    expect(unsavedDrawingCount([sh('k')], saved, new Map(), null)).toBe(0)
    expect(unsavedDrawingCount([moved], saved, new Map(), null)).toBe(1)
    expect(unsavedDrawingCount([{ ...moved, to: { x: 1, y: 1 } } as Shape], saved, new Map(), null)).toBe(0)
  })
})

describe('appEscapeAction (T39)', () => {
  const idle: EscapeState = {
    busyDialog: false,
    searchOpen: false,
    relinkOpen: false,
    importOpen: false,
    exportOpen: false,
    settingsOpen: false,
    query: '',
    panelOpen: false,
    focusInPanel: false,
    compareOpen: false,
    compareChooserOpen: false,
    tab: 'player',
    otherModal: false
  }
  it('takes the topmost layer first', () => {
    expect(appEscapeAction({ ...idle, searchOpen: true, settingsOpen: true, query: 'x' })).toBe('closeSearch')
    expect(appEscapeAction({ ...idle, settingsOpen: true, query: 'x' })).toBe('closeSettings')
    expect(appEscapeAction({ ...idle, query: 'x', compareOpen: true })).toBe('clearQuery')
    expect(appEscapeAction({ ...idle, panelOpen: true, focusInPanel: true, compareOpen: true })).toBe('closePanel')
    expect(appEscapeAction({ ...idle, compareOpen: true })).toBe('closeCompare')
  })
  it('does nothing behind a busy dialog, and leaves compare alone behind a modal, its chooser or another tab', () => {
    expect(appEscapeAction({ ...idle, busyDialog: true, searchOpen: true })).toBe('none')
    expect(appEscapeAction({ ...idle, compareOpen: true, otherModal: true })).toBe('none')
    expect(appEscapeAction({ ...idle, compareOpen: true, compareChooserOpen: true })).toBe('none')
    expect(appEscapeAction({ ...idle, compareOpen: true, tab: 'playlists' })).toBe('none')
    expect(appEscapeAction({ ...idle, panelOpen: true })).toBe('none')
  })
  it('changes nothing behind another dialog: the search text, the panel or Settings under it (N130)', () => {
    expect(appEscapeAction({ ...idle, otherModal: true, query: 'x' })).toBe('none')
    expect(appEscapeAction({ ...idle, otherModal: true, panelOpen: true, focusInPanel: true })).toBe('none')
    expect(appEscapeAction({ ...idle, otherModal: true, settingsOpen: true })).toBe('none')
  })
})

describe('shortcutMayOpen (N130)', () => {
  it('opens Search and Shortcuts only while no dialog is open', () => {
    expect(shortcutMayOpen('search', 0, false)).toBe(true)
    expect(shortcutMayOpen('shortcuts', 0, false)).toBe(true)
    expect(shortcutMayOpen('search', 1, false)).toBe(false)
    expect(shortcutMayOpen('shortcuts', 1, false)).toBe(false)
  })
  it('still shows Shortcuts inside Settings, unless a dialog is over it', () => {
    expect(shortcutMayOpen('shortcuts', 1, true)).toBe(true)
    expect(shortcutMayOpen('shortcuts', 2, true)).toBe(false)
    expect(shortcutMayOpen('search', 1, true)).toBe(false)
  })
})

describe('runStartupLoads (T39, A-65)', () => {
  it('runs every load in order even after a failure, and names the failures', async () => {
    const order: string[] = []
    const ok = (name: string) => vi.fn(async () => void order.push(name))
    const failures = await runStartupLoads([
      ['settings', ok('settings')],
      ['patients', async () => {
        order.push('patients')
        throw new Error('disk gone')
      }],
      ['bookmarks', ok('bookmarks')]
    ])
    expect(order).toEqual(['settings', 'patients', 'bookmarks'])
    expect(failures).toEqual(['patients: disk gone'])
  })
})

describe('nextComparePick (T39)', () => {
  const a = { id: 1 }
  const b = { id: 2 }
  const c = { id: 3 }
  it('opens the second pick with the first as the main side', () => {
    expect(nextComparePick([], a)).toEqual({ picked: [a], open: null })
    expect(nextComparePick([a], b)).toEqual({ picked: [], open: [a, b] })
  })
  it('a second Ctrl+click on the same file unpicks it', () => {
    expect(nextComparePick([a], a)).toEqual({ picked: [], open: null })
  })
  it('keeps the last two', () => {
    expect(nextComparePick([a, b], c)).toEqual({ picked: [], open: [b, c] })
  })
})

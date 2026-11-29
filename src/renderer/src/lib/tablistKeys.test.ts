import { afterEach, describe, expect, it, vi } from 'vitest'
import type { KeyboardEvent } from 'react'
import { onTablistKeyDown } from './tablistKeys'

// Minimal DOM stand-in: tabs are looked up and focused by element id.
function setupDom(elementIds: string[], focusedId: string | null): { activeElement: unknown } {
  const els = new Map<string, { id: string; focus: () => void }>()
  const doc = { activeElement: null as unknown, getElementById: (id: string) => els.get(id) ?? null }
  for (const id of elementIds) els.set(id, { id, focus: () => (doc.activeElement = els.get(id)) })
  doc.activeElement = focusedId ? els.get(focusedId) : null
  vi.stubGlobal('document', doc)
  return doc
}

type Mods = Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>>
function key(k: string, mods: Mods = {}) {
  const e = { key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods, preventDefault: vi.fn(), stopPropagation: vi.fn() }
  return e as typeof e & KeyboardEvent<HTMLElement>
}

const ids = ['a', 'b', 'c']
const tabElementId = (id: string): string => `tab-${id}`
const focusedId = (doc: { activeElement: unknown }): string | undefined => (doc.activeElement as { id?: string } | null)?.id

afterEach(() => vi.unstubAllGlobals())

describe('onTablistKeyDown', () => {
  it('auto activation: arrows wrap, Home/End jump, selection follows focus', () => {
    const doc = setupDom(['tab-a', 'tab-b', 'tab-c'], 'tab-a')
    const select = vi.fn()
    const opts = { ids, current: 'a', tabElementId, activation: 'auto' as const, select }
    onTablistKeyDown(key('ArrowLeft'), opts)
    expect(select).toHaveBeenLastCalledWith('c')
    expect(focusedId(doc)).toBe('tab-c')
    onTablistKeyDown(key('Home'), opts)
    expect(select).toHaveBeenLastCalledWith('a')
    onTablistKeyDown(key('End'), opts)
    expect(select).toHaveBeenLastCalledWith('c')
  })

  it('manual activation moves focus from the focused tab without selecting, and stops the event', () => {
    const doc = setupDom(['tab-a', 'tab-b', 'tab-c'], 'tab-b')
    const select = vi.fn()
    const e = key('ArrowRight')
    onTablistKeyDown(e, { ids, current: 'a', tabElementId, activation: 'manual', select })
    expect(select).not.toHaveBeenCalled()
    expect(focusedId(doc)).toBe('tab-c')
    expect(e.preventDefault).toHaveBeenCalled()
    expect(e.stopPropagation).toHaveBeenCalled()
  })

  it('manual activation: Left wraps and Home/End jump; focus outside the tablist starts from the selected tab', () => {
    const doc = setupDom(['tab-a', 'tab-b', 'tab-c'], 'tab-a')
    const select = vi.fn()
    const opts = { ids, current: 'b', tabElementId, activation: 'manual' as const, select }
    onTablistKeyDown(key('ArrowLeft'), opts)
    expect(focusedId(doc)).toBe('tab-c')
    onTablistKeyDown(key('Home'), opts)
    expect(focusedId(doc)).toBe('tab-a')
    onTablistKeyDown(key('End'), opts)
    expect(focusedId(doc)).toBe('tab-c')
    doc.activeElement = null
    onTablistKeyDown(key('ArrowRight'), opts)
    expect(focusedId(doc)).toBe('tab-c')
    expect(select).not.toHaveBeenCalled()
  })

  it('ignores modified keys and unrelated keys', () => {
    setupDom(['tab-a', 'tab-b', 'tab-c'], 'tab-a')
    const select = vi.fn()
    const shifted = key('ArrowRight', { shiftKey: true })
    onTablistKeyDown(shifted, { ids, current: 'a', tabElementId, activation: 'auto', select })
    onTablistKeyDown(key('Enter'), { ids, current: 'a', tabElementId, activation: 'auto', select })
    expect(select).not.toHaveBeenCalled()
    expect(shifted.stopPropagation).not.toHaveBeenCalled()
  })

  it('handles an empty list and an unknown current tab', () => {
    setupDom([], null)
    const select = vi.fn()
    onTablistKeyDown(key('ArrowRight'), { ids: [], current: 'x', tabElementId, activation: 'auto', select })
    expect(select).not.toHaveBeenCalled()
    setupDom(['tab-a', 'tab-b', 'tab-c'], null)
    onTablistKeyDown(key('ArrowRight'), { ids, current: 'zzz', tabElementId, activation: 'auto', select })
    expect(select).toHaveBeenLastCalledWith('b')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Shape } from '@shared/types'
import { textBox } from './drawingShapes'
import { composeFrame, composeSideBySide, savedDrawingsFor } from './frameCapture'

/** A canvas that writes down what is drawn on it, each entry with the filter in force. */
function canvasLog(): string[] {
  const log: string[] = []
  const state: Record<string, unknown> = { filter: 'none' }
  const ctx = new Proxy(state, {
    get: (target, key: string) => (key in target ? target[key] : (...args: unknown[]) => void log.push(`${key}(${['fillText', 'translate', 'scale'].includes(key) ? args.join() : ''}) ${String(target.filter)}`)),
    set: (target, key: string, value) => {
      target[key] = value
      return true
    }
  })
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
  return log
}
afterEach(() => void vi.unstubAllGlobals())

const a = { x: 10, y: 10 }
const b = { x: 60, y: 40 }
const base = { color: '#fff', width: 2 }
const draw = (shape: Shape): string[] => {
  const log = canvasLog()
  composeFrame({ source: {} as CanvasImageSource, width: 100, height: 80, filter: 'brightness(130%)', shapes: [shape] })
  return log
}

describe('composeFrame (NT37)', () => {
  it('draws every kind of shape after the picture, and without its brightness', () => {
    const drawn: Record<string, Shape> = {
      'stroke() none': { ...base, id: '1', kind: 'pen', points: [a, b] },
      'fill() none': { ...base, id: '3', kind: 'arrow', from: a, to: b },
      'ellipse() none': { ...base, id: '4', kind: 'circle', from: a, to: b },
      'strokeRect() none': { ...base, id: '5', kind: 'rect', from: a, to: b },
      'lineTo() none': { ...base, id: '2', kind: 'line', from: a, to: b },
      'fillText(LV,10,10) none': { ...base, id: '6', kind: 'text', at: a, text: 'LV', fontSize: 20, bg: null }
    }
    for (const [call, shape] of Object.entries(drawn)) {
      const log = draw(shape)
      expect(log[0]).toBe('drawImage() brightness(130%)')
      expect(log).toContain(call)
    }
  })
  it('never draws the laser', () => {
    expect(draw({ ...base, id: '7', kind: 'laser', points: [a, b], createdAt: 0 })).toEqual(['drawImage() brightness(130%)'])
  })
  it('draws a label line by line, in a box that holds them all (N95)', () => {
    const label = { ...base, id: '6', kind: 'text' as const, at: a, text: 'LV\nstenosis', fontSize: 20, bg: null }
    const log = draw(label)
    expect(log).toContain('fillText(LV,10,10) none')
    expect(log).toContain('fillText(stenosis,10,34) none')
    const box = textBox(label)
    expect(box.width).toBe(8 * 12 + 8)
    expect(box.height).toBeCloseTo(52)
  })
})

describe('what the right side puts into a capture (NT44)', () => {
  const label = (text: string): Shape => ({ ...base, id: text, kind: 'text', at: a, text, fontSize: 20, bg: null })
  it('C: its saved drawings, only over the clean base', () => {
    const saved = [label('EF')]
    expect(savedDrawingsFor(true, saved)).toBe(saved)
    expect(savedDrawingsFor(false, saved)).toBeUndefined()
  })
  it('Shift+C: its own filter and drawings, moved and scaled to its half', () => {
    const log = canvasLog()
    const source = {} as CanvasImageSource
    const canvas = composeSideBySide(
      { source, width: 100, height: 200, filter: 'brightness(120%)', shapes: [label('L')] },
      { source, width: 100, height: 100, filter: 'contrast(80%)', shapes: [label('R')] }
    )
    expect(canvas).toMatchObject({ width: 300, height: 200 })
    expect(log.filter((l) => /drawImage|translate|scale|fillText/.test(l))).toEqual([
      'drawImage() brightness(120%)',
      'translate(0,0) none',
      'scale(1,1) none',
      'fillText(L,10,10) none',
      'drawImage() contrast(80%)',
      'translate(100,0) none',
      'scale(2,2) none',
      'fillText(R,10,10) none'
    ])
  })
})

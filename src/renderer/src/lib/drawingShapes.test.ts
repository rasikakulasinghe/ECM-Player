import { describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import { arrowHeadPoints, LASER_FADE_MS, shapeOpacity, textBox } from './drawingShapes'

describe('drawingShapes geometry (T24)', () => {
  it('sizes a label box from its font size and text, never narrower than one character', () => {
    const label = { kind: 'text', id: 't', at: { x: 100, y: 50 }, text: 'abcd', fontSize: 20, color: '#fff' } as unknown as Extract<Shape, { kind: 'text' }>
    expect(textBox(label)).toEqual({ x: 96, y: 30, width: 4 * 20 * 0.6 + 8, height: 28 })
    expect(textBox({ ...label, text: '' }).width).toBe(28)
  })
  it('fades a laser stroke over LASER_FADE_MS and keeps other shapes solid', () => {
    const laser = { kind: 'laser', createdAt: 1000 } as unknown as Shape
    expect(shapeOpacity(laser, 1000)).toBe(1)
    expect(shapeOpacity(laser, 1000 + LASER_FADE_MS / 2)).toBeCloseTo(0.5)
    expect(shapeOpacity(laser, 1000 + LASER_FADE_MS * 2)).toBe(0)
    expect(shapeOpacity({ kind: 'line' } as unknown as Shape, 99999)).toBe(1)
  })
  it('puts the arrow head at the end point', () => {
    expect(arrowHeadPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 5).startsWith('10,0 ')).toBe(true)
  })
})

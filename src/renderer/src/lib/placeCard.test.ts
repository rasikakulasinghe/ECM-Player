import { describe, expect, it } from 'vitest'
import { CARD_W, placeCard } from './placeCard'

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe('placeCard', () => {
  it('goes below a small target with room, centred and on screen', () => {
    expect(placeCard(rect(500, 10, 200, 30), 150, 1360, 900)).toEqual({ top: 52, left: 600 - CARD_W / 2 })
  })

  it('goes to the right of a full-height target at the left edge (side menu)', () => {
    expect(placeCard(rect(0, 60, 84, 800), 150, 1360, 900)).toEqual({ top: 60, left: 96 })
  })

  it('goes to the left of a full-height target at the right edge (file list on the right)', () => {
    const p = placeCard(rect(1100, 60, 260, 800), 150, 1360, 900)
    expect(p.left).toBe(1100 - CARD_W - 12)
  })

  it('never leaves the screen', () => {
    const p = placeCard(rect(1300, 880, 50, 15), 150, 1360, 900)
    expect(p.left).toBeLessThanOrEqual(1360 - CARD_W - 12)
    expect(p.top).toBeLessThanOrEqual(900 - 150 - 12)
  })
})

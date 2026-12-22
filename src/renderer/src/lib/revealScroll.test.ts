import { describe, expect, it } from 'vitest'
import { revealScrollTop } from './revealScroll'

const view = { top: 100, bottom: 400 } // 300px tall, scrolled 100px down

describe('revealScrollTop', () => {
  it('does not scroll when the item and the next one are both visible', () => {
    expect(revealScrollTop(view, { top: 150, bottom: 200 }, { top: 210, bottom: 260 })).toBeNull()
  })

  it('scrolls down just enough to show the next item below the selected one', () => {
    // Selected visible, next cut off at the bottom: the next one's bottom lands on the view's bottom.
    expect(revealScrollTop(view, { top: 300, bottom: 380 }, { top: 390, bottom: 470 })).toBe(170)
  })

  it('scrolls down to a selected item that is below the view', () => {
    expect(revealScrollTop(view, { top: 500, bottom: 560 }, { top: 570, bottom: 630 })).toBe(330)
  })

  it('scrolls up to a selected item above the view', () => {
    expect(revealScrollTop(view, { top: 20, bottom: 80 }, { top: 90, bottom: 150 })).toBe(20)
  })

  it('handles the last item, which has no next one', () => {
    expect(revealScrollTop(view, { top: 380, bottom: 440 }, null)).toBe(140)
    expect(revealScrollTop(view, { top: 200, bottom: 260 }, null)).toBeNull()
  })

  it('keeps the margin around the items', () => {
    expect(revealScrollTop(view, { top: 300, bottom: 380 }, { top: 390, bottom: 470 }, 8)).toBe(178)
    expect(revealScrollTop(view, { top: 40, bottom: 80 }, null, 8)).toBe(32)
  })

  it('puts the selected item at the top when it and the next one do not fit together', () => {
    expect(revealScrollTop(view, { top: 600, bottom: 800 }, { top: 810, bottom: 1010 })).toBe(600)
  })

  it('moves a visible selected item to the top when the pair cannot fit', () => {
    expect(revealScrollTop(view, { top: 250, bottom: 450 }, { top: 460, bottom: 660 })).toBe(250)
    expect(revealScrollTop(view, { top: 120, bottom: 320 }, { top: 330, bottom: 530 })).toBe(120)
    // Already at the top: nothing to do.
    expect(revealScrollTop(view, { top: 100, bottom: 300 }, { top: 310, bottom: 510 })).toBeNull()
  })

  it('never returns a negative scroll position', () => {
    expect(revealScrollTop(view, { top: 2, bottom: 60 }, null, 8)).toBe(0)
  })

  it('treats a next item on the same grid row as already covered', () => {
    expect(revealScrollTop(view, { top: 300, bottom: 380 }, { top: 300, bottom: 380 })).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { DEFAULT_SIDE_VIEW, ZOOM_MAX, zoomAt } from './sideView'
import { SPACE_IDLE, ZOOM_CLICK_STEP, boxOrClickView, fitBoxView, isClickDrag, minimapViewport, panForMapPoint, rightClickView, spaceCancel, spaceDrag, spacePress, spaceRelease } from './zoomMode'

const at = (zoom: number, x = 0, y = 0) => ({ ...DEFAULT_SIDE_VIEW, zoom, pan: { x, y } })

describe('isClickDrag', () => {
  it('counts a box under 8px on either side as a click', () => {
    expect(isClickDrag(0, 0)).toBe(true)
    expect(isClickDrag(7, 200)).toBe(true)
    expect(isClickDrag(-200, -7.5)).toBe(true)
    expect(isClickDrag(8, 8)).toBe(false)
    expect(isClickDrag(-40, 30)).toBe(false)
  })
})

describe('fitBoxView', () => {
  it('fills the stage with the box and moves its centre to the stage centre', () => {
    // 200×100 box centred 100px right of centre on an 800×400 stage.
    const v = fitBoxView(DEFAULT_SIDE_VIEW, { x: 400, y: 150, w: 200, h: 100 }, 800, 400)
    expect(v.zoom).toBe(4)
    expect(v.pan).toEqual({ x: -400, y: 0 })
    // The box centre's media point (100, 0) now sits at the stage centre.
    expect(v.pan.x + 100 * v.zoom).toBe(0)
  })

  it('clamps the zoom to ZOOM_MAX', () => {
    const v = fitBoxView(DEFAULT_SIDE_VIEW, { x: 390, y: 190, w: 20, h: 20 }, 800, 400)
    expect(v.zoom).toBe(ZOOM_MAX)
    expect(v.pan).toEqual({ x: 0, y: 0 })
  })

  it('works from an already zoomed and panned view', () => {
    const v0 = at(2, 40, -20)
    // Box centred at stage offset (60, 30): media point ((60-40)/2, (30+20)/2) = (10, 25).
    const v = fitBoxView(v0, { x: 400 + 60 - 100, y: 200 + 30 - 100, w: 200, h: 200 }, 800, 400)
    expect(v.zoom).toBe(ZOOM_MAX) // 2 × min(4, 2) = 4
    expect(v.pan.x + 10 * v.zoom).toBeCloseTo(0)
    expect(v.pan.y + 25 * v.zoom).toBeCloseTo(0)
  })

  it('ignores an empty box or stage', () => {
    expect(fitBoxView(DEFAULT_SIDE_VIEW, { x: 0, y: 0, w: 0, h: 50 }, 800, 400)).toBe(DEFAULT_SIDE_VIEW)
    expect(fitBoxView(DEFAULT_SIDE_VIEW, { x: 0, y: 0, w: 50, h: 50 }, 0, 400)).toBe(DEFAULT_SIDE_VIEW)
  })
})

describe('click and right-click zoom steps', () => {
  it('click zooms in by a step at the point; at ZOOM_MAX nothing changes', () => {
    const v = zoomAt(DEFAULT_SIDE_VIEW, 1 + ZOOM_CLICK_STEP, 100, 0)
    expect(v.zoom).toBe(1.5)
    const max = at(ZOOM_MAX)
    expect(zoomAt(max, ZOOM_MAX + ZOOM_CLICK_STEP, 100, 0)).toBe(max)
  })

  it('right-click zooms out a step; reaching 1x resets the pan', () => {
    expect(zoomAt(at(2, 50, 50), 2 - ZOOM_CLICK_STEP, 10, 10).zoom).toBe(1.5)
    expect(zoomAt(at(1.5, 50, 50), 1.5 - ZOOM_CLICK_STEP, 10, 10).pan).toEqual({ x: 0, y: 0 })
  })
})

describe('minimapViewport', () => {
  it('is the centre half of the map at 2x with no pan', () => {
    expect(minimapViewport(at(2), 800, 400, 800, 400)).toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 })
  })

  it('is the whole map at 1x and is clamped to the map', () => {
    expect(minimapViewport(at(1), 800, 400, 800, 400)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    // Letterboxed media (narrower than the stage): at 2x the full width is still visible.
    expect(minimapViewport(at(2), 800, 400, 300, 400)).toMatchObject({ x: 0, w: 1 })
    // Panned far right: the rectangle stops at the map's left edge.
    const r = minimapViewport(at(2, 800, 0), 800, 400, 800, 400)
    expect(r.x).toBe(0)
    expect(r.w).toBeCloseTo(0.25)
  })
})

describe('panForMapPoint', () => {
  it('centres the clicked map point', () => {
    const view = at(2)
    expect(panForMapPoint(view, { x: 0.5, y: 0.5 }, 800, 400)).toEqual({ x: 0, y: 0 })
    const pan = panForMapPoint(view, { x: 0.75, y: 0.25 }, 800, 400)
    expect(pan).toEqual({ x: -400, y: 200 })
    const r = minimapViewport({ ...view, pan }, 800, 400, 800, 400)
    expect(r.x + r.w / 2).toBeCloseTo(0.75)
    expect(r.y + r.h / 2).toBeCloseTo(0.25)
  })

  it('clamps the point to the map and keeps 1x unpanned', () => {
    expect(panForMapPoint(at(2), { x: 2, y: -1 }, 800, 400)).toEqual({ x: -800, y: 400 })
    expect(panForMapPoint(at(1), { x: 0.9, y: 0.9 }, 800, 400)).toEqual({ x: 0, y: 0 })
  })
})

/** Where media point (stage-centre offset at 1x) `m` lands in stage px for a view on a w×h stage. */
const screenOf = (v: { zoom: number; pan: { x: number; y: number } }, m: { x: number; y: number }, w: number, h: number) => ({
  x: w / 2 + v.pan.x + m.x * v.zoom,
  y: h / 2 + v.pan.y + m.y * v.zoom
})

describe('boxOrClickView', () => {
  it('a click (box under 8px) zooms in a step and keeps the clicked point under the cursor', () => {
    const v0 = at(1.5, 30, -10)
    const click = { x0: 600, y0: 120, x1: 603, y1: 300 }
    // Media point under the press point before zooming.
    const m = { x: (600 - 400 - v0.pan.x) / v0.zoom, y: (120 - 200 - v0.pan.y) / v0.zoom }
    const v = boxOrClickView(v0, click, 800, 400)
    expect(v.zoom).toBe(1.5 + ZOOM_CLICK_STEP)
    const s = screenOf(v, m, 800, 400)
    expect(s.x).toBeCloseTo(600)
    expect(s.y).toBeCloseTo(120)
  })

  it('a box fills the stage, whichever way it was dragged', () => {
    const expected = fitBoxView(DEFAULT_SIDE_VIEW, { x: 400, y: 150, w: 200, h: 100 }, 800, 400)
    expect(boxOrClickView(DEFAULT_SIDE_VIEW, { x0: 400, y0: 150, x1: 600, y1: 250 }, 800, 400)).toEqual(expected)
    expect(boxOrClickView(DEFAULT_SIDE_VIEW, { x0: 600, y0: 250, x1: 400, y1: 150 }, 800, 400)).toEqual(expected)
    expect(expected.zoom).toBe(4)
  })
})

describe('rightClickView', () => {
  it('zooms out a step keeping the point under the cursor', () => {
    const v0 = at(3, 50, 20)
    const p = { x: 500, y: 260 }
    const m = { x: (p.x - 400 - v0.pan.x) / v0.zoom, y: (p.y - 200 - v0.pan.y) / v0.zoom }
    const v = rightClickView(v0, p, 800, 400)
    expect(v.zoom).toBe(3 - ZOOM_CLICK_STEP)
    const s = screenOf(v, m, 800, 400)
    expect(s.x).toBeCloseTo(p.x)
    expect(s.y).toBeCloseTo(p.y)
  })

  it('back at 1x the pan resets; at 1x nothing changes', () => {
    expect(rightClickView(at(1.5, 40, 40), { x: 10, y: 10 }, 800, 400)).toMatchObject({ zoom: 1, pan: { x: 0, y: 0 } })
    expect(rightClickView(DEFAULT_SIDE_VIEW, { x: 10, y: 10 }, 800, 400)).toBe(DEFAULT_SIDE_VIEW)
  })
})

describe('Space hold in zoom mode', () => {
  it('a tap (press, release) toggles play', () => {
    expect(spaceRelease(spacePress(SPACE_IDLE)).togglePlay).toBe(true)
  })

  it('a Space-drag does not toggle play', () => {
    expect(spaceRelease(spaceDrag(spacePress(SPACE_IDLE))).togglePlay).toBe(false)
  })

  it('key repeat keeps the hold; a release always returns to idle', () => {
    const dragged = spaceDrag(spacePress(SPACE_IDLE))
    expect(spacePress(dragged)).toBe(dragged)
    expect(spaceRelease(dragged).next).toEqual(SPACE_IDLE)
  })

  it('a hold cancelled when zoom mode ends does nothing on release', () => {
    const cancelled = spaceCancel(spacePress(SPACE_IDLE))
    expect(cancelled.held).toBe(false)
    expect(spaceRelease(cancelled).togglePlay).toBe(false)
  })

  it('a release with no hold does nothing', () => {
    expect(spaceRelease(SPACE_IDLE).togglePlay).toBe(false)
    expect(spaceDrag(SPACE_IDLE)).toBe(SPACE_IDLE)
  })
})

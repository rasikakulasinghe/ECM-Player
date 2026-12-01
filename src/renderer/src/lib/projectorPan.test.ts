import { describe, expect, it } from 'vitest'
import { mediaDisplayScale, panFromMedia, panToMedia } from './projectorPan'

describe('mediaDisplayScale', () => {
  it('contain-fits by the tighter axis', () => {
    expect(mediaDisplayScale({ width: 1600, height: 900 }, 800, 600, true)).toBe(1.5)
    expect(mediaDisplayScale({ width: 400, height: 900 }, 800, 600, true)).toBe(0.5)
  })

  it('caps at 1 when media is not enlarged', () => {
    expect(mediaDisplayScale({ width: 1600, height: 900 }, 800, 600, false)).toBe(1)
    expect(mediaDisplayScale({ width: 400, height: 900 }, 800, 600, false)).toBe(0.5)
  })

  it('falls back to 1 when the media or pane size is unknown', () => {
    expect(mediaDisplayScale(null, 800, 600, true)).toBe(1)
    expect(mediaDisplayScale({ width: 1000, height: 1000 }, undefined, 600, true)).toBe(1)
    expect(mediaDisplayScale({ width: 1000, height: 1000 }, 0, 0, true)).toBe(1)
    expect(mediaDisplayScale({ width: 0, height: 0 }, 800, 600, true)).toBe(1)
  })
})

describe('pan round trip across panes', () => {
  it('shows the same media point at the pane centre on a bigger projector', () => {
    const media = { w: 1000, h: 500 }
    const app = { width: 500, height: 400 } // scale 0.5
    const projector = { width: 2000, height: 1200 } // scale 2
    const zoom = 3
    const appPan = { x: 120, y: -60 }
    const appScale = mediaDisplayScale(app, media.w, media.h, true)
    expect(appScale).toBe(0.5)
    const wire = panToMedia(appPan, appScale)
    const projectorScale = mediaDisplayScale(projector, media.w, media.h, true)
    const projectorPan = panFromMedia(wire, projectorScale)
    // The media point under each pane's centre: -pan / (zoom * scale) from the media centre.
    const appCentre = { x: -appPan.x / (zoom * appScale), y: -appPan.y / (zoom * appScale) }
    const projCentre = { x: -projectorPan.x / (zoom * projectorScale), y: -projectorPan.y / (zoom * projectorScale) }
    expect(projCentre).toEqual(appCentre)
    expect(projectorPan).toEqual({ x: 480, y: -240 })
  })

  it('keeps small un-enlarged media at the same pan on both ends', () => {
    // 200x100 media is shown at natural size in both a small and a big pane: the pan needs no scaling.
    const sApp = mediaDisplayScale({ width: 400, height: 300 }, 200, 100, false)
    const sProj = mediaDisplayScale({ width: 1920, height: 1080 }, 200, 100, false)
    expect(panFromMedia(panToMedia({ x: 30, y: -10 }, sApp), sProj)).toEqual({ x: 30, y: -10 })
  })

  it('scales a shrunk app view up for a bigger pane when the media is not enlarged', () => {
    const sApp = mediaDisplayScale({ width: 960, height: 540 }, 1920, 1080, false) // 0.5
    const sProj = mediaDisplayScale({ width: 1920, height: 1080 }, 1920, 1080, false) // 1
    expect(panFromMedia(panToMedia({ x: 50, y: 20 }, sApp), sProj)).toEqual({ x: 100, y: 40 })
  })
})

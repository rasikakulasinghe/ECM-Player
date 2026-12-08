import { describe, expect, it } from 'vitest'
import { needsTranscode, pictureShortcut, playsAsIs } from './playableSource'

describe('playsAsIs (CR-19)', () => {
  const codec = (name: string | null) => async () => name

  it('plays an H.264 MP4 or WebM as it is, and transcodes one with an unplayable codec', async () => {
    expect(await playsAsIs('D:/v/a.MP4', codec('h264'), false)).toBe(true)
    expect(await playsAsIs('D:/v/a.mp4', codec('mpeg4'), false)).toBe(false)
    expect(await playsAsIs('D:/v/a.webm', codec('mpeg4'), false)).toBe(false)
  })

  it('follows the HEVC flag, and never probes another container', async () => {
    expect(await playsAsIs('a.mp4', codec('hevc'), true)).toBe(true)
    expect(await playsAsIs('a.mp4', codec('hevc'), false)).toBe(false)
    let probed = false
    const probe = async () => {
      probed = true
      return 'h264'
    }
    expect(await playsAsIs('a.avi', probe, true)).toBe(false)
    expect(probed).toBe(false)
  })
})

describe('pictureShortcut', () => {
  it('returns a picture as its original file, not transcoded', () => {
    expect(pictureShortcut({ kind: 'image', filePath: 'C:\p\still.png' })).toEqual({ path: 'C:\p\still.png', transcoded: false })
  })
  it('returns null for a video, so it goes through ensurePlayable', () => {
    expect(pictureShortcut({ kind: 'video', filePath: 'C:\p\clip.avi' })).toBeNull()
  })
})

describe('needsTranscode', () => {
  it('plays the codecs Chromium always decodes', () => {
    for (const codec of ['h264', 'vp8', 'vp9', 'av1']) expect(needsTranscode(codec, false)).toBe(false)
  })
  it('transcodes what imaging equipment puts in an MP4 (CR-19)', () => {
    for (const codec of ['mpeg4', 'mjpeg', 'ffv1']) expect(needsTranscode(codec, true)).toBe(true)
  })
  it('plays HEVC only where the renderer can decode it', () => {
    expect(needsTranscode('hevc', true)).toBe(false)
    expect(needsTranscode('hevc', false)).toBe(true)
  })
  it('leaves an unknown codec to the player', () => {
    expect(needsTranscode(null, false)).toBe(false)
  })
})

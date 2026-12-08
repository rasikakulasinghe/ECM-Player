import { describe, expect, it } from 'vitest'
import { needsTranscode, pictureShortcut } from './playableSource'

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

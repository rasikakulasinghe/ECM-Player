import { describe, expect, it } from 'vitest'
import { pictureShortcut } from './playableSource'

describe('pictureShortcut', () => {
  it('returns a picture as its original file, not transcoded', () => {
    expect(pictureShortcut({ kind: 'image', filePath: 'C:\p\still.png' })).toEqual({ path: 'C:\p\still.png', transcoded: false })
  })
  it('returns null for a video, so it goes through ensurePlayable', () => {
    expect(pictureShortcut({ kind: 'video', filePath: 'C:\p\clip.avi' })).toBeNull()
  })
})

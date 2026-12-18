import { describe, expect, it } from 'vitest'
import { estimateOutputBytes, type SourceDetails } from './sizeEstimate'

const video: SourceDetails = { width: 1000, height: 1000, fps: 30, duration: 10, frameCount: 300, sizeBytes: 50_000_000, kind: 'video' }

describe('estimateOutputBytes', () => {
  it('uses the x264 bits-per-pixel model, halving every +6 CRF', () => {
    const at20 = estimateOutputBytes(video, 'h264', 20, 100)!
    expect(at20).toBe(Math.round((0.1 * 1e6 * 30 * 10) / 8))
    expect(estimateOutputBytes(video, 'h264', 26, 100)).toBe(Math.round(at20 / 2))
  })

  it('gives no estimate for a scale or quality that is not a number (F48)', () => {
    expect(estimateOutputBytes(video, 'h264', Number.NaN, 100)).toBeNull()
    expect(estimateOutputBytes(video, 'h264', 20, Number.NaN)).toBeNull()
  })

  it('scales with the square of the size and is smaller for H.265', () => {
    const full = estimateOutputBytes(video, 'h264', 20, 100)!
    expect(estimateOutputBytes(video, 'h264', 20, 50)).toBe(Math.round(full / 4))
    expect(estimateOutputBytes(video, 'h265', 20, 100)!).toBeLessThan(full)
  })

  it('"same" follows the source kind; pictures become PNG', () => {
    expect(estimateOutputBytes(video, 'same', 20, 100)).toBe(estimateOutputBytes(video, 'h264', 20, 100))
    const pic: SourceDetails = { ...video, kind: 'image', fps: null, duration: null, frameCount: null }
    expect(estimateOutputBytes(pic, 'same', 20, 100)).toBe(1_500_000)
  })

  it('estimates PNG sequences from the frame count, or fps × duration', () => {
    expect(estimateOutputBytes(video, 'png-sequence', 20, 100)).toBe(300 * 1_500_000)
    expect(estimateOutputBytes({ ...video, frameCount: null }, 'png-sequence', 20, 100)).toBe(300 * 1_500_000)
  })

  it('a still from a video is one PNG frame; a picture can’t become a video', () => {
    expect(estimateOutputBytes(video, 'png-still', 20, 100)).toBe(1_500_000)
    const pic: SourceDetails = { ...video, kind: 'image' }
    expect(estimateOutputBytes(pic, 'h264', 20, 100)).toBeNull()
  })

  it('needs fps and duration for video formats, and floors the scale', () => {
    expect(estimateOutputBytes({ ...video, fps: null }, 'h264', 20, 100)).toBeNull()
    expect(estimateOutputBytes(video, 'png-still', 20, 0)).toBe(Math.round(1e6 * 0.05 * 0.05 * 1.5))
  })

  it('returns null when it can’t estimate', () => {
    expect(estimateOutputBytes({ ...video, width: null }, 'h264', 20, 100)).toBeNull()
    expect(estimateOutputBytes(video, 'lossless-mkv', 20, 100)).toBeNull()
  })
})

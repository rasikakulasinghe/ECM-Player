import { describe, expect, it } from 'vitest'
import { formatPlan } from './converterFormat'

describe('formatPlan', () => {
  it('lossless-mkv is decoded losslessly into .mkv and saved as .mkv (CR-14)', () => {
    expect(formatPlan('lossless-mkv')).toEqual({ lossless: true, video: true, intermediateExt: '.mkv', outputExt: '.mkv' })
  })

  it('nothing else is lossless', () => {
    for (const [format, outputExt] of [['h264', '.mp4'], ['h265', '.mp4'], ['png-still', '.png'], ['png-sequence', '']] as const) {
      expect(formatPlan(format)).toEqual({ lossless: false, video: outputExt === '.mp4', intermediateExt: '.mp4', outputExt })
    }
  })
})

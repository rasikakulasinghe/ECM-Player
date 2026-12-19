import { describe, expect, it } from 'vitest'
import { parseFrameRate, parseProbe } from './probeParse'

const out = (streams: object[], format: object = {}): string => JSON.stringify({ streams, format })

describe('parseFrameRate (T11)', () => {
  it('reads fractions and plain numbers, and refuses a zero denominator or nothing', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97, 2)
    expect(parseFrameRate('25')).toBe(25)
    expect(parseFrameRate('0/0')).toBeNull()
    expect(parseFrameRate(undefined)).toBeNull()
  })
})

describe('parseProbe (T11)', () => {
  it('takes fps from avg_frame_rate, then r_frame_rate', () => {
    expect(parseProbe(out([{ codec_type: 'video', avg_frame_rate: '25/1', r_frame_rate: '50/1' }])).fps).toBe(25)
    expect(parseProbe(out([{ codec_type: 'video', avg_frame_rate: '0/0', r_frame_rate: '50/1' }])).fps).toBe(50)
  })
  it('uses nb_frames, else fps x duration', () => {
    expect(parseProbe(out([{ codec_type: 'video', avg_frame_rate: '25/1', nb_frames: '120', duration: '4' }])).frameCount).toBe(120)
    expect(parseProbe(out([{ codec_type: 'video', avg_frame_rate: '25/1', duration: '4.04' }])).frameCount).toBe(101)
  })
  it('falls back to the format duration and reads the video stream, not the first', () => {
    const r = parseProbe(out([{ codec_type: 'audio', codec_name: 'aac' }, { codec_type: 'video', codec_name: 'h264', avg_frame_rate: '30/1', width: 640, height: 480, pix_fmt: 'yuv420p' }], { duration: '2' }))
    expect(r).toEqual({ fps: 30, frameCount: 60, duration: 2, codec: 'h264', profile: null, pixFmt: 'yuv420p', width: 640, height: 480 })
  })
  it('gives nulls for a file without video', () => {
    expect(parseProbe(out([]))).toEqual({ fps: null, frameCount: null, duration: null, codec: null, profile: null, pixFmt: null, width: null, height: null })
  })
})

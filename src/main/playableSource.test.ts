import { describe, expect, it } from 'vitest'
import { hevcSupportFrom, needsTranscode, pictureShortcut, playsAsIs } from './playableSource'
import { parseProbe } from './probeParse'

const none = { main: false, main10: false }
const mainOnly = { main: true, main10: false }
const both = { main: true, main10: true }

describe('playsAsIs (CR-19)', () => {
  const video = (codec: string | null, profile: string | null = null) => async () => ({ codec, profile })

  it('plays an H.264 MP4 or WebM as it is, and transcodes one with an unplayable codec', async () => {
    expect(await playsAsIs('D:/v/a.MP4', video('h264'), none)).toBe(true)
    expect(await playsAsIs('D:/v/a.mp4', video('mpeg4'), none)).toBe(false)
    expect(await playsAsIs('D:/v/a.webm', video('mpeg4'), none)).toBe(false)
  })

  it('follows the HEVC support, and never probes another container', async () => {
    expect(await playsAsIs('a.mp4', video('hevc', 'Main'), mainOnly)).toBe(true)
    expect(await playsAsIs('a.mp4', video('hevc', 'Main 10'), mainOnly)).toBe(false)
    expect(await playsAsIs('a.mp4', video('hevc'), none)).toBe(false)
    let probed = false
    const probe = async () => {
      probed = true
      return { codec: 'h264', profile: null }
    }
    expect(await playsAsIs('a.avi', probe, both)).toBe(false)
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
    for (const codec of ['h264', 'vp8', 'vp9', 'av1']) expect(needsTranscode(codec, 'High', none)).toBe(false)
  })
  it('transcodes what imaging equipment puts in an MP4 (CR-19)', () => {
    for (const codec of ['mpeg4', 'mjpeg', 'ffv1']) expect(needsTranscode(codec, null, both)).toBe(true)
  })
  it('plays HEVC Main and Main 10 only where the renderer decodes that profile', () => {
    expect(needsTranscode('hevc', 'Main', mainOnly)).toBe(false)
    expect(needsTranscode('hevc', 'Main', none)).toBe(true)
    expect(needsTranscode('hevc', 'Main 10', mainOnly)).toBe(true)
    expect(needsTranscode('hevc', 'Main 10', both)).toBe(false)
  })
  it('always transcodes HEVC range extensions and screen content', () => {
    expect(needsTranscode('hevc', 'Rext', both)).toBe(true)
    expect(needsTranscode('hevc', 'Scc', both)).toBe(true)
  })
  it('counts an unknown HEVC profile as Main', () => {
    expect(needsTranscode('hevc', null, mainOnly)).toBe(false)
    expect(needsTranscode('hevc', null, none)).toBe(true)
  })
  it('leaves an unknown codec to the player', () => {
    expect(needsTranscode(null, null, none)).toBe(false)
  })
})

describe('hevcSupportFrom', () => {
  it('takes only true flags from what the renderer sent', () => {
    expect(hevcSupportFrom({ main: true, main10: 'yes' })).toEqual(mainOnly)
    for (const value of [undefined, null, true]) expect(hevcSupportFrom(value)).toEqual(none)
  })
})

describe('needsTranscode: H.264 Chromium cannot decode (F29)', () => {
  const none = { main: false, main10: false }
  it('sends High 10, 4:2:2 and 4:4:4 profiles to the proxy', () => {
    for (const profile of ['High 10', 'High 4:2:2', 'High 4:4:4 Predictive', 'High 10 Intra']) expect(needsTranscode('h264', profile, none)).toBe(true)
  })
  it('sends a 10-bit or full-chroma pix_fmt to the proxy', () => {
    expect(needsTranscode('h264', 'High', none, 'yuv420p10le')).toBe(true)
    expect(needsTranscode('h264', 'High', none, 'yuv444p')).toBe(true)
    expect(needsTranscode('h264', 'High', none, 'yuvj422p')).toBe(true)
  })
  it('plays ordinary 8-bit 4:2:0 H.264 as it is', () => {
    expect(needsTranscode('h264', 'High', none, 'yuv420p')).toBe(false)
    expect(needsTranscode('h264', 'Main', none, 'yuvj420p')).toBe(false)
    expect(needsTranscode('h264', null, none, null)).toBe(false)
  })
})

it('playsAsIs decides by the pixel format and profile the probe gives (NT15)', async () => {
  const hevc = { main: true, main10: false }
  const stream = (over: object): string => JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'h264', ...over }] })
  const plays = (over: object): Promise<boolean> => playsAsIs('a.mp4', async () => parseProbe(stream(over)), hevc)
  expect(parseProbe(stream({ profile: 'High 10' })).profile).toBe('High 10')
  expect(await plays({ profile: 'High', pix_fmt: 'yuv420p' })).toBe(true)
  expect(await plays({ profile: 'High', pix_fmt: 'yuv420p10le' })).toBe(false)
  expect(await plays({ codec_name: 'hevc', profile: 'Main 10' })).toBe(false)
})

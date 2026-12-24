import { describe, expect, it } from 'vitest'
import {
  EVEN_SIZE_FILTER,
  MAX_BUFFER,
  QUIET_ARGS,
  convertArgs,
  execOptions,
  imageThumbnailArgs,
  framePattern,
  jpegSequenceArgs,
  quiet,
  rawEncodeArgs,
  runAttempts,
  videoThumbnailAttempts
} from './ffmpegExec'

describe('quiet', () => {
  it('puts the quiet flags before every other argument', () => {
    expect(quiet(['-y', '-i', 'a.avi'])).toEqual([...QUIET_ARGS, '-y', '-i', 'a.avi'])
    expect(QUIET_ARGS).toEqual(['-hide_banner', '-nostats', '-loglevel', 'error'])
  })
})

describe('execOptions', () => {
  it('raises maxBuffer above the 1 MB default for every kind', () => {
    for (const kind of ['probe', 'encoders', 'thumbnail', 'encode'] as const) {
      expect(execOptions(kind).maxBuffer).toBe(MAX_BUFFER)
      expect(MAX_BUFFER).toBeGreaterThan(1024 * 1024)
    }
  })

  it('times out short-lived calls but never an encode', () => {
    expect(execOptions('probe').timeout).toBeGreaterThan(0)
    expect(execOptions('encoders').timeout).toBeGreaterThan(0)
    expect(execOptions('thumbnail').timeout).toBeGreaterThan(0)
    expect(execOptions('encode').timeout).toBe(0)
  })

  it('passes the signal through only when given', () => {
    const signal = new AbortController().signal
    expect(execOptions('encode', signal).signal).toBe(signal)
    expect('signal' in execOptions('encode')).toBe(false)
  })
})

describe('thumbnail arguments', () => {
  it('tries a 1 s seek first, then the first frame', () => {
    const [first, second] = videoThumbnailAttempts('v.avi', 'out.part.thumb.jpg')
    expect(first).toEqual(quiet(['-y', '-ss', '00:00:01', '-i', 'v.avi', '-frames:v', '1', '-vf', 'scale=320:-1', 'out.part.thumb.jpg']))
    expect(second).toEqual(quiet(['-y', '-i', 'v.avi', '-frames:v', '1', '-vf', 'scale=320:-1', 'out.part.thumb.jpg']))
  })

  it('makes a picture thumbnail in one quiet call', () => {
    expect(imageThumbnailArgs('p.png', 'o.jpg')).toEqual(quiet(['-y', '-i', 'p.png', '-vf', 'scale=320:-1', 'o.jpg']))
  })
})

describe('runAttempts', () => {
  const A = ['a']
  const B = ['b']

  it('stops after the first attempt that produces output', async () => {
    const calls: string[] = []
    await runAttempts([A, B], async (args) => void calls.push(args[0]), () => true)
    expect(calls).toEqual(['a'])
  })

  it('retries when a clean exit wrote nothing (video shorter than the seek)', async () => {
    const calls: string[] = []
    let wrote = false
    await runAttempts(
      [A, B],
      async (args) => {
        calls.push(args[0])
        if (args[0] === 'b') wrote = true
      },
      () => wrote
    )
    expect(calls).toEqual(['a', 'b'])
  })

  it('retries after a failed attempt', async () => {
    const calls: string[] = []
    await runAttempts(
      [A, B],
      async (args) => {
        calls.push(args[0])
        if (args[0] === 'a') throw new Error('seek failed')
      },
      () => true
    )
    expect(calls).toEqual(['a', 'b'])
  })

  it('throws the last failure when every attempt fails', async () => {
    await expect(
      runAttempts([A, B], async (args) => {
        throw new Error(`fail ${args[0]}`)
      }, () => true)
    ).rejects.toThrow('fail b')
  })

  it('reports "produced no output" when every attempt exits cleanly without output', async () => {
    await expect(runAttempts([A, B], async () => undefined, () => false)).rejects.toThrow('produced no output')
  })

  it('never retries after an abort', async () => {
    const controller = new AbortController()
    const calls: string[] = []
    const err = new Error('killed')
    await expect(
      runAttempts(
        [A, B],
        async (args) => {
          calls.push(args[0])
          controller.abort()
          throw err
        },
        () => false,
        controller.signal
      )
    ).rejects.toBe(err)
    expect(calls).toEqual(['a'])
  })

  it('never retries after a timeout kill', async () => {
    const calls: string[] = []
    const err = Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM' })
    await expect(
      runAttempts([A, B], async (args) => {
        calls.push(args[0])
        throw err
      }, () => false)
    ).rejects.toBe(err)
    expect(calls).toEqual(['a'])
  })

  it('does not start when already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const calls: string[] = []
    await expect(
      runAttempts([A], async (args) => void calls.push(args[0]), () => true, controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toEqual([])
  })
})

describe('convertArgs (A-25, A-28)', () => {
  const idx = (args: string[], flag: string): number => args.indexOf(flag)

  it('de-identify puts -map_metadata -1 before the output', () => {
    const { args, finalOutput } = convertArgs('in.avi', 'out.mp4.part', { format: 'h264', stripMetadata: true })
    expect(args[idx(args, '-map_metadata') + 1]).toBe('-1')
    expect(idx(args, '-map_metadata')).toBeLessThan(args.length - 1)
    expect(args[args.length - 1]).toBe(finalOutput)
  })
  it('without de-identify it keeps metadata', () => {
    expect(convertArgs('in.avi', 'out.mp4', { format: 'h264' }).args).not.toContain('-map_metadata')
  })
  it('an h264 copy at full size still gets the even-size filter; a scaled one gets its own scale', () => {
    const full = convertArgs('in.avi', 'out.mp4', { format: 'h264' }).args
    expect(full[idx(full, '-vf') + 1]).toBe(EVEN_SIZE_FILTER)
    const scaled = convertArgs('in.avi', 'out.mp4', { format: 'h265', scalePercent: 50 }).args
    expect(scaled[idx(scaled, '-vf') + 1]).toContain('iw*0.5')
  })
  it('a .part output names its container; a PNG sequence writes numbered frames', () => {
    expect(convertArgs('in.avi', 'out.mp4.part', { format: 'h264' }).args).toEqual(expect.arrayContaining(['-f', 'mp4']))
    const seq = convertArgs('in.avi', 'out_dir', { format: 'png-sequence' })
    expect(seq.finalOutput.replace(/\\/g, '/')).toBe('out_dir/frame_%05d.png')
    expect(seq.args).toContain('-an')
  })
  it('a still takes one frame; the audio can be stripped', () => {
    expect(convertArgs('in.avi', 'out.png', { format: 'png-still' }).args).toEqual(expect.arrayContaining(['-frames:v', '1']))
    expect(convertArgs('in.avi', 'out.mp4', { format: 'h264', stripAudio: true }).args).toContain('-an')
  })
})

describe('lossless MKV (CR-14)', () => {
  const after = (args: string[], flag: string): string => args[args.lastIndexOf(flag) + 1]
  const raw = { input: 'f.raw', width: 4, height: 3, fps: 30, output: 'o.mkv' }

  it('encodes raw frames with FFV1, keeping gray and taking RGB as bgr0', () => {
    for (const [pixelFormat, stored] of [['gray8', 'gray'], ['gray16le', 'gray16le'], ['rgb24', 'bgr0']] as const) {
      const args = rawEncodeArgs({ ...raw, pixelFormat, lossless: true, filter: 'negate' })
      expect(after(args, '-c:v')).toBe('ffv1')
      expect(after(args, '-pix_fmt')).toBe(stored)
      expect(after(args, '-vf')).toBe('negate')
      expect(args).not.toContain('libx264')
    }
  })

  it('stream-copies JPEG frames', () => {
    expect(after(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mkv', true), '-c:v')).toBe('copy')
    expect(after(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mp4'), '-c:v')).toBe('libx264')
  })

  it('inverts a MONOCHROME1 JPEG series (F25)', () => {
    expect(after(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mp4', false, true), '-vf')).toMatch(/^negate,/)
    expect(after(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mp4'), '-vf')).not.toMatch(/negate/)
  })

  it('the playable copy stays H.264 yuv420p', () => {
    const args = rawEncodeArgs({ ...raw, pixelFormat: 'gray8', output: 'o.mp4' })
    expect(after(args, '-c:v')).toBe('libx264')
    expect(after(args, '-pix_fmt')).toBe('yuv420p')
  })

  it('pads an odd-sized playable copy to even, after any inverting filter', () => {
    const args = rawEncodeArgs({ ...raw, pixelFormat: 'gray8', filter: 'negate', output: 'o.mp4' })
    expect(after(args, '-vf')).toBe('negate,pad=ceil(iw/2)*2:ceil(ih/2)*2')
    expect(after(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mp4'), '-vf')).toBe('format=yuvj444p,pad=ceil(iw/2)*2:ceil(ih/2)*2')
    expect(jpegSequenceArgs('frame_%05d.jpg', 15, 'o.mkv', true)).not.toContain('-vf')
  })

  it('the final step only copies into Matroska: no scale, quality or filter', () => {
    const { args } = convertArgs('in.mkv', 'out.mkv.part', { format: 'lossless-mkv', scalePercent: 50, quality: 28, stripMetadata: true })
    expect(after(args, '-c:v')).toBe('copy')
    expect(after(args, '-f')).toBe('matroska')
    expect(after(args, '-map_metadata')).toBe('-1')
    expect(args).not.toContain('-vf')
    expect(args).not.toContain('-crf')
  })
})

describe('converter runs (N38, N47, NT16)', () => {
  it('doubles a percent sign in the folder of numbered files', () => {
    expect(framePattern('E:/50% off', 'frame_%05d.png').replace(/\\/g, '/')).toBe('E:/50%% off/frame_%05d.png')
    expect(convertArgs('in.avi', '100%d', { format: 'png-sequence' }).finalOutput.replace(/\\/g, '/')).toBe('100%%d/frame_%05d.png')
  })
  it('applies the window of a grey JPEG series before inverting it, and never to the archive', () => {
    const args = jpegSequenceArgs('p', 15, 'o.mp4', false, true, 'WINDOW')
    expect(args[args.indexOf('-vf') + 1]).toMatch(/^format=gray,WINDOW,negate,format=yuvj444p,/)
    expect(jpegSequenceArgs('p', 15, 'o.mkv', true, false, 'WINDOW')).not.toContain('-vf')
  })
  it('gives playback copies and DICOM encodes a time limit', () => {
    expect(execOptions('proxy').timeout).toBeGreaterThan(0)
    expect(execOptions('dicomEncode').timeout).toBeGreaterThan(0)
  })
})

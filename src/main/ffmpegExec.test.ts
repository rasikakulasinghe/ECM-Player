import { describe, expect, it } from 'vitest'
import {
  MAX_BUFFER,
  QUIET_ARGS,
  execOptions,
  imageThumbnailArgs,
  quiet,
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

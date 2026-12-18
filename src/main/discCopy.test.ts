import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyPercent, createCopyRegistry, finishOrRemove, startDiscCopy, untilAborted, type DiscCopy } from './discCopy'

describe('startDiscCopy', () => {
  let dir: string
  let disc: string
  let copy: string
  const big = Buffer.alloc(2 * 1024 * 1024 + 5, 7)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'disc-copy-'))
    disc = join(dir, 'disc')
    copy = join(dir, 'copy')
    mkdirSync(join(disc, 'IMAGES', 'EMPTY'), { recursive: true })
    writeFileSync(join(disc, 'DICOMDIR'), 'index')
    writeFileSync(join(disc, 'IMAGES', 'IM1'), big)
    writeFileSync(join(disc, 'IMAGES', 'IM0'), '')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('refuses before writing anything when the drive has too little room (F34)', async () => {
    const run = startDiscCopy(disc, copy, { signal: new AbortController().signal, freeBytes: async () => 10 })
    await expect(run.done).rejects.toThrow(/Not enough free space/)
    await run.settled
    expect(existsSync(copy)).toBe(false)
  })

  it('copies every folder and file, reporting bytes up to the total', async () => {
    const seen: [number, number][] = []
    const run = startDiscCopy(disc, copy, { signal: new AbortController().signal, onProgress: (c, t) => seen.push([c, t]) })
    await run.done
    await run.settled
    expect(readFileSync(join(copy, 'DICOMDIR'), 'utf8')).toBe('index')
    expect(readFileSync(join(copy, 'IMAGES', 'IM1')).equals(big)).toBe(true)
    expect(readFileSync(join(copy, 'IMAGES', 'IM0'))).toHaveLength(0)
    expect(existsSync(join(copy, 'IMAGES', 'EMPTY'))).toBe(true)
    const total = big.length + 5
    expect(seen.every(([, t]) => t === total)).toBe(true)
    expect(seen.map(([c]) => c)).toEqual([...seen.map(([c]) => c)].sort((a, b) => a - b))
    expect(seen.at(-1)).toEqual([total, total])
  })

  it('rejects at once when stopped during a hung read, and settles only when that read returns', async () => {
    let release: () => void = () => {}
    let reading: () => void = () => {}
    const hung = new Promise<void>((resolve) => (release = resolve))
    const started = new Promise<void>((resolve) => (reading = resolve))
    const openFile = (async (path: string, flags: string) => {
      const handle = await open(path, flags)
      if (flags !== 'r') return handle
      return {
        read: async (...args: Parameters<typeof handle.read>) => {
          reading()
          await hung
          return handle.read(...args)
        },
        close: () => handle.close()
      }
    }) as unknown as typeof open

    const stop = new AbortController()
    const run = startDiscCopy(disc, copy, { signal: stop.signal, openFile })
    let settled = false
    void run.settled.then(() => (settled = true))
    await started
    stop.abort()
    await expect(run.done).rejects.toMatchObject({ name: 'AbortError' })
    expect(settled).toBe(false)
    release()
    await run.settled
    expect(settled).toBe(true)
    // Nothing more was written once stopped, so the folder can be removed.
    rmSync(copy, { recursive: true, force: true })
    expect(existsSync(copy)).toBe(false)
  })

  it('writes nothing when already stopped', async () => {
    const stop = new AbortController()
    stop.abort()
    const run = startDiscCopy(disc, copy, { signal: stop.signal })
    await expect(run.done).rejects.toMatchObject({ name: 'AbortError' })
    await run.settled
    expect(existsSync(copy)).toBe(false)
  })

  it('passes a read failure on', async () => {
    const run = startDiscCopy(join(dir, 'missing'), copy, { signal: new AbortController().signal })
    await expect(run.done).rejects.toThrow('ENOENT')
    await run.settled
  })
})

describe('untilAborted', () => {
  it('passes the result through, or rejects as soon as stopped', async () => {
    const stop = new AbortController()
    await expect(untilAborted(Promise.resolve(1), stop.signal)).resolves.toBe(1)
    const never = untilAborted(new Promise(() => undefined), stop.signal)
    stop.abort()
    await expect(never).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('copyPercent', () => {
  it('is the whole percent of bytes copied', () => {
    expect([copyPercent(0, 200), copyPercent(99, 200), copyPercent(200, 200), copyPercent(0, 0)]).toEqual([0, 49, 100, 0])
  })
})

/** A copy whose end, and whose last read returning, the test decides. */
function fakeCopy(signal: AbortSignal) {
  let finish: () => void = () => {}
  let settle: () => void = () => {}
  const work = new Promise<void>((resolve) => (finish = resolve))
  const settled = new Promise<void>((resolve) => (settle = resolve))
  const copy: DiscCopy = { done: untilAborted(work, signal), settled }
  return { copy, finish, settle }
}
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('finishOrRemove', () => {
  it('keeps a complete copy', async () => {
    const stop = new AbortController()
    const { copy, finish } = fakeCopy(stop.signal)
    const calls: string[] = []
    const run = finishOrRemove(copy, stop.signal, async () => calls.push('remove'), () => calls.push('release'))
    finish()
    await run
    expect(calls).toEqual(['release'])
  })

  it('answers a stop at once, and removes the partial copy only when the last read returns', async () => {
    const stop = new AbortController()
    const { copy, settle } = fakeCopy(stop.signal)
    const calls: string[] = []
    const run = finishOrRemove(copy, stop.signal, async () => calls.push('remove'), () => calls.push('release'))
    stop.abort()
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toEqual([])
    settle()
    await tick()
    expect(calls).toEqual(['remove', 'release'])
  })

  it('removes a failed copy before passing the error on, even if the removal fails', async () => {
    const boom = new Error('read failed')
    const calls: string[] = []
    const copy: DiscCopy = { done: Promise.reject(boom), settled: Promise.resolve() }
    const remove = async (): Promise<void> => {
      calls.push('remove')
      throw new Error('rm failed')
    }
    await expect(finishOrRemove(copy, new AbortController().signal, remove, () => calls.push('release'))).rejects.toBe(boom)
    expect(calls).toEqual(['remove', 'release'])
  })
})

describe('createCopyRegistry', () => {
  it('counts a copy as running until it answers; quitting stops it and waits for its files', async () => {
    const copies = createCopyRegistry()
    let settle: () => void = () => {}
    const run = copies.run(async (signal, track) => {
      const fake = fakeCopy(signal)
      settle = fake.settle
      track(fake.copy)
      await fake.copy.done
      return 'copy'
    })
    expect(copies.isRunning()).toBe(true)
    copies.abortAll()
    await expect(run).resolves.toBeNull()
    expect(copies.isRunning()).toBe(false)
    expect(copies.hasUnsettled()).toBe(true)
    await copies.settle(5)
    expect(copies.hasUnsettled()).toBe(true)
    settle()
    await copies.settle(1000)
    await tick()
    expect(copies.hasUnsettled()).toBe(false)
  })

  it('passes a result and a real failure through', async () => {
    const copies = createCopyRegistry()
    await expect(copies.run(async () => 'copy')).resolves.toBe('copy')
    await expect(copies.run(async () => Promise.reject(new Error('no DICOMDIR')))).rejects.toThrow('no DICOMDIR')
    expect(copies.isRunning()).toBe(false)
  })
})

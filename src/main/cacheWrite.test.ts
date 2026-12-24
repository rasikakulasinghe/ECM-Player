import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cacheKeyFor, createCachedWriter, partContainerArgs, pathHash, selectCacheEvictions, sweepPartsIn, notMoreOftenThan } from './cacheWrite'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'ecm-cache-'))

describe('cacheKeyFor', () => {
  it('changes when the source is edited in place (size or mtime)', () => {
    const dir = tmp()
    const src = join(dir, 'clip.avi')
    writeFileSync(src, 'v1')
    const k1 = cacheKeyFor(src)
    writeFileSync(src, 'version 2')
    expect(cacheKeyFor(src)).not.toBe(k1)
    const k2 = cacheKeyFor(src)
    utimesSync(src, new Date(2020, 0, 1), new Date(2020, 0, 1))
    expect(cacheKeyFor(src)).not.toBe(k2)
  })

  it('differs from the old path-only key, and falls back to it when the file is missing', () => {
    const dir = tmp()
    const src = join(dir, 'clip.avi')
    writeFileSync(src, 'v1')
    expect(cacheKeyFor(src)).not.toBe(pathHash(src))
    expect(cacheKeyFor(join(dir, 'gone.avi'))).toBe(pathHash(join(dir, 'gone.avi')))
  })
})

describe('createCachedWriter', () => {
  it('writes to the partial name and renames it into place', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    let sawPart = false
    await expect(
      write(out, part, async (p) => {
        writeFileSync(p, 'proxy')
        sawPart = existsSync(part) && !existsSync(out)
      })
    ).resolves.toBe(out)
    expect(sawPart).toBe(true)
    expect(readFileSync(out, 'utf8')).toBe('proxy')
    expect(existsSync(part)).toBe(false)
  })

  it('returns an existing output without writing', async () => {
    const dir = tmp()
    const out = join(dir, 'k.mp4')
    writeFileSync(out, 'cached')
    let ran = false
    await createCachedWriter()(out, join(dir, 'k.part.mp4'), async () => {
      ran = true
    })
    expect(ran).toBe(false)
  })

  it('shares one run between concurrent callers', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    let runs = 0
    const job = async (p: string): Promise<void> => {
      runs++
      await new Promise((r) => setTimeout(r, 10))
      writeFileSync(p, 'x')
    }
    const [a, b] = await Promise.all([write(out, part, job), write(out, part, job)])
    expect(runs).toBe(1)
    expect(a).toBe(out)
    expect(b).toBe(out)
  })

  it('rejects every concurrent caller on failure, removes the partial, and lets a later call retry', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const boom = new Error('ffmpeg failed')
    const failing = async (p: string): Promise<void> => {
      writeFileSync(p, 'half')
      await new Promise((r) => setTimeout(r, 10))
      throw boom
    }
    const results = await Promise.allSettled([write(out, part, failing), write(out, part, failing)])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(results.every((r) => r.status === 'rejected' && r.reason === boom)).toBe(true)
    expect(existsSync(part)).toBe(false)
    expect(existsSync(out)).toBe(false)
    await expect(write(out, part, async (p) => writeFileSync(p, 'ok'))).resolves.toBe(out)
  })
})

describe('createCachedWriter abort', () => {
  /** A write that runs until its signal aborts (like ffmpeg under execFile's `signal`), or finishes on `release()`. */
  function controllable(): { job: (p: string, signal: AbortSignal) => Promise<void>; runs: () => number; killed: () => boolean; release: () => void } {
    let runs = 0
    let killed = false
    let release = (): void => undefined
    const job = (p: string, signal: AbortSignal): Promise<void> => {
      runs++
      writeFileSync(p, 'half')
      return new Promise<void>((resolve, reject) => {
        release = () => {
          writeFileSync(p, 'whole')
          resolve()
        }
        signal.addEventListener('abort', () => {
          killed = true
          reject(Object.assign(new Error('killed'), { name: 'AbortError' }))
        })
      })
    }
    return { job, runs: () => runs, killed: () => killed, release: () => release() }
  }

  it('shares one run between callers that pass signals', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const c = controllable()
    const a = write(out, part, c.job, new AbortController().signal)
    const b = write(out, part, c.job, new AbortController().signal)
    c.release()
    await expect(Promise.all([a, b])).resolves.toEqual([out, out])
    expect(c.runs()).toBe(1)
  })

  it('kills the run when its only caller aborts, removes the partial, and lets a later call retry', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const c = controllable()
    const ac = new AbortController()
    const p = write(out, part, c.job, ac.signal)
    ac.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(c.killed()).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(existsSync(part)).toBe(false)
    expect(existsSync(out)).toBe(false)
    await expect(write(out, part, async (q) => writeFileSync(q, 'ok'))).resolves.toBe(out)
  })

  it('keeps the run going while another signal-carrying caller still waits, and kills it when the last one aborts', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const c = controllable()
    const a = new AbortController()
    const b = new AbortController()
    const pa = write(out, part, c.job, a.signal)
    const pb = write(out, part, c.job, b.signal)
    a.abort()
    await expect(pa).rejects.toMatchObject({ name: 'AbortError' })
    expect(c.killed()).toBe(false)
    b.abort()
    await expect(pb).rejects.toMatchObject({ name: 'AbortError' })
    expect(c.killed()).toBe(true)
  })

  it('never kills a run a signal-less caller waits on', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const c = controllable()
    const ac = new AbortController()
    const preview = write(out, part, c.job, ac.signal)
    const stage = write(out, part, c.job)
    ac.abort()
    await expect(preview).rejects.toMatchObject({ name: 'AbortError' })
    expect(c.killed()).toBe(false)
    c.release()
    await expect(stage).resolves.toBe(out)
    expect(readFileSync(out, 'utf8')).toBe('whole')
  })

  it('treats an abort after the run finished as a no-op', async () => {
    const dir = tmp()
    const write = createCachedWriter()
    const out = join(dir, 'k.mp4')
    const part = join(dir, 'k.part.mp4')
    const c = controllable()
    const ac = new AbortController()
    const p = write(out, part, c.job, ac.signal)
    c.release()
    await expect(p).resolves.toBe(out)
    ac.abort()
    expect(c.killed()).toBe(false)
    expect(readFileSync(out, 'utf8')).toBe('whole')
  })

  it('rejects at once for an already-aborted signal without running', async () => {
    const dir = tmp()
    const c = controllable()
    const ac = new AbortController()
    ac.abort()
    await expect(createCachedWriter()(join(dir, 'k.mp4'), join(dir, 'k.part.mp4'), c.job, ac.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(c.runs()).toBe(0)
  })
})

describe('sweepPartsIn', () => {
  it('removes interrupted cache writes and keeps finished ones', () => {
    const dir = tmp()
    writeFileSync(join(dir, 'a.part.mp4'), 'half')
    writeFileSync(join(dir, 'b.part.thumb.jpg'), 'half')
    writeFileSync(join(dir, 'a.mp4'), 'whole')
    writeFileSync(join(dir, 'b.thumb.jpg'), 'whole')
    sweepPartsIn(dir)
    expect(readdirSync(dir).sort()).toEqual(['a.mp4', 'b.thumb.jpg'])
  })
})

describe('partContainerArgs', () => {
  it('names MP4 for a video .part output', () => {
    expect(partContainerArgs('C:\\v\\clip.mp4.part', 'h264')).toEqual(['-f', 'mp4'])
    expect(partContainerArgs('C:\\v\\clip.MP4.PART', 'h265')).toEqual(['-f', 'mp4'])
  })
  it('names Matroska for a lossless .part output', () => {
    expect(partContainerArgs('C:\\v\\clip.mkv.part', 'lossless-mkv')).toEqual(['-f', 'matroska'])
  })
  it('names image2 (single image) for a PNG still .part output', () => {
    expect(partContainerArgs('C:\\v\\still.png.part', 'png-still')).toEqual(['-f', 'image2', '-update', '1'])
  })
  it('adds nothing for a PNG-sequence frame pattern inside its .part folder', () => {
    expect(partContainerArgs(join('C:\\v\\seq.part', 'frame_%05d.png'), 'png-sequence')).toEqual([])
  })
  it('adds nothing for a non-.part path', () => {
    expect(partContainerArgs('C:\\v\\clip.mp4', 'h264')).toEqual([])
  })
})

describe('selectCacheEvictions', () => {
  const day = 24 * 60 * 60 * 1000
  const now = 100 * day
  const f = (name: string, size: number, ageDays: number) => ({ name, size, mtimeMs: now - ageDays * day })
  it('drops proxies unused for 30 days but never thumbnails or recent files', () => {
    const out = selectCacheEvictions([f('a.mp4', 1, 40), f('b.thumb.jpg', 1, 90), f('c.mp4', 1, 0.5), f('d.part.mp4', 1, 90)], now)
    expect(out).toEqual(['a.mp4'])
  })
  it('trims least recently used first until under the byte cap', () => {
    const out = selectCacheEvictions([f('old.mp4', 60, 20), f('mid.mp4', 60, 10), f('new.mp4', 60, 2)], now, 30 * day, 130)
    expect(out).toEqual(['old.mp4'])
  })
  it('does not count thumbnails toward the byte cap (F12)', () => {
    const out = selectCacheEvictions([f('a.mp4', 60, 5), f('big.thumb.jpg', 500, 5)], now, 30 * day, 100)
    expect(out).toEqual([])
  })
  it('evicts thumbnails no recording references, but none when nothing is referenced (D11)', () => {
    const files = [f('used.thumb.jpg', 1, 5), f('orphan.thumb.jpg', 1, 5), f('fresh.thumb.jpg', 1, 0.5)]
    expect(selectCacheEvictions(files, now, 30 * day, 100, new Set(['used.thumb.jpg']))).toEqual(['orphan.thumb.jpg'])
    expect(selectCacheEvictions(files, now, 30 * day, 100, new Set())).toEqual([])
  })
  it('treats a future mtime as now (F12)', () => {
    expect(selectCacheEvictions([{ name: 'a.mp4', size: 1, mtimeMs: now + 365 * day }], now)).toEqual([])
  })
})

it('notMoreOftenThan runs at first and then once per period, whatever the work does (N49)', () => {
  let at = 5
  let runs = 0
  const tick = notMoreOftenThan(
    100,
    () => {
      runs++
      throw new Error('locked')
    },
    () => at
  )
  tick()
  at = 104
  tick()
  expect(runs).toBe(1)
  at = 105
  tick()
  expect(runs).toBe(2)
})

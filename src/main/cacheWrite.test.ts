import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cacheKeyFor, copyOrDiscard, createCachedWriter, partContainerArgs, pathHash, sweepPartsIn } from './cacheWrite'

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

describe('copyOrDiscard', () => {
  it('removes the destination and rethrows the original error when the copy fails', async () => {
    const boom = new Error('cp failed')
    let removed = false
    await expect(
      copyOrDiscard(
        async () => {
          throw boom
        },
        async () => {
          removed = true
        }
      )
    ).rejects.toBe(boom)
    expect(removed).toBe(true)
  })

  it('swallows a removal failure', async () => {
    const boom = new Error('cp failed')
    await expect(
      copyOrDiscard(
        async () => {
          throw boom
        },
        async () => {
          throw new Error('rm failed')
        }
      )
    ).rejects.toBe(boom)
  })

  it('does not remove anything on success', async () => {
    let removed = false
    await expect(copyOrDiscard(async () => 'ok', async () => { removed = true })).resolves.toBe('ok')
    expect(removed).toBe(false)
  })
})

describe('partContainerArgs', () => {
  it('names MP4 for a video .part output', () => {
    expect(partContainerArgs('C:\\v\\clip.mp4.part', 'h264')).toEqual(['-f', 'mp4'])
    expect(partContainerArgs('C:\\v\\clip.MP4.PART', 'h265')).toEqual(['-f', 'mp4'])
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

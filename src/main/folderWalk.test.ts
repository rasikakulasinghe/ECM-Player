import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { walkFiles } from './folderWalk'

const dirs: string[] = []
function tree(): string {
  const root = mkdtempSync(join(tmpdir(), 'walk-'))
  dirs.push(root)
  mkdirSync(join(root, 'a', 'b'), { recursive: true })
  writeFileSync(join(root, 'one.txt'), '')
  writeFileSync(join(root, 'a', 'two.txt'), '')
  writeFileSync(join(root, 'a', 'b', 'three.txt'), '')
  return root
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('walkFiles', () => {
  it('visits every file', async () => {
    const seen: string[] = []
    const res = await walkFiles(tree(), (f) => seen.push(f.name))
    expect(seen.sort()).toEqual(['one.txt', 'three.txt', 'two.txt'])
    expect(res.truncated).toBe(false)
  })
  it('stops at the file cap and says so', async () => {
    const seen: string[] = []
    const res = await walkFiles(tree(), (f) => seen.push(f.name), { maxFiles: 2 })
    expect(seen).toHaveLength(2)
    expect(res.truncated).toBe(true)
  })
  it('stops at the depth cap', async () => {
    const seen: string[] = []
    const res = await walkFiles(tree(), (f) => seen.push(f.name), { maxDepth: 1 })
    expect(seen).not.toContain('three.txt')
    expect(res.truncated).toBe(true)
  })
  it('goes on with the other files after a folder that is too deep', async () => {
    const root = tree()
    mkdirSync(join(root, 'aa', 'bb', 'cc'), { recursive: true })
    mkdirSync(join(root, 'zz'))
    writeFileSync(join(root, 'zz', 'later.txt'), 'x')
    const seen: string[] = []
    const res = await walkFiles(root, (f) => seen.push(f.name), { maxDepth: 1 })
    expect(seen).toContain('later.txt')
    expect(res.truncated).toBe(true)
  })
  it('stops when aborted', async () => {
    const c = new AbortController()
    c.abort()
    const seen: string[] = []
    await walkFiles(tree(), (f) => seen.push(f.name), { signal: c.signal })
    expect(seen).toEqual([])
  })
})

describe('what a walk leaves out (N23)', () => {
  it('never enters hidden and system folders', async () => {
    const root = tree()
    for (const name of ['$RECYCLE.BIN', '.git']) {
      mkdirSync(join(root, name))
      writeFileSync(join(root, name, 'deleted.mp4'), '')
    }
    const seen: string[] = []
    await walkFiles(root, (f) => seen.push(f.name))
    expect(seen).not.toContain('deleted.mp4')
  })
  it('counts only accepted files towards the limit', async () => {
    const root = tree()
    writeFileSync(join(root, 'a', 'b', 'clip.mp4'), '')
    const seen: string[] = []
    const res = await walkFiles(root, (f) => seen.push(f.name), { maxFiles: 1, accept: (name) => name.endsWith('.mp4') })
    expect(seen).toEqual(['clip.mp4'])
    expect(res.truncated).toBe(false)
  })
})

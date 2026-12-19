import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// T19: a preload call on a channel main never registers fails only at run time (an invoke rejects,
// a send is dropped). This reads both sides' source and checks the channel names agree.

const PRELOAD = resolve(__dirname, '../preload')
const MAIN = resolve(__dirname)

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [readFileSync(path, 'utf8')] : []
  })
}

function channels(texts: string[], pattern: RegExp): Set<string> {
  const out = new Set<string>()
  for (const text of texts) for (const m of text.matchAll(pattern)) out.add(m[1])
  return out
}

const preload = sources(PRELOAD)
const main = sources(MAIN)
const invoked = channels(preload, /ipcRenderer\.invoke\(\s*'([^']+)'/g)
const sent = channels(preload, /ipcRenderer\.send\(\s*'([^']+)'/g)
const listened = channels(preload, /ipcRenderer\.on\(\s*'([^']+)'/g)
const handled = channels(main, /ipcMain\.handle\(\s*'([^']+)'/g)
const onMain = channels(main, /ipcMain\.on\(\s*'([^']+)'/g)

describe('IPC channel names (T19)', () => {
  it('finds the channels at all', () => {
    expect(invoked.size).toBeGreaterThan(20)
    expect(handled.size).toBeGreaterThan(20)
  })

  it('every invoke in the preloads has an ipcMain.handle', () => {
    expect([...invoked].filter((c) => !handled.has(c))).toEqual([])
  })

  it('every send in the preloads has an ipcMain.on', () => {
    expect([...sent].filter((c) => !onMain.has(c))).toEqual([])
  })

  it('every event the preloads listen for is sent by main', () => {
    const mainText = main.join('\n')
    expect([...listened].filter((c) => !mainText.includes(`'${c}'`))).toEqual([])
  })

  it('every ipcMain.handle is reachable from a preload', () => {
    expect([...handled].filter((c) => !invoked.has(c))).toEqual([])
  })
})

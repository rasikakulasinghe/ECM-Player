import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAnnotations } from './importAnnotations'
import { DAMAGED_PACKAGE_MESSAGE } from './importShape'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-ann-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})
const write = (text: string): void => writeFileSync(join(dir, 'annotations.json'), text)

describe('readAnnotations (NT1)', () => {
  it('refuses the package when the file is not JSON, or not a list', () => {
    for (const text of ['[{', '{}', 'null']) {
      write(text)
      expect(() => readAnnotations(dir), text).toThrow(DAMAGED_PACKAGE_MESSAGE)
    }
  })
  it('is empty for an older package without the file', () => {
    expect(readAnnotations(dir)).toEqual([])
  })
  it('keeps the view, and leaves out an entry whose picture is outside annotations/', () => {
    const good = { mediaPath: 'media/a.png', shapesJson: '[]', basePath: 'annotations/a.png' }
    write(JSON.stringify([{ ...good, view: { brightness: 120, contrast: 80 } }, good, { ...good, basePath: '../a.png' }]))
    expect(readAnnotations(dir)).toEqual([
      { ...good, view: { brightness: 120, contrast: 80 } },
      { ...good, view: null }
    ])
  })
})

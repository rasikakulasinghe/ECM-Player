import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { packageFile } from './packagePaths'

describe('packageFile (E-67)', () => {
  let base = ''
  let pkg = ''
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'ecm-package-'))
    pkg = join(base, 'package')
    mkdirSync(join(pkg, 'media'), { recursive: true })
    mkdirSync(join(base, 'outside'))
    writeFileSync(join(base, 'outside', 'secret.txt'), 'x')
    writeFileSync(join(pkg, 'media', 'a.mp4'), 'x')
    // A junction needs no special rights on Windows.
    symlinkSync(join(base, 'outside'), join(pkg, 'escape'), 'junction')
    symlinkSync(join(pkg, 'media'), join(pkg, 'alias'), 'junction')
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  it('refuses a file reached through a link that leads outside the package', () => {
    expect(packageFile(pkg, 'escape/secret.txt')).toBeNull()
  })

  it('accepts files inside the package, through a link that stays inside, or not there yet', () => {
    expect(packageFile(pkg, 'media/a.mp4')).toBe(join(pkg, 'media', 'a.mp4'))
    expect(packageFile(pkg, 'alias/a.mp4')).toBe(join(pkg, 'alias', 'a.mp4'))
    expect(packageFile(pkg, 'media/none.mp4')).toBe(join(pkg, 'media', 'none.mp4'))
    expect(packageFile(pkg, '../outside/secret.txt')).toBeNull()
  })
})

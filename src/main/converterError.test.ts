import { execFile } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { converterErrorMessage } from './converterError'

const PATH = 'C:/Data/H123456_26_NIMAL_PERERA/x.avi'
const failed = (code: string): Promise<unknown> => promisify(execFile)(process.execPath, ['-e', code, PATH]).catch((err: unknown) => err)

describe('converterErrorMessage (N45)', () => {
  it('never shows the command line or a path of a failed run', async () => {
    const plain = await failed('process.stderr.write(process.argv[1] + ": odd"); process.exit(3)')
    expect((plain as Error).message).toContain('PERERA')
    expect(converterErrorMessage(plain)).toBe('Conversion failed. (3)')
    const damaged = await failed('process.stderr.write(process.argv[1] + ": Invalid data found when processing input"); process.exit(1)')
    expect(converterErrorMessage(damaged)).toBe('The source is damaged, incomplete or not a video or picture.')
  })
  it('is not misled by the name of the file', () => {
    expect(converterErrorMessage({ message: 'x', cmd: 'x', code: 1, stderr: 'C:/LEIOMYOMA EPERM ENOSPC/x.avi: Unknown encoder' })).toBe('Conversion failed. (1)')
  })
  it('names a system error without its path', async () => {
    const gone = await fsp.rename(PATH, `${PATH}2`).catch((err: unknown) => err)
    expect(converterErrorMessage(gone)).toMatch(/no longer there/)
    expect(converterErrorMessage(Object.assign(new Error(`EXDEV: '${PATH}'`), { code: 'EXDEV' }), 'Could not save.')).toBe('Could not save. (EXDEV)')
  })
  it('keeps the messages the app wrote itself, and plain strings', () => {
    expect(converterErrorMessage(new Error('This series has no frame size.'))).toBe('This series has no frame size.')
    expect(converterErrorMessage('odd')).toBe('odd')
    expect(converterErrorMessage(undefined)).toBe('Conversion failed.')
  })
})

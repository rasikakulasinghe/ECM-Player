import { describe, expect, it } from 'vitest'
import { folderNameProblem, suggestedFolderName, uniqueFolderName } from './exportName'

describe('folderNameProblem', () => {
  it('accepts ordinary names', () => {
    expect(folderNameProblem('Teaching cases 2026-11-29')).toBeNull()
  })
  it('rejects empty, illegal characters, reserved names and trailing dots/spaces', () => {
    expect(folderNameProblem('  ')).toBe('Type a folder name')
    expect(folderNameProblem('a/b')).toBe('Windows does not allow that folder name')
    expect(folderNameProblem('what?')).toBe('Windows does not allow that folder name')
    expect(folderNameProblem('CON')).toBe('Windows does not allow that folder name')
    expect(folderNameProblem('lpt1.txt')).toBe('Windows does not allow that folder name')
    expect(folderNameProblem('name.')).toBe('Windows does not allow that folder name')
  })
})

describe('suggestedFolderName', () => {
  it('never cuts a character outside the BMP in half (F48)', () => {
    const name = suggestedFolderName(['a'.repeat(79) + '\u{1F600}x'], new Date(2026, 0, 2))
    expect(name.startsWith('a'.repeat(79) + '\u{1F600}')).toBe(true)
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('joins playlist names with the date and strips illegal characters', () => {
    expect(suggestedFolderName(['LAD: before', 'After?'], new Date(2026, 10, 29, 10))).toBe('LAD before + After 2026-11-29')
    expect(suggestedFolderName([], new Date(2026, 10, 29, 10))).toBe('ECM export 2026-11-29')
  })
  it('never suggests a name it would refuse (N65)', () => {
    for (const name of ['Aux. views', 'CON', 'lpt1', 'a/b?', '...', ' . ', 'x'.repeat(200), '\u{1F600}'.repeat(90), ': con.x']) expect(folderNameProblem(suggestedFolderName([name]))).toBeNull()
  })
  it('uses the local date, even just after midnight', () => {
    expect(suggestedFolderName(['A'], new Date(2026, 10, 30, 0, 5))).toBe('A 2026-11-30')
  })
  it('drops control characters so the suggestion passes its own check', () => {
    expect(suggestedFolderName(['Tab\there'], new Date(2026, 10, 29))).toBe('Tabhere 2026-11-29')
  })
})

describe('uniqueFolderName', () => {
  it('adds (2), (3)… when the name is taken', () => {
    const taken = new Set(['Set', 'Set (2)'])
    expect(uniqueFolderName('Set', (n) => taken.has(n))).toBe('Set (3)')
    expect(uniqueFolderName('Other', (n) => taken.has(n))).toBe('Other')
  })
})

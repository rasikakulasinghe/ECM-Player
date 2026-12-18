import { describe, expect, it } from 'vitest'
import { MAX_NAME_LENGTH, safeNameSegment } from './fileNameSlug'

describe('safeNameSegment (F36, F31)', () => {
  const clean = (name: string, space?: string): string => safeNameSegment(name, { fallback: 'untitled', space })

  it('removes forbidden characters, folds spaces and trims trailing dots and spaces', () => {
    expect(clean(' a/b:c*d?  e. ')).toBe('abcd e')
    expect(clean('a  b', '_')).toBe('a_b')
    expect(clean('..')).toBe('untitled')
    expect(clean('\u0001')).toBe('untitled')
  })

  it('prefixes reserved device names', () => {
    expect(clean('CON')).toBe('_CON')
    expect(clean('lpt1.txt')).toBe('_lpt1.txt')
  })

  it('caps the length without splitting a surrogate pair or leaving a trailing dot', () => {
    expect(Array.from(clean('x'.repeat(300)))).toHaveLength(MAX_NAME_LENGTH)
    const emoji = '\u{1F600}'.repeat(MAX_NAME_LENGTH + 5)
    expect(clean(emoji)).toBe('\u{1F600}'.repeat(MAX_NAME_LENGTH))
    expect(clean(`${'a'.repeat(MAX_NAME_LENGTH - 1)}. b`)).toBe('a'.repeat(MAX_NAME_LENGTH - 1))
  })
})

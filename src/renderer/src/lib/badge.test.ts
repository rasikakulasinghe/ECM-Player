import { describe, expect, it } from 'vitest'
import { badgeFor } from './badge'

type Input = Parameters<typeof badgeFor>[0]
const label = (over: Partial<Input>): string => badgeFor({ studyType: null, kind: 'video', source: 'scan', ...over } as Input).label

describe('badgeFor precedence', () => {
  it('puts where a file came from before its study type, and that before its kind', () => {
    expect(label({ source: 'capture', studyType: 'ECHO', kind: 'image' })).toBe('CAPTURE')
    expect(label({ source: 'converted', studyType: 'CATH' })).toBe('CONVERTED')
    expect(label({ studyType: 'ECHO', kind: 'image' })).toBe('ECHO')
    expect(label({ studyType: 'CATH', kind: 'image' })).toBe('CATH')
    expect(label({ kind: 'image' })).toBe('IMG')
    expect(label({})).toBe('VIDEO')
  })
})

import { describe, expect, it } from 'vitest'
import { MAX_NOTE_LENGTH, assertFrame, assertId, assertMarkInput, assertNoteText, assertPngData, assertStudyType } from './captureInput'

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

describe('assertFrame', () => {
  it('accepts whole non-negative numbers', () => {
    expect(() => assertFrame(0)).not.toThrow()
    expect(() => assertFrame(42)).not.toThrow()
  })
  it('rejects everything else', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, '3', null, undefined, '../x']) expect(() => assertFrame(bad)).toThrow()
  })
})

describe('assertPngData', () => {
  it('accepts a PNG as ArrayBuffer or typed array', () => {
    expect(() => assertPngData(png.buffer)).not.toThrow()
    expect(() => assertPngData(png)).not.toThrow()
    expect(() => assertPngData(Buffer.from(png))).not.toThrow()
  })
  it('rejects other data', () => {
    for (const bad of [new ArrayBuffer(0), Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'png', null, {}]) expect(() => assertPngData(bad)).toThrow()
  })
})

describe('IPC input checks (F46)', () => {
  it('study types', () => {
    for (const ok of ['ECHO', 'CATH', 'IMG', null]) expect(() => assertStudyType(ok)).not.toThrow()
    for (const bad of ['echo', '', undefined, 3]) expect(() => assertStudyType(bad)).toThrow()
  })
  it('ids', () => {
    expect(() => assertId(4)).not.toThrow()
    for (const bad of [0, -1, 1.5, '4', null]) expect(() => assertId(bad)).toThrow()
  })
  it('note text', () => {
    expect(() => assertNoteText('')).not.toThrow()
    expect(() => assertNoteText(null)).toThrow()
    expect(() => assertNoteText('x'.repeat(MAX_NOTE_LENGTH + 1))).toThrow()
  })
  it('bookmarks', () => {
    expect(() => assertMarkInput('file', '12', 'note')).not.toThrow()
    expect(() => assertMarkInput('visit', '12', 'note')).toThrow(/kind/)
    expect(() => assertMarkInput('patient', ' ', 'note')).toThrow(/reference/)
    expect(() => assertMarkInput('patient', '1042', 5)).toThrow(/note/)
  })
})

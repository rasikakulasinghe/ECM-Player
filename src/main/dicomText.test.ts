import { describe, expect, it } from 'vitest'
import { encodingOf, personName, textOf } from './dicomText'

const NAME = 'x00100010'
/** A data set with one text element, and a character set when given. */
function ds(bytes: Buffer, characterSet?: string): Parameters<typeof textOf>[0] {
  const byteArray = Uint8Array.from(Buffer.concat([Buffer.from('....'), bytes]))
  return {
    byteArray,
    elements: { [NAME]: { tag: NAME, length: bytes.length, dataOffset: 4 } },
    string: (tag: string) => (tag === 'x00080005' ? characterSet : undefined)
  } as unknown as Parameters<typeof textOf>[0]
}
const hex = (text: string): Buffer => Buffer.from(text.replace(/ /g, ''), 'hex')

describe('DICOM text (N41)', () => {
  it('reads the character set the file names', () => {
    const cases: [string, Buffer, string][] = [
      ['ISO_IR 192', Buffer.from('නිමල්^පෙරේරා'), 'නිමල් පෙරේරා'],
      ['ISO_IR 100', Buffer.from('Müller^Jörg', 'latin1'), 'Müller Jörg'],
      ['ISO_IR 101', hex('57 b3 6f 64'), 'Włod'],
      ['ISO_IR 144', hex('bb ee ba 63'), 'Люкc'.replace('Люк', new TextDecoder('iso-8859-5').decode(hex('bb ee ba')))],
      ['ISO_IR 148', hex('dd 7a'), 'İz'],
      ['GB18030', hex('cd f5'), '王'],
      ['ISO_IR 13', hex('d4 cf'), 'ﾔﾏ'],
      ['\\ISO 2022 IR 87', hex('59 5e 1b 24 42 3b 33 45 44 1b 28 42'), 'Y 山田'],
      ['ISO 2022 IR 13\\ISO 2022 IR 87', hex('d4 cf c0 de 5e c0 db b3 3d 1b 24 42 3b 33 45 44 1b 28 4a 5e 1b 24 42 42 40 4f 3a 1b 28 4a'), 'ﾔﾏﾀﾞ ﾀﾛｳ=山田 太郎'],
      ['\\ISO 2022 IR 159', hex('1b 24 28 44 30 21 1b 28 42 41'), '丂A'],
      ['\\ISO 2022 IR 149', hex('1b 24 29 43 b1 e8 5e 1b 24 29 43 c8 f1'), '김 희'],
      ['ISO 2022 IR 6\\ISO 2022 IR 58', hex('1b 24 29 41 cd f5'), '王']
    ]
    for (const [set, bytes, expected] of cases) expect(personName(ds(bytes, set)), set).toBe(expected)
  })
  it('reads UTF-8 and Latin where no set, or the wrong one, is named', () => {
    expect(personName(ds(Buffer.from('Müller')))).toBe('Müller')
    expect(personName(ds(Buffer.from('Müller', 'latin1')))).toBe('Müller')
    expect(personName(ds(Buffer.from('Müller', 'latin1'), 'ISO_IR 192'))).toBe('Müller')
    expect(personName(ds(Buffer.from('Müller'), 'ISO_IR 6'))).toBe('Müller')
  })
  it('leaves plain text, padding and missing elements as before', () => {
    expect(textOf(ds(Buffer.from('DOE^JANE \0')), NAME)).toBe('DOE^JANE')
    expect(textOf(ds(Buffer.alloc(0)), NAME)).toBeUndefined()
    expect(textOf(ds(Buffer.from('x')), 'x00100020')).toBeUndefined()
    expect(encodingOf(undefined)).toBeNull()
  })
})

import type { DataSet } from 'dicom-parser'

// Text of a DICOM file in the character set the file names (N41). Read byte by byte, as before, a name in
// another script came out garbled, went into file names and could not be matched to be hidden. Electron-free.

type TextSource = Pick<DataSet, 'string'> & Partial<Pick<DataSet, 'elements' | 'byteArray'>>

/** Specific Character Set (0008,0005) terms, without `ISO_IR ` or `ISO 2022 IR `. */
const ENCODINGS: Record<string, string> = {
  '100': 'windows-1252',
  '101': 'iso-8859-2',
  '109': 'iso-8859-3',
  '110': 'iso-8859-4',
  '144': 'iso-8859-5',
  '127': 'iso-8859-6',
  '126': 'iso-8859-7',
  '138': 'iso-8859-8',
  '148': 'windows-1254',
  '203': 'iso-8859-15',
  '166': 'windows-874',
  '13': 'shift_jis',
  '87': 'euc-jp',
  '159': 'euc-jp',
  '149': 'euc-kr',
  '58': 'gb18030',
  '192': 'utf-8',
  GB18030: 'gb18030',
  GBK: 'gbk'
}

/** The encoding a Specific Character Set value names; null when it names none beyond plain ASCII. */
export function encodingOf(characterSet: string | undefined): string | null {
  const found = (characterSet ?? '')
    .split('\\')
    .map((term) => ENCODINGS[term.trim().toUpperCase().replace(/^ISO[_ ](?:2022 )?IR ?/, '')])
    .filter(Boolean)
  // Japanese text switches sets as it goes; the others name one set beside ASCII.
  return found.find((e) => e === 'euc-jp') ?? found[0] ?? null
}

function decode(bytes: Uint8Array, encoding: string | null): string {
  // Files that name no set, or the wrong one, are often UTF-8 or Latin all the same.
  for (const name of encoding && encoding !== 'utf-8' ? [encoding] : ['utf-8']) {
    try {
      return new TextDecoder(name, { fatal: true }).decode(bytes)
    } catch {
      // Not in this encoding.
    }
  }
  return new TextDecoder('windows-1252').decode(bytes)
}

/**
 * Japanese text as EUC-JP bytes, which hold all its sets at once. DICOM switches between them with escape
 * codes, and may put half-width katakana in between as single bytes, which no ISO-2022-JP decoder takes.
 */
function japaneseAsEuc(bytes: Uint8Array): Uint8Array {
  const out: number[] = []
  let set: 'single' | 'katakana' | 'x0208' | 'x0212' = 'single'
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x1b) {
      let end = i + 1
      while (end < bytes.length && bytes[end] >= 0x20 && bytes[end] <= 0x2f) end++
      const code = String.fromCharCode(...bytes.subarray(i + 1, end + 1))
      if (code === '$B' || code === '$@') set = 'x0208'
      else if (code === '$(D') set = 'x0212'
      else if (code === '(I') set = 'katakana'
      // `)I` only says what the bytes from 0x80 on are.
      else if (code.startsWith('(')) set = 'single'
      i = end
    } else if (b >= 0x80) out.push(0x8e, b)
    else if (b <= 0x20 || set === 'single') out.push(b)
    else if (set === 'katakana') out.push(0x8e, b | 0x80)
    else if (i + 1 < bytes.length) out.push(...(set === 'x0212' ? [0x8f] : []), b | 0x80, bytes[++i] | 0x80)
  }
  return Uint8Array.from(out)
}

/** An element's text, trimmed; undefined when the element is missing or empty. */
export function textOf(ds: TextSource, tag: string): string | undefined {
  const element = ds.elements?.[tag]
  if (!element || !ds.byteArray) return ds.string(tag)
  if (element.length <= 0) return undefined
  let bytes: Uint8Array = ds.byteArray.subarray(element.dataOffset, element.dataOffset + element.length)
  const end = bytes.indexOf(0)
  if (end >= 0) bytes = bytes.subarray(0, end)
  // Plain ASCII, which is nearly every value, reads the same in all of them.
  if (bytes.every((b) => b < 0x80 && b !== 0x1b)) return String.fromCharCode(...bytes).trim()
  const encoding = encodingOf(ds.string('x00080005'))
  if (encoding === 'euc-jp') {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(japaneseAsEuc(bytes)).trim()
    } catch {
      return decode(bytes, null).trim()
    }
  }
  // The codes that announce a set (ESC, one to three characters, a final one) are not text.
  const text: number[] = []
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0x1b) {
      text.push(bytes[i])
      continue
    }
    i++
    while (i < bytes.length && bytes[i] >= 0x20 && bytes[i] <= 0x2f) i++
  }
  return decode(Uint8Array.from(text), encoding).trim()
}

/** A person name (or an empty text) as the app shows it. */
export const personName = (ds: TextSource): string | undefined => textOf(ds, 'x00100010')?.replace(/\^/g, ' ').trim()

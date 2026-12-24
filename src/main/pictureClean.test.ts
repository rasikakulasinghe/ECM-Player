import { describe, expect, it } from 'vitest'
import { crc32, deflateSync } from 'node:zlib'
import { CannotCleanError, cleanPicture } from './pictureClean'

const NAME = 'PERERA-H123456'
const has = (bytes: Buffer, text = NAME): boolean => bytes.includes(text, 0, 'latin1')

/** A TIFF-structured EXIF block: orientation 6 and an artist name. */
function exif(): Buffer {
  const b = Buffer.alloc(38 + 20)
  b.write('II*\0', 0, 'latin1')
  b.writeUInt32LE(8, 4)
  b.writeUInt16LE(2, 8)
  b.writeUInt16LE(0x0112, 10)
  b.writeUInt16LE(3, 12)
  b.writeUInt32LE(1, 14)
  b.writeUInt16LE(6, 18)
  b.writeUInt16LE(0x013b, 22)
  b.writeUInt16LE(2, 24)
  b.writeUInt32LE(NAME.length, 26)
  b.writeUInt32LE(38, 30)
  b.write(NAME, 38, 'latin1')
  return b
}

const seg = (marker: number, payload: Buffer | string): Buffer => {
  const p = Buffer.from(payload as string, 'latin1')
  return Buffer.concat([Buffer.from([0xff, marker, (p.length + 2) >> 8, (p.length + 2) & 255]), p])
}
const scan = Buffer.from([1, 2, 0xff, 0x00, 3, 0xff, 0xd0, 4])
const picture = [seg(0xdb, Buffer.alloc(65, 1)), seg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])), seg(0xc4, Buffer.alloc(20, 1)), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), scan]
const jpeg = (...extra: Buffer[]): Buffer => Buffer.concat([Buffer.from([0xff, 0xd8]), ...extra, ...picture, Buffer.from([0xff, 0xd9])])

describe('cleanPicture: JPEG (N52)', () => {
  const tagged = Buffer.concat([
    jpeg(
      seg(0xe0, Buffer.concat([Buffer.from('JFIF\0\x01\x01\0\0\x48\0\x48\x01\x01', 'latin1'), Buffer.from('thumb')])),
      seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exif()])),
      seg(0xe1, `http://ns.adobe.com/xap/1.0/\0<x>${NAME}</x>`),
      seg(0xed, `Photoshop 3.0\0${NAME}`),
      seg(0xfe, NAME)
    ),
    Buffer.from(`appended ${NAME}`)
  ])
  it('drops every tag and appended byte, keeping the picture data and the orientation', () => {
    const out = cleanPicture(tagged)
    expect(has(tagged)).toBe(true)
    expect(has(out)).toBe(false)
    expect(out.includes(Buffer.concat(picture))).toBe(true)
    const at = out.indexOf('Exif\0\0', 0, 'latin1')
    expect(out.readUInt16LE(at + 6 + 18)).toBe(6)
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]))
  })
  it('gives the same bytes when cleaned again', () => {
    const once = cleanPicture(tagged)
    expect(cleanPicture(once).equals(once)).toBe(true)
  })
  it('refuses a cut-off file', () => {
    const whole = jpeg()
    expect(() => cleanPicture(whole.subarray(0, whole.length - 6))).toThrow(CannotCleanError)
    expect(() => cleanPicture(whole.subarray(0, 30))).toThrow(CannotCleanError)
  })
})

const chunk = (type: string, data: Buffer | string): Buffer => {
  const body = Buffer.concat([Buffer.from(type), Buffer.from(data as string, 'latin1')])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(body.length - 4, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ihdr = chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]))
const idat = chunk('IDAT', deflateSync(Buffer.from([0, 9])))
const iend = chunk('IEND', '')

describe('cleanPicture: PNG (N52)', () => {
  it('keeps the picture and its orientation, and drops text, time, unknown chunks and appended bytes', () => {
    const phys = chunk('pHYs', Buffer.alloc(9, 1))
    const tagged = Buffer.concat([PNG_HEAD, ihdr, chunk('tEXt', `Author\0${NAME}`), chunk('iTXt', NAME), chunk('eXIf', exif()), phys, chunk('prVt', NAME), idat, iend, Buffer.from(NAME)])
    const out = cleanPicture(tagged)
    expect(has(out)).toBe(false)
    expect(out.includes(idat)).toBe(true)
    expect(out.includes(phys)).toBe(true)
    const at = out.indexOf('eXIf')
    expect(out.readUInt16LE(at + 4 + 18)).toBe(6)
  })
  it('cleans the colour profile of its texts, name included, and keeps its numbers', () => {
    const profile = Buffer.alloc(200)
    profile.write('acsp', 36)
    profile.writeUInt32BE(2, 128)
    const entry = (i: number, tag: string, offset: number, size: number): void => {
      profile.write(tag, 132 + i * 12)
      profile.writeUInt32BE(offset, 136 + i * 12)
      profile.writeUInt32BE(size, 140 + i * 12)
    }
    entry(0, 'desc', 156, 24)
    entry(1, 'wtpt', 180, 20)
    profile.write('text\0\0\0\0' + NAME, 156, 'latin1')
    profile.write('XYZ \0\0\0\0ABCDEFGHIJKL', 180, 'latin1')
    const tagged = Buffer.concat([PNG_HEAD, ihdr, chunk('iCCP', Buffer.concat([Buffer.from(`${NAME}\0\0`, 'latin1'), deflateSync(profile, { level: 0 })])), idat, iend])
    expect(has(tagged)).toBe(true)
    const out = cleanPicture(tagged)
    expect(has(out)).toBe(false)
    expect(out.includes('iCCP')).toBe(true)
  })
  it('refuses a cut-off file and an unknown chunk the picture depends on', () => {
    expect(() => cleanPicture(Buffer.concat([PNG_HEAD, ihdr, idat.subarray(0, 12)]))).toThrow(CannotCleanError)
    expect(() => cleanPicture(Buffer.concat([PNG_HEAD, ihdr, chunk('ABCD', NAME), idat, iend]))).toThrow(CannotCleanError)
  })
})

/** One-strip grey TIFF with a description, a private tag and a name in a gap nothing points to. */
function tiff(compression = 1, strip: Buffer = Buffer.from([10, 20, 30, 40])): Buffer {
  const entries: [number, number, number, number][] = [
    [256, 3, 1, 2],
    [257, 3, 1, 2],
    [258, 3, 1, 8],
    [259, 3, 1, compression],
    [262, 3, 1, 1],
    [270, 2, NAME.length, 200],
    [273, 4, 1, 300],
    [274, 3, 1, 6],
    [278, 3, 1, 2],
    [279, 4, 1, strip.length],
    [40000, 2, NAME.length, 200]
  ]
  const b = Buffer.alloc(300 + strip.length)
  b.write('II*\0', 0, 'latin1')
  b.writeUInt32LE(8, 4)
  b.writeUInt16LE(entries.length, 8)
  entries.forEach(([tag, type, count, value], i) => {
    const at = 10 + i * 12
    b.writeUInt16LE(tag, at)
    b.writeUInt16LE(type, at + 2)
    b.writeUInt32LE(count, at + 4)
    b.writeUInt32LE(value, at + 8)
  })
  b.write(NAME, 200, 'latin1')
  b.write(NAME, 240, 'latin1')
  strip.copy(b, 300)
  return b
}

describe('cleanPicture: TIFF and BMP (N52)', () => {
  it('blanks everything the picture tags do not point to, and keeps pixels and orientation', () => {
    const out = cleanPicture(tiff())
    expect(has(out)).toBe(false)
    expect(out.subarray(300)).toEqual(Buffer.from([10, 20, 30, 40]))
    const tags = Array.from({ length: out.readUInt16LE(8) }, (_, i) => out.readUInt16LE(10 + i * 12))
    expect(tags).toEqual([256, 257, 258, 259, 262, 273, 274, 278, 279])
    expect(out.readUInt32LE(10 + 6 * 12 + 8)).toBe(6)
  })
  it('blanks comments inside JPEG data stored in a TIFF', () => {
    const out = cleanPicture(tiff(7, jpeg(seg(0xfe, NAME))))
    expect(has(out)).toBe(false)
    expect(out.includes(Buffer.concat(picture))).toBe(true)
  })
  it('refuses TIFF kinds it does not understand and cut-off files', () => {
    expect(() => cleanPicture(tiff(6))).toThrow(CannotCleanError)
    expect(() => cleanPicture(tiff().subarray(0, 302))).toThrow(CannotCleanError)
  })
  it('drops what is stored around a BMP picture', () => {
    const b = Buffer.alloc(54 + 20 + 4)
    b.write('BM')
    b.writeUInt32LE(74, 10)
    b.writeUInt32LE(40, 14)
    b.writeInt32LE(1, 18)
    b.writeInt32LE(1, 22)
    b.writeUInt16LE(1, 26)
    b.writeUInt16LE(24, 28)
    b.write(NAME, 54, 'latin1')
    b.write('\x01\x02\x03', 74, 'latin1')
    const out = cleanPicture(Buffer.concat([b, Buffer.from(NAME)]))
    expect(has(out)).toBe(false)
    expect(out.subarray(74)).toEqual(Buffer.from([1, 2, 3, 0]))
  })
  it('refuses a file that is not one of the four kinds, whatever its extension said', () => {
    expect(() => cleanPicture(Buffer.from('GIF89a'))).toThrow(CannotCleanError)
    expect(() => cleanPicture(Buffer.alloc(0))).toThrow(CannotCleanError)
  })
})

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPathRaw from 'ffmpeg-static'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanVideoArgs, quiet, streamHashArgs } from './ffmpegExec'
import { cleanPicture } from './pictureClean'

// N52: tagged files through the bundled ffmpeg, with the arguments the export uses. The tags are gone, and
// every decoded frame, its time and the way up are the same.

const ffmpeg = ffmpegPathRaw as unknown as string
const NAME = 'PERERA-H123456'
const TAGS = ['title', 'comment', 'artist'].flatMap((key) => ['-metadata', `${key}=${NAME}`, '-metadata:s:v:0', `${key}=${NAME}`]).concat('-metadata:s:v:0', `handler_name=${NAME}`)
const VIDEO = ['-f', 'lavfi', '-i', 'testsrc=s=64x48:r=30:d=1']
const SOUND = ['-f', 'lavfi', '-i', 'sine=d=1']

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ecm-clean-check-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = (args: readonly string[]): string => execFileSync(ffmpeg, [...args]).toString()
/** Decoded frames with their times, turned the way the file says. */
const frames = (path: string): string => run(quiet(['-i', path, '-map', '0:V:0', '-f', 'framemd5', '-']))

describe('cleanVideoArgs', () => {
  const kinds: [string, string[]][] = [
    ['h264.mp4', [...VIDEO, ...SOUND, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']],
    ['h264.mov', [...VIDEO, '-c:v', 'libx264', '-timecode', '01:00:00:00']],
    ['h264.mkv', [...VIDEO, ...SOUND, '-c:v', 'libx264', '-c:a', 'flac']],
    ['vp8.webm', [...VIDEO, '-c:v', 'libvpx']],
    ['mjpeg.avi', [...VIDEO, '-c:v', 'mjpeg']],
    ['raw.avi', [...VIDEO, ...SOUND, '-c:v', 'rawvideo', '-pix_fmt', 'bgr24', '-c:a', 'pcm_s16le']],
    ['mpeg4.AVI', [...VIDEO, '-c:v', 'mpeg4', '-bf', '2']]
  ]
  it.each(kinds)('removes the tags of %s and nothing else', (name, args) => {
    const source = join(dir, name)
    run(quiet(['-y', ...args, ...TAGS, source]))
    expect(readFileSync(source).includes(NAME)).toBe(true)
    const clean = (output: string): string => {
      run(cleanVideoArgs(source, output, name.slice(name.indexOf('.')))!)
      return output
    }
    const output = clean(`${source}.part`)
    expect(readFileSync(output).includes(NAME)).toBe(false)
    expect(frames(output)).toBe(frames(source))
    expect(run(streamHashArgs(output))).toBe(run(streamHashArgs(source)))
    // Exported twice, it is the same file.
    expect(readFileSync(clean(`${source}.again`)).equals(readFileSync(output))).toBe(true)
  })

  it('keeps the rotation, and drops chapters and cover art', () => {
    const chapters = join(dir, 'chapters.txt')
    writeFileSync(chapters, `;FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=500\ntitle=${NAME}\n`)
    const plain = join(dir, 'plain.mp4')
    const cover = join(dir, 'cover.png')
    run(quiet(['-y', ...VIDEO, '-c:v', 'libx264', plain]))
    run(quiet(['-y', ...VIDEO, '-frames:v', '1', '-metadata', `title=${NAME}`, cover]))
    const source = join(dir, 'turned.mp4')
    run(quiet(['-y', '-display_rotation', '90', '-i', plain, '-i', cover, '-i', chapters, '-map', '0', '-map', '1', '-map_chapters', '2', '-c', 'copy', '-disposition:v:1', 'attached_pic', source]))
    const output = join(dir, 'turned.part')
    run(cleanVideoArgs(source, output, '.mp4')!)
    expect(readFileSync(output).includes(NAME)).toBe(false)
    expect(frames(output)).toBe(frames(source))
    expect(frames(output)).not.toBe(frames(plain))
  })
})

describe('cleanPicture', () => {
  it.each([
    ['a.jpg', []],
    ['a.png', []],
    ['pal.png', ['-pix_fmt', 'pal8']],
    ['raw.tiff', ['-compression_algo', 'raw']],
    ['lzw.tif', ['-compression_algo', 'lzw']],
    ['a.bmp', []]
  ])('shows %s exactly as before, without its tags', (name, args) => {
    const source = join(dir, name)
    run(quiet(['-y', ...VIDEO, '-frames:v', '1', ...args, source]))
    let tagged = readFileSync(source)
    if (name.endsWith('.jpg')) {
      const comment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, NAME.length + 2]), Buffer.from(NAME)])
      tagged = Buffer.concat([tagged.subarray(0, 2), comment, tagged.subarray(2)])
    }
    writeFileSync(source, Buffer.concat([tagged, Buffer.from(NAME)]))
    const output = join(dir, `clean-${name}`)
    writeFileSync(output, cleanPicture(readFileSync(source)))
    const bytes = readFileSync(output)
    expect(bytes.includes(NAME)).toBe(false)
    expect(bytes.includes('Lavc')).toBe(false)
    expect(frames(output)).toBe(frames(source))
  })
})

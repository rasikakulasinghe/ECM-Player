import { app } from 'electron'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

// ffmpeg-static / ffprobe-static export the absolute path to the bundled binary.
// electron-vite's externalizeDepsPlugin keeps these as real `require()`s at runtime.
import ffmpegPathRaw from 'ffmpeg-static'
import ffprobePathPkg from 'ffprobe-static'

const execFileAsync = promisify(execFile)

// ffmpeg-static's packaged path breaks once bundled into an asar archive;
// unpack it (electron-builder's asarUnpack, configured in package.json's build
// field in a later phase) — for `npm run dev` the path is used as-is.
const ffmpegPath = (ffmpegPathRaw as unknown as string).replace('app.asar', 'app.asar.unpacked')
const ffprobePath = ffprobePathPkg.path.replace('app.asar', 'app.asar.unpacked')

function cacheDir(): string {
  const dir = join(app.getPath('userData'), 'cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

function hashFor(filePath: string): string {
  return createHash('sha1').update(filePath).digest('hex')
}

export interface ProbeResult {
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
}

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  r_frame_rate?: string
  avg_frame_rate?: string
  nb_frames?: string
  duration?: string
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { duration?: string }
}

function parseFrameRate(rate: string | undefined): number | null {
  if (!rate) return null
  const [num, den] = rate.split('/').map(Number)
  if (!den) return num || null
  return den === 0 ? null : num / den
}

export async function probe(filePath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath
  ])
  const parsed = JSON.parse(stdout) as FfprobeOutput
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video')

  const fps = parseFrameRate(videoStream?.avg_frame_rate) ?? parseFrameRate(videoStream?.r_frame_rate)
  const duration = Number(videoStream?.duration ?? parsed.format?.duration) || null
  let frameCount = Number(videoStream?.nb_frames) || null
  if (!frameCount && fps && duration) {
    frameCount = Math.round(fps * duration)
  }

  return {
    fps,
    frameCount,
    duration,
    codec: videoStream?.codec_name ?? null
  }
}

/**
 * Chromium's <video> element can't decode most real-world .avi codecs
 * (Xvid/MJPEG/etc. commonly produced by cardiac imaging equipment), so every
 * non-MP4 source is transcoded once to an H.264 MP4 proxy and cached by
 * content hash. MP4 sources are returned as-is.
 */
export async function ensurePlayable(filePath: string): Promise<{ path: string; transcoded: boolean }> {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.mp4') || lower.endsWith('.webm')) {
    return { path: filePath, transcoded: false }
  }

  const outPath = join(cacheDir(), `${hashFor(filePath)}.mp4`)
  if (existsSync(outPath)) {
    return { path: outPath, transcoded: true }
  }

  await execFileAsync(ffmpegPath, [
    '-y',
    '-i',
    filePath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outPath
  ])

  return { path: outPath, transcoded: true }
}

export async function thumbnail(filePath: string, isImage: boolean): Promise<string> {
  const outPath = join(cacheDir(), `${hashFor(filePath)}.thumb.jpg`)
  if (existsSync(outPath)) return outPath

  if (isImage) {
    await execFileAsync(ffmpegPath, ['-y', '-i', filePath, '-vf', 'scale=320:-1', outPath])
  } else {
    await execFileAsync(ffmpegPath, [
      '-y',
      '-ss',
      '00:00:01',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-vf',
      'scale=320:-1',
      outPath
    ])
  }

  return outPath
}

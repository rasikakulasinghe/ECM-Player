import type { HevcSupport, PlayableResult, RecordingKind } from '@shared/types'

/** E-15/E-46: a picture plays as the original file -- never through the video transcode. Null for anything else. */
export function pictureShortcut(rec: { kind: RecordingKind; filePath: string }): PlayableResult | null {
  return rec.kind === 'image' ? { path: rec.filePath, transcoded: false } : null
}

/** Video codecs (ffprobe names) Chromium decodes on every machine. */
const CHROMIUM_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1'])

/** What the probe says about a source's video stream (ffprobe names). */
export interface VideoFormat {
  codec: string | null
  profile: string | null
  /** ffprobe's `pix_fmt` ("yuv420p", "yuv420p10le"), when it gives one. */
  pixFmt?: string | null
}

/** H.264 that Chromium can't decode (F29): high bit depth or chroma kept at full or half width. */
function unplayableH264(profile: string | null, pixFmt: string | null | undefined): boolean {
  if (profile && /High 10|4:2:2|4:4:4/i.test(profile)) return true
  return !!pixFmt && /(?:p1[0-6]|422|444|gbr)/i.test(pixFmt)
}

/** The renderer's report, whatever arrived over IPC. */
export function hevcSupportFrom(value: unknown): HevcSupport {
  const v = value as Partial<HevcSupport> | null | undefined
  return { main: v?.main === true, main10: v?.main10 === true }
}

/**
 * Whether an MP4/WebM source needs the H.264 proxy (CR-19): the container says nothing about the
 * codec. HEVC plays only where the renderer reported a decoder for its profile; range extensions
 * and screen content never do, and an unnamed profile counts as Main. H.264 needs it for High 10,
 * 4:2:2 and 4:4:4 profiles or a 10-bit / 4:2:2 / 4:4:4 `pixFmt`. An unknown codec (the probe found none, or
 * failed) is left to the player, as before.
 */
export function needsTranscode(codec: string | null, profile: string | null, hevc: HevcSupport, pixFmt?: string | null): boolean {
  if (!codec) return false
  if (codec === 'h264') return unplayableH264(profile, pixFmt)
  if (codec === 'hevc') {
    if (profile === 'Rext' || profile === 'Scc') return true
    return !(profile === 'Main 10' ? hevc.main10 : hevc.main)
  }
  return !CHROMIUM_CODECS.has(codec)
}

/** Whether the file itself can be played: an MP4/WebM (probed only then) whose format needs no proxy. */
export async function playsAsIs(filePath: string, probeVideo: () => Promise<VideoFormat>, hevc: HevcSupport): Promise<boolean> {
  if (!/\.(mp4|webm)$/i.test(filePath)) return false
  const { codec, profile, pixFmt } = await probeVideo()
  return !needsTranscode(codec, profile, hevc, pixFmt)
}

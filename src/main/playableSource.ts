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
}

/** The renderer's report, whatever arrived over IPC. */
export function hevcSupportFrom(value: unknown): HevcSupport {
  const v = value as Partial<HevcSupport> | null | undefined
  return { main: v?.main === true, main10: v?.main10 === true }
}

/**
 * Whether an MP4/WebM source needs the H.264 proxy (CR-19): the container says nothing about the
 * codec. HEVC plays only where the renderer reported a decoder for its profile; range extensions
 * and screen content never do, and an unnamed profile counts as Main. An unknown codec (the probe found none, or
 * failed) is left to the player, as before.
 */
export function needsTranscode(codec: string | null, profile: string | null, hevc: HevcSupport): boolean {
  if (!codec) return false
  if (codec === 'hevc') {
    if (profile === 'Rext' || profile === 'Scc') return true
    return !(profile === 'Main 10' ? hevc.main10 : hevc.main)
  }
  return !CHROMIUM_CODECS.has(codec)
}

/** Whether the file itself can be played: an MP4/WebM (probed only then) whose format needs no proxy. */
export async function playsAsIs(filePath: string, probeVideo: () => Promise<VideoFormat>, hevc: HevcSupport): Promise<boolean> {
  if (!/\.(mp4|webm)$/i.test(filePath)) return false
  const { codec, profile } = await probeVideo()
  return !needsTranscode(codec, profile, hevc)
}

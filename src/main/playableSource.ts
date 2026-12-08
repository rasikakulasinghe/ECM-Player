import type { PlayableResult, RecordingKind } from '@shared/types'

/** E-15/E-46: a picture plays as the original file -- never through the video transcode. Null for anything else. */
export function pictureShortcut(rec: { kind: RecordingKind; filePath: string }): PlayableResult | null {
  return rec.kind === 'image' ? { path: rec.filePath, transcoded: false } : null
}

/** Video codecs (ffprobe names) Chromium decodes on every machine. */
const CHROMIUM_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1'])

/**
 * Whether an MP4/WebM source needs the H.264 proxy (CR-19): the container says nothing about the
 * codec. HEVC plays only where the renderer reported a decoder. An unknown codec (the probe found
 * none, or failed) is left to the player, as before.
 */
export function needsTranscode(codec: string | null, hevcSupported: boolean): boolean {
  if (!codec) return false
  if (codec === 'hevc') return !hevcSupported
  return !CHROMIUM_CODECS.has(codec)
}
